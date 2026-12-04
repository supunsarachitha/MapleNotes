using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using MapleNotes.Server.Domain;
using MapleNotes.Server.Features.Audit;
using MapleNotes.Server.Features.Auth;
using MapleNotes.Server.Features.Backup;
using MapleNotes.Server.Infrastructure.Configuration;
using MapleNotes.Server.Tests.TestSupport;
using Microsoft.Extensions.DependencyInjection;

namespace MapleNotes.Server.Tests.Backup;

/// <summary>The administrators' backup API, writing to a temporary folder that stands in for the mounted share.</summary>
public sealed class BackupApiTests : IAsyncLifetime
{
    private static readonly TimeSpan PastWindow = RecentConfirmation.Window + TimeSpan.FromMinutes(1);

    private readonly ManualTimeProvider _clock = new(new DateTimeOffset(2026, 12, 3, 12, 0, 0, TimeSpan.Zero));
    private readonly MapleAppFactory _app = new() { Settings = { [MapleOptions.AllowRegistrationKey] = "true" } };
    private readonly TempDirectory _share = new();
    private readonly FakeTargets _targets;
    private ApiClient _admin = null!;
    private ApiClient _member = null!;

    public BackupApiTests()
    {
        _targets = new FakeTargets(_share.Path);
        _app.ConfigureTestServices = services =>
        {
            services.AddSingleton<TimeProvider>(_clock);
            services.AddSingleton<IBackupTargetFactory>(_targets);
        };
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync()
    {
        _admin = new ApiClient(_app);
        _member = new ApiClient(_app);
        await _admin.SignUpAsync("admin");
        await _member.SignUpAsync("member");
    }

    public async ValueTask DisposeAsync()
    {
        _admin.Dispose();
        _member.Dispose();
        await _app.DisposeAsync();
        _share.Dispose();
    }

    private static BackupSettingsRequest Request(string time = "03:00", bool? verify = null) => new(time, "Asia/Colombo", verify);

    [Fact]
    public async Task Only_administrators_reach_it_and_daily_backups_start_off()
    {
        Assert.Equal(HttpStatusCode.Forbidden, (await _member.GetAsync("/api/v1/admin/backup")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await _member.PutJsonAsync("/api/v1/admin/backup", Request())).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await _member.PostAsync("/api/v1/admin/backup/run")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await _member.PostAsync("/api/v1/admin/backup/check")).StatusCode);

        var status = await StatusAsync();
        Assert.Equal((_share.Path, true, (BackupError?)null), (status.Folder!.Path, status.Folder.Connected, status.Folder.Error));
        Assert.NotNull(status.Folder.FreeBytes);
        Assert.Null(status.Settings);
        Assert.Null(status.NextRunAtUtc);
        Assert.Empty(status.Runs);
        Assert.Equal((7, 4, 12), (status.KeepDaily, status.KeepWeekly, status.KeepMonthly));
        Assert.Equal(HttpStatusCode.Conflict, (await _admin.PostAsync("/api/v1/admin/backup/run")).StatusCode);
    }

    [Fact]
    public async Task Turning_on_and_off_need_a_fresh_confirmation_but_checking_does_not()
    {
        _clock.Advance(PastWindow);

        foreach (var response in new[] { await _admin.PutJsonAsync("/api/v1/admin/backup", Request()), await _admin.DeleteAsync("/api/v1/admin/backup") })
        {
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            Assert.Contains(RecentConfirmation.RequiredCode, await response.Content.ReadAsStringAsync(Ct), StringComparison.Ordinal);
        }

        Assert.True((await CheckAsync()).Ok);
    }

    [Fact]
    public async Task Settings_are_saved_with_the_time_zone_and_the_read_back_check_on_by_default()
    {
        var saved = await SaveAsync(Request());
        Assert.Equal(("03:00", "Asia/Colombo", true), (saved.TimeOfDay, saved.TimeZone, saved.VerifyAfterUpload));

        var changed = await SaveAsync(Request("04:30", verify: false));
        Assert.Equal(("04:30", false), (changed.TimeOfDay, changed.VerifyAfterUpload));
        Assert.False((await SaveAsync(Request("04:30"))).VerifyAfterUpload); // left out = unchanged

        var audit = await _admin.GetJsonAsync<AuditPageResponse>("/api/v1/admin/audit?filter=Admin");
        Assert.Contains(audit!.Items, e => e.Event == AuditEvent.BackupSettingsChanged
            && e.Detail == $"Daily backup to {_share.Path} turned on: daily at 03:00 Asia/Colombo, read-back check on.");
        Assert.Contains(audit.Items, e => e.Detail ==
            "Backup time: daily at 03:00 Asia/Colombo → daily at 04:30 Asia/Colombo. Backup read-back check: on → off.");
    }

