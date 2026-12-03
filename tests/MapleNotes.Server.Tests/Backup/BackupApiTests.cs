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

/// <summary>The administrators' backup API, with the SMB share replaced by a folder.</summary>
public sealed class BackupApiTests : IAsyncLifetime
{
    private const string Password = "correct-horse-battery";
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

    private static BackupSettingsRequest Request(
        string address = @"\\192.168.1.20\backups", string? password = Password, string username = "maple-backup", string folder = "maple-notes") =>
        new(address, folder, username, password, "", "03:00", "Asia/Colombo");

    [Fact]
    public async Task Only_administrators_reach_it_and_nothing_is_set_up_at_first()
    {
        Assert.Equal(HttpStatusCode.Forbidden, (await _member.GetAsync("/api/v1/admin/backup")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await _member.PutJsonAsync("/api/v1/admin/backup", Request())).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await _member.PostAsync("/api/v1/admin/backup/run")).StatusCode);

        var status = await StatusAsync();
        Assert.Null(status.Settings);
        Assert.Null(status.NextRunAtUtc);
        Assert.Empty(status.Runs);
        Assert.Equal((7, 4, 12), (status.KeepDaily, status.KeepWeekly, status.KeepMonthly));
        Assert.Equal(HttpStatusCode.Conflict, (await _admin.PostAsync("/api/v1/admin/backup/run")).StatusCode);
    }

    [Fact]
    public async Task Saving_and_testing_need_a_fresh_confirmation()
    {
        _clock.Advance(PastWindow);

        foreach (var response in new[]
        {
            await _admin.PutJsonAsync("/api/v1/admin/backup", Request()),
            await _admin.PostJsonAsync("/api/v1/admin/backup/test", Request()),
            await _admin.DeleteAsync("/api/v1/admin/backup"),
        })
        {
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            Assert.Contains(RecentConfirmation.RequiredCode, await response.Content.ReadAsStringAsync(Ct), StringComparison.Ordinal);
        }
    }

    [Fact]
    public async Task The_password_is_sealed_never_returned_and_only_kept_for_the_same_server_share_and_user()
    {
        var saved = await SaveAsync(Request());
        Assert.True(saved.HasPassword);
        Assert.Equal((@"\\192.168.1.20\backups", "maple-notes", @"\\192.168.1.20\backups\maple-notes"), (saved.Address, saved.Folder, saved.Location));

        var json = await (await _admin.GetAsync("/api/v1/admin/backup")).Content.ReadAsStringAsync(Ct);
        Assert.DoesNotContain(Password, json, StringComparison.Ordinal);
        Assert.Contains("\"hasPassword\":true", json, StringComparison.Ordinal);
        Assert.Empty(await DatabaseScanner.ScanAsync(_app, Password));

        // Same server, share and user: the password may stay; another folder or time is fine.
        var moved = await SaveAsync(Request(password: null, folder: "nightly") with { TimeOfDay = "04:30" });
        Assert.True(moved.HasPassword);
        Assert.Equal("04:30", moved.TimeOfDay);

        // Another server, share or user: the password must be typed again, so it can't be pointed elsewhere.
        foreach (var changed in new[] { Request(address: @"\\192.168.1.99\backups", password: null), Request(address: @"\\192.168.1.20\other", password: null), Request(username: "someone", password: null) })
        {
            var refused = await _admin.PutJsonAsync("/api/v1/admin/backup", changed);
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
            Assert.Contains("Type the password again", await refused.Content.ReadAsStringAsync(Ct), StringComparison.Ordinal);
        }

        // Test connection uses the saved password only for the saved server.
        var test = await _admin.PostJsonAsync("/api/v1/admin/backup/test", Request(address: @"\\192.168.1.99\backups", password: null));
        Assert.Equal(HttpStatusCode.BadRequest, test.StatusCode);
        Assert.Equal(0, _targets.Opened.Count(o => o.Connection.Host == "192.168.1.99"));

        await RunAndWaitAsync();
        Assert.Equal(Password, _targets.Opened.Last().Password);
    }

    [Fact]
    public async Task Invalid_settings_are_refused_with_the_field_named()
    {
        await ExpectInvalidAsync(Request(address: @"\\nas"), "address");
        await ExpectInvalidAsync(Request() with { TimeOfDay = "25:00" }, "timeOfDay");
        await ExpectInvalidAsync(Request() with { TimeZone = "Mars/Olympus" }, "timeZone");
        await ExpectInvalidAsync(Request(username: " "), "username");
        await ExpectInvalidAsync(Request(password: null), "password"); // nothing saved yet
        await ExpectInvalidAsync(Request(password: "line\nbreak"), "password");
    }

    [Fact]
    public async Task Test_connection_writes_and_removes_a_test_file_and_says_what_failed()
    {
        var ok = await TestAsync(Request());
        Assert.True(ok.Ok);
        Assert.Equal("SMB 3.1.1 · signed", ok.Protection);
        Assert.Null(ok.Warning);
        Assert.Empty(Directory.GetFiles(_share.Path));

        _targets.Failure = new BackupTargetException(BackupError.LoginFailed, "The server refused the username or password.");
        var failed = await TestAsync(Request());
        Assert.Equal((false, BackupError.LoginFailed), (failed.Ok, failed.Error));

        _targets.Failure = null;
        _targets.CannotDelete = true;
        var noDelete = await TestAsync(Request());
        Assert.True(noDelete.Ok);
        Assert.Contains("can't delete files", noDelete.Warning, StringComparison.Ordinal);

        var audit = await _admin.GetJsonAsync<AuditPageResponse>("/api/v1/admin/audit?filter=Admin");
        Assert.Equal(3, audit!.Items.Count(e => e.Event == AuditEvent.BackupSettingsChanged && e.Detail.StartsWith("Tested the backup connection", StringComparison.Ordinal)));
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
        Assert.Equal(1, status.Copies);
        Assert.True(status.CopiesBytes > 0);
        Assert.Null(status.Problem);
        Assert.Null(status.Running);
        // 03:00 in Colombo is 21:30 UTC; it is 12:00 UTC now.
        Assert.Equal(new DateTime(2026, 12, 3, 21, 30, 0, DateTimeKind.Utc), status.NextRunAtUtc);
        Assert.True(File.Exists(Path.Combine(_share.Path, run.Name!)));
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
        Assert.Equal(HttpStatusCode.Conflict, (await _admin.PostAsync("/api/v1/admin/backup/stop")).StatusCode);
    }

    [Fact]
    public async Task Failures_are_audited_and_two_in_a_row_are_a_problem()
    {
        await SaveAsync(Request());
        _targets.Failure = new BackupTargetException(BackupError.Unreachable, "Couldn't reach 192.168.1.20 on port 445 within 5 seconds.");

        await RunAndWaitAsync();
        Assert.Null((await StatusAsync()).Problem);
        await RunAndWaitAsync();
        var problem = (await StatusAsync()).Problem!;

        Assert.Equal((2, BackupError.Unreachable, (DateTime?)null), (problem.ConsecutiveFailures, problem.Error, problem.LastSuccessAtUtc));
        var audit = await _admin.GetJsonAsync<AuditPageResponse>("/api/v1/admin/audit?filter=Admin");
        Assert.Equal(2, audit!.Items.Count(e => e.Event == AuditEvent.BackupFailed && e.Detail.Contains("port 445", StringComparison.Ordinal)));
        Assert.Contains(audit.Items, e => e.Event == AuditEvent.BackupSettingsChanged && e.Detail.StartsWith("Backup set up:", StringComparison.Ordinal));
        Assert.Contains(audit.Items, e => e.Detail.StartsWith("Started a backup to", StringComparison.Ordinal));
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
    public async Task Turning_it_off_forgets_the_password_and_keeps_the_files()
    {
        await SaveAsync(Request());
        var run = await RunAndWaitAsync();

        Assert.Equal(HttpStatusCode.NoContent, (await _admin.DeleteAsync("/api/v1/admin/backup")).StatusCode);

        var status = await StatusAsync();
        Assert.Null(status.Settings);
        Assert.Single(status.Runs); // history stays
        Assert.True(File.Exists(Path.Combine(_share.Path, run!.Name!)));
        Assert.Equal(HttpStatusCode.NotFound, (await _admin.DeleteAsync("/api/v1/admin/backup")).StatusCode);
        await ExpectInvalidAsync(Request(password: null), "password");
    }

    [Fact]
    public async Task Test_connection_is_rate_limited()
    {
        var statuses = new List<HttpStatusCode>();
        for (var i = 0; i < 11; i++)
        {
            statuses.Add((await _admin.PostJsonAsync("/api/v1/admin/backup/test", Request())).StatusCode);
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

    private async Task<BackupTestResponse> TestAsync(BackupSettingsRequest request)
    {
        var response = await _admin.PostJsonAsync("/api/v1/admin/backup/test", request);
        Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync(Ct));
        return (await response.Content.ReadFromJsonAsync<BackupTestResponse>(ApiClient.Json, Ct))!;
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

/// <summary>Stands in for the SMB share: a folder, with switches for failures.</summary>
/// <param name="folder">The folder.</param>
internal sealed class FakeTargets(string folder) : IBackupTargetFactory
{
    public List<(BackupConnection Connection, string Password)> Opened { get; } = [];

    public BackupTargetException? Failure { get; set; }

    public bool CannotDelete { get; set; }

    public Action? BeforeCreate { get; set; }

    public IBackupTarget Open(BackupConnection settings, string password)
    {
        lock (Opened)
        {
            Opened.Add((settings, password));
        }

        return new Target(this, folder);
    }

    public string? Describe(IBackupTarget target) => "SMB 3.1.1 · signed";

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
            if (owner.CannotDelete)
            {
                throw new BackupTargetException(BackupError.AccessDenied, $"Signed in, but this account isn't allowed to delete {name}.");
            }

            base.Delete(name);
        }
    }
}
