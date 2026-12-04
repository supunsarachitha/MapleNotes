using MapleNotes.Server.Domain;
using MapleNotes.Server.Features.Push;
using MapleNotes.Server.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace MapleNotes.Server.Features.Backup;

/// <summary>
/// Tells administrators when backups are failing: a push to every device of every administrator once backups fail
/// twice in a row or no good backup has been made for 36 hours (see <see cref="BackupService.Problem"/>), repeated at
/// most once a day while that lasts, and one "working again" push when it clears. The web app shows the same problem
/// as a banner (from the status reply).
/// </summary>
/// <param name="state">Settings, history and the alert state.</param>
/// <param name="db">Finds the administrators.</param>
/// <param name="push">Sends the notifications.</param>
/// <param name="targets">Names the backup folder.</param>
/// <param name="time">Clock.</param>
public sealed class BackupAlerts(BackupStateStore state, MapleDbContext db, PushService push, IBackupTargetFactory targets, TimeProvider time)
{
    /// <summary>The notification tag, which also tells the service worker to open the backup settings.</summary>
    public const string PushTag = "backup";

    /// <summary>The shortest time between two failure pushes.</summary>
    public static readonly TimeSpan RepeatAfter = TimeSpan.FromHours(24);

    /// <summary>Checks the backup's health and sends a push when one is due.</summary>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The push sent ("failed" or "recovered"), or null.</returns>
    public async Task<string?> EvaluateAsync(CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow().UtcDateTime;
        var folder = targets.Location;
        var settings = await state.GetSettingsAsync(cancellationToken);
        var problem = BackupService.Problem(settings, await state.GetRunsAsync(cancellationToken), now);
        var alert = await state.GetAlertAsync(cancellationToken);
        if (problem is not null && (!alert.Alerting || alert.LastPushAtUtc is not { } last || now - last >= RepeatAfter))
        {
            await SendToAdministratorsAsync(new PushMessage("Backup failed", FailureText(problem, folder, now), null, PushTag), cancellationToken);
            await state.SaveAlertAsync(new BackupAlertState(true, now), cancellationToken);
            return "failed";
        }

        if (problem is null && alert.Alerting)
        {
            await state.SaveAlertAsync(new BackupAlertState(false, null), cancellationToken);
            if (settings is not null)
            {
                await SendToAdministratorsAsync(
                    new PushMessage("Backups are working again", $"Maple Notes backed up to {folder ?? "the backup folder"}.", null, PushTag),
                    cancellationToken);
                return "recovered";
            }
        }

        return null;
    }

    /// <summary>The failure notification's text.</summary>
    /// <param name="problem">What is wrong.</param>
    /// <param name="folder">Where backups go.</param>
    /// <param name="nowUtc">Now.</param>
    /// <returns>One or two sentences.</returns>
    public static string FailureText(BackupProblem problem, string? folder, DateTime nowUtc)
    {
        var reason = problem.Message ?? $"No backup has reached {folder ?? "the backup folder"} for {(int)BackupService.AlertAfterNoSuccess.TotalHours} hours.";
        var lastGood = problem.LastSuccessAtUtc is { } last
            ? $" The last good copy is {Age(nowUtc - last)} old."
            : " There is no good copy yet.";
        return reason + lastGood;
    }

    private static string Age(TimeSpan age) =>
        age.TotalDays >= 2 ? $"{(int)age.TotalDays} days" : age.TotalHours >= 2 ? $"{(int)age.TotalHours} hours" : "less than 2 hours";

    private async Task SendToAdministratorsAsync(PushMessage message, CancellationToken cancellationToken)
    {
        var admins = await db.Users.AsNoTracking().Where(u => u.Role == UserRole.Admin && !u.IsDisabled).Select(u => u.Id).ToListAsync(cancellationToken);
        foreach (var admin in admins)
        {
            await push.SendToAccountAsync(admin, message, cancellationToken);
        }
    }
}

/// <summary>Decides, once a minute, whether the daily backup is due, and checks the alert.</summary>
/// <param name="state">Settings and history.</param>
/// <param name="launcher">Starts the run.</param>
/// <param name="alerts">The failure alert.</param>
/// <param name="time">Clock.</param>
public sealed class BackupScheduler(BackupStateStore state, BackupLauncher launcher, BackupAlerts alerts, TimeProvider time)
{
    /// <summary>A start this long after the scheduled time counts as on time; later it is a catch-up.</summary>
    public static readonly TimeSpan OnTimeWindow = TimeSpan.FromMinutes(15);

    /// <summary>A missed run is caught up only when the last good backup is older than this.</summary>
    public static readonly TimeSpan CatchUpAfter = TimeSpan.FromHours(20);

    /// <summary>
    /// Starts the backup when today's scheduled time has passed and nothing has run since. A run missed while the server
    /// was off is caught up once when it starts again, if the last good backup is more than 20 hours old. A failed or
    /// stopped run is not retried before the next scheduled time; Back up now is always possible.
    /// </summary>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The trigger of the run started, or null.</returns>
    public async Task<BackupTrigger?> TickAsync(CancellationToken cancellationToken)
    {
        await alerts.EvaluateAsync(cancellationToken);
        var settings = await state.GetSettingsAsync(cancellationToken);
        if (settings is null)
        {
            return null;
        }

        var now = time.GetUtcNow().UtcDateTime;
        var due = BackupSchedule.Previous(settings.TimeOfDay, BackupService.Zone(settings.TimeZone), now);
        if (settings.SetUpAtUtc is { } setUp && due < setUp)
        {
            return null; // the first scheduled time after setting it up has not come yet
        }

        var runs = await state.GetRunsAsync(cancellationToken);
        if (runs.Any(r => r.StartedAtUtc >= due))
        {
            return null;
        }

        var trigger = now - due <= OnTimeWindow ? BackupTrigger.Scheduled : BackupTrigger.CatchUp;
        if (trigger == BackupTrigger.CatchUp
            && runs.FirstOrDefault(r => r.Outcome == BackupOutcome.Succeeded) is { } good && now - good.FinishedAtUtc < CatchUpAfter)
        {
            return null;
        }

        return launcher.TryStart(trigger) ? trigger : null;
    }
}

/// <summary>Runs <see cref="BackupScheduler"/> every minute, starting two minutes after the server starts.</summary>
/// <param name="scopes">Creates a scope per tick.</param>
/// <param name="time">Clock.</param>
/// <param name="logger">Logger.</param>
internal sealed class BackupSchedulerService(IServiceScopeFactory scopes, TimeProvider time, ILogger<BackupSchedulerService> logger) : BackgroundService
{
    /// <summary>How long after startup the first check happens, so a catch-up run does not compete with migrations.</summary>
    public static readonly TimeSpan StartupDelay = TimeSpan.FromMinutes(2);

    /// <inheritdoc />
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await Task.Delay(StartupDelay, time, stoppingToken);
            using var timer = new PeriodicTimer(TimeSpan.FromMinutes(1), time);
            do
            {
                try
                {
                    await using var scope = scopes.CreateAsyncScope();
                    await scope.ServiceProvider.GetRequiredService<BackupScheduler>().TickAsync(stoppingToken);
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    logger.LogError(ex, "Checking the backup schedule failed.");
                }
            }
            while (await timer.WaitForNextTickAsync(stoppingToken));
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Shutting down.
        }
    }
}
