using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using MapleNotes.Server.Domain;
using MapleNotes.Server.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace MapleNotes.Server.Features.Backup;

/// <summary>What started a run.</summary>
public enum BackupTrigger
{
    /// <summary>The daily schedule.</summary>
    Scheduled,

    /// <summary>The server started after missing the scheduled time.</summary>
    CatchUp,

    /// <summary>An administrator chose Back up now.</summary>
    Manual,
}

/// <summary>How a run ended.</summary>
public enum BackupOutcome
{
    /// <summary>The archive is on the share (and was checked, when that is on).</summary>
    Succeeded,

    /// <summary>Something went wrong; see the error.</summary>
    Failed,

    /// <summary>An administrator stopped it.</summary>
    Stopped,
}

/// <summary>Where to connect: an SMB share and a folder in it.</summary>
/// <param name="Host">Server name or IP address.</param>
/// <param name="Share">Share name.</param>
/// <param name="Folder">Folder inside the share, with <c>/</c> between levels; empty for the share's top.</param>
/// <param name="Username">Account on the server.</param>
/// <param name="Domain">Domain or workgroup; empty for none.</param>
public sealed record BackupConnection(string Host, string Share, string Folder, string Username, string Domain)
{
    /// <summary>The address as Windows writes it, e.g. <c>\\192.168.1.20\backups\maple-notes</c>.</summary>
    public string Display => $@"\\{Host}\{Share}" + (Folder.Length == 0 ? "" : @"\" + Folder.Replace('/', '\\'));
}

/// <summary>The saved backup settings (instance setting <c>BackupSmb</c>, JSON).</summary>
/// <param name="Connection">Where to connect.</param>
/// <param name="PasswordSealed">The password, sealed with the backup-target key (base64); null when it must be typed again.</param>
/// <param name="TimeOfDay">Daily start, <c>HH:mm</c>.</param>
/// <param name="TimeZone">IANA zone of <paramref name="TimeOfDay"/>, stored so a later account zone change does not move it.</param>
/// <param name="VerifyAfterUpload">Read each archive back from the share and compare hashes.</param>
/// <param name="SetUpAtUtc">When the backup was first set up; "no good backup for 36 hours" counts from here until the first.</param>
public sealed record BackupSettings(
    BackupConnection Connection, string? PasswordSealed, string TimeOfDay, string TimeZone, bool VerifyAfterUpload = true, DateTime? SetUpAtUtc = null);

/// <summary>One run, as the status card lists it.</summary>
/// <param name="Id">Run ID.</param>
/// <param name="StartedAtUtc">Start.</param>
/// <param name="FinishedAtUtc">End.</param>
/// <param name="Trigger">What started it.</param>
/// <param name="Outcome">How it ended.</param>
/// <param name="Bytes">Archive size.</param>
/// <param name="Files">Files in it, the manifest not counted.</param>
/// <param name="Name">Archive name on the share.</param>
/// <param name="Sha256">Archive hash.</param>
/// <param name="Verified">The copy on the share was read back and matched.</param>
/// <param name="Error">Why it failed.</param>
/// <param name="Message">What went wrong, in a sentence.</param>
/// <param name="Warning">Something to know although it succeeded (e.g. old copies could not be deleted).</param>
/// <param name="Deleted">Old archives retention deleted after it.</param>
/// <param name="FreeBytes">Free space on the share after it, when known.</param>
public sealed record BackupRun(
    Guid Id, DateTime StartedAtUtc, DateTime FinishedAtUtc, BackupTrigger Trigger, BackupOutcome Outcome, long Bytes, int Files,
    string? Name, string? Sha256, bool Verified, BackupError? Error, string? Message, string? Warning, int Deleted = 0, long? FreeBytes = null);

/// <summary>An archive this feature wrote and has not deleted, so retention may consider it.</summary>
/// <param name="Name">File name on the share.</param>
/// <param name="StartedAtUtc">Its run's start.</param>
/// <param name="Bytes">Its size.</param>
public sealed record BackupArchiveRecord(string Name, DateTime StartedAtUtc, long Bytes);

/// <summary>What the failure alert last did, so it pushes at most once a day and says when backups recover.</summary>
/// <param name="Alerting">An alert is in force.</param>
/// <param name="LastPushAtUtc">When the last failure push went out.</param>
public sealed record BackupAlertState(bool Alerting, DateTime? LastPushAtUtc);

/// <summary>
/// The backup feature's saved state, in instance settings as JSON (no table): settings, this instance's tag, the last
/// <see cref="MaxRuns"/> runs, the archives it may prune and the alert state. The server is a single process and runs
/// one backup at a time, so this stays small and needs no locking beyond that.
/// </summary>
/// <param name="db">Database context.</param>
public sealed class BackupStateStore(MapleDbContext db)
{
    /// <summary>Runs kept in the history.</summary>
    public const int MaxRuns = 30;

