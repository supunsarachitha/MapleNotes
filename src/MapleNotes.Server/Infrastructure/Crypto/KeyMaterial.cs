using System.Security.Cryptography;
using System.Text;

namespace MapleNotes.Server.Infrastructure.Crypto;

/// <summary>
/// The instance key hierarchy, derived from the master key with HKDF-SHA256 (RFC 5869).
/// </summary>
/// <remarks>
/// <code>
/// MAPLE_MASTER_KEY ──HKDF──┬── database key        SQLCipher raw key for maple.db and its backups
///                          ├── key-encryption key  wraps each user's data key (see DataKeyService)
///                          ├── data-protection key wraps the ASP.NET Core Data Protection key ring on disk
///                          ├── prelogin key        pseudo-salts for unknown usernames at prelogin (see AccountService)
///                          ├── two-factor key      seals authenticator secrets and keys recovery-code hashes (see TwoFactorService)
///                          ├── audit key           keys the HMAC hash chain of the audit log (see AuditChain)
///                          ├── attachment key      encrypts attachment files of accounts with encryption off
///                          ├── backup-target key   seals the password of the SMB share backups go to (see BackupPasswordSealer)
///                          └── fingerprint         8 hex characters, safe to log, identifies which key is loaded
/// </code>
/// Every derived key uses its own HKDF "info" label, so learning one derived key reveals nothing about the others
/// or about the master key. The master key itself is not kept in memory after construction.
/// </remarks>
public sealed class KeyMaterial : IDisposable
{
    private static readonly byte[] Salt = "MapleNotes.KeyDerivation"u8.ToArray();

    private readonly byte[] _databaseKey;
    private readonly byte[] _keyEncryptionKey;
    private readonly byte[] _dataProtectionKey;
    private readonly byte[] _preloginKey;
    private readonly byte[] _twoFactorKey;
    private readonly byte[] _auditKey;
    private readonly byte[] _attachmentKey;
    private readonly byte[] _backupTargetKey;

    /// <summary>
    /// Derives all keys from <paramref name="masterKey"/>.
    /// </summary>
    /// <param name="masterKey">The 256-bit master key. It is not retained.</param>
    /// <exception cref="ArgumentException">The master key is not 32 bytes long.</exception>
    public KeyMaterial(ReadOnlySpan<byte> masterKey)
    {
        if (masterKey.Length != MasterKey.SizeBytes)
        {
            throw new ArgumentException($"The master key must be {MasterKey.SizeBytes} bytes.", nameof(masterKey));
        }

        _databaseKey = Derive(masterKey, "maple-notes/v1/database", 32);
        _keyEncryptionKey = Derive(masterKey, "maple-notes/v1/key-encryption", 32);
        _dataProtectionKey = Derive(masterKey, "maple-notes/v1/data-protection", 32);
        _preloginKey = Derive(masterKey, "maple-notes/v1/prelogin", 32);
        _twoFactorKey = Derive(masterKey, "maple-notes/v1/two-factor", 32);
        _auditKey = Derive(masterKey, "maple-notes/v1/audit", 32);
        _attachmentKey = Derive(masterKey, "maple-notes/v1/instance-attachment", 32);
        _backupTargetKey = Derive(masterKey, "maple-notes/v1/backup-target", 32);

        var fingerprint = Derive(masterKey, "maple-notes/v1/fingerprint", 4);
        Fingerprint = Convert.ToHexStringLower(fingerprint);
    }

    /// <summary>Raw 256-bit key for the SQLCipher database.</summary>
    public ReadOnlySpan<byte> DatabaseKey => _databaseKey;

    /// <summary>256-bit key that wraps (encrypts) per-user data keys.</summary>
    public ReadOnlySpan<byte> KeyEncryptionKey => _keyEncryptionKey;

    /// <summary>256-bit key that wraps the Data Protection key ring stored in the data directory.</summary>
    public ReadOnlySpan<byte> DataProtectionKey => _dataProtectionKey;

    /// <summary>
    /// 256-bit HMAC key for the deterministic pseudo-salts that prelogin returns for unknown usernames, so that the
    /// answer looks the same whether or not an account exists (docs/e2ee-spec.md §1).
    /// </summary>
    public ReadOnlySpan<byte> PreloginKey => _preloginKey;

    /// <summary>
    /// 256-bit key that seals each account's authenticator-app secret and keys the HMAC of its two-factor recovery codes,
    /// so a copy of the database alone yields neither (see <c>TwoFactorService</c>).
    /// </summary>
    public ReadOnlySpan<byte> TwoFactorKey => _twoFactorKey;

    /// <summary>
    /// 256-bit HMAC key for the audit log's hash chain, so that someone who can change the database but does not hold
    /// the master key cannot edit or delete entries without the chain showing it (see <c>AuditChain</c>).
    /// </summary>
    public ReadOnlySpan<byte> AuditKey => _auditKey;

    /// <summary>
    /// 256-bit key that encrypts the attachment files of accounts with encryption off
    /// (<see cref="Domain.ContentScheme.Instance"/>). Their notes are protected by the database encryption, but files
    /// live outside the database, so without this key a copy of the disk would reveal them.
    /// </summary>
    public ReadOnlySpan<byte> AttachmentKey => _attachmentKey;

    /// <summary>
    /// 256-bit key that seals the password of the SMB share scheduled backups are written to, so a copy of the database
    /// alone does not reveal it (see <c>BackupPasswordSealer</c>).
    /// </summary>
    public ReadOnlySpan<byte> BackupTargetKey => _backupTargetKey;

    /// <summary>
    /// A short, non-secret identifier of the loaded master key (8 hex characters). Logged at startup so operators
    /// can tell which key an instance runs with without exposing the key.
    /// </summary>
    public string Fingerprint { get; }

    /// <summary>Wipes the derived keys from memory.</summary>
    public void Dispose()
    {
        CryptographicOperations.ZeroMemory(_databaseKey);
        CryptographicOperations.ZeroMemory(_keyEncryptionKey);
        CryptographicOperations.ZeroMemory(_dataProtectionKey);
        CryptographicOperations.ZeroMemory(_preloginKey);
        CryptographicOperations.ZeroMemory(_twoFactorKey);
        CryptographicOperations.ZeroMemory(_auditKey);
        CryptographicOperations.ZeroMemory(_attachmentKey);
        CryptographicOperations.ZeroMemory(_backupTargetKey);
    }

    private static byte[] Derive(ReadOnlySpan<byte> masterKey, string purpose, int length)
    {
        var output = new byte[length];
        HKDF.DeriveKey(HashAlgorithmName.SHA256, masterKey, output, Salt, Encoding.UTF8.GetBytes(purpose));
        return output;
    }
}
