namespace MapleNotes.Server.Features.Backup;

/// <summary>Backup settings as an administrator types them (save and test).</summary>
/// <param name="Address">Share address: <c>\\server\share</c>, <c>//server/share</c> or <c>smb://server/share</c>, optionally with a folder.</param>
/// <param name="Folder">Folder in the share, created if missing; added to any folder in the address.</param>
/// <param name="Username">Account on the server.</param>
/// <param name="Password">The account's password. Null or empty keeps the saved one, which is allowed only while the
/// server, share and username stay the same.</param>
/// <param name="Domain">Domain or workgroup; empty for none.</param>
/// <param name="TimeOfDay">Daily start, <c>HH:mm</c> (ignored by the test).</param>
/// <param name="TimeZone">IANA time zone of the daily start (ignored by the test).</param>
public sealed record BackupSettingsRequest(
    string? Address, string? Folder, string? Username, string? Password, string? Domain, string? TimeOfDay, string? TimeZone);

/// <summary>The saved settings, without the password.</summary>
/// <param name="Address">Server and share, as <c>\\server\share</c>.</param>
/// <param name="Folder">Folder in the share, with <c>/</c> between levels.</param>
/// <param name="Username">Account on the server.</param>
/// <param name="Domain">Domain or workgroup.</param>
/// <param name="HasPassword">A password is saved; it is never sent back.</param>
/// <param name="TimeOfDay">Daily start, <c>HH:mm</c>.</param>
/// <param name="TimeZone">IANA zone of the daily start.</param>
/// <param name="VerifyAfterUpload">Each archive is read back and checked.</param>
/// <param name="Location">Where the files go, e.g. <c>\\192.168.1.20\backups\maple-notes</c>.</param>
public sealed record BackupSettingsView(
    string Address, string Folder, string Username, string Domain, bool HasPassword, string TimeOfDay, string TimeZone, bool VerifyAfterUpload,
    string Location);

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
/// <param name="Settings">The saved settings, or null when no backup is set up.</param>
/// <param name="Running">The run going now, or null.</param>
/// <param name="NextRunAtUtc">When the next scheduled run starts.</param>
/// <param name="LastSuccess">The latest good run.</param>
/// <param name="Runs">The last runs, newest first.</param>
/// <param name="Copies">Archives on the share that this server wrote and keeps.</param>
/// <param name="CopiesBytes">Their size together.</param>
/// <param name="FreeBytes">Free space on the share at the last run or test, when known.</param>
/// <param name="Problem">Set when backups are failing (two failures in a row, or no good backup for 36 hours).</param>
/// <param name="ServerBytes">What one archive will hold now (database, files, key ring), for the space estimate.</param>
/// <param name="KeepDaily">Days kept.</param>
/// <param name="KeepWeekly">Weeks kept.</param>
/// <param name="KeepMonthly">Months kept.</param>
public sealed record BackupStatusResponse(
    BackupSettingsView? Settings, BackupProgress? Running, DateTime? NextRunAtUtc, BackupRunView? LastSuccess, IReadOnlyList<BackupRunView> Runs,
    int Copies, long CopiesBytes, long? FreeBytes, BackupProblem? Problem, long ServerBytes,
    int KeepDaily = GfsRetention.Daily, int KeepWeekly = GfsRetention.Weekly, int KeepMonthly = GfsRetention.Monthly);

/// <summary>The result of Test connection.</summary>
/// <param name="Ok">Connected, created the folder, and wrote a test file.</param>
/// <param name="Error">Why not.</param>
/// <param name="Message">What happened, in a sentence.</param>
/// <param name="Location">Where it tried.</param>
/// <param name="Protection">The SMB dialect and protection, e.g. "SMB 3.1.1 · signed".</param>
/// <param name="FreeBytes">Free space on the share.</param>
/// <param name="Warning">Worked, with a catch (e.g. the account cannot delete).</param>
public sealed record BackupTestResponse(bool Ok, BackupError? Error, string Message, string Location, string? Protection, long? FreeBytes, string? Warning);
