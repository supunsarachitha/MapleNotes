using System.Net;
using System.Net.Sockets;
using System.Reflection;
using SMBLibrary;
using SMBLibrary.Client;
using SMBLibrary.SMB2;
using FileAttributes = SMBLibrary.FileAttributes;

namespace MapleNotes.Server.Features.Backup;

/// <summary>How the SMB target connects. Tests replace it to reach an in-process server on loopback.</summary>
public sealed class SmbTargetOptions
{
    /// <summary>The TCP port: always 445 (direct SMB over TCP) outside tests.</summary>
    public int Port { get; init; } = SMB2Client.DirectTCPPort;

    /// <summary>Which resolved addresses may be used: <see cref="LanGuard.IsLan"/> outside tests.</summary>
    public Func<IPAddress, bool> AllowAddress { get; init; } = LanGuard.IsLan;

    /// <summary>How long to wait for the TCP connection.</summary>
    public TimeSpan ConnectTimeout { get; init; } = TimeSpan.FromSeconds(5);

    /// <summary>How long to wait for each SMB response.</summary>
    public TimeSpan ResponseTimeout { get; init; } = TimeSpan.FromSeconds(30);
}

/// <summary>Opens <see cref="SmbBackupTarget"/>s.</summary>
/// <param name="options">How to connect.</param>
public sealed class SmbBackupTargetFactory(SmbTargetOptions options) : IBackupTargetFactory
{
    /// <inheritdoc />
    public IBackupTarget Open(BackupConnection settings, string password) => new SmbBackupTarget(settings, password, options);

    /// <inheritdoc />
    public string? Describe(IBackupTarget target) => (target as SmbBackupTarget)?.Protection;
}

/// <summary>
/// A folder on an SMB share, reached with SMBLibrary's SMB2/3 client (dialects 2.0.2 to 3.1.1, NTLMv2).
/// </summary>
/// <remarks>
/// <para>Rules, all checked before the first file is written:</para>
/// <list type="bullet">
/// <item>The server name is resolved once to a local-network address (<see cref="LanGuard"/>), and the connection goes
/// to that address on port 445, after a TCP check with a 5-second limit (the library's own connect has none).</item>
/// <item>DFS referrals are not followed: they could send the connection to another server.</item>
/// <item>SMB1 is never used. The session must be signed or encrypted: SMB 3.1.1 always signs, older dialects sign when the
/// server requires it; a session that would be neither is refused. Guest sessions are refused.</item>
/// </list>
/// <para>The client is synchronous; a run uses it from its own task.</para>
/// </remarks>
public sealed class SmbBackupTarget : IBackupTarget
{
    private static readonly FieldInfo? SigningRequiredField = Private("m_signingRequired");
    private static readonly FieldInfo? SigningKeyField = Private("m_signingKey");
    private static readonly FieldInfo? EncryptField = Private("m_encryptSessionData");
    private static readonly FieldInfo? DialectField = Private("m_dialect");

    private readonly BackupConnection _settings;
    private readonly string _password;
    private readonly SmbTargetOptions _options;
    private ConnectingClient? _client;
    private ISMBFileStore? _store;
    private IPAddress? _address;
    private bool _loggedIn;

    /// <summary>Prepares a target; nothing connects until <see cref="EnsureFolder"/>.</summary>
    /// <param name="settings">Where to connect.</param>
    /// <param name="password">The account's password.</param>
    /// <param name="options">How to connect.</param>
    public SmbBackupTarget(BackupConnection settings, string password, SmbTargetOptions options)
    {
        _settings = settings;
        _password = password;
        _options = options;
    }

    /// <inheritdoc />
    public string Location => _address is null ? _settings.Display : (_settings with { Host = _address.ToString() }).Display;

    /// <summary>The negotiated dialect and protection, e.g. "SMB 3.1.1 · signed", once connected.</summary>
    public string? Protection { get; private set; }

