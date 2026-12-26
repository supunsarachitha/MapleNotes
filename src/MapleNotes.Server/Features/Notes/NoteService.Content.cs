using System.Security.Cryptography;
using System.Text;
using MapleNotes.Server.Domain;
using MapleNotes.Server.Features.Attachments;
using MapleNotes.Server.Features.Encryption;
using MapleNotes.Server.Features.EndToEnd;
using MapleNotes.Server.Infrastructure.Crypto;
using MapleNotes.Server.Infrastructure.Web;
using Microsoft.EntityFrameworkCore;

namespace MapleNotes.Server.Features.Notes;

// Note text: mapping to the API form, decrypting, encrypting, validating, moods and attachments.
public sealed partial class NoteService
{
    /// <summary>
    /// Maps a loaded note, with its tags and attachments, to its API form: decrypted when the server encrypted it, as
    /// stored when the browser did.
    /// </summary>
    /// <param name="note">A note loaded with <c>Tags</c> and <c>Attachments</c>.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The API representation.</returns>
    internal async Task<NoteResponse> ToResponseAsync(Note note, CancellationToken cancellationToken)
    {
        var endToEnd = note.Scheme == ContentScheme.EndToEnd;
        return new(
            note.Id,
            endToEnd ? null : await ReadContentAsync(note, cancellationToken),
            note.IsPinned,
            note.ArchivedAtUtc is not null,
            note.CreatedAtUtc,
            note.UpdatedAtUtc,
            note.Tags.Where(t => t.Name is not null).Select(t => t.Name!).Order(StringComparer.Ordinal).ToList(),
            note.Attachments.OrderBy(a => a.CreatedAtUtc).Select(AttachmentResponse.From).ToList(),
            endToEnd ? note.Content : null,
            note.Kind,
            note.DailyDate,
            note.Labels.Select(l => l.Id).Order().ToList(),
            note.TrashedAtUtc,
            endToEnd || note.Mood == NoteMood.None ? null : note.Mood,
            endToEnd ? note.EncryptedMood : null);
    }

    /// <summary>Returns a note's text, decrypting it when necessary.</summary>
    /// <param name="note">The note.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The Markdown text, or <see cref="UnreadablePlaceholder"/> when the ciphertext is damaged.</returns>
    internal async Task<string> ReadContentAsync(Note note, CancellationToken cancellationToken)
    {
        if (note.Scheme == ContentScheme.None)
        {
            return Encoding.UTF8.GetString(note.Content);
        }

        if (note.Scheme == ContentScheme.EndToEnd)
        {
            return EndToEndPlaceholder;
        }

        try
        {
            return NoteCipher.Decrypt(await keys.GetKeyAsync(note.UserId, cancellationToken), note.UserId, note.Id, note.Content);
        }
        catch (CryptographicException ex)
        {
            logger.LogError(ex, "Note {NoteId} could not be decrypted.", note.Id);
            return UnreadablePlaceholder;
        }
    }

    /// <summary>Replaces a loaded note's text and tags with plain text, protected according to the owner's mode.</summary>
    /// <param name="note">The note, loaded with its tags.</param>
    /// <param name="content">The Markdown text.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>A task that completes when the note is updated in memory (the caller saves).</returns>
    /// <param name="mood">The decrypted mood, when the browser sends one.</param>
    internal async Task ApplyPlainTextAsync(Note note, string content, CancellationToken cancellationToken, NoteMood? mood = null)
    {
        await SetContentAsync(note, content, cancellationToken);
        SetPlainMood(note, mood ?? NoteMood.None, lenient: true);
        await SetTagsAsync(note, content, cancellationToken);
    }

    /// <summary>Replaces a loaded note's text and tags with the browser's ciphertext and blind tags.</summary>
    /// <param name="note">The note, loaded with its tags.</param>
    /// <param name="encrypted">The encrypted text and tags.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>A task that completes when the note is updated in memory (the caller saves).</returns>
    internal async Task ApplyEncryptedAsync(Note note, EncryptedNote encrypted, CancellationToken cancellationToken)
    {
        SetEncryptedContent(note, encrypted);
        SetEncryptedMood(note, encrypted.Mood);
        await SetEncryptedTagsAsync(note, encrypted.Tags, cancellationToken);
    }

    /// <summary>Loads notes with their attachments, tags and labels.</summary>
    /// <param name="notes">The notes to load.</param>
    /// <returns>The query including details.</returns>
    internal static IQueryable<Note> WithDetails(IQueryable<Note> notes) =>
        notes.Include(n => n.Attachments).Include(n => n.Tags).Include(n => n.Labels).AsSplitQuery();

    /// <summary>Kinds whose text has a fixed shape, which never change kind (<see cref="NoteKindInfo.FixedShape"/>).</summary>
    private static bool IsFixedKind(NoteKind kind) => NoteKinds.Of(kind).FixedShape;