    [Fact]
    public async Task Invalid_settings_are_refused_with_the_field_named()
    {
        await ExpectInvalidAsync(Request("25:00"), "timeOfDay");
        await ExpectInvalidAsync(Request() with { TimeZone = "Mars/Olympus" }, "timeZone");
        await ExpectInvalidAsync(Request() with { TimeOfDay = null }, "timeOfDay");
    }

    [Fact]
    public async Task Check_folder_writes_reads_back_and_removes_a_test_file()
    {
        var ok = await CheckAsync();
        Assert.True(ok.Ok);
        Assert.Equal(_share.Path, ok.Location);
        Assert.NotNull(ok.FreeBytes);
        Assert.Null(ok.Warning);
        Assert.Empty(Directory.GetFiles(_share.Path));

        _targets.CannotDelete = true;
        var noDelete = await CheckAsync();
        Assert.True(noDelete.Ok);
        Assert.Contains("isn't allowed to delete", noDelete.Warning, StringComparison.Ordinal);

        var audit = await _admin.GetJsonAsync<AuditPageResponse>("/api/v1/admin/audit?filter=Admin");
        Assert.Equal(2, audit!.Items.Count(e => e.Event == AuditEvent.BackupSettingsChanged
            && e.Detail == $"Checked the backup folder {_share.Path}: it worked."));
    }

    [Fact]
    public async Task Back_up_now_runs_in_the_background_and_the_status_shows_it()
    {
        await SaveAsync(Request());

        var run = await RunAndWaitAsync();

        Assert.Equal(BackupOutcome.Succeeded, run!.Outcome);
        var status = await StatusAsync();
        Assert.Equal(run.Id, status.LastSuccess!.Id);
        Assert.Equal("Daily", status.Runs[0].Keep);
        Assert.True(status.Runs[0].Verified);
        Assert.Equal(1, status.Copies);
        Assert.True(status.CopiesBytes > 0);
        Assert.Null(status.Problem);
        Assert.Null(status.Running);
        // 03:00 in Colombo is 21:30 UTC; it is 12:00 UTC now.
        Assert.Equal(new DateTime(2026, 12, 3, 21, 30, 0, DateTimeKind.Utc), status.NextRunAtUtc);
        Assert.True(File.Exists(Path.Combine(_share.Path, run.Name!)));
        // The nightly copy goes to the folder only: the data volume's pre-upgrade copies are untouched.
        Assert.DoesNotContain(Directory.GetFiles(_share.Path), f => Path.GetFileName(f).StartsWith("maple-", StringComparison.Ordinal)
            && !Path.GetFileName(f).StartsWith("maple-backup-", StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_second_start_while_one_runs_is_refused_and_stop_ends_it()
    {
        await SaveAsync(Request());
        using var hold = new SemaphoreSlim(0);
        _targets.BeforeCreate = () => hold.Wait(TimeSpan.FromSeconds(20));

        Assert.Equal(HttpStatusCode.Accepted, (await _admin.PostAsync("/api/v1/admin/backup/run")).StatusCode);
        await WaitUntilAsync(async () => (await StatusAsync()).Running is not null);
        Assert.Equal(HttpStatusCode.Conflict, (await _admin.PostAsync("/api/v1/admin/backup/run")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await _admin.PostAsync("/api/v1/admin/backup/stop")).StatusCode);
        hold.Release();

        var run = await _app.Services.GetRequiredService<BackupLauncher>().LastRun;
        Assert.Equal(BackupOutcome.Stopped, run!.Outcome);
        Assert.Empty(Directory.GetFiles(_share.Path));
        Assert.Equal(HttpStatusCode.Conflict, (await _admin.PostAsync("/api/v1/admin/backup/stop")).StatusCode);
    }

    [Fact]
    public async Task Failures_are_audited_and_two_in_a_row_are_a_problem()
    {
        await SaveAsync(Request());
        _targets.Failure = new BackupTargetException(BackupError.NotConnected, FolderBackupTarget.MissingMessage(_share.Path));

        await RunAndWaitAsync();
        Assert.Null((await StatusAsync()).Problem);
        await RunAndWaitAsync();
        var problem = (await StatusAsync()).Problem!;

        Assert.Equal((2, BackupError.NotConnected, (DateTime?)null), (problem.ConsecutiveFailures, problem.Error, problem.LastSuccessAtUtc));
        var audit = await _admin.GetJsonAsync<AuditPageResponse>("/api/v1/admin/audit?filter=Admin");
        Assert.Equal(2, audit!.Items.Count(e => e.Event == AuditEvent.BackupFailed && e.Detail.Contains("Backup folder not connected", StringComparison.Ordinal)));
        Assert.Contains(audit.Items, e => e.Detail == $"Started a backup to {_share.Path} by hand.");
        Assert.True((await _admin.GetJsonAsync<AuditVerifyResponse>("/api/v1/admin/audit/verify"))!.Intact);
    }

    [Fact]
    public async Task No_good_backup_for_36_hours_is_a_problem_even_without_two_failures()
    {
        await SaveAsync(Request());
        Assert.Null((await StatusAsync()).Problem);

        _clock.Advance(TimeSpan.FromHours(37));

        Assert.Equal(0, (await StatusAsync()).Problem!.ConsecutiveFailures);
    }

    [Fact]
    public async Task Turning_it_off_keeps_the_files_and_the_history()
    {
        await SaveAsync(Request());
        var run = await RunAndWaitAsync();

        Assert.Equal(HttpStatusCode.NoContent, (await _admin.DeleteAsync("/api/v1/admin/backup")).StatusCode);

        var status = await StatusAsync();
        Assert.Null(status.Settings);
        Assert.Null(status.Problem);
        Assert.Single(status.Runs);
        Assert.True(File.Exists(Path.Combine(_share.Path, run!.Name!)));
        Assert.Equal(HttpStatusCode.NotFound, (await _admin.DeleteAsync("/api/v1/admin/backup")).StatusCode);
    }

    [Fact]
    public async Task Check_folder_is_rate_limited()
    {
        var statuses = new List<HttpStatusCode>();
        for (var i = 0; i < 11; i++)
        {
            statuses.Add((await _admin.PostAsync("/api/v1/admin/backup/check")).StatusCode);
        }

        Assert.Equal(10, statuses.Count(s => s == HttpStatusCode.OK));
        Assert.Equal(HttpStatusCode.TooManyRequests, statuses[^1]);
    }

    private async Task<BackupStatusResponse> StatusAsync() => (await _admin.GetJsonAsync<BackupStatusResponse>("/api/v1/admin/backup"))!;

    private async Task<BackupSettingsView> SaveAsync(BackupSettingsRequest request)
    {
        var response = await _admin.PutJsonAsync("/api/v1/admin/backup", request);
        Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync(Ct));
        return (await response.Content.ReadFromJsonAsync<BackupSettingsView>(ApiClient.Json, Ct))!;
    }

    private async Task<BackupCheckResponse> CheckAsync()
    {
        var response = await _admin.PostAsync("/api/v1/admin/backup/check");
        Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync(Ct));
        return (await response.Content.ReadFromJsonAsync<BackupCheckResponse>(ApiClient.Json, Ct))!;
    }

    private async Task<BackupRun?> RunAndWaitAsync()
    {
        Assert.Equal(HttpStatusCode.Accepted, (await _admin.PostAsync("/api/v1/admin/backup/run")).StatusCode);
        return await _app.Services.GetRequiredService<BackupLauncher>().LastRun;
    }

    private async Task ExpectInvalidAsync(BackupSettingsRequest request, string field)
    {
        var response = await _admin.PutJsonAsync("/api/v1/admin/backup", request);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync(Ct));
        Assert.True(body.RootElement.GetProperty("errors").TryGetProperty(field, out _), body.RootElement.ToString());
    }