    /// <summary>Whether the session is signed or encrypted. Exposed for tests of the signing rule.</summary>
    /// <param name="client">A connected, signed-in client.</param>
    /// <returns>Signed, encrypted, guest, and the dialect.</returns>
    /// <exception cref="BackupTargetException">The library no longer exposes these (an update changed it).</exception>
    internal static (bool Signed, bool Encrypted, bool Guest, SMB2Dialect Dialect) SessionProtection(SMB2Client client)
    {
        if (SigningRequiredField is null || SigningKeyField is null || EncryptField is null || DialectField is null)
        {
            throw new BackupTargetException(BackupError.NotSigned, "Couldn't confirm that the connection is signed, so it was not used.");
        }

        var guest = SigningKeyField.GetValue(client) is null;
        return ((bool)SigningRequiredField.GetValue(client)! && !guest, (bool)EncryptField.GetValue(client)!, guest,
            (SMB2Dialect)DialectField.GetValue(client)!);
    }

    /// <inheritdoc />
    public void EnsureFolder()
    {
        Connect();
        var path = "";
        foreach (var part in _settings.Folder.Split('/', StringSplitOptions.RemoveEmptyEntries))
        {
            path = path.Length == 0 ? part : $@"{path}\{part}";
            var status = Store.CreateFile(out var handle, out _, path, AccessMask.GENERIC_READ | AccessMask.SYNCHRONIZE, FileAttributes.Directory,
                ShareAccess.Read | ShareAccess.Write | ShareAccess.Delete, CreateDisposition.FILE_OPEN_IF,
                CreateOptions.FILE_DIRECTORY_FILE | CreateOptions.FILE_SYNCHRONOUS_IO_NONALERT, null);
            Check(status, $"create the folder {path}");
            Store.CloseFile(handle);
        }
    }

    /// <inheritdoc />
    public Stream Create(string name)
    {
        var status = Store.CreateFile(out var handle, out _, PathOf(name), AccessMask.GENERIC_WRITE | AccessMask.SYNCHRONIZE, FileAttributes.Normal,
            ShareAccess.None, CreateDisposition.FILE_OVERWRITE_IF, CreateOptions.FILE_NON_DIRECTORY_FILE | CreateOptions.FILE_SYNCHRONOUS_IO_NONALERT, null);
        Check(status, $"create {name}");
        return new WriteStream(this, handle, name);
    }

    /// <inheritdoc />
    public Stream OpenRead(string name)
    {
        var status = Store.CreateFile(out var handle, out _, PathOf(name), AccessMask.GENERIC_READ | AccessMask.SYNCHRONIZE, FileAttributes.Normal,
            ShareAccess.Read, CreateDisposition.FILE_OPEN, CreateOptions.FILE_NON_DIRECTORY_FILE | CreateOptions.FILE_SYNCHRONOUS_IO_NONALERT, null);
        Check(status, $"read {name}");
        return new ReadStream(this, handle, name);
    }

    /// <inheritdoc />
    public void Rename(string from, string to)
    {
        var handle = OpenForChange(from);
        try
        {
            Check(Store.SetFileInformation(handle, new FileRenameInformationType2 { FileName = PathOf(to), ReplaceIfExists = true }), $"rename {from}");
        }
        finally
        {
            Store.CloseFile(handle);
        }
    }

    /// <inheritdoc />
    public void Delete(string name)
    {
        var handle = OpenForChange(name);
        try
        {
            Check(Store.SetFileInformation(handle, new FileDispositionInformation { DeletePending = true }), $"delete {name}");
        }
        finally
        {
            Store.CloseFile(handle);
        }
    }

    /// <inheritdoc />
    public IReadOnlyList<BackupTargetFile> List()
    {
        var status = Store.CreateFile(out var handle, out _, FolderPath, AccessMask.GENERIC_READ | AccessMask.SYNCHRONIZE, FileAttributes.Directory,
            ShareAccess.Read | ShareAccess.Write | ShareAccess.Delete, CreateDisposition.FILE_OPEN,
            CreateOptions.FILE_DIRECTORY_FILE | CreateOptions.FILE_SYNCHRONOUS_IO_NONALERT, null);
        Check(status, "list the folder");
        try
        {
            status = Store.QueryDirectory(out var entries, handle, "*", FileInformationClass.FileDirectoryInformation);
            if (status == NTStatus.STATUS_NO_SUCH_FILE)
            {
                return []; // what servers answer for an empty folder ([MS-SMB2] 3.3.5.18)
            }

            if (status is not (NTStatus.STATUS_SUCCESS or NTStatus.STATUS_NO_MORE_FILES))
            {
                Check(status, "list the folder");
            }

            return [.. entries.OfType<FileDirectoryInformation>()
                .Where(e => (e.FileAttributes & FileAttributes.Directory) == 0)
                .Select(e => new BackupTargetFile(e.FileName, e.EndOfFile))];
        }
        finally
        {
            Store.CloseFile(handle);
        }
    }

