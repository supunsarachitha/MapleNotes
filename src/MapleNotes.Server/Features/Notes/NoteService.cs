using MapleNotes.Server.Features.EndToEnd;
using MapleNotes.Server.Features.Storage;
using MapleNotes.Server.Infrastructure.Crypto;
using MapleNotes.Server.Infrastructure.Persistence;
using MapleNotes.Server.Infrastructure.Storage;

namespace MapleNotes.Server.Features.Notes;

/// <summary>
/// Creates, reads, updates, archives, labels, trashes and deletes notes. Every operation is scoped to the owner, and note
/// text is encrypted or decrypted transparently according to the owner's encryption mode and each note's scheme.
/// </summary>
/// <param name="db">Database context.</param>
/// <param name="keys">Per-request data keys.</param>
/// <param name="store">Attachment file store.</param>
/// <param name="quota">The storage limit per account.</param>
/// <param name="time">Clock.</param>
/// <param name="logger">Logger.</param>
public sealed partial class NoteService(
    MapleDbContext db, UserContentKeys keys, AttachmentStore store, StorageQuota quota, TimeProvider time, ILogger<NoteService> logger)
{
    /// <summary>Maximum note length in characters.</summary>
    public const int MaxContentLength = 100_000;

    /// <summary>Default page size.</summary>
    public const int DefaultPageSize = 20;

    /// <summary>Largest page size.</summary>
    public const int MaxPageSize = 100;

    /// <summary>The most IDs <see cref="FindExistingAsync"/> answers at a time.</summary>
    public const int MaxImportIds = 500;

    /// <summary>Shown in place of a note whose text cannot be decrypted (damaged data).</summary>
    public const string UnreadablePlaceholder = "⚠️ This note could not be decrypted. Its stored data may be damaged.";

    /// <summary>Stands in for the text of an end-to-end encrypted note, which only the owner's browser can read.</summary>
    public const string EndToEndPlaceholder = "🔒 This note is end-to-end encrypted.";

    // Search decrypts notes in memory, scanning in batches. One request scans at most this many notes, then returns
    // what it found with a cursor so the client can continue: response time stays bounded on large accounts.
    private const int SearchBatchSize = 200;
    private const int SearchScanLimit = 5_000;
}