    private const string SettingsKey = "BackupSmb";
    private const string TagKey = "BackupSmbTag";
    private const string RunsKey = "BackupSmbRuns";
    private const string ArchivesKey = "BackupSmbArchives";
    private const string AlertKey = "BackupSmbAlert";

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

    /// <summary>
    /// This instance's tag, 6 random hex characters made once and put in every archive name, so two instances backing up
    /// to one folder never prune each other's files.
    /// </summary>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The tag.</returns>
    public async Task<string> GetOrCreateTagAsync(CancellationToken cancellationToken)
    {
        if (await ReadRawAsync(TagKey, cancellationToken) is { } tag)
        {
            return tag;
        }

        tag = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(3));
        await WriteRawAsync(TagKey, tag, cancellationToken);
        return tag;
    }

    /// <summary>Returns the saved settings.</summary>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The settings, or null when no backup is set up.</returns>
    public Task<BackupSettings?> GetSettingsAsync(CancellationToken cancellationToken) => ReadAsync<BackupSettings>(SettingsKey, cancellationToken);

    /// <summary>Saves the settings, or removes them (turns the backup off).</summary>
    /// <param name="settings">The settings, or null.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>A task that completes when saved.</returns>
    public Task SaveSettingsAsync(BackupSettings? settings, CancellationToken cancellationToken) => WriteAsync(SettingsKey, settings, cancellationToken);

    /// <summary>Returns the run history, newest first.</summary>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>Up to <see cref="MaxRuns"/> runs.</returns>
    public async Task<IReadOnlyList<BackupRun>> GetRunsAsync(CancellationToken cancellationToken) =>
        await ReadAsync<List<BackupRun>>(RunsKey, cancellationToken) ?? [];

    /// <summary>Adds a run to the history, dropping the oldest beyond <see cref="MaxRuns"/>.</summary>
    /// <param name="run">The run.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>A task that completes when saved.</returns>
    public async Task AddRunAsync(BackupRun run, CancellationToken cancellationToken)
    {
        var runs = (await GetRunsAsync(cancellationToken)).Prepend(run).OrderByDescending(r => r.StartedAtUtc).Take(MaxRuns).ToList();
        await WriteAsync(RunsKey, runs, cancellationToken);
    }

    /// <summary>Returns the archives this feature wrote and has not deleted.</summary>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The archives.</returns>
    public async Task<IReadOnlyList<BackupArchiveRecord>> GetArchivesAsync(CancellationToken cancellationToken) =>
        await ReadAsync<List<BackupArchiveRecord>>(ArchivesKey, cancellationToken) ?? [];

    /// <summary>Replaces the list of archives this feature wrote.</summary>
    /// <param name="archives">The archives.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>A task that completes when saved.</returns>
    public Task SaveArchivesAsync(IEnumerable<BackupArchiveRecord> archives, CancellationToken cancellationToken) =>
        WriteAsync(ArchivesKey, archives.OrderByDescending(a => a.StartedAtUtc).ToList(), cancellationToken);

    /// <summary>Returns the failure alert's state.</summary>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The state.</returns>
    public async Task<BackupAlertState> GetAlertAsync(CancellationToken cancellationToken) =>
        await ReadAsync<BackupAlertState>(AlertKey, cancellationToken) ?? new BackupAlertState(false, null);

    /// <summary>Saves the failure alert's state.</summary>
    /// <param name="alert">The state.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>A task that completes when saved.</returns>
    public Task SaveAlertAsync(BackupAlertState alert, CancellationToken cancellationToken) => WriteAsync(AlertKey, alert, cancellationToken);

    private async Task<T?> ReadAsync<T>(string key, CancellationToken cancellationToken)
        where T : class =>
        await ReadRawAsync(key, cancellationToken) is { } value ? JsonSerializer.Deserialize<T>(value, Json) : null;

    private Task WriteAsync<T>(string key, T? value, CancellationToken cancellationToken)
        where T : class =>
        WriteRawAsync(key, value is null ? null : JsonSerializer.Serialize(value, Json), cancellationToken);

    private async Task<string?> ReadRawAsync(string key, CancellationToken cancellationToken) =>
        await db.InstanceSettings.AsNoTracking().Where(s => s.Key == key).Select(s => s.Value).SingleOrDefaultAsync(cancellationToken);

    private async Task WriteRawAsync(string key, string? value, CancellationToken cancellationToken)
    {
        var setting = await db.InstanceSettings.SingleOrDefaultAsync(s => s.Key == key, cancellationToken);
        if (value is null)
        {
            if (setting is not null)
            {
                db.InstanceSettings.Remove(setting);
            }
        }
        else if (setting is null)
        {
            db.InstanceSettings.Add(new InstanceSetting { Key = key, Value = value });
        }
        else
        {
            setting.Value = value;
        }

        await db.SaveChangesAsync(cancellationToken);
    }
}