    /// <inheritdoc />
    public long? FreeBytes()
    {
        var status = Store.GetFileSystemInformation(out var information, FileSystemInformationClass.FileFsFullSizeInformation);
        return status == NTStatus.STATUS_SUCCESS && information is FileFsFullSizeInformation size
            ? size.CallerAvailableAllocationUnits * size.SectorsPerAllocationUnit * size.BytesPerSector
            : null;
    }

    /// <inheritdoc />
    public void Dispose()
    {
        try
        {
            _store?.Disconnect();
            if (_loggedIn && _client is { IsConnected: true })
            {
                _client.Logoff();
            }
        }
        catch (Exception)
        {
            // Closing a broken connection; nothing to report.
        }
        finally
        {
            _client?.Disconnect();
            _store = null;
            _client = null;
        }
    }

    /// <summary>Turns an SMB status into a plain reason.</summary>
    /// <param name="status">The status.</param>
    /// <param name="action">What was being done ("create maple-….tar.partial").</param>
    /// <returns>The code and sentence.</returns>
    internal static (BackupError Code, string Message) Explain(NTStatus status, string action)
    {
        var name = status.ToString();
        return status switch
        {
            NTStatus.STATUS_ACCESS_DENIED => (BackupError.AccessDenied, $"Signed in, but this account isn't allowed to {action}."),
            NTStatus.STATUS_DISK_FULL => (BackupError.NoSpace, $"The share is full: couldn't {action}."),
            NTStatus.STATUS_BAD_NETWORK_NAME => (BackupError.NoSuchShare, "The server has no share by that name."),
            _ when name.Contains("LOGON", StringComparison.Ordinal) || name.Contains("ACCOUNT", StringComparison.Ordinal)
                || name.Contains("PASSWORD", StringComparison.Ordinal) =>
                (BackupError.LoginFailed, "The server refused the username or password."),
            _ => (BackupError.Failed, $"Couldn't {action}: the server answered {name}."),
        };
    }

    private ISMBFileStore Store => _store ?? throw new InvalidOperationException("Call EnsureFolder first.");

    private string FolderPath => _settings.Folder.Replace('/', '\\');

    private string PathOf(string name) =>
        name.Length > 0 && name.IndexOfAny(['/', '\\']) < 0 && name is not ("." or "..")
            ? FolderPath.Length == 0 ? name : $@"{FolderPath}\{name}"
            : throw new ArgumentException("A file name without a folder is expected.", nameof(name));

    private object OpenForChange(string name)
    {
        var status = Store.CreateFile(out var handle, out _, PathOf(name), AccessMask.GENERIC_READ | AccessMask.DELETE | AccessMask.SYNCHRONIZE,
            FileAttributes.Normal, ShareAccess.Read | ShareAccess.Delete, CreateDisposition.FILE_OPEN,
            CreateOptions.FILE_NON_DIRECTORY_FILE | CreateOptions.FILE_SYNCHRONOUS_IO_NONALERT, null);
        Check(status, $"change {name}");
        return handle;
    }

    private static void Check(NTStatus status, string action)
    {
        if (status != NTStatus.STATUS_SUCCESS)
        {
            var (code, message) = Explain(status, action);
            throw new BackupTargetException(code, message);
        }
    }

