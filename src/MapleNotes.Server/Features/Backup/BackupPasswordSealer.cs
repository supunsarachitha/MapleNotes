using System.Security.Cryptography;
using System.Text;
using MapleNotes.Server.Infrastructure.Crypto;

namespace MapleNotes.Server.Features.Backup;

/// <summary>
/// Seals the share's password at rest with AES-256-GCM (<see cref="AeadEnvelope"/>) under
/// <see cref="KeyMaterial.BackupTargetKey"/>, a key of its own derived from the master key, like authenticator secrets.
/// The envelope is bound to this instance's tag, the server, the share and the username, so a password saved for one
/// server cannot be opened for another even by someone who edits the database.
/// </summary>
public static class BackupPasswordSealer
{
    private const byte KeyVersion = 1;

    /// <summary>Seals a password.</summary>
    /// <param name="keys">Key hierarchy.</param>
    /// <param name="tag">This instance's backup tag.</param>
    /// <param name="connection">Where the password is for.</param>
    /// <param name="password">The password.</param>
    /// <returns>The envelope, base64.</returns>
    public static string Seal(KeyMaterial keys, string tag, BackupConnection connection, string password) =>
        Convert.ToBase64String(AeadEnvelope.Seal(keys.BackupTargetKey, KeyVersion, Encoding.UTF8.GetBytes(password), Context(tag, connection)));

    /// <summary>Opens a sealed password.</summary>
    /// <param name="keys">Key hierarchy.</param>
    /// <param name="tag">This instance's backup tag.</param>
    /// <param name="connection">Where it is used; must be where it was sealed for.</param>
    /// <param name="sealedPassword">The envelope, base64.</param>
    /// <returns>The password, or null when it does not open (another server, or tampered).</returns>
    public static string? Open(KeyMaterial keys, string tag, BackupConnection connection, string sealedPassword)
    {
        try
        {
            return Encoding.UTF8.GetString(AeadEnvelope.Open(keys.BackupTargetKey, Convert.FromBase64String(sealedPassword), Context(tag, connection)));
        }
        catch (Exception ex) when (ex is CryptographicException or FormatException)
        {
            return null;
        }
    }

    /// <summary>Whether a saved password may be used for a connection: same server, share and username.</summary>
    /// <param name="saved">Where it was saved for.</param>
    /// <param name="wanted">Where it would be used.</param>
    /// <returns>True when it may.</returns>
    public static bool SameCredentialTarget(BackupConnection saved, BackupConnection wanted) =>
        string.Equals(saved.Host, wanted.Host, StringComparison.OrdinalIgnoreCase)
        && string.Equals(saved.Share, wanted.Share, StringComparison.OrdinalIgnoreCase)
        && string.Equals(saved.Username, wanted.Username, StringComparison.Ordinal);

    private static byte[] Context(string tag, BackupConnection c) =>
        Encoding.UTF8.GetBytes($"maple-notes/v1/backup-smb/{tag}/{c.Host.ToLowerInvariant()}/{c.Share.ToLowerInvariant()}/{c.Username}");
}
