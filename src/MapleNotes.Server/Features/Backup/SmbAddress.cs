using System.Net;
using System.Net.Sockets;
using System.Text.RegularExpressions;

namespace MapleNotes.Server.Features.Backup;

/// <summary>A share address as typed: server, share and an optional folder.</summary>
/// <param name="Host">Server name or IP address.</param>
/// <param name="Share">Share name.</param>
/// <param name="Folder">Folder inside the share, with <c>/</c> between levels; empty for none.</param>
public sealed partial record SmbAddress(string Host, string Share, string Folder)
{
    /// <summary>Longest share address accepted, in characters.</summary>
    public const int MaxLength = 400;

    /// <summary>
    /// Reads <c>\\server\share\folder</c>, <c>//server/share/folder</c> or <c>smb://server/share/folder</c>, and joins
    /// an extra folder typed separately.
    /// </summary>
    /// <param name="address">The address.</param>
    /// <param name="extraFolder">A folder typed in its own field, appended to the address's folder.</param>
    /// <param name="parsed">The parts.</param>
    /// <param name="error">Why it cannot be used, in a sentence.</param>
    /// <returns>True when it can be used.</returns>
    public static bool TryParse(string? address, string? extraFolder, out SmbAddress parsed, out string error)
    {
        parsed = new SmbAddress("", "", "");
        var text = (address ?? "").Trim();
        if (text.Length == 0 || text.Length > MaxLength || text.Any(char.IsControl))
        {
            error = "Type the share address, like \\\\nas\\backups or //192.168.1.20/backups.";
            return false;
        }

        if (text.StartsWith("smb:", StringComparison.OrdinalIgnoreCase))
        {
            text = text[4..];
        }

        var parts = text.Replace('\\', '/').Split('/', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (parts.Length == 0)
        {
            error = "Type the share address, like \\\\nas\\backups or //192.168.1.20/backups.";
            return false;
        }

        var host = parts[0];
        if (host.Contains(':', StringComparison.Ordinal) && !IPAddress.TryParse(host.Trim('[', ']'), out _))
        {
            error = "Leave out the port: Maple Notes always connects to port 445.";
            return false;
        }

        host = host.Trim('[', ']');
        if (!IPAddress.TryParse(host, out _) && !HostName().IsMatch(host))
        {
            error = $"\"{host}\" is not a server name or IP address.";
            return false;
        }

        if (parts.Length < 2)
        {
            error = $"Add the share name after the server, like \\\\{host}\\backups.";
            return false;
        }

        var folders = parts.Skip(2).Concat((extraFolder ?? "").Replace('\\', '/').Split('/', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            .ToList();
        if (!IsName(parts[1]) || folders.Any(f => !IsName(f)))
        {
            error = "Names in the address may not contain : * ? \" < > | or be \".\" or \"..\".";
            return false;
        }

        parsed = new SmbAddress(host, parts[1], string.Join('/', folders));
        error = "";
        return true;
    }

    private static bool IsName(string name) =>
        name.Length is > 0 and <= 255 && name is not ("." or "..") && name.IndexOfAny([':', '*', '?', '"', '<', '>', '|']) < 0
        && !name.Any(char.IsControl);

    [GeneratedRegex(@"^(?=.{1,253}$)[A-Za-z0-9]([A-Za-z0-9-]{0,62})(\.[A-Za-z0-9]([A-Za-z0-9-]{0,62}))*\.?$", RegexOptions.CultureInvariant)]
    private static partial Regex HostName();
}

/// <summary>
/// Keeps backups on the local network: the share's address must be private (10/8, 172.16/12, 192.168/16 or
/// fc00::/7). Loopback, link-local (cloud metadata at 169.254.169.254), carrier-grade NAT, public and multicast
/// addresses are refused. A name is resolved once and the connection goes to that address, so a name that answers
/// differently later (DNS rebinding) cannot move the connection.
/// </summary>
public static class LanGuard
{
    /// <summary>Whether an address is on a private local network.</summary>
    /// <param name="address">The address.</param>
    /// <returns>True when a backup may connect to it.</returns>
    public static bool IsLan(IPAddress address)
    {
        if (address.IsIPv4MappedToIPv6)
        {
            address = address.MapToIPv4();
        }

        var b = address.GetAddressBytes();
        return address.AddressFamily switch
        {
            AddressFamily.InterNetwork => b[0] == 10 || (b[0] == 172 && b[1] is >= 16 and <= 31) || (b[0] == 192 && b[1] == 168),
            AddressFamily.InterNetworkV6 => (b[0] & 0xFE) == 0xFC, // unique local fc00::/7
            _ => false,
        };
    }

    /// <summary>Resolves the share's server to one local-network address.</summary>
    /// <param name="host">Name or address literal.</param>
    /// <param name="allow">Which addresses may be used (normally <see cref="IsLan"/>).</param>
    /// <param name="cancellationToken">Cancels the lookup.</param>
    /// <returns>The address to connect to (IPv4 preferred).</returns>
    /// <exception cref="BackupTargetException">The name does not resolve, or not to a local address.</exception>
    public static async Task<IPAddress> ResolveAsync(string host, Func<IPAddress, bool> allow, CancellationToken cancellationToken)
    {
        IPAddress[] addresses;
        if (IPAddress.TryParse(host, out var literal))
        {
            addresses = [literal];
        }
        else
        {
            try
            {
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
                timeout.CancelAfter(TimeSpan.FromSeconds(5));
                addresses = await Dns.GetHostAddressesAsync(host, timeout.Token);
            }
            catch (Exception ex) when (ex is SocketException or OperationCanceledException && !cancellationToken.IsCancellationRequested)
            {
                throw new BackupTargetException(BackupError.Unreachable,
                    $"Couldn't find a server called \"{host}\". Names ending in .local often don't work inside Docker: try the IP address.", ex);
            }
        }

        if (addresses.Length == 0)
        {
            throw new BackupTargetException(BackupError.Unreachable, $"Couldn't find a server called \"{host}\". Try its IP address.");
        }

        var usable = addresses.Where(allow).OrderBy(a => a.AddressFamily == AddressFamily.InterNetwork ? 0 : 1).FirstOrDefault();
        return usable ?? throw new BackupTargetException(BackupError.NotOnLan,
            $"{(literal is null ? $"\"{host}\" resolves to {addresses[0]}, which" : host)} is not on your local network. " +
            "Backups go only to private addresses (10.x, 172.16–31.x, 192.168.x or fc00::/7).");
    }
}