    private void Connect()
    {
        if (_store is not null)
        {
            return;
        }

        _address = LanGuard.ResolveAsync(_settings.Host, _options.AllowAddress, CancellationToken.None).GetAwaiter().GetResult();
        ProbeTcp(_address);

        var client = new ConnectingClient((int)_options.ResponseTimeout.TotalMilliseconds);
        _client = client;
        bool connected;
        try
        {
            connected = client.ConnectTo(_address, _options.Port);
        }
        catch (Exception ex) when (ex is SocketException or IOException)
        {
            throw new BackupTargetException(BackupError.Unreachable, $"The connection to {_address} broke while it was being set up.", ex);
        }

        if (!connected)
        {
            throw new BackupTargetException(BackupError.OldSmbOnly,
                "The server didn't accept SMB 2 or 3. It may only offer SMB1, which is too old and unsafe to use, or demand an " +
                "encryption method Maple Notes can't use (AES-256 or GCM only).");
        }

        var status = client.Login(_settings.Domain, _settings.Username, _password, AuthenticationMethod.NTLMv2);
        if (status != NTStatus.STATUS_SUCCESS)
        {
            var (code, message) = Explain(status, "sign in");
            throw new BackupTargetException(code == BackupError.Failed ? BackupError.LoginFailed : code,
                code == BackupError.Failed ? $"The server refused the sign-in ({status})." : message);
        }

        _loggedIn = true;
        var protection = SessionProtection(client);
        if (protection.Guest)
        {
            throw new BackupTargetException(BackupError.LoginFailed,
                "The server let the account in only as a guest, which Maple Notes refuses. Check the username and password.");
        }

        if (!protection.Signed && !protection.Encrypted)
        {
            throw new BackupTargetException(BackupError.NotSigned,
                "The server would neither sign nor encrypt the connection. Turn on SMB signing or SMB 3.1.1 on the NAS.");
        }

        Protection = $"{Dialect(protection.Dialect)} · {(protection.Encrypted ? "encrypted" : "signed")}";
        var store = client.TreeConnect(_settings.Share, out status);
        if (status != NTStatus.STATUS_SUCCESS || store is null)
        {
            // Windows answers an unknown share with BAD_NETWORK_NAME; some servers with OBJECT_PATH_NOT_FOUND.
            if (status is NTStatus.STATUS_BAD_NETWORK_NAME or NTStatus.STATUS_OBJECT_PATH_NOT_FOUND or NTStatus.STATUS_OBJECT_NAME_NOT_FOUND)
            {
                var shares = client.ListShares(out var listed);
                throw new BackupTargetException(BackupError.NoSuchShare,
                    $"The server has no share called \"{_settings.Share}\"." + (listed == NTStatus.STATUS_SUCCESS && shares.Count > 0
                        ? $" Shares this account can open: {string.Join(", ", shares.Where(s => !s.EndsWith('$')).Take(10))}."
                        : ""));
            }

            var (code, message) = Explain(status, $"open the share \"{_settings.Share}\"");
            throw new BackupTargetException(code, message);
        }

        _store = store;
    }

    private void ProbeTcp(IPAddress address)
    {
        using var socket = new Socket(address.AddressFamily, SocketType.Stream, ProtocolType.Tcp);
        using var timeout = new CancellationTokenSource(_options.ConnectTimeout);
        try
        {
            socket.ConnectAsync(new IPEndPoint(address, _options.Port), timeout.Token).AsTask().GetAwaiter().GetResult();
        }
        catch (Exception ex) when (ex is SocketException or OperationCanceledException)
        {
            throw new BackupTargetException(BackupError.Unreachable,
                $"Couldn't reach {address} on port {_options.Port} within {_options.ConnectTimeout.TotalSeconds:0} seconds.", ex);
        }
    }

    private static string Dialect(SMB2Dialect dialect) => dialect switch
    {
        SMB2Dialect.SMB202 => "SMB 2.0.2",
        SMB2Dialect.SMB210 => "SMB 2.1",
        SMB2Dialect.SMB300 => "SMB 3.0",
        SMB2Dialect.SMB302 => "SMB 3.0.2",
        SMB2Dialect.SMB311 => "SMB 3.1.1",
        _ => "SMB",
    };

    private static FieldInfo? Private(string name) => typeof(SMB2Client).GetField(name, BindingFlags.NonPublic | BindingFlags.Instance);

