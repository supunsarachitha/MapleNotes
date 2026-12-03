namespace MapleNotes.Server.Features.Backup;

/// <summary>Why a backup run or a connection test failed, as a code the web app turns into advice.</summary>
public enum BackupError
{
    /// <summary>No backup is set up, or its password is missing.</summary>
    NotConfigured,

    /// <summary>The share address cannot be read.</summary>
    InvalidAddress,

    /// <summary>The address is not on the local network (only private addresses may be used).</summary>
    NotOnLan,

    /// <summary>Nothing answered on port 445 in time, or the name does not resolve.</summary>
    Unreachable,

    /// <summary>The server offers only SMB1, or the connection could not be negotiated.</summary>
    OldSmbOnly,

    /// <summary>The session would be neither signed nor encrypted.</summary>
    NotSigned,

    /// <summary>The share demands an encryption method the client does not have (AES-256 or GCM only).</summary>
    CipherUnsupported,

    /// <summary>The username or password was refused, or only a guest session was offered.</summary>
    LoginFailed,

    /// <summary>The server has no share by that name.</summary>
    NoSuchShare,

    /// <summary>Signed in, but the account cannot create files in the folder.</summary>
    AccessDenied,

    /// <summary>The share has too little free space for the archive.</summary>
    NoSpace,

    /// <summary>The copy read back from the share does not match what was written.</summary>
    VerifyFailed,

    /// <summary>An administrator stopped the run.</summary>
    Stopped,

    /// <summary>The run took longer than the time limit.</summary>
    TimedOut,

    /// <summary>Anything else; the message says what.</summary>
    Failed,
}

/// <summary>A failure talking to a backup target, with its code and a plain message.</summary>
/// <param name="code">What went wrong.</param>
/// <param name="message">A sentence an administrator can act on.</param>
/// <param name="inner">The underlying error, if any.</param>
public sealed class BackupTargetException(BackupError code, string message, Exception? inner = null) : Exception(message, inner)
{
    /// <summary>What went wrong.</summary>
    public BackupError Code { get; } = code;
}

/// <summary>A file in the backup folder.</summary>
/// <param name="Name">Its name, without a folder.</param>
/// <param name="Size">Its size in bytes.</param>
public sealed record BackupTargetFile(string Name, long Size);

/// <summary>
/// The folder a backup goes to. The archive writer, retention and the scheduler only use this interface, so they know
/// nothing about SMB. Implementations are synchronous: SMB clients for .NET are, and a run happens on its own task.
/// </summary>
public interface IBackupTarget : IDisposable
{
    /// <summary>Where the files go, for messages and the status card (e.g. <c>\\192.168.1.20\backups\maple-notes</c>).</summary>
    string Location { get; }

    /// <summary>Connects (if needed) and creates the folder when it is missing.</summary>
    void EnsureFolder();

    /// <summary>Creates or replaces a file and opens it for writing.</summary>
    /// <param name="name">File name, without a folder.</param>
    /// <returns>A write-only stream; disposing it finishes the file.</returns>
    Stream Create(string name);

    /// <summary>Opens a file for reading.</summary>
    /// <param name="name">File name, without a folder.</param>
    /// <returns>A read-only stream.</returns>
    Stream OpenRead(string name);

    /// <summary>Renames a file in the folder, replacing a file of the new name.</summary>
    /// <param name="from">Current name.</param>
    /// <param name="to">New name.</param>
    void Rename(string from, string to);

    /// <summary>Deletes a file.</summary>
    /// <param name="name">File name, without a folder.</param>
    void Delete(string name);

    /// <summary>Lists the files in the folder (not subfolders).</summary>
    /// <returns>The files.</returns>
    IReadOnlyList<BackupTargetFile> List();

    /// <summary>Free space where the folder is, when the target can tell.</summary>
    /// <returns>Bytes free, or null when unknown.</returns>
    long? FreeBytes();
}

/// <summary>
/// Opens the configured backup target. The SMB implementation connects with the saved settings; tests replace it with
/// a folder on disk.
/// </summary>
public interface IBackupTargetFactory
{
    /// <summary>Opens a target.</summary>
    /// <param name="settings">Where to connect.</param>
    /// <param name="password">The account's password (never logged).</param>
    /// <returns>The target; it is not connected until first used.</returns>
    IBackupTarget Open(BackupConnection settings, string password);

    /// <summary>The SMB dialect and protection of the last connection a target made, for the test result.</summary>
    /// <param name="target">A target this factory opened.</param>
    /// <returns>For example "SMB 3.1.1 · signed", or null when unknown.</returns>
    string? Describe(IBackupTarget target);
}

/// <summary>
/// A backup target that is a folder on the server's own disk. Used by tests, and usable with a share that Docker
/// mounts as a volume.
/// </summary>
/// <param name="folder">Absolute path of the folder.</param>
public class FolderBackupTarget(string folder) : IBackupTarget
{
    /// <inheritdoc />
    public string Location => folder;

    /// <inheritdoc />
    public virtual void EnsureFolder() => Directory.CreateDirectory(folder);

    /// <inheritdoc />
    public virtual Stream Create(string name) =>
        new FileStream(PathOf(name), FileMode.Create, FileAccess.Write, FileShare.None, 1 << 16);

    /// <inheritdoc />
    public virtual Stream OpenRead(string name) =>
        new FileStream(PathOf(name), FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 16);

    /// <inheritdoc />
    public virtual void Rename(string from, string to) => File.Move(PathOf(from), PathOf(to), overwrite: true);

    /// <inheritdoc />
    public virtual void Delete(string name) => File.Delete(PathOf(name));

    /// <inheritdoc />
    public virtual IReadOnlyList<BackupTargetFile> List() =>
        Directory.Exists(folder)
            ? [.. new DirectoryInfo(folder).EnumerateFiles().Select(f => new BackupTargetFile(f.Name, f.Length))]
            : [];

    /// <inheritdoc />
    public virtual long? FreeBytes()
    {
        try
        {
            return new DriveInfo(folder).AvailableFreeSpace;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException)
        {
            return null;
        }
    }

    /// <inheritdoc />
    public void Dispose()
    {
        Dispose(true);
        GC.SuppressFinalize(this);
    }

    /// <summary>Releases resources held by a subclass.</summary>
    /// <param name="disposing">True when called from <see cref="Dispose()"/>.</param>
    protected virtual void Dispose(bool disposing)
    {
    }

    private string PathOf(string name) =>
        name.Length > 0 && name.IndexOfAny(['/', '\\']) < 0 && name is not ("." or "..")
            ? Path.Combine(folder, name)
            : throw new ArgumentException("A file name without a folder is expected.", nameof(name));
}
