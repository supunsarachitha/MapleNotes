using MapleNotes.Server.Infrastructure.Configuration;

namespace MapleNotes.Server.Features.Backup;

/// <summary>Why a backup run or a folder check failed, as a code the web app turns into advice.</summary>
public enum BackupError
{
    /// <summary>No backup folder is configured (<c>MAPLE_BACKUP_DIR</c> is not set), or backups are off.</summary>
    NotConfigured,

    /// <summary>The backup folder is missing or read-only: nothing writable is mounted there.</summary>
    NotConnected,

    /// <summary>The folder is there, but this server may not create (or delete) files in it.</summary>
    AccessDenied,

    /// <summary>The folder has too little free space for the archive.</summary>
    NoSpace,

    /// <summary>The copy read back from the folder does not match what was written.</summary>
    VerifyFailed,

    /// <summary>An administrator stopped the run.</summary>
    Stopped,

    /// <summary>The run took longer than the time limit, or the folder stopped answering.</summary>
    TimedOut,

    /// <summary>Anything else; the message says what.</summary>
    Failed,
}

/// <summary>A failure writing to the backup folder, with its code and a plain message.</summary>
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
/// The folder a backup goes to. The archive writer, retention and the scheduler only use this interface. Calls are
/// synchronous; a run happens on its own task.
/// </summary>
public interface IBackupTarget : IDisposable
{
    /// <summary>Where the files go, for messages and the status card (e.g. <c>/app/backup-target</c>).</summary>
    string Location { get; }

    /// <summary>Checks that the folder is there; it is never created, since a missing folder means nothing is mounted.</summary>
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

/// <summary>Opens the backup folder. The app uses <see cref="FolderBackupTargetFactory"/>; tests replace it to inject failures.</summary>
public interface IBackupTargetFactory
{
    /// <summary>The configured folder (<c>MAPLE_BACKUP_DIR</c>), or null when none is set.</summary>
    string? Location { get; }

    /// <summary>Opens the folder.</summary>
    /// <returns>The target.</returns>
    /// <exception cref="BackupTargetException">No folder is configured.</exception>
    IBackupTarget Open();
}

/// <summary>Opens the folder set by <c>MAPLE_BACKUP_DIR</c>.</summary>
/// <param name="options">The server's settings.</param>
public sealed class FolderBackupTargetFactory(MapleOptions options) : IBackupTargetFactory
{
    /// <inheritdoc />
    public string? Location => options.BackupDirectory;

    /// <inheritdoc />
    public IBackupTarget Open() => options.BackupDirectory is { } folder
        ? new FolderBackupTarget(folder)
        : throw new BackupTargetException(BackupError.NotConfigured, $"No backup folder is set up: set {MapleOptions.BackupDirectoryKey} for the container.");
}

/// <summary>
/// A backup folder on the server's file system, normally a network share that Docker mounts into the container (a
/// <c>cifs</c> volume). The folder itself is never created: in a read-only container a missing folder means the share
/// is not mounted, and creating it elsewhere would only hide that. File-system errors become
/// <see cref="BackupTargetException"/>s with plain messages.
/// </summary>
/// <param name="folder">Absolute path of the folder.</param>
public class FolderBackupTarget(string folder) : IBackupTarget
{
    private const int NoSpaceErrno = 28; // ENOSPC
    private const int ReadOnlyErrno = 30; // EROFS
    private const int QuotaErrno = 122; // EDQUOT

    /// <inheritdoc />
    public string Location => folder;

    /// <summary>The message for a folder that is not there.</summary>
    /// <param name="folder">The folder.</param>
    /// <returns>A sentence.</returns>
    public static string MissingMessage(string folder) =>
        $"Backup folder not connected: {folder} isn't there. Check that the share is mounted at this path in the container.";

    /// <inheritdoc />
    public virtual void EnsureFolder()
    {
        if (!Directory.Exists(folder))
        {
            throw new BackupTargetException(BackupError.NotConnected, MissingMessage(folder));
        }
    }

    /// <inheritdoc />
    public virtual Stream Create(string name) =>
        Guard<Stream>(() => new GuardedStream(new FileStream(PathOf(name), FileMode.Create, FileAccess.Write, FileShare.None, 1 << 16), this));

    /// <inheritdoc />
    public virtual Stream OpenRead(string name) =>
        Guard<Stream>(() => new FileStream(PathOf(name), FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 16));

