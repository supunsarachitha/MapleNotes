using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using MapleNotes.Server.Domain;
using MapleNotes.Server.Features.Audit;
using MapleNotes.Server.Infrastructure.Configuration;
using MapleNotes.Server.Infrastructure.Web;

namespace MapleNotes.Server.Features.Backup;

/// <summary>
/// The scheduled backup to a folder (<c>MAPLE_BACKUP_DIR</c>, normally a network share Docker mounts) as administrators
/// manage it: the daily schedule, Check folder, status and history, and runs.
/// </summary>
/// <param name="state">Saved settings, history and archives.</param>
/// <param name="targets">Opens the backup folder.</param>
/// <param name="runner">Carries out a run.</param>
/// <param name="activity">The run going now.</param>
/// <param name="audit">Records settings changes, checks and failures.</param>
/// <param name="options">Where the data lives (for the size estimate).</param>
/// <param name="alerts">Tells administrators when backups fail or recover.</param>
/// <param name="time">Clock.</param>
public sealed partial class BackupService(
    BackupStateStore state, IBackupTargetFactory targets, BackupRunner runner, BackupActivity activity, AuditLog audit, MapleOptions options,
    BackupAlerts alerts, TimeProvider time)
{
    /// <summary>Failed runs in a row after which administrators are alerted.</summary>
    public const int AlertAfterFailures = 2;

    /// <summary>How long without a good backup before administrators are alerted.</summary>
    public static readonly TimeSpan AlertAfterNoSuccess = TimeSpan.FromHours(36);

    /// <summary>
    /// How long the status waits for the folder to answer. A network share whose server is gone can block file calls for
    /// minutes; the status card says so instead of hanging.
    /// </summary>
    public static readonly TimeSpan FolderTimeout = TimeSpan.FromSeconds(5);

    /// <summary>How long Check folder waits for its test file to be written, read and deleted.</summary>
    public static readonly TimeSpan CheckTimeout = TimeSpan.FromSeconds(30);

    /// <summary>The text of Check folder's test file.</summary>
    public static readonly byte[] CheckContent = "Maple Notes backup folder check. Safe to delete.\n"u8.ToArray();

    /// <summary>Returns everything the Backup card shows.</summary>
    /// <param name="nextRunAtUtc">When the schedule runs next (null when off).</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The status.</returns>
    public async Task<BackupStatusResponse> GetStatusAsync(DateTime? nextRunAtUtc, CancellationToken cancellationToken)
    {
        var settings = await state.GetSettingsAsync(cancellationToken);
        var runs = await state.GetRunsAsync(cancellationToken);
        var archives = await state.GetArchivesAsync(cancellationToken);
        var zone = Zone(settings?.TimeZone);
        var plan = GfsRetention.Plan(archives.Select(a => (a.Name, a.StartedAtUtc)), zone);
        var views = runs.Select(r => new BackupRunView(r.Id, r.StartedAtUtc, r.FinishedAtUtc, r.Trigger, r.Outcome, r.Bytes, r.Files, r.Name,
            r.Verified, r.Error, r.Message, r.Warning, r.Deleted,
            r.Name is { } name && plan.TryGetValue(name, out var slot) ? GfsRetention.Label(slot) : null)).ToList();
        var folder = await FolderAsync(cancellationToken);
        if (folder is { Connected: true, FreeBytes: null } && runs.FirstOrDefault(r => r.FreeBytes is not null)?.FreeBytes is { } lastFree)
        {
            folder = folder with { FreeBytes = lastFree };
        }

        return new BackupStatusResponse(
            folder,
            settings is null ? null : View(settings),
            activity.Current,
            settings is null ? null : nextRunAtUtc,
            views.FirstOrDefault(r => r.Outcome == BackupOutcome.Succeeded),
            views,
            archives.Count,
            archives.Sum(a => a.Bytes),
            Problem(settings, runs, time.GetUtcNow().UtcDateTime),
            ServerBytes());
    }

    /// <summary>
    /// Looks at the backup folder without writing: is it there, and how much space is free. Waits at most
    /// <see cref="FolderTimeout"/>, since a share whose server is gone can block.
    /// </summary>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The folder, or null when <c>MAPLE_BACKUP_DIR</c> is not set.</returns>
    public async Task<BackupFolderView?> FolderAsync(CancellationToken cancellationToken)
    {
        if (targets.Location is not { } path)
        {
            return null;
        }

        try
        {
            return await Task.Run(() => Inspect(path), cancellationToken).WaitAsync(FolderTimeout, TimeProvider.System, cancellationToken);
        }
        catch (TimeoutException)
        {
            return new BackupFolderView(path, false, BackupError.TimedOut,
                $"Backup folder not connected: {path} didn't answer within {FolderTimeout.TotalSeconds:0} seconds. Is the NAS switched on?", null);
        }
    }

    /// <summary>
    /// Whether backups are failing: <see cref="AlertAfterFailures"/> failed runs in a row, or no good backup for
    /// <see cref="AlertAfterNoSuccess"/> (counted from turning backups on until the first). Stopped runs count neither way.
    /// </summary>
    /// <param name="settings">The settings; no problem while backups are off.</param>
    /// <param name="runs">History, newest first.</param>
    /// <param name="nowUtc">Now.</param>
    /// <returns>The problem, or null.</returns>
    public static BackupProblem? Problem(BackupSettings? settings, IReadOnlyList<BackupRun> runs, DateTime nowUtc)
    {
        if (settings is null)
        {
            return null;
        }

        var counted = runs.Where(r => r.Outcome != BackupOutcome.Stopped).ToList();
        var failures = counted.TakeWhile(r => r.Outcome == BackupOutcome.Failed).Count();
        var lastSuccess = counted.FirstOrDefault(r => r.Outcome == BackupOutcome.Succeeded)?.FinishedAtUtc;
        var since = lastSuccess ?? settings.SetUpAtUtc;
        var stale = since is { } from && nowUtc - from > AlertAfterNoSuccess;
        if (failures < AlertAfterFailures && !stale)
        {
            return null;
        }

        var latest = counted.FirstOrDefault(r => r.Outcome == BackupOutcome.Failed);
        return new BackupProblem(failures, lastSuccess, failures > 0 ? latest?.Error : null, failures > 0 ? latest?.Message : null);
    }

    /// <summary>Turns daily backups on, or changes their time or the read-back check.</summary>
    /// <param name="request">What was chosen.</param>
    /// <param name="admin">The administrator, for the audit log.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The saved settings.</returns>
    /// <exception cref="ApiValidationException">No folder is configured, or a value is invalid.</exception>
    public async Task<BackupSettingsView> SaveAsync(BackupSettingsRequest request, string? admin, CancellationToken cancellationToken)
    {
        if (targets.Location is null)
        {
            throw new ApiValidationException("folder", $"Set {MapleOptions.BackupDirectoryKey} for the container first: see Backups in the docs.");
        }

        var timeOfDay = (request.TimeOfDay ?? "").Trim();
        if (!TimeOfDayPattern().IsMatch(timeOfDay))
        {
            throw new ApiValidationException("timeOfDay", "Choose a time like 03:00.");
        }

        var zoneId = (request.TimeZone ?? "").Trim();
        if (zoneId.Length == 0 || !TimeZoneInfo.TryFindSystemTimeZoneById(zoneId, out _))
        {
            throw new ApiValidationException("timeZone", "Choose a time zone from the list.");
        }

        var before = await state.GetSettingsAsync(cancellationToken);
        await state.GetOrCreateTagAsync(cancellationToken);
        var after = new BackupSettings(timeOfDay, zoneId, request.VerifyAfterUpload ?? before?.VerifyAfterUpload ?? true,
            before?.SetUpAtUtc ?? time.GetUtcNow().UtcDateTime);
        await state.SaveSettingsAsync(after, cancellationToken);
        if (Changes(before, after, targets.Location) is { Length: > 0 } changes)
        {
            await audit.RecordAsync(AuditEvent.BackupSettingsChanged, admin, changes, cancellationToken);
        }

        return View(after);
    }

    /// <summary>Turns daily backups off. Files in the folder are never touched.</summary>
    /// <param name="admin">The administrator, for the audit log.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>False when they were off.</returns>
    public async Task<bool> TurnOffAsync(string? admin, CancellationToken cancellationToken)
    {
        if (await state.GetSettingsAsync(cancellationToken) is null)
        {
            return false;
        }

        activity.Stop();
        await state.SaveSettingsAsync(null, cancellationToken);
        await state.SaveAlertAsync(new BackupAlertState(false, null), cancellationToken);
        await audit.RecordAsync(AuditEvent.BackupSettingsChanged, admin,
            $"Daily backup to {targets.Location ?? "the backup folder"} turned off. Files in the folder were kept.", cancellationToken);
        return true;
    }

    /// <summary>
    /// Check folder: writes a small test file, reads it back, deletes it, and reads the free space. Waits at most
    /// <see cref="CheckTimeout"/>.
    /// </summary>
    /// <param name="admin">The administrator, for the audit log.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The result, in plain words.</returns>
    public async Task<BackupCheckResponse> CheckAsync(string? admin, CancellationToken cancellationToken)
    {
        if (targets.Location is not { } location)
        {
            return new BackupCheckResponse(false, BackupError.NotConfigured,
                $"No backup folder is set up: set {MapleOptions.BackupDirectoryKey} for the container.", null, null, null);
        }

        BackupCheckResponse result;
        try
        {
            result = await Task.Run(Probe, cancellationToken).WaitAsync(CheckTimeout, TimeProvider.System, cancellationToken);
        }
        catch (TimeoutException)
        {
            result = new BackupCheckResponse(false, BackupError.TimedOut,
                $"Backup folder not connected: {location} didn't answer within {CheckTimeout.TotalSeconds:0} seconds. Is the NAS switched on?",
                location, null, null);
        }

        await audit.RecordAsync(AuditEvent.BackupSettingsChanged, admin,
            $"Checked the backup folder {location}: " + (result.Ok ? "it worked." : $"it failed ({result.Message})"), cancellationToken);
        return result;
    }

    /// <summary>Runs the configured backup (scheduled, catch-up or by hand) and records failures in the audit log.</summary>
    /// <param name="trigger">What started it.</param>
    /// <param name="cancellationToken">Stops it (server shutdown).</param>
    /// <returns>The run, or null when daily backups are off.</returns>
    /// <exception cref="BackupBusyException">Another run or a compaction is going.</exception>
    public async Task<BackupRun?> RunConfiguredAsync(BackupTrigger trigger, CancellationToken cancellationToken)
    {
        var settings = await state.GetSettingsAsync(cancellationToken);
        if (settings is null)
        {
            return null;
        }

        var run = await runner.RunAsync(targets.Open, trigger, settings.VerifyAfterUpload, cancellationToken, Zone(settings.TimeZone));
        if (run.Outcome == BackupOutcome.Failed)
        {
            await audit.RecordAsync(AuditEvent.BackupFailed, "", $"Backup to {targets.Location ?? "the backup folder"} failed: {run.Message}",
                CancellationToken.None);
        }

        await alerts.EvaluateAsync(CancellationToken.None);
        return run;
    }

    /// <summary>Records that an administrator started a backup by hand.</summary>
    /// <param name="admin">The administrator.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>A task that completes when recorded.</returns>
    public Task RecordManualStartAsync(string? admin, CancellationToken cancellationToken) =>
        audit.RecordAsync(AuditEvent.BackupSettingsChanged, admin, $"Started a backup to {targets.Location} by hand.", cancellationToken);

    /// <summary>The time zone of a stored schedule; UTC when unknown.</summary>
    /// <param name="id">IANA zone.</param>
    /// <returns>The zone.</returns>
    public static TimeZoneInfo Zone(string? id) =>
        id is not null && TimeZoneInfo.TryFindSystemTimeZoneById(id, out var zone) ? zone : TimeZoneInfo.Utc;

    private BackupFolderView Inspect(string path)
    {
        using var target = targets.Open();
        try
        {
            target.EnsureFolder();
            return new BackupFolderView(path, true, null, null, target.FreeBytes());
        }
        catch (BackupTargetException ex)
        {
            return new BackupFolderView(path, false, ex.Code, ex.Message, null);
        }
    }

    private BackupCheckResponse Probe()
    {
        using var target = targets.Open();
        try
        {
            target.EnsureFolder();
            var probe = $".maple-backup-check-{Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(4))}";
            using (var file = target.Create(probe))
            {
                file.Write(CheckContent);
            }

            byte[] readBack;
            using (var input = target.OpenRead(probe))
            using (var copy = new MemoryStream())
            {
                input.CopyTo(copy);
                readBack = copy.ToArray();
            }

            if (!readBack.AsSpan().SequenceEqual(CheckContent))
            {
                TryDelete(target, probe);
                return new BackupCheckResponse(false, BackupError.VerifyFailed,
                    $"The test file read back from {target.Location} didn't match what was written ({readBack.Length} of {CheckContent.Length} bytes).",
                    target.Location, null, null);
            }

            string? warning = null;
            try
            {
                target.Delete(probe);
            }
            catch (BackupTargetException ex) when (ex.Code == BackupError.AccessDenied)
            {
                warning = $"Maple Notes can write here but isn't allowed to delete, so it can't remove old backups: the test file {probe} was left " +
                    "in the folder. Allow deleting, or remove old copies on the NAS yourself.";
            }

            return new BackupCheckResponse(true, null, $"The folder works: wrote, read back and removed a test file in {target.Location}.",
                target.Location, target.FreeBytes(), warning);
        }
        catch (BackupTargetException ex)
        {
            return new BackupCheckResponse(false, ex.Code, ex.Message, target.Location, null, null);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return new BackupCheckResponse(false, BackupError.Failed, $"Couldn't use the backup folder: {ex.Message}", target.Location, null, null);
        }
    }

    private static void TryDelete(IBackupTarget target, string name)
    {
        try
        {
            target.Delete(name);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or BackupTargetException)
        {
            // Left for the administrator; it is a tiny, clearly named file.
        }
    }

    private static BackupSettingsView View(BackupSettings s) => new(s.TimeOfDay, s.TimeZone, s.VerifyAfterUpload);

    private static string Changes(BackupSettings? before, BackupSettings after, string folder)
    {
        static string Schedule(BackupSettings s) => $"daily at {s.TimeOfDay} {s.TimeZone}";
        static string Check(BackupSettings s) => s.VerifyAfterUpload ? "on" : "off";
        if (before is null)
        {
            return $"Daily backup to {folder} turned on: {Schedule(after)}, read-back check {Check(after)}.";
        }

        var changes = new StringBuilder();
        if (Schedule(before) != Schedule(after))
        {
            changes.Append($"Backup time: {Schedule(before)} → {Schedule(after)}. ");
        }

        if (before.VerifyAfterUpload != after.VerifyAfterUpload)
        {
            changes.Append($"Backup read-back check: {Check(before)} → {Check(after)}. ");
        }

        return changes.ToString().TrimEnd();
    }

    private long ServerBytes()
    {
        static long Size(string path, string pattern) =>
            Directory.Exists(path) ? new DirectoryInfo(path).EnumerateFiles(pattern, SearchOption.AllDirectories).Sum(f => f.Length) : 0;
        var database = File.Exists(options.DatabasePath) ? new FileInfo(options.DatabasePath).Length : 0;
        return database + Size(options.AttachmentsDirectory, "*.bin") + Size(options.KeysDirectory, "key-*.xml");
    }

    [GeneratedRegex("^([01][0-9]|2[0-3]):[0-5][0-9]$", RegexOptions.CultureInvariant)]
    private static partial Regex TimeOfDayPattern();
}