    private static bool Matches(NoteResponse note, string search) =>
        note.Content?.Contains(search, StringComparison.OrdinalIgnoreCase) == true
        || note.Attachments.Any(a => a.FileName?.Contains(search, StringComparison.OrdinalIgnoreCase) == true);

    private static string ValidateContent(string? content, int attachmentCount)
    {
        content ??= string.Empty;
        if (content.Length > MaxContentLength)
        {
            throw new ApiValidationException("content", $"A note can be at most {MaxContentLength:N0} characters long.");
        }

        if (string.IsNullOrWhiteSpace(content) && attachmentCount == 0)
        {
            throw new ApiValidationException("content", "Write something or attach a file.");
        }

        return content;
    }

    private async Task SetContentAsync(Note note, string content, CancellationToken cancellationToken)
    {
        var scheme = ContentSchemes.ForPlainText(await keys.GetModeAsync(note.UserId, cancellationToken));
        note.Content = scheme == ContentScheme.Server
            ? NoteCipher.Encrypt(await keys.GetKeyAsync(note.UserId, cancellationToken), note.UserId, note.Id, content)
            : Encoding.UTF8.GetBytes(content);
        note.Scheme = scheme;
    }

    private async Task RequireEndToEndAsync(Guid userId, CancellationToken cancellationToken)
    {
        if (await keys.GetModeAsync(userId, cancellationToken) != EncryptionMode.EndToEnd)
        {
            throw new ApiProblemException(
                StatusCodes.Status409Conflict,
                "This account does not use end-to-end encryption.",
                "Send the note as plain text; the server protects it according to the account's settings.");
        }
    }

    private static void SetEncryptedContent(Note note, EncryptedNote encrypted)
    {
        if (!EndToEndContent.IsEnvelope(encrypted.Content, EndToEndContent.MaxNoteEnvelopeBytes))
        {
            throw new ApiValidationException("encrypted.content", "This is not encrypted note text.");
        }

        note.Content = encrypted.Content;
        note.Scheme = ContentScheme.EndToEnd;
    }

    /// <summary>
    /// Sets the mood of a note whose text is plain (or encrypted by the server): the given one, or, when the request
    /// leaves it out, the one it had. An end-to-end mood the note had cannot be read here, so it is dropped.
    /// </summary>
    /// <param name="note">The note, with its kind set.</param>
    /// <param name="mood">The mood, or null to keep it.</param>
    /// <param name="lenient">For restores and conversions: a mood a note of its kind cannot have is dropped rather than refused.</param>
    /// <exception cref="ApiValidationException">An unknown mood, or a mood on a todo list or habit.</exception>
    private static void SetPlainMood(Note note, NoteMood? mood, bool lenient = false)
    {
        if (mood is { } wanted)
        {
            if (!Enum.IsDefined(wanted))
            {
                throw new ApiValidationException("mood", "This is not a mood.");
            }

            if (wanted != NoteMood.None && !NoteMoods.Allowed(note.Kind) && !lenient)
            {
                throw new ApiValidationException("mood", NoteKinds.MoodMessage);
            }

            note.Mood = wanted;
        }

        note.EncryptedMood = null;
        if (!NoteMoods.Allowed(note.Kind))
        {
            note.Mood = NoteMood.None;
        }
    }

    /// <summary>
    /// Sets the mood of an end-to-end note: the browser's envelope, or, when it sends none (a browser from before
    /// moods), the one the note had. The plain mood is cleared, so the server keeps no readable copy.
    /// </summary>
    /// <param name="note">The note, with its kind set.</param>
    /// <param name="envelope">The encrypted mood, or null to keep it.</param>
    /// <exception cref="ApiValidationException">The envelope is malformed.</exception>
    /// <remarks>The server cannot see which mood it is, so a todo list or habit simply keeps none.</remarks>
    private static void SetEncryptedMood(Note note, byte[]? envelope)
    {
        if (envelope is not null)
        {
            if (!EndToEndContent.IsEnvelope(envelope, EndToEndContent.MaxMoodEnvelopeBytes))
            {
                throw new ApiValidationException("encrypted.mood", "This is not an encrypted mood.");
            }

            note.EncryptedMood = envelope;
        }

        note.Mood = NoteMood.None;
        if (!NoteMoods.Allowed(note.Kind))
        {
            note.EncryptedMood = null;
        }
    }

    private async Task AttachAsync(Note note, IReadOnlyCollection<Guid> attachmentIds, CancellationToken cancellationToken)
    {
        if (attachmentIds.Count == 0)
        {
            return;
        }

        var ids = attachmentIds.Distinct().ToList();
        var uploads = await db.Attachments
            .Where(a => ids.Contains(a.Id) && a.UserId == note.UserId && a.NoteId == null)
            .ToListAsync(cancellationToken);
        if (uploads.Count != ids.Count)
        {
            throw new ApiValidationException("attachmentIds", "One or more files do not exist or are already attached to another note.");
        }

        note.Attachments.AddRange(uploads);
    }
}
