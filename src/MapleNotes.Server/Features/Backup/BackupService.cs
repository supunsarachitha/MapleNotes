using System.Globalization;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using MapleNotes.Server.Domain;
using MapleNotes.Server.Features.Audit;
using MapleNotes.Server.Infrastructure.Configuration;
using MapleNotes.Server.Infrastructure.Crypto;
using MapleNotes.Server.Infrastructure.Web;

namespace MapleNotes.Server.Features.Backup;

/// <summary>
/// The backup to an SMB share as administrators manage it: settings (with the write-only password), Test connection,
/// status and history, and runs of the configured target.
/// </summary>
/// <param name="state">Saved settings, history and archives.</param>
/// <param name="keys">Seals the password.</param>
/// <param name="targets">Opens the share.</param>
/// <param name="runner">Carries out a run.</param>
/// <param name="activity">The run going now.</param>
/// <param name="audit">Records settings changes, tests and failures.</param>
/// <param name="options">Where the data lives (for the size estimate).</param>
/// <param name="time">Clock.</param>
public sealed partial class BackupService(
    BackupStateStore state, KeyMaterial keys, IBackupTargetFactory targets, BackupRunner runner, BackupActivity activity, AuditLog audit,
    MapleOptions options, TimeProvider time)
{
    /// <summary>Failed runs in a row after which administrators are alerted.</summary>
    public const int AlertAfterFailures = 2;

    /// <summary>How long without a good backup before administrators are alerted.</summary>
    public static readonly TimeSpan AlertAfterNoSuccess = TimeSpan.FromHours(36);

    /// <summary>The longest username, domain or password accepted, in characters.</summary>
    public const int MaxFieldLength = 256;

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
        return new BackupStatusResponse(
            settings is null ? null : View(settings),
            activity.Current,
            settings is null ? null : nextRunAtUtc,
            views.FirstOrDefault(r => r.Outcome == BackupOutcome.Succeeded),
            views,
            archives.Count,
            archives.Sum(a => a.Bytes),
            runs.FirstOrDefault(r => r.FreeBytes is not null)?.FreeBytes,
            Problem(settings, runs, time.GetUtcNow().UtcDateTime),
            ServerBytes());
    }

    /// <summary>
    /// Whether backups are failing: <see cref="AlertAfterFailures"/> failed runs in a row, or no good backup for
    /// <see cref="AlertAfterNoSuccess"/> (counted from the setup until the first). Stopped runs count neither way.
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

    /// <summary>Saves the settings.</summary>
    /// <param name="request">What was typed.</param>
    /// <param name="admin">The administrator, for the audit log.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The saved settings.</returns>
    /// <exception cref="ApiValidationException">A value is invalid, or the password must be typed again.</exception>
    public async Task<BackupSettingsView> SaveAsync(BackupSettingsRequest request, string? admin, CancellationToken cancellationToken)
    {
        var connection = ParseConnection(request);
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
        var tag = await state.GetOrCreateTagAsync(cancellationToken);
        string? sealedPassword;
        var passwordReplaced = false;
        if (!string.IsNullOrEmpty(request.Password))
        {
            sealedPassword = BackupPasswordSealer.Seal(keys, tag, connection, CheckPassword(request.Password));
            passwordReplaced = true;
        }
        else if (before is { PasswordSealed: { } saved } && BackupPasswordSealer.SameCredentialTarget(before.Connection, connection))
        {
            // Re-sealed for the new address only when server, share and user are the same: the folder may change.
            var password = BackupPasswordSealer.Open(keys, tag, before.Connection, saved)
                ?? throw new ApiValidationException("password", "Type the password again.");
            sealedPassword = BackupPasswordSealer.Seal(keys, tag, connection, password);
        }
        else
        {
            throw new ApiValidationException("password", before is null
                ? "Type the password of the account on the server."
                : "Type the password again: the server, share or username changed.");
        }

        var after = new BackupSettings(connection, sealedPassword, timeOfDay, zoneId, true, before?.SetUpAtUtc ?? time.GetUtcNow().UtcDateTime);
        await state.SaveSettingsAsync(after, cancellationToken);
        if (Changes(before, after, passwordReplaced) is { Length: > 0 } changes)
        {
            await audit.RecordAsync(AuditEvent.BackupSettingsChanged, admin, changes, cancellationToken);
        }

        return View(after);
    }

    /// <summary>Turns the backup off and forgets the password. Files on the share are never touched.</summary>
    /// <param name="admin">The administrator, for the audit log.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>False when it was not set up.</returns>
    public async Task<bool> TurnOffAsync(string? admin, CancellationToken cancellationToken)
    {
        var before = await state.GetSettingsAsync(cancellationToken);
        if (before is null)
        {
            return false;
        }

        activity.Stop();
        await state.SaveSettingsAsync(null, cancellationToken);
        await state.SaveAlertAsync(new BackupAlertState(false, null), cancellationToken);
        await audit.RecordAsync(AuditEvent.BackupSettingsChanged, admin,
            $"Backup to {before.Connection.Display} turned off; the saved password was deleted. Files on the share were kept.", cancellationToken);
        return true;
    }

    /// <summary>
    /// Tests the typed settings: reaches the server, signs in, opens the share, creates the folder, writes and deletes a
    /// small test file, and reads the free space. The saved password is used only for the saved server, share and user.
    /// </summary>
    /// <param name="request">What was typed.</param>
    /// <param name="admin">The administrator, for the audit log.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The result, in plain words.</returns>
    public async Task<BackupTestResponse> TestAsync(BackupSettingsRequest request, string? admin, CancellationToken cancellationToken)
    {
        var connection = ParseConnection(request);
        var before = await state.GetSettingsAsync(cancellationToken);
        string password;
        if (!string.IsNullOrEmpty(request.Password))
        {
            password = CheckPassword(request.Password);
        }
        else if (before is { PasswordSealed: { } saved } && BackupPasswordSealer.SameCredentialTarget(before.Connection, connection)
            && BackupPasswordSealer.Open(keys, await state.GetOrCreateTagAsync(cancellationToken), before.Connection, saved) is { } opened)
        {
            password = opened;
        }
        else
        {
            throw new ApiValidationException("password", "Type the password to test the connection.");
        }

        var result = await Task.Run(() => Probe(connection, password), cancellationToken);
        await audit.RecordAsync(AuditEvent.BackupSettingsChanged, admin,
            $"Tested the backup connection to {connection.Display} as {connection.Username}: " +
            (result.Ok ? "it worked." : $"it failed ({result.Message})"), cancellationToken);
        return result;
    }

    /// <summary>Runs the configured backup (scheduled, catch-up or by hand) and records failures in the audit log.</summary>
    /// <param name="trigger">What started it.</param>
    /// <param name="cancellationToken">Stops it (server shutdown).</param>
    /// <returns>The run, or null when no backup is set up.</returns>
    /// <exception cref="BackupBusyException">Another run or a compaction is going.</exception>
    public async Task<BackupRun?> RunConfiguredAsync(BackupTrigger trigger, CancellationToken cancellationToken)
    {
        var settings = await state.GetSettingsAsync(cancellationToken);
        if (settings is null)
        {
            return null;
        }

        var tag = await state.GetOrCreateTagAsync(cancellationToken);
        var password = settings.PasswordSealed is { } saved ? BackupPasswordSealer.Open(keys, tag, settings.Connection, saved) : null;
        var run = await runner.RunAsync(
            () => password is null
                ? throw new BackupTargetException(BackupError.NotConfigured, "The saved password can't be used. Type it again in the backup settings.")
                : targets.Open(settings.Connection, password),
            trigger, settings.VerifyAfterUpload, cancellationToken);
        if (run.Outcome == BackupOutcome.Failed)
        {
            await audit.RecordAsync(AuditEvent.BackupFailed, "", $"Backup to {settings.Connection.Display} failed: {run.Message}", CancellationToken.None);
        }

        return run;
    }

    /// <summary>Records that an administrator started a backup by hand.</summary>
    /// <param name="admin">The administrator.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>A task that completes when recorded.</returns>
    public async Task RecordManualStartAsync(string? admin, CancellationToken cancellationToken)
    {
        var settings = await state.GetSettingsAsync(cancellationToken);
        await audit.RecordAsync(AuditEvent.BackupSettingsChanged, admin, $"Started a backup to {settings?.Connection.Display} by hand.", cancellationToken);
    }

    /// <summary>The time zone of a stored schedule; UTC when unknown.</summary>
    /// <param name="id">IANA zone.</param>
    /// <returns>The zone.</returns>
    public static TimeZoneInfo Zone(string? id) =>
        id is not null && TimeZoneInfo.TryFindSystemTimeZoneById(id, out var zone) ? zone : TimeZoneInfo.Utc;

    private BackupTestResponse Probe(BackupConnection connection, string password)
    {
        using var target = targets.Open(connection, password);
        try
        {
            target.EnsureFolder();
            var probe = $".maple-backup-test-{Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(4))}";
            using (var file = target.Create(probe))
            {
                file.Write("Maple Notes backup test. Safe to delete.\n"u8);
            }

            string? warning = null;
            try
            {
                target.Delete(probe);
            }
            catch (BackupTargetException ex) when (ex.Code == BackupError.AccessDenied)
            {
                warning = $"This account can't delete files, so Maple Notes can't remove old backups: rotate them on the NAS. " +
                    $"The test file {probe} was left in the folder.";
            }

            return new BackupTestResponse(true, null, $"Connected. Wrote and removed a test file in {target.Location}.", target.Location,
                targets.Describe(target), target.FreeBytes(), warning);
        }
        catch (BackupTargetException ex)
        {
            return new BackupTestResponse(false, ex.Code, ex.Message, target.Location, targets.Describe(target), null, null);
        }
        catch (Exception ex) when (ex is IOException or System.Net.Sockets.SocketException or InvalidOperationException or ArgumentException)
        {
            return new BackupTestResponse(false, BackupError.Failed, $"The connection failed: {ex.Message}", target.Location, targets.Describe(target), null, null);
        }
    }

    private static BackupConnection ParseConnection(BackupSettingsRequest request)
    {
        if (!SmbAddress.TryParse(request.Address, request.Folder, out var address, out var error))
        {
            throw new ApiValidationException("address", error);
        }

        var username = (request.Username ?? "").Trim();
        if (username.Length == 0 || username.Length > MaxFieldLength || username.Any(char.IsControl))
        {
            throw new ApiValidationException("username", "Type the username of the account on the server.");
        }

        var domain = (request.Domain ?? "").Trim();
        if (domain.Length > MaxFieldLength || domain.Any(char.IsControl))
        {
            throw new ApiValidationException("domain", "Use a shorter domain or workgroup, on one line.");
        }

        return new BackupConnection(address.Host, address.Share, address.Folder, username, domain);
    }

    private static string CheckPassword(string password) =>
        password.Length <= MaxFieldLength && !password.Any(c => c is '\r' or '\n' or '\0')
            ? password
            : throw new ApiValidationException("password", $"Use at most {MaxFieldLength} characters, on one line.");

    private static BackupSettingsView View(BackupSettings s) =>
        new($@"\\{s.Connection.Host}\{s.Connection.Share}", s.Connection.Folder, s.Connection.Username, s.Connection.Domain, s.PasswordSealed is not null,
            s.TimeOfDay, s.TimeZone, s.VerifyAfterUpload, s.Connection.Display);

    private static string Changes(BackupSettings? before, BackupSettings after, bool passwordReplaced)
    {
        static string Schedule(BackupSettings s) => $"daily at {s.TimeOfDay} {s.TimeZone}";
        if (before is null)
        {
            return $"Backup set up: {after.Connection.Display} as {Account(after.Connection)}, {Schedule(after)}.";
        }

        var changes = new List<string>();
        if (before.Connection.Display != after.Connection.Display)
        {
            changes.Add($"Backup address: {before.Connection.Display} → {after.Connection.Display}.");
        }

        if (Account(before.Connection) != Account(after.Connection))
        {
            changes.Add($"Backup account: {Account(before.Connection)} → {Account(after.Connection)}.");
        }

        if (Schedule(before) != Schedule(after))
        {
            changes.Add($"Backup time: {Schedule(before)} → {Schedule(after)}.");
        }

        if (passwordReplaced)
        {
            changes.Add("Backup password replaced.");
        }

        return string.Join(" ", changes);
    }

    private static string Account(BackupConnection c) => c.Domain.Length == 0 ? c.Username : $@"{c.Domain}\{c.Username}";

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
