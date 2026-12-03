using System.Net;
using MapleNotes.Server.Features.Backup;
using SMBLibrary;

namespace MapleNotes.Server.Tests.Backup;

/// <summary>Share addresses as people type them, the local-network rule, and SMB errors in plain words.</summary>
public sealed class SmbAddressTests
{
    [Theory]
    [InlineData(@"\\nas\backups", null, "nas", "backups", "")]
    [InlineData(@"\\192.168.1.20\backups\maple-notes", null, "192.168.1.20", "backups", "maple-notes")]
    [InlineData("//192.168.1.20/backups/", "maple notes", "192.168.1.20", "backups", "maple notes")]
    [InlineData("smb://nas.home.lan/Backups/a/b", "c", "nas.home.lan", "Backups", "a/b/c")]
    [InlineData("SMB://nas/share", @"\deep\folder\", "nas", "share", "deep/folder")]
    [InlineData(@"  \\[fd00::20]\backups  ", null, "fd00::20", "backups", "")]
    public void Addresses_are_read_in_every_common_form(string address, string? folder, string host, string share, string expectedFolder)
    {
        Assert.True(SmbAddress.TryParse(address, folder, out var parsed, out var error), error);
        Assert.Equal(new SmbAddress(host, share, expectedFolder), parsed);
    }

    [Theory]
    [InlineData("", "Type the share address")]
    [InlineData(@"\\nas", @"Add the share name after the server, like \\nas\backups.")]
    [InlineData("//nas:4450/backups", "Leave out the port")]
    [InlineData(@"\\nas\back*ups", "may not contain")]
    [InlineData(@"\\nas\backups\..\other", "may not contain")]
    [InlineData(@"\\bad_host!\share", "is not a server name or IP address")]
    public void Unusable_addresses_say_why(string address, string message)
    {
        Assert.False(SmbAddress.TryParse(address, null, out _, out var error));
        Assert.Contains(message, error, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("10.0.0.5", true)]
    [InlineData("172.16.0.1", true)]
    [InlineData("172.17.0.1", true)] // the Docker host's bridge gateway: allowed
    [InlineData("172.31.255.255", true)]
    [InlineData("192.168.1.20", true)]
    [InlineData("fd12:3456::1", true)]
    [InlineData("::ffff:192.168.1.20", true)]
    [InlineData("127.0.0.1", false)]
    [InlineData("::1", false)]
    [InlineData("169.254.169.254", false)] // cloud metadata
    [InlineData("100.64.0.1", false)] // carrier-grade NAT
    [InlineData("172.32.0.1", false)]
    [InlineData("8.8.8.8", false)]
    [InlineData("224.0.0.251", false)]
    [InlineData("fe80::1", false)]
    [InlineData("2001:4860:4860::8888", false)]
    [InlineData("0.0.0.0", false)]
    public void Only_private_local_network_addresses_are_allowed(string address, bool allowed) =>
        Assert.Equal(allowed, LanGuard.IsLan(IPAddress.Parse(address)));

    [Fact]
    public async Task Public_and_loopback_literals_are_refused_before_any_connection()
    {
        var publicAddress = await Assert.ThrowsAsync<BackupTargetException>(() => LanGuard.ResolveAsync("8.8.8.8", LanGuard.IsLan, CancellationToken.None));
        var loopback = await Assert.ThrowsAsync<BackupTargetException>(() => LanGuard.ResolveAsync("localhost", LanGuard.IsLan, CancellationToken.None));

        Assert.Equal(BackupError.NotOnLan, publicAddress.Code);
        Assert.Equal(BackupError.NotOnLan, loopback.Code); // a name that resolves to 127.0.0.1 is refused too
        Assert.Contains("resolves to", loopback.Message, StringComparison.Ordinal);
        Assert.Equal(IPAddress.Parse("192.168.1.20"), await LanGuard.ResolveAsync("192.168.1.20", LanGuard.IsLan, CancellationToken.None));
    }

    [Fact]
    public async Task A_target_refuses_a_public_address_without_connecting()
    {
        using var target = new SmbBackupTarget(new BackupConnection("8.8.8.8", "share", "", "user", ""), "pw", new SmbTargetOptions());
        var error = Assert.Throws<BackupTargetException>(target.EnsureFolder);
        Assert.Equal(BackupError.NotOnLan, error.Code);
        await Task.CompletedTask;
    }

    [Theory]
    [InlineData(NTStatus.STATUS_LOGON_FAILURE, BackupError.LoginFailed)]
    [InlineData(NTStatus.STATUS_ACCOUNT_DISABLED, BackupError.LoginFailed)]
    [InlineData(NTStatus.STATUS_PASSWORD_EXPIRED, BackupError.LoginFailed)]
    [InlineData(NTStatus.STATUS_ACCESS_DENIED, BackupError.AccessDenied)]
    [InlineData(NTStatus.STATUS_BAD_NETWORK_NAME, BackupError.NoSuchShare)]
    [InlineData(NTStatus.STATUS_DISK_FULL, BackupError.NoSpace)]
    [InlineData(NTStatus.STATUS_OBJECT_PATH_NOT_FOUND, BackupError.Failed)]
    public void Smb_errors_become_plain_reasons(NTStatus status, BackupError code)
    {
        var (mapped, message) = SmbBackupTarget.Explain(status, "create maple.tar");
        Assert.Equal(code, mapped);
        Assert.DoesNotContain("STATUS_", code == BackupError.Failed ? "" : message, StringComparison.Ordinal);
    }

    [Fact]
    public void Archive_size_messages_read_naturally()
    {
        Assert.Equal("2.6 GB", BackupRunner.Size(2_800_000_000));
        Assert.Equal("640 MB", BackupRunner.Size(640L << 20));
        Assert.Equal("12 KB", BackupRunner.Size(12 << 10));
        Assert.Equal("900 bytes", BackupRunner.Size(900));
    }
}
