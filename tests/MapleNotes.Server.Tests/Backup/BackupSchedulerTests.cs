using System.Net.Http.Json;
using MapleNotes.Server.Domain;
using MapleNotes.Server.Features.Audit;
using MapleNotes.Server.Features.Auth;
using MapleNotes.Server.Features.Backup;
using MapleNotes.Server.Features.Push;
using MapleNotes.Server.Infrastructure.Configuration;
using MapleNotes.Server.Tests.Push;
using MapleNotes.Server.Tests.TestSupport;
using Microsoft.Extensions.DependencyInjection;

namespace MapleNotes.Server.Tests.Backup;

/// <summary>The daily schedule, catch-up, retention in the backup folder and the failure alert, on a clock the test controls.</summary>
public sealed class BackupSchedulerTests : IAsyncLifetime
{
    // 12:00 UTC on Thursday 3 December 2026; 03:00 in Colombo (+5:30) is 21:30 UTC.
    private readonly ManualTimeProvider _clock = new(new DateTimeOffset(2026, 12, 3, 12, 0, 0, TimeSpan.Zero));
    private readonly MapleAppFactory _app = new() { Settings = { [MapleOptions.AllowRegistrationKey] = "true" } };
    private readonly TempDirectory _share = new();
    private readonly FakePushService _pushService = new();
    private readonly FakeTargets _targets;
    private ApiClient _admin = null!;
    private ApiClient _member = null!;