/// <summary>
/// Starts runs in the background, so Back up now answers at once and the run outlives the request. At most one start
/// is in flight at a time.
/// </summary>
/// <param name="scopes">Creates a scope per run.</param>
/// <param name="lifetime">Stops runs when the server stops.</param>
/// <param name="logger">Logger.</param>
public sealed class BackupLauncher(IServiceScopeFactory scopes, IHostApplicationLifetime lifetime, ILogger<BackupLauncher> logger)
{
    private int _starting;

    /// <summary>The last run started, for tests and the scheduler.</summary>
    public Task<BackupRun?> LastRun { get; private set; } = Task.FromResult<BackupRun?>(null);

    /// <summary>Starts the configured backup unless one is starting or running.</summary>
    /// <param name="trigger">What started it.</param>
    /// <returns>False when one is already starting or running.</returns>
    public bool TryStart(BackupTrigger trigger)
    {
        if (Interlocked.CompareExchange(ref _starting, 1, 0) != 0)
        {
            return false;
        }

        LastRun = Task.Run(async () =>
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                return await scope.ServiceProvider.GetRequiredService<BackupService>().RunConfiguredAsync(trigger, lifetime.ApplicationStopping);
            }
            catch (BackupBusyException)
            {
                return null;
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "The backup could not run.");
                return null;
            }
            finally
            {
                Volatile.Write(ref _starting, 0);
            }
        });
        return true;
    }
}
