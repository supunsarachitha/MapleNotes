using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
using MapleNotes.Server.Features.Backup;
using MapleNotes.Server.Tests.TestSupport;
using SMBLibrary;
using SMBLibrary.Authentication.GSSAPI;
using SMBLibrary.Authentication.NTLM;
using SMBLibrary.Server;

namespace MapleNotes.Server.Tests.Backup;

/// <summary>
/// The SMB target over the real protocol, against SMBLibrary's own server running in-process on loopback (the only
/// place the local-network rule is relaxed, through <see cref="SmbTargetOptions"/>). No network device is contacted.
/// </summary>
public sealed class SmbTargetIntegrationTests : IDisposable
{
    private const string User = "maple-backup";
    private const string Secret = "correct-horse-battery";

    private readonly InMemorySmbStore _store = new();
    private readonly SMBServer _server;
    private readonly SmbTargetOptions _options;
    private readonly SigningRequiredProxy _proxy;
    private readonly int _serverPort;

    public SmbTargetIntegrationTests()
    {
        var port = FreePort();
        var shares = new SMBShareCollection { new FileSystemShare("backups", _store) };
        var authentication = new IndependentNTLMAuthenticationProvider(account => account == User ? Secret : null!);
        _server = new SMBServer(shares, new GSSProvider(authentication));
        // The overload with a port is not public (445 needs root); a test may reach it.
        typeof(SMBServer).GetMethod("Start", BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic,
                [typeof(IPAddress), typeof(SMBTransportType), typeof(int), typeof(bool), typeof(bool), typeof(bool), typeof(TimeSpan?)])!
            .Invoke(_server, [IPAddress.Loopback, SMBTransportType.DirectTCPTransport, port, false, true, true, null]);
        _serverPort = port;
        _proxy = new SigningRequiredProxy(port);
        _options = new SmbTargetOptions { Port = _proxy.Port, AllowAddress = IPAddress.IsLoopback, ResponseTimeout = TimeSpan.FromSeconds(10) };
    }

    public void Dispose()
    {
        _proxy.Dispose();
        _server.Stop();
    }

    [Fact]
    public void A_server_that_would_neither_sign_nor_encrypt_is_refused()
    {
        // SMBLibrary's server offers SMB 3.0 with signing enabled but not required: the client would not sign.
        var direct = new SmbTargetOptions { Port = _serverPort, AllowAddress = IPAddress.IsLoopback };
        using var target = new SmbBackupTarget(Connection(), Secret, direct);

        var error = Assert.Throws<BackupTargetException>(target.EnsureFolder);

        Assert.Equal(BackupError.NotSigned, error.Code);
        Assert.Empty(_store.Files);
    }

    [Fact]
    public void A_backup_target_writes_renames_lists_reads_and_deletes_over_signed_smb()
    {
        using var target = Open();

        target.EnsureFolder();
        Assert.Equal("SMB 3.0 · signed", target.Protection);

        var content = RandomNumberGenerator.GetBytes(3 * 1024 * 1024 + 123); // several write chunks
        using (var file = target.Create("archive.tar.partial"))
        {
            file.Write(content);
        }

        target.Rename("archive.tar.partial", "archive.tar");
        Assert.Equal([@"nightly\archive.tar"], _store.Files.Keys);
        var listed = target.List();
        Assert.Equal(("archive.tar", content.LongLength), (listed.Single().Name, listed.Single().Size));

        using (var read = target.OpenRead("archive.tar"))
        using (var copy = new MemoryStream())
        {
            read.CopyTo(copy);
            Assert.Equal(content, copy.ToArray());
        }

        Assert.Equal(10L << 30, target.FreeBytes());
        target.Delete("archive.tar");
        Assert.Empty(target.List());
        Assert.Empty(_store.Files);
    }

    [Fact]
    public void A_whole_backup_archive_goes_over_smb_and_reads_back_identical()
    {
        using var source = new TempDirectory();
        var files = Enumerable.Range(0, 5).Select(i =>
        {
            var path = source.File($"f{i}.bin");
            File.WriteAllBytes(path, RandomNumberGenerator.GetBytes(200_000 * (i + 1)));
            return new BackupSourceFile($"attachments/f{i}.bin", path);
        }).ToList();
        using var target = Open();
        target.EnsureFolder();

        BackupArchiveResult written;
        using (var output = target.Create("a.tar"))
        {
            written = BackupArchiveWriter.Write(output, files, "1.0.0", "abcd1234", DateTime.UtcNow, TimeProvider.System, (_, _) => { }, CancellationToken.None);
        }

        using var input = target.OpenRead("a.tar");
        var (sha, length) = BackupArchiveWriter.Hash(input, _ => { }, CancellationToken.None);
        Assert.Equal((written.Sha256, written.Bytes), (sha, length));
        Assert.Equal(written.Sha256, Convert.ToHexStringLower(SHA256.HashData(_store.Files[@"nightly\a.tar"])));
    }