    public BackupSchedulerTests()
    {
        _targets = new FakeTargets(_share.Path);
        _app.ConfigureTestServices = services =>
        {
            services.AddSingleton<TimeProvider>(_clock);
            services.AddSingleton<IBackupTargetFactory>(_targets);
            services.AddHttpClient(PushService.ClientName).ConfigurePrimaryHttpMessageHandler(() => _pushService);
            services.Remove(services.Single(s => s.ImplementationType == typeof(BackupSchedulerService))); // ticks by hand
        };
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync()
    {
        _admin = new ApiClient(_app);
        _member = new ApiClient(_app);
        await _admin.SignUpAsync("admin");
        await _member.SignUpAsync("member");
        var saved = await _admin.PutJsonAsync("/api/v1/admin/backup",
            new BackupSettingsRequest("03:00", "Asia/Colombo"));
        Assert.True(saved.IsSuccessStatusCode, await saved.Content.ReadAsStringAsync(Ct));
    }

    public async ValueTask DisposeAsync()
    {
        _admin.Dispose();
        _member.Dispose();
        await _app.DisposeAsync();
        _share.Dispose();
    }

    [Fact]
    public async Task The_backup_runs_at_the_scheduled_local_time_once_a_day()
    {
        Assert.Null(await TickAsync()); // yesterday's 03:00 was before it was set up

        _clock.Now = new DateTimeOffset(2026, 12, 3, 21, 29, 0, TimeSpan.Zero);
        Assert.Null(await TickAsync());

        _clock.Advance(TimeSpan.FromMinutes(1));
        Assert.Equal(BackupTrigger.Scheduled, await TickAsync());
        var run = await LastRunAsync();
        Assert.Equal((BackupOutcome.Succeeded, BackupTrigger.Scheduled), (run!.Outcome, run.Trigger));

        _clock.Advance(TimeSpan.FromMinutes(5));
        Assert.Null(await TickAsync()); // it ran today

        _clock.Advance(TimeSpan.FromDays(1) - TimeSpan.FromMinutes(5));
        Assert.Equal(BackupTrigger.Scheduled, await TickAsync());
        await LastRunAsync();
    }

    [Fact]
    public async Task A_run_missed_while_the_server_was_off_is_caught_up_once()
    {
        _clock.Now = new DateTimeOffset(2026, 12, 3, 21, 30, 0, TimeSpan.Zero);
        Assert.Equal(BackupTrigger.Scheduled, await TickAsync());
        await LastRunAsync();

        // Off for three days; it comes back at noon.
        _clock.Advance(TimeSpan.FromDays(3) + TimeSpan.FromHours(14));
        Assert.Equal(BackupTrigger.CatchUp, await TickAsync());
        Assert.Equal(BackupTrigger.CatchUp, (await LastRunAsync())!.Trigger);
        _clock.Advance(TimeSpan.FromMinutes(1));
        Assert.Null(await TickAsync());
    }

    [Fact]
    public async Task A_late_start_is_not_caught_up_when_the_last_good_backup_is_recent()
    {
        // A good backup by hand at 12:00, then the server is off over 03:00 Colombo time and back at 23:00 UTC.
        Assert.Equal(System.Net.HttpStatusCode.Accepted, (await _admin.PostAsync("/api/v1/admin/backup/run")).StatusCode);
        await LastRunAsync();
        _clock.Now = new DateTimeOffset(2026, 12, 3, 23, 0, 0, TimeSpan.Zero);

        Assert.Null(await TickAsync());
    }

    [Fact]
    public async Task Retention_keeps_seven_daily_four_weekly_and_twelve_monthly_and_touches_nothing_else()
    {
        File.WriteAllText(Path.Combine(_share.Path, "holiday-photos.zip"), "not ours");
        File.WriteAllText(Path.Combine(_share.Path, "maple-backup-abcdef-20200101-030000Z.tar"), "another instance");
        _clock.Now = new DateTimeOffset(2026, 12, 3, 21, 30, 0, TimeSpan.Zero);
        for (var day = 0; day < 75; day++)
        {
            Assert.Equal(BackupTrigger.Scheduled, await TickAsync());
            Assert.Equal(BackupOutcome.Succeeded, (await LastRunAsync())!.Outcome);
            _clock.Advance(TimeSpan.FromDays(1));
        }

        var archives = Directory.GetFiles(_share.Path, "maple-backup-*.tar").Select(Path.GetFileName).ToList();
        var ours = archives.Where(n => !n!.Contains("abcdef", StringComparison.Ordinal)).ToList();
        // 75 days from 4 Dec 2026 to 16 Feb 2027 (Colombo dates): 7 daily + 3 older weeks + Jan and Dec month ends.
        Assert.InRange(ours.Count, 10, 13);
        Assert.Equal(ours.Count, Directory.GetFiles(_share.Path, "maple-backup-*.tar.sha256").Length);
        Assert.True(File.Exists(Path.Combine(_share.Path, "holiday-photos.zip")));
        Assert.Contains("maple-backup-abcdef-20200101-030000Z.tar", archives);

        // 75 days on, the browser session has expired: read the state on the server.
        await using var scope = _app.Services.CreateAsyncScope();
        var status = await scope.ServiceProvider.GetRequiredService<BackupService>().GetStatusAsync(null, Ct);
        Assert.Equal(ours.Count, status.Copies);
        Assert.Equal("Daily", status.Runs[0].Keep);
        Assert.Null(status.Runs[^1].Keep); // the oldest of the 30 runs listed is gone from the share
        var audit = await scope.ServiceProvider.GetRequiredService<AuditLog>().ListAsync(AuditFilter.Admin, null, 100, Ct);
        Assert.Contains(audit.Items, e => e.Event == AuditEvent.BackupPruned && e.Detail.StartsWith("Deleted 1 old backup(s)", StringComparison.Ordinal));
    }

    [Fact]
    public async Task An_account_that_cannot_delete_keeps_old_copies_with_a_warning_and_nothing_is_pruned_after_a_failure()
    {
        _targets.CannotDelete = true;
        _clock.Now = new DateTimeOffset(2026, 12, 3, 21, 30, 0, TimeSpan.Zero);
        BackupRun? run = null;
        for (var day = 0; day < 12; day++)
        {
            await TickAsync();
            run = await LastRunAsync();
            _clock.Advance(TimeSpan.FromDays(1));
        }

        // Twelve days would prune some copies; the account may not delete, so all stay and the run still succeeds.
        Assert.Equal(BackupOutcome.Succeeded, run!.Outcome);
        Assert.Equal(BackupRunner.CannotDeleteWarning, run.Warning);
        var before = Directory.GetFiles(_share.Path).Length;
        Assert.Equal(24, before);

        _targets.CannotDelete = false;
        _targets.Failure = new BackupTargetException(BackupError.NotConnected, FolderBackupTarget.MissingMessage(_share.Path));
        await TickAsync();
        Assert.Equal(BackupOutcome.Failed, (await LastRunAsync())!.Outcome);
        Assert.Equal(before, Directory.GetFiles(_share.Path).Length); // nothing pruned after a failure
    }

    [Fact]
    public async Task Archives_deleted_by_something_else_are_reported()
    {
        _clock.Now = new DateTimeOffset(2026, 12, 3, 21, 30, 0, TimeSpan.Zero);
        await TickAsync();
        var first = (await LastRunAsync())!.Name!;
        File.Delete(Path.Combine(_share.Path, first));

        _clock.Advance(TimeSpan.FromDays(1));
        await TickAsync();
        var run = await LastRunAsync();

        Assert.Contains("no longer in the backup folder", run!.Warning, StringComparison.Ordinal);
        var audit = await _admin.GetJsonAsync<AuditPageResponse>("/api/v1/admin/audit?filter=Admin");
        Assert.Contains(audit!.Items, e => e.Event == AuditEvent.BackupPruned && e.Detail.Contains(first, StringComparison.Ordinal)
            && e.Detail.Contains("Something else deleted them", StringComparison.Ordinal));
        Assert.Equal(1, (await _admin.GetJsonAsync<BackupStatusResponse>("/api/v1/admin/backup"))!.Copies);
    }

    [Fact]
    public async Task Administrators_get_one_push_after_two_failures_at_most_daily_and_one_when_it_recovers()
    {
        using var phone = new FakeDevice();
        using var laptop = new FakeDevice();
        using var membersPhone = new FakeDevice();
        (await _admin.PostJsonAsync("/api/v1/account/push-subscriptions", phone.Subscription("https://fcm.googleapis.com/fcm/send/p1", "Phone"))).EnsureSuccessStatusCode();
        (await _admin.PostJsonAsync("/api/v1/account/push-subscriptions", laptop.Subscription())).EnsureSuccessStatusCode();
        (await _member.PostJsonAsync("/api/v1/account/push-subscriptions", membersPhone.Subscription("https://updates.push.services.mozilla.com/wpush/v2/m"))).EnsureSuccessStatusCode();
        _targets.Failure = new BackupTargetException(BackupError.NotConnected, FolderBackupTarget.MissingMessage(_share.Path));

        _clock.Now = new DateTimeOffset(2026, 12, 3, 21, 30, 0, TimeSpan.Zero);
        await TickAsync();
        await LastRunAsync();
        Assert.Empty(_pushService.Received); // one failure is not an alert yet
        Assert.Null((await _admin.GetJsonAsync<AuthStatusResponse>("/api/v1/auth/status"))!.BackupProblem);

        _clock.Advance(TimeSpan.FromDays(1));
        await TickAsync();
        await LastRunAsync();

        Assert.Equal(2, _pushService.Received.Count); // both of the administrator's devices, not the member's
        var message = phone.Decrypt(_pushService.Received.Single(r => r.Url.Host == "fcm.googleapis.com").Body);
        Assert.Equal("Backup failed", message.GetProperty("title").GetString());
        Assert.Equal(FolderBackupTarget.MissingMessage(_share.Path) + " There is no good copy yet.", message.GetProperty("body").GetString());
        Assert.Equal(BackupAlerts.PushTag, message.GetProperty("tag").GetString());
        var problem = (await _admin.GetJsonAsync<AuthStatusResponse>("/api/v1/auth/status"))!.BackupProblem!;
        Assert.Equal((2, BackupError.NotConnected), (problem.ConsecutiveFailures, problem.Error));
        Assert.Null((await _member.GetJsonAsync<AuthStatusResponse>("/api/v1/auth/status"))!.BackupProblem);

        _clock.Advance(TimeSpan.FromHours(3));
        await TickAsync();
        Assert.Equal(2, _pushService.Received.Count); // not again the same day

        _clock.Advance(TimeSpan.FromHours(21));
        await TickAsync(); // the third nightly run fails too: a day has passed, so one more push
        await LastRunAsync();
        Assert.Equal(4, _pushService.Received.Count);

        _targets.Failure = null;
        Assert.Equal(System.Net.HttpStatusCode.Accepted, (await _admin.PostAsync("/api/v1/admin/backup/run")).StatusCode);
        await LastRunAsync();
        Assert.Equal(6, _pushService.Received.Count);
        var recovered = _pushService.Received.TakeLast(2).Single(r => r.Url.Host == "fcm.googleapis.com");
        Assert.Equal("Backups are working again", phone.Decrypt(recovered.Body).GetProperty("title").GetString());
        Assert.Null((await _admin.GetJsonAsync<AuthStatusResponse>("/api/v1/auth/status"))!.BackupProblem);

        _clock.Advance(TimeSpan.FromMinutes(1));
        await TickAsync();
        Assert.Equal(6, _pushService.Received.Count); // recovered once
    }

    private async Task<BackupTrigger?> TickAsync()
    {
        await using var scope = _app.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<BackupScheduler>().TickAsync(Ct);
    }

    private Task<BackupRun?> LastRunAsync() => _app.Services.GetRequiredService<BackupLauncher>().LastRun;
}

/// <summary>The schedule's time maths across time zones and daylight saving.</summary>
public sealed class BackupScheduleTests
{
    private static readonly TimeZoneInfo NewYork = TimeZoneInfo.FindSystemTimeZoneById("America/New_York");
    private static readonly TimeZoneInfo Colombo = TimeZoneInfo.FindSystemTimeZoneById("Asia/Colombo");