    private static async Task WaitUntilAsync(Func<Task<bool>> condition)
    {
        for (var i = 0; i < 200 && !await condition(); i++)
        {
            await Task.Delay(50, Ct);
        }
    }
}

/// <summary>The real folder target behind <c>MAPLE_BACKUP_DIR</c>: not set, missing, read-only for the server.</summary>
public sealed class BackupFolderTests : IDisposable
{
    private readonly TempDirectory _root = new();

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public void Dispose() => _root.Dispose();

    private static void Chmod(string path, UnixFileMode mode)
    {
        if (!OperatingSystem.IsWindows())
        {
            File.SetUnixFileMode(path, mode);
        }
    }

    [Fact]
    public async Task Without_MAPLE_BACKUP_DIR_the_feature_is_not_set_up()
    {
        await using var app = new MapleAppFactory();
        using var admin = new ApiClient(app);
        await admin.SignUpAsync("admin");

        var status = (await admin.GetJsonAsync<BackupStatusResponse>("/api/v1/admin/backup"))!;
        Assert.Null(status.Folder);
        Assert.Null(status.Settings);

        var refused = await admin.PutJsonAsync("/api/v1/admin/backup", new BackupSettingsRequest("03:00", "UTC"));
        Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
        Assert.Contains(MapleOptions.BackupDirectoryKey, await refused.Content.ReadAsStringAsync(Ct), StringComparison.Ordinal);

        var check = (await (await admin.PostAsync("/api/v1/admin/backup/check")).Content.ReadFromJsonAsync<BackupCheckResponse>(ApiClient.Json, Ct))!;
        Assert.Equal((false, BackupError.NotConfigured), (check.Ok, check.Error));
    }