    /// <inheritdoc />
    public virtual void Rename(string from, string to) => Guard(() => File.Move(PathOf(from), PathOf(to), overwrite: true));

    /// <inheritdoc />
    public virtual void Delete(string name) => Guard(() => File.Delete(PathOf(name)), deleting: true);

    /// <inheritdoc />
    public virtual IReadOnlyList<BackupTargetFile> List() =>
        Guard<IReadOnlyList<BackupTargetFile>>(() => Directory.Exists(folder)
            ? [.. new DirectoryInfo(folder).EnumerateFiles().Select(f => new BackupTargetFile(f.Name, f.Length))]
            : []);

    /// <inheritdoc />
    public virtual long? FreeBytes()
    {
        try
        {
            return Directory.Exists(folder) ? new DriveInfo(folder).AvailableFreeSpace : null;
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

    /// <summary>Turns a file-system error into a <see cref="BackupTargetException"/> with advice.</summary>
    /// <param name="ex">The error.</param>
    /// <param name="deleting">The operation was a delete.</param>
    /// <returns>The translated error, or null to let it through unchanged.</returns>
    public BackupTargetException? Translate(Exception ex, bool deleting = false) => ex switch
    {
        BackupTargetException => null,
        UnauthorizedAccessException => new BackupTargetException(BackupError.AccessDenied, deleting
            ? $"Maple Notes isn't allowed to delete files in {folder}."
            : $"Maple Notes isn't allowed to write in {folder}. Give the container's user (1654) write access, e.g. uid=1654,gid=1654 in the mount options.",
            ex),
        DirectoryNotFoundException => new BackupTargetException(BackupError.NotConnected, MissingMessage(folder), ex),
        IOException io when Errno(io) is NoSpaceErrno or QuotaErrno =>
            new BackupTargetException(BackupError.NoSpace, $"The backup folder {folder} is full.", ex),
        IOException io when Errno(io) == ReadOnlyErrno => new BackupTargetException(BackupError.NotConnected,
            $"Backup folder not connected: {folder} is read-only, so no writable share is mounted there.", ex),
        _ => null,
    };

    /// <summary>Releases resources held by a subclass.</summary>
    /// <param name="disposing">True when called from <see cref="Dispose()"/>.</param>
    protected virtual void Dispose(bool disposing)
    {
    }

    private static int Errno(IOException ex) => ex.HResult & 0xFFFF;

    private T Guard<T>(Func<T> action, bool deleting = false)
    {
        try
        {
            return action();
        }
        catch (Exception ex) when (Translate(ex, deleting) is { } translated)
        {
            throw translated;
        }
    }

    private void Guard(Action action, bool deleting = false) => Guard(() =>
    {
        action();
        return 0;
    }, deleting);

    private string PathOf(string name) =>
        name.Length > 0 && name.IndexOfAny(['/', '\\']) < 0 && name is not ("." or "..")
            ? Path.Combine(folder, name)
            : throw new ArgumentException("A file name without a folder is expected.", nameof(name));

    /// <summary>Translates errors while writing: a full share shows up on a write or when the file is closed.</summary>
    /// <param name="inner">The file.</param>
    /// <param name="owner">The target, which translates errors.</param>
    private sealed class GuardedStream(FileStream inner, FolderBackupTarget owner) : Stream
    {
        public override bool CanRead => false;

        public override bool CanSeek => false;

        public override bool CanWrite => true;

        public override long Length => inner.Length;

        public override long Position
        {
            get => inner.Position;
            set => throw new NotSupportedException();
        }

        public override void Flush() => Run(inner.Flush);

        public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

        public override void SetLength(long value) => throw new NotSupportedException();

        public override void Write(byte[] buffer, int offset, int count) => Run(() => inner.Write(buffer, offset, count));

        public override void Write(ReadOnlySpan<byte> buffer)
        {
            try
            {
                inner.Write(buffer);
            }
            catch (Exception ex) when (owner.Translate(ex) is { } translated)
            {
                throw translated;
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                Run(inner.Dispose);
            }

            base.Dispose(disposing);
        }

        private void Run(Action action)
        {
            try
            {
                action();
            }
            catch (Exception ex) when (owner.Translate(ex) is { } translated)
            {
                throw translated;
            }
        }
    }
}