    [Theory]
    [InlineData("03:00", "2026-12-03T12:00:00Z", "2026-12-03T21:30:00Z")] // 03:00 Colombo = 21:30 UTC the day before
    [InlineData("03:00", "2026-12-03T21:30:00Z", "2026-12-04T21:30:00Z")] // strictly after
    [InlineData("00:15", "2026-12-31T18:00:00Z", "2026-12-31T18:45:00Z")]
    public void Next_in_colombo(string time, string after, string expected) =>
        Assert.Equal(DateTime.Parse(expected).ToUniversalTime(), BackupSchedule.Next(time, Colombo, DateTime.Parse(after).ToUniversalTime()));

    [Fact]
    public void A_start_in_the_skipped_spring_forward_hour_runs_an_hour_later_and_a_repeated_one_runs_once()
    {
        // 8 March 2026: 02:00 EST jumps to 03:00 EDT; 02:30 does not exist and becomes 03:30 EDT (07:30 UTC).
        Assert.Equal(new DateTime(2026, 3, 8, 7, 30, 0, DateTimeKind.Utc),
            BackupSchedule.Next("02:30", NewYork, new DateTime(2026, 3, 8, 0, 0, 0, DateTimeKind.Utc)));
        // 1 November 2026: 01:30 happens twice; the first (EDT, 05:30 UTC) is used, and the next run is a day later.
        var first = BackupSchedule.Next("01:30", NewYork, new DateTime(2026, 11, 1, 0, 0, 0, DateTimeKind.Utc));
        Assert.Equal(new DateTime(2026, 11, 1, 5, 30, 0, DateTimeKind.Utc), first);
        Assert.Equal(new DateTime(2026, 11, 2, 6, 30, 0, DateTimeKind.Utc), BackupSchedule.Next("01:30", NewYork, first));
        // 03:00 keeps its local time across the change: 08:00 UTC before, 07:00 UTC after.
        Assert.Equal(new DateTime(2026, 3, 7, 8, 0, 0, DateTimeKind.Utc), BackupSchedule.Previous("03:00", NewYork, new DateTime(2026, 3, 7, 12, 0, 0, DateTimeKind.Utc)));
        Assert.Equal(new DateTime(2026, 3, 8, 7, 0, 0, DateTimeKind.Utc), BackupSchedule.Previous("03:00", NewYork, new DateTime(2026, 3, 8, 12, 0, 0, DateTimeKind.Utc)));
    }

    [Fact]
    public void Previous_is_the_latest_start_at_or_before_now()
    {
        var at = new DateTime(2026, 12, 3, 21, 30, 0, DateTimeKind.Utc);
        Assert.Equal(at, BackupSchedule.Previous("03:00", Colombo, at));
        Assert.Equal(at.AddDays(-1), BackupSchedule.Previous("03:00", Colombo, at.AddSeconds(-1)));
    }
}