    /// <summary>SMB2 client with 3.1.1 on, DFS referrals off, and a connection to a given port.</summary>
    /// <param name="responseTimeoutMilliseconds">How long to wait for each response.</param>
    private sealed class ConnectingClient(int responseTimeoutMilliseconds)
        : SMB2Client(responseTimeoutMilliseconds, enableSMB311Support: true, resolveDfsNamespace: false)
    {
        public bool ConnectTo(IPAddress address, int port) => Connect(address, SMBTransportType.DirectTCPTransport, port);
    }

    /// <summary>Writes a file in chunks of the server's maximum write size.</summary>
    private sealed class WriteStream(SmbBackupTarget target, object handle, string name) : Stream
    {
        private readonly byte[] _buffer = new byte[Math.Max(64 * 1024, (int)Math.Min(target.Store.MaxWriteSize, 1u << 20))];
        private int _buffered;
        private long _offset;
        private bool _closed;

        public override bool CanRead => false;

        public override bool CanSeek => false;

        public override bool CanWrite => true;

        public override long Length => throw new NotSupportedException();

        public override long Position
        {
            get => _offset + _buffered;
            set => throw new NotSupportedException();
        }

        public override void Write(byte[] buffer, int offset, int count) => Write(buffer.AsSpan(offset, count));

        public override void Write(ReadOnlySpan<byte> buffer)
        {
            while (buffer.Length > 0)
            {
                var take = Math.Min(buffer.Length, _buffer.Length - _buffered);
                buffer[..take].CopyTo(_buffer.AsSpan(_buffered));
                _buffered += take;
                buffer = buffer[take..];
                if (_buffered == _buffer.Length)
                {
                    Send();
                }
            }
        }

        public override void Flush() => Send();

        public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

        public override void SetLength(long value) => throw new NotSupportedException();

        protected override void Dispose(bool disposing)
        {
            if (disposing && !_closed)
            {
                _closed = true;
                try
                {
                    Send();
                    Check(target.Store.FlushFileBuffers(handle), $"finish {name}");
                }
                finally
                {
                    target.Store.CloseFile(handle);
                }
            }

            base.Dispose(disposing);
        }

        private void Send()
        {
            var sent = 0;
            while (sent < _buffered)
            {
                var chunk = _buffer.AsSpan(sent, _buffered - sent).ToArray();
                Check(target.Store.WriteFile(out var written, handle, _offset, chunk), $"write {name}");
                if (written <= 0)
                {
                    throw new BackupTargetException(BackupError.Failed, $"The server accepted no data for {name}.");
                }

                sent += written;
                _offset += written;
            }

            _buffered = 0;
        }
    }

    /// <summary>Reads a file in chunks of the server's maximum read size.</summary>
    private sealed class ReadStream(SmbBackupTarget target, object handle, string name) : Stream
    {
        private readonly int _chunk = Math.Max(64 * 1024, (int)Math.Min(target.Store.MaxReadSize, 1u << 20));
        private long _offset;
        private bool _closed;

        public override bool CanRead => true;

        public override bool CanSeek => false;

        public override bool CanWrite => false;

        public override long Length => throw new NotSupportedException();

        public override long Position
        {
            get => _offset;
            set => throw new NotSupportedException();
        }

        public override int Read(byte[] buffer, int offset, int count) => Read(buffer.AsSpan(offset, count));

        public override int Read(Span<byte> buffer)
        {
            var status = target.Store.ReadFile(out var data, handle, _offset, Math.Min(buffer.Length, _chunk));
            if (status == NTStatus.STATUS_END_OF_FILE || (status == NTStatus.STATUS_SUCCESS && (data is null || data.Length == 0)))
            {
                return 0;
            }

            Check(status, $"read {name}");
            data.CopyTo(buffer);
            _offset += data.Length;
            return data.Length;
        }

        public override void Flush()
        {
        }

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

        public override void SetLength(long value) => throw new NotSupportedException();

        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();

        protected override void Dispose(bool disposing)
        {
            if (disposing && !_closed)
            {
                _closed = true;
                target.Store.CloseFile(handle);
            }

            base.Dispose(disposing);
        }
    }
}
