namespace MapleNotes.Server.Features.Backup;

/// <summary>Backup settings as an administrator sets them. The folder itself comes from <c>MAPLE_BACKUP_DIR</c>.</summary>
/// <param name="TimeOfDay">Daily start, <c>HH:mm</c>.</param>
/// <param name="TimeZone">IANA time zone of the daily start.</param>
/// <param name="VerifyAfterUpload">Read each archive back and check it (default on).</param>
public sealed record BackupSettingsRequest(string? TimeOfDay, string? TimeZone, bool? VerifyAfterUpload = null);

/// <summary>The saved settings.</summary>
/// <param name="TimeOfDay">Daily start, <c>HH:mm</c>.</param>
/// <param name="TimeZone">IANA zone of the daily start.</param>
/// <param name="VerifyAfterUpload">Each archive is read back and checked.</param>
public sealed record BackupSettingsView(string TimeOfDay, string TimeZone, bool VerifyAfterUpload);

/// <summary>The backup folder as the server sees it now.</summary>
/// <param name="Path">The folder in the container (<c>MAPLE_BACKUP_DIR</c>).</param>
/// <param name="Connected">The folder is there and is not read-only (writing is proven by Check folder and each run).</param>
/// <param name="Error">Why it is not connected.</param>
/// <param name="Message">What is wrong, in a sentence.</param>
/// <param name="FreeBytes">Free space there, when known.</param>
public sealed record BackupFolderView(string Path, bool Connected, BackupError? Error, string? Message, long? FreeBytes);

/// <summary>A run in the history.</summary>
/// <param name="Id">Run ID.</param>
/// <param name="StartedAtUtc">Start.</param>
/// <param name="FinishedAtUtc">End.</param>
/// <param name="Trigger">What started it.</param>
/// <param name="Outcome">How it ended.</param>
/// <param name="Bytes">Archive size.</param>
/// <param name="Files">Files in it.</param>
/// <param name="Name">Archive name.</param>
/// <param name="Verified">Read back and checked.</param>
/// <param name="Error">Why it failed.</param>
/// <param name="Message">What went wrong.</param>
/// <param name="Warning">Something to know although it worked.</param>
/// <param name="Deleted">Old archives deleted after it.</param>
/// <param name="Keep">Why its archive is still kept ("Daily", "Weekly", "Monthly", "Newest"), or null when gone or failed.</param>
public sealed record BackupRunView(
    Guid Id, DateTime StartedAtUtc, DateTime FinishedAtUtc, BackupTrigger Trigger, BackupOutcome Outcome, long Bytes, int Files, string? Name,
    bool Verified, BackupError? Error, string? Message, string? Warning, int Deleted, string? Keep);

/// <summary>Backups are failing: what the banner and the alert say.</summary>
/// <param name="ConsecutiveFailures">Failed runs in a row, newest first.</param>
/// <param name="LastSuccessAtUtc">The last good backup, or null when there was none.</param>
/// <param name="Error">The latest failure's code.</param>
/// <param name="Message">The latest failure's message.</param>
public sealed record BackupProblem(int ConsecutiveFailures, DateTime? LastSuccessAtUtc, BackupError? Error, string? Message);

/// <summary>Everything the Backup card shows.</summary>
/// <param name="Folder">The backup folder, or null when <c>MAPLE_BACKUP_DIR</c> is not set (the feature is not set up).</param>
/// <param name="Settings">The saved schedule, or null when daily backups are off.</param>
/// <param name="Running">The run going now, or null.</param>
/// <param name="NextRunAtUtc">When the next scheduled run starts.</param>
/// <param name="LastSuccess">The latest good run.</param>
/// <param name="Runs">The last runs, newest first.</param>
/// <param name="Copies">Archives in the folder that this server wrote and keeps.</param>
/// <param name="CopiesBytes">Their size together.</param>
/// <param name="Problem">Set when backups are failing (two failures in a row, or no good backup for 36 hours).</param>
/// <param name="ServerBytes">What one archive will hold now (database, files, key ring), for the space estimate.</param>
/// <param name="KeepDaily">Days kept.</param>
/// <param name="KeepWeekly">Weeks kept.</param>
/// <param name="KeepMonthly">Months kept.</param>
public sealed record BackupStatusResponse(
    BackupFolderView? Folder, BackupSettingsView? Settings, BackupProgress? Running, DateTime? NextRunAtUtc, BackupRunView? LastSuccess,
    IReadOnlyList<BackupRunView> Runs, int Copies, long CopiesBytes, BackupProblem? Problem, long ServerBytes,
    int KeepDaily = GfsRetention.Daily, int KeepWeekly = GfsRetention.Weekly, int KeepMonthly = GfsRetention.Monthly);

/// <summary>The result of Check folder.</summary>
/// <param name="Ok">Wrote, read back and deleted a small test file.</param>
/// <param name="Error">Why not.</param>
/// <param name="Message">What happened, in a sentence.</param>
/// <param name="Location">The folder checked, or null when none is set.</param>
/// <param name="FreeBytes">Free space there.</param>
/// <param name="Warning">Worked, with a catch (e.g. the test file could not be deleted).</param>
public sealed record BackupCheckResponse(bool Ok, BackupError? Error, string Message, string? Location, long? FreeBytes, string? Warning);