    [Fact]
    public async Task A_missing_folder_is_not_connected_and_is_never_created()
    {
        var folder = Path.Combine(_root.Path, "backup-target");
        await using var app = new MapleAppFactory { Settings = { [MapleOptions.BackupDirectoryKey] = folder } };
        using var admin = new ApiClient(app);
        await admin.SignUpAsync("admin");

        var status = (await admin.GetJsonAsync<BackupStatusResponse>("/api/v1/admin/backup"))!;
        Assert.Equal((folder, false, BackupError.NotConnected), (status.Folder!.Path, status.Folder.Connected, status.Folder.Error));
        Assert.StartsWith("Backup folder not connected", status.Folder.Message, StringComparison.Ordinal);

        var check = (await (await admin.PostAsync("/api/v1/admin/backup/check")).Content.ReadFromJsonAsync<BackupCheckResponse>(ApiClient.Json, Ct))!;
        Assert.Equal((false, BackupError.NotConnected), (check.Ok, check.Error));

        (await admin.PutJsonAsync("/api/v1/admin/backup", new BackupSettingsRequest("03:00", "UTC"))).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Accepted, (await admin.PostAsync("/api/v1/admin/backup/run")).StatusCode);
        var run = await app.Services.GetRequiredService<BackupLauncher>().LastRun;
        Assert.Equal((BackupOutcome.Failed, BackupError.NotConnected), (run!.Outcome, run.Error));
        Assert.False(Directory.Exists(folder));
    }

    [Fact]
    public async Task A_folder_the_server_cannot_write_to_says_so_in_plain_words()
    {
        Assert.SkipWhen(OperatingSystem.IsWindows() || Environment.UserName == "root", "needs Unix permissions and a user other than root");
        var folder = Path.Combine(_root.Path, "locked");
        Directory.CreateDirectory(folder);
        Chmod(folder, UnixFileMode.UserRead | UnixFileMode.UserExecute);
        try
        {
            await using var app = new MapleAppFactory { Settings = { [MapleOptions.BackupDirectoryKey] = folder } };
            using var admin = new ApiClient(app);
            await admin.SignUpAsync("admin");

            var check = (await (await admin.PostAsync("/api/v1/admin/backup/check")).Content.ReadFromJsonAsync<BackupCheckResponse>(ApiClient.Json, Ct))!;

            Assert.Equal((false, BackupError.AccessDenied), (check.Ok, check.Error));
            Assert.Equal($"Maple Notes isn't allowed to write in {folder}. Give the container's user (1654) write access, e.g. uid=1654,gid=1654 " +
                "in the mount options.", check.Message);
        }
        finally
        {
            Chmod(folder, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        }
    }

    [Fact]
    public void Deleting_in_a_folder_that_does_not_allow_it_is_access_denied()
    {
        Assert.SkipWhen(OperatingSystem.IsWindows() || Environment.UserName == "root", "needs Unix permissions and a user other than root");
        var folder = Path.Combine(_root.Path, "no-delete");
        Directory.CreateDirectory(folder);
        File.WriteAllText(Path.Combine(folder, "old.tar"), "x");
        Chmod(folder, UnixFileMode.UserRead | UnixFileMode.UserExecute);
        try
        {
            using var target = new FolderBackupTarget(folder);
            var ex = Assert.Throws<BackupTargetException>(() => target.Delete("old.tar"));
            Assert.Equal(BackupError.AccessDenied, ex.Code);
        }
        finally
        {
            Chmod(folder, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        }
    }
}

/// <summary>Stands in for the mounted folder: a temporary folder, with switches for failures.</summary>
/// <param name="folder">The folder.</param>
internal sealed class FakeTargets(string folder) : IBackupTargetFactory
{
    public BackupTargetException? Failure { get; set; }

    public bool CannotDelete { get; set; }

    public Action? BeforeCreate { get; set; }

    public string? Location => folder;

    public IBackupTarget Open() => new Target(this, folder);

    private sealed class Target(FakeTargets owner, string folder) : FolderBackupTarget(folder)
    {
        public override void EnsureFolder()
        {
            if (owner.Failure is { } failure)
            {
                throw new BackupTargetException(failure.Code, failure.Message);
            }

            base.EnsureFolder();
        }

        public override Stream Create(string name)
        {
            if (name.EndsWith(BackupArchiveName.PartialSuffix, StringComparison.Ordinal))
            {
                owner.BeforeCreate?.Invoke();
            }

            return base.Create(name);
        }

        public override void Delete(string name)
        {
            if (owner.CannotDelete && !name.EndsWith(BackupArchiveName.PartialSuffix, StringComparison.Ordinal))
            {
                throw new BackupTargetException(BackupError.AccessDenied, $"Maple Notes isn't allowed to delete files in {Location}.");
            }

            base.Delete(name);
        }
    }
}