    [Fact]
    public void A_wrong_password_is_a_login_failure()
    {
        using var target = new SmbBackupTarget(Connection(), "wrong", _options);
        Assert.Equal(BackupError.LoginFailed, Assert.Throws<BackupTargetException>(target.EnsureFolder).Code);
    }

    [Fact]
    public void A_missing_share_names_the_shares_the_account_can_open()
    {
        using var target = new SmbBackupTarget(Connection() with { Share = "nope" }, Secret, _options);
        var error = Assert.Throws<BackupTargetException>(target.EnsureFolder);
        Assert.Equal(BackupError.NoSuchShare, error.Code);
        Assert.Contains("\"nope\"", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void An_account_that_cannot_write_or_delete_says_so()
    {
        _store.DenyWrites = true;
        using (var target = Open())
        {
            Assert.Equal(BackupError.AccessDenied, Assert.Throws<BackupTargetException>(target.EnsureFolder).Code);
        }

        _store.DenyWrites = false;
        _store.DenyDeletes = true;
        using (var target = Open())
        {
            target.EnsureFolder();
            using (var file = target.Create("x"))
            {
                file.Write([1, 2, 3]);
            }

            Assert.Equal(BackupError.AccessDenied, Assert.Throws<BackupTargetException>(() => target.Delete("x")).Code);
        }
    }

    [Fact]
    public void Nothing_listening_is_unreachable_within_the_connect_limit()
    {
        var closed = new SmbTargetOptions { Port = FreePort(), AllowAddress = IPAddress.IsLoopback, ConnectTimeout = TimeSpan.FromSeconds(2) };
        using var target = new SmbBackupTarget(Connection(), Secret, closed);
        var error = Assert.Throws<BackupTargetException>(target.EnsureFolder);
        Assert.Equal(BackupError.Unreachable, error.Code);
        Assert.Contains("127.0.0.1 on port", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void The_local_network_rule_applies_before_connecting()
    {
        using var strict = new SmbBackupTarget(Connection(), Secret, new SmbTargetOptions { Port = _proxy.Port });
        Assert.Equal(BackupError.NotOnLan, Assert.Throws<BackupTargetException>(strict.EnsureFolder).Code);
    }

    private SmbBackupTarget Open() => new(Connection(), Secret, _options);

    private static BackupConnection Connection() => new("127.0.0.1", "backups", "nightly", User, "");

    private static int FreePort()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        return ((IPEndPoint)listener.LocalEndpoint).Port;
    }

    /// <summary>
    /// Sits between the client and SMBLibrary's server and sets "signing required" in the server's negotiate reply, as a
    /// NAS with SMB signing switched on sends it. The reply to negotiate is never signed, so the change is invisible to
    /// both ends; the server then signs every reply because the client signs every request.
    /// </summary>
    private sealed class SigningRequiredProxy : IDisposable
    {
        private const int SecurityModeOffset = 4 + 64 + 2; // NetBIOS length, SMB2 header, StructureSize
        private readonly TcpListener _listener = new(IPAddress.Loopback, 0);
        private readonly CancellationTokenSource _stop = new();

        public SigningRequiredProxy(int serverPort)
        {
            _listener.Start();
            _ = Task.Run(async () =>
            {
                while (!_stop.IsCancellationRequested)
                {
                    TcpClient client;
                    try
                    {
                        client = await _listener.AcceptTcpClientAsync(_stop.Token);
                    }
                    catch (Exception ex) when (ex is OperationCanceledException or ObjectDisposedException or SocketException)
                    {
                        return;
                    }

                    _ = Task.Run(() => RelayAsync(client, serverPort));
                }
            });
        }

        public int Port => ((IPEndPoint)_listener.LocalEndpoint).Port;

        public void Dispose()
        {
            _stop.Cancel();
            _listener.Stop();
        }

        private async Task RelayAsync(TcpClient client, int serverPort)
        {
            using (client)
            using (var server = new TcpClient())
            {
                await server.ConnectAsync(IPAddress.Loopback, serverPort, _stop.Token);
                var toServer = client.GetStream().CopyToAsync(server.GetStream(), _stop.Token);
                var toClient = MarkFirstReplyAsync(server.GetStream(), client.GetStream());
                await Task.WhenAny(toServer, toClient);
            }
        }

        private async Task MarkFirstReplyAsync(Stream from, Stream to)
        {
            try
            {
                var header = new byte[4];
                await from.ReadExactlyAsync(header, _stop.Token);
                var length = (header[1] << 16) | (header[2] << 8) | header[3];
                var message = new byte[4 + length];
                header.CopyTo(message, 0);
                await from.ReadExactlyAsync(message.AsMemory(4), _stop.Token);
                message[SecurityModeOffset] |= 0x02; // SMB2_NEGOTIATE_SIGNING_REQUIRED
                await to.WriteAsync(message, _stop.Token);
                await from.CopyToAsync(to, _stop.Token);
            }
            catch (Exception ex) when (ex is IOException or OperationCanceledException or EndOfStreamException or ObjectDisposedException)
            {
                // Connection closed.
            }
        }
    }
}
