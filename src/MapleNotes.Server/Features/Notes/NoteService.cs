using System.Security.Cryptography;
using System.Text;
using MapleNotes.Server.Domain;
using MapleNotes.Server.Features.Attachments;
using MapleNotes.Server.Features.Encryption;
using MapleNotes.Server.Features.EndToEnd;
using MapleNotes.Server.Features.Storage;
using MapleNotes.Server.Infrastructure.Crypto;
using MapleNotes.Server.Infrastructure.Persistence;
using MapleNotes.Server.Infrastructure.Storage;
using MapleNotes.Server.Infrastructure.Web;
using Microsoft.EntityFrameworkCore;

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
public sealed class NoteService(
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

    /// <summary>Lists one page of the user's notes, newest first.</summary>
    /// <param name="userId">The owner.</param>
    /// <param name="query">Which notes and which page.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The page and the cursor of the next one.</returns>
    /// <exception cref="ApiValidationException">The cursor is invalid.</exception>
    public async Task<NotePageResponse> ListAsync(Guid userId, NoteListQuery query, CancellationToken cancellationToken)
    {
        var limit = Math.Clamp(query.Limit ?? DefaultPageSize, 1, MaxPageSize);
        NoteCursor? cursor = null;
        if (query.Cursor is not null)
        {
            cursor = NoteCursor.TryParse(query.Cursor, out var parsed)
                ? parsed
                : throw new ApiValidationException("cursor", "The cursor is not valid. Start again from the first page.");
        }

        var tag = string.IsNullOrWhiteSpace(query.Tag) ? null : query.Tag.Trim().TrimStart('#').ToLowerInvariant();
        var tagTokens = query.TagTokens ?? [];
        if (tagTokens.Length > EndToEndContent.MaxTagsPerNote || !tagTokens.All(EndToEndContent.IsTagToken))
        {
            throw new ApiValidationException("tagToken", "Tag tokens are 22 base64url characters, at most 100 per request.");
        }

        if (query.CreatedFrom >= query.CreatedBefore)
        {
            throw new ApiValidationException("createdBefore", "The end must be after the start.");
        }

        // Notes with a label set to hide them stay out of Home and Quick notes (the feed and pinned lists), but not out of
        // the label's own page, and not while the account has labels turned off, where they could not be found again.
        var hideLabelled = query.State is NoteState.Feed or NoteState.Pinned && query.Label is null
            && (await db.Users.AsNoTracking().Where(u => u.Id == userId).Select(u => u.Preferences).SingleAsync(cancellationToken)).Labels;
        var filter = new TagFilter(tag, tagTokens, Utc(query.CreatedFrom), Utc(query.CreatedBefore), query.Label, hideLabelled);
        var kinds = ValidateKinds(query.Kinds) ?? [NoteKind.Note];
        var search = string.IsNullOrWhiteSpace(query.Search) ? null : query.Search.Trim();

        if (search is null)
        {
            var page = await LoadBatchAsync(userId, query.State, kinds, filter, cursor, limit + 1, cancellationToken);
            var items = new List<NoteResponse>(Math.Min(page.Count, limit));
            foreach (var note in page.Take(limit))
            {
                items.Add(await ToResponseAsync(note, cancellationToken));
            }

            var next = page.Count > limit ? CursorAfter(page[limit - 1], query.State).Encode() : null;
            return new NotePageResponse(items, next);
        }

        var matches = new List<NoteResponse>(limit);
        var scanned = 0;
        while (true)
        {
            var batch = await LoadBatchAsync(userId, query.State, kinds, filter, cursor, SearchBatchSize, cancellationToken);
            foreach (var note in batch)
            {
                scanned++;
                cursor = CursorAfter(note, query.State);
                var response = await ToResponseAsync(note, cancellationToken);
                if (Matches(response, search))
                {
                    matches.Add(response);
                    if (matches.Count == limit)
                    {
                        return new NotePageResponse(matches, cursor.Value.Encode());
                    }
                }
            }

            if (batch.Count < SearchBatchSize)
            {
                return new NotePageResponse(matches, null);
            }

            if (scanned >= SearchScanLimit)
            {
                return new NotePageResponse(matches, cursor!.Value.Encode());
            }
        }
    }

    /// <summary>Returns one of the user's notes.</summary>
    /// <param name="userId">The owner.</param>
    /// <param name="noteId">The note.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The note, or null when it does not exist or belongs to someone else.</returns>
    public async Task<NoteResponse?> GetAsync(Guid userId, Guid noteId, CancellationToken cancellationToken)
    {
        var note = await WithDetails(db.Notes.AsNoTracking())
            .SingleOrDefaultAsync(n => n.Id == noteId && n.UserId == userId, cancellationToken);
        return note is null ? null : await ToResponseAsync(note, cancellationToken);
    }

    /// <summary>
    /// The version of every active note of the user, newest first, for a device that keeps a copy of all of them. The
    /// version joins the note's revision (bumped by every change to the note itself) with its labels and files, which
    /// change without one.
    /// </summary>
    /// <param name="userId">The owner.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The IDs and versions.</returns>
    public async Task<NoteVersionsResponse> VersionsAsync(Guid userId, CancellationToken cancellationToken)
    {
        var rows = await db.Notes.AsNoTracking()
            .Where(n => n.UserId == userId && n.ArchivedAtUtc == null && n.TrashedAtUtc == null)
            .OrderByDescending(n => n.CreatedAtUtc)
            .ThenByDescending(n => n.Id)
            .Select(n => new { n.Id, n.Revision, Labels = n.Labels.Select(l => l.Id).ToList(), Files = n.Attachments.Select(a => a.Id).ToList() })
            .AsSplitQuery()
            .ToListAsync(cancellationToken);
        return new NoteVersionsResponse(rows.Select(row => new NoteVersionResponse(row.Id, Version(row.Revision, row.Labels, row.Files))).ToList());
    }

    /// <summary>Returns several of the user's notes, in any state; IDs the user does not have are left out.</summary>
    /// <param name="userId">The owner.</param>
    /// <param name="ids">At most <see cref="MaxPageSize"/> note IDs.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The notes, newest first.</returns>
    /// <exception cref="ApiValidationException">Too many IDs.</exception>
    public async Task<IReadOnlyList<NoteResponse>> GetManyAsync(Guid userId, IReadOnlyList<Guid> ids, CancellationToken cancellationToken)
    {
        if (ids.Count > MaxPageSize)
        {
            throw new ApiValidationException("ids", $"Ask for at most {MaxPageSize} notes at a time.");
        }

        var wanted = ids.Distinct().ToList();
        var found = await WithDetails(db.Notes.AsNoTracking().Where(n => n.UserId == userId && wanted.Contains(n.Id)))
            .OrderByDescending(n => n.CreatedAtUtc)
            .ThenByDescending(n => n.Id)
            .ToListAsync(cancellationToken);
        var notes = new List<NoteResponse>(found.Count);
        foreach (var note in found)
        {
            notes.Add(await ToResponseAsync(note, cancellationToken));
        }

        return notes;
    }

    private static string Version(int revision, List<Guid> labels, List<Guid> files)
    {
        var parts = string.Join(',', labels.Order().Select(id => id.ToString("N"))) + ";" + string.Join(',', files.Order().Select(id => id.ToString("N")));
        var digest = SHA256.HashData(Encoding.UTF8.GetBytes(parts));
        return $"{revision}.{Convert.ToHexStringLower(digest.AsSpan(0, 6))}";
    }

    /// <summary>Returns the user's daily note of a day.</summary>
    /// <param name="userId">The owner.</param>
    /// <param name="date">The day.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The note, or null when the day has none.</returns>
    public async Task<NoteResponse?> GetDailyAsync(Guid userId, DateOnly date, CancellationToken cancellationToken)
    {
        var note = await WithDetails(db.Notes.AsNoTracking())
            .SingleOrDefaultAsync(n => n.UserId == userId && n.DailyDate == date, cancellationToken);
        return note is null ? null : await ToResponseAsync(note, cancellationToken);
    }

    /// <summary>Creates a note.</summary>
    /// <remarks>
    /// A note sent with an ID the account already has (the same request sent again, after its answer was lost on the way)
    /// is not created twice: the note the account has is returned unchanged, with <c>Created</c> false.
    /// </remarks>
    /// <param name="userId">The owner.</param>
    /// <param name="request">Text (plain, or encrypted by the browser), attachments and pin state.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The new note, or the one the account already had with this ID.</returns>
    /// <exception cref="ApiValidationException">The text is too long, empty without attachments, malformed when
    /// encrypted, or an attachment ID is not an unattached upload of this user.</exception>
    /// <exception cref="ApiProblemException">The request does not match the account's mode (plain text for an
    /// end-to-end account or the reverse), the chosen ID is taken, or the note does not fit in the account's storage
    /// limit (HTTP 507).</exception>
    public async Task<(NoteResponse Note, bool Created)> CreateAsync(Guid userId, CreateNoteRequest request, CancellationToken cancellationToken)
    {
        if (request.Id is { } chosen && await GetAsync(userId, chosen, cancellationToken) is { } existing)
        {
            return (existing, false);
        }

        ValidateKinds([request.Kind]);
        if (request.DailyDate is { } day)
        {
            if (request.Kind != NoteKind.Note)
            {
                throw new ApiValidationException("dailyDate", "Only timeline notes can be daily notes.");
            }

            if (await db.Notes.AnyAsync(n => n.UserId == userId && n.DailyDate == day, cancellationToken))
            {
                throw DailyNoteExists();
            }
        }

        var attachmentIds = request.AttachmentIds ?? [];
        var now = time.GetUtcNow().UtcDateTime;
        Note note;
        if (request.Encrypted is { } encrypted)
        {
            await RequireEndToEndAsync(userId, cancellationToken);
            if (EndToEndContent.ValidateClientId(request.Id, now) is { } idError)
            {
                throw new ApiValidationException("id", idError);
            }

            if (await db.Notes.AnyAsync(n => n.Id == request.Id, cancellationToken))
            {
                throw NoteIdTaken();
            }

            note = new Note
            {
                Id = request.Id!.Value,
                UserId = userId,
                Kind = request.Kind,
                DailyDate = request.DailyDate,
                IsPinned = request.IsPinned,
                CreatedAtUtc = now,
                UpdatedAtUtc = now,
            };
            SetEncryptedContent(note, encrypted);
            SetEncryptedMood(note, encrypted.Mood);
            await AttachAsync(note, attachmentIds, cancellationToken);
            await SetEncryptedTagsAsync(note, encrypted.Tags, cancellationToken);
        }
        else
        {
            // An ID chosen by the app is optional here; it lets the app send the note again safely.
            if (request.Id is { } plainId)
            {
                if (!EndToEndContent.IsVersion7Id(plainId))
                {
                    throw new ApiValidationException("id", "A note's own ID must be a UUID version 7.");
                }

                if (await db.Notes.AnyAsync(n => n.Id == plainId, cancellationToken))
                {
                    throw NoteIdTaken();
                }
            }

            var content = ValidateContent(request.Content, attachmentIds.Count);
            note = new Note
            {
                Id = request.Id ?? Guid.CreateVersion7(), UserId = userId, Kind = request.Kind, DailyDate = request.DailyDate, IsPinned = request.IsPinned, CreatedAtUtc = now, UpdatedAtUtc = now,
            };
            await SetContentAsync(note, content, cancellationToken);
            SetPlainMood(note, request.Mood);
            await AttachAsync(note, attachmentIds, cancellationToken);
            await SetTagsAsync(note, content, cancellationToken);
        }

        if (request.LabelIds is { Count: > 0 } labelIds)
        {
            await SetLabelsAsync(note, labelIds, cancellationToken);
        }

        db.Notes.Add(note);
        try
        {
            await using var lease = await quota.ClaimAsync(userId, note.Content.Length, cancellationToken);
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException) when (note.DailyDate is not null)
        {
            // Most likely another device started the day's note at the same moment.
            var date = note.DailyDate.Value;
            if (await db.Notes.AsNoTracking().AnyAsync(n => n.UserId == userId && n.DailyDate == date && n.Id != note.Id, cancellationToken))
            {
                throw DailyNoteExists();
            }

            throw;
        }

        return (await ToResponseAsync(note, cancellationToken), true);
    }

    private static ApiProblemException NoteIdTaken() => new(StatusCodes.Status409Conflict, "A note with this ID already exists.");

    /// <summary>Returns which of the given note IDs the account already has.</summary>
    /// <param name="userId">The owner.</param>
    /// <param name="ids">Up to <see cref="MaxImportIds"/> IDs.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The IDs of the account's own notes; other accounts' notes are never revealed.</returns>
    /// <exception cref="ApiValidationException">Too many IDs.</exception>
    public async Task<IReadOnlyList<Guid>> FindExistingAsync(Guid userId, IReadOnlyList<Guid> ids, CancellationToken cancellationToken)
    {
        if (ids.Count > MaxImportIds)
        {
            throw new ApiValidationException("ids", $"Ask about at most {MaxImportIds} IDs at a time.");
        }

        var wanted = ids.Distinct().ToList();
        return await db.Notes.AsNoTracking()
            .Where(n => n.UserId == userId && wanted.Contains(n.Id))
            .Select(n => n.Id)
            .ToListAsync(cancellationToken);
    }

    /// <summary>
    /// Restores a note from an export with its original ID, dates, state, kind, daily date and labels. A note the
    /// account already has is left unchanged, so restoring the same export twice is safe.
    /// </summary>
    /// <param name="userId">The owner.</param>
    /// <param name="request">The note.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>Whether it was restored, and the note.</returns>
    /// <exception cref="ApiValidationException">The content, dates, kind, ID, attachments or labels are not acceptable.</exception>
    /// <exception cref="ApiProblemException">The request does not match the account's mode, (end-to-end) the ID is
    /// used by another account and the note must be encrypted for a new one (409), or the note does not fit in the
    /// account's storage limit (507).</exception>
    public async Task<ImportNoteResponse> ImportAsync(Guid userId, ImportNoteRequest request, CancellationToken cancellationToken)
    {
        ValidateKinds([request.Kind]);
        var now = time.GetUtcNow().UtcDateTime;
        var created = DateTime.SpecifyKind(request.CreatedAtUtc.ToUniversalTime(), DateTimeKind.Utc);
        var updated = DateTime.SpecifyKind(request.UpdatedAtUtc.ToUniversalTime(), DateTimeKind.Utc);
        if (created > now + EndToEndContent.ClientIdTolerance)
        {
            throw new ApiValidationException("createdAtUtc", "A note cannot have been created in the future.");
        }

        // Edit times never lie in the future, nor before the note was created.
        updated = updated > now ? now : updated;
        updated = updated < created ? created : updated;
        if (request.Id is { } requested && await GetAsync(userId, requested, cancellationToken) is { } existing)
        {
            return new ImportNoteResponse(false, existing);
        }

        var taken = request.Id is { } id && await db.Notes.AnyAsync(n => n.Id == id, cancellationToken);
        var attachmentIds = request.AttachmentIds ?? [];
        Note note;
        if (request.Encrypted is { } encrypted)
        {
            await RequireEndToEndAsync(userId, cancellationToken);
            if (EndToEndContent.ValidateImportedId(request.Id, now) is { } idError)
            {
                throw new ApiValidationException("id", idError);
            }

            if (taken)
            {
                throw new ApiProblemException(StatusCodes.Status409Conflict, "This note ID is not available.", "Encrypt the note for a new ID.");
            }

            note = new Note { Id = request.Id!.Value, UserId = userId };
            SetEncryptedContent(note, encrypted);
            await AttachAsync(note, attachmentIds, cancellationToken);
            await SetEncryptedTagsAsync(note, encrypted.Tags, cancellationToken);
        }
        else
        {
            var content = ValidateContent(request.Content, attachmentIds.Count);
            note = new Note { Id = request.Id is { } plainId && !taken ? plainId : Guid.CreateVersion7(), UserId = userId };
            await SetContentAsync(note, content, cancellationToken);
            await AttachAsync(note, attachmentIds, cancellationToken);
            await SetTagsAsync(note, content, cancellationToken);
        }

        if (request.LabelIds is { Count: > 0 } labelIds)
        {
            await SetLabelsAsync(note, labelIds, cancellationToken);
        }

        note.Kind = request.Kind;
        if (request.Encrypted is { } sealedNote)
        {
            SetEncryptedMood(note, sealedNote.Mood);
        }
        else
        {
            SetPlainMood(note, request.Mood, lenient: true);
        }

        note.IsPinned = request.IsPinned;
        note.ArchivedAtUtc = request.IsArchived ? updated : null;
        note.CreatedAtUtc = created;
        note.UpdatedAtUtc = updated;
        if (request.DailyDate is { } day && request.Kind == NoteKind.Note
            && !await db.Notes.AnyAsync(n => n.UserId == userId && n.DailyDate == day, cancellationToken))
        {
            note.DailyDate = day;
        }

        db.Notes.Add(note);
        await using (await quota.ClaimAsync(userId, note.Content.Length, cancellationToken))
        {
            await db.SaveChangesAsync(cancellationToken);
        }

        return new ImportNoteResponse(true, await ToResponseAsync(note, cancellationToken));
    }

    private static ApiProblemException DailyNoteExists() =>
        new(StatusCodes.Status409Conflict, "This day already has a daily note.", "Open it with GET /api/v1/notes/daily/{date} and add to it.");

    /// <summary>Replaces a note's text and, optionally, its set of attachments.</summary>
    /// <param name="userId">The owner.</param>
    /// <param name="noteId">The note.</param>
    /// <param name="request">New text and attachment list.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The updated note, or null when it does not exist or belongs to someone else.</returns>
    /// <exception cref="ApiValidationException">The new content is invalid.</exception>
    /// <exception cref="ApiProblemException">The note was edited after the version the request expects (HTTP 409), or
    /// the change adds more than the account's storage limit leaves room for (HTTP 507).</exception>
    public async Task<NoteResponse?> UpdateAsync(Guid userId, Guid noteId, UpdateNoteRequest request, CancellationToken cancellationToken)
    {
        var note = await WithDetails(db.Notes).SingleOrDefaultAsync(n => n.Id == noteId && n.UserId == userId, cancellationToken);
        if (note is null)
        {
            return null;
        }

        // Compared to the tick, as the conversion does: clients send back the value they were given.
        if (request.ExpectedUpdatedAtUtc is { } expected
            && note.UpdatedAtUtc != (expected.Kind == DateTimeKind.Local ? expected.ToUniversalTime() : expected))
        {
            throw new ApiProblemException(
                StatusCodes.Status409Conflict, "This note changed since it was opened.", "Fetch it again, or save the text as a new note.");
        }

        var bytesBefore = note.Content.Length;
        var wantedIds = request.AttachmentIds ?? note.Attachments.Select(a => a.Id).ToList();
        string? content = null;
        if (request.Encrypted is { } encrypted)
        {
            await RequireEndToEndAsync(userId, cancellationToken);
            SetEncryptedContent(note, encrypted);
            SetEncryptedMood(note, encrypted.Mood);
        }
        else
        {
            content = ValidateContent(request.Content, wantedIds.Count);
            await SetContentAsync(note, content, cancellationToken);
            SetPlainMood(note, request.Mood);
        }

        var removedFiles = new List<string>();
        var freedBytes = 0L;
        if (request.AttachmentIds is not null)
        {
            foreach (var removed in note.Attachments.Where(a => !wantedIds.Contains(a.Id)).ToList())
            {
                note.Attachments.Remove(removed);
                db.Attachments.Remove(removed);
                removedFiles.Add(removed.StorageKey);
                freedBytes += removed.SizeBytes;
            }

            await AttachAsync(note, wantedIds.Where(id => note.Attachments.All(a => a.Id != id)).ToList(), cancellationToken);
        }

        if (content is null)
        {
            await SetEncryptedTagsAsync(note, request.Encrypted!.Tags, cancellationToken);
        }
        else
        {
            await SetTagsAsync(note, content, cancellationToken);
        }

        note.UpdatedAtUtc = time.GetUtcNow().UtcDateTime;
        await using (await quota.ClaimAsync(userId, note.Content.Length - bytesBefore - freedBytes, cancellationToken))
        {
            await db.SaveChangesAsync(cancellationToken);
        }

        foreach (var storageKey in removedFiles)
        {
            store.Delete(storageKey);
        }

        await RemoveUnusedTagsAsync(userId, cancellationToken);
        return await ToResponseAsync(note, cancellationToken);
    }

    /// <summary>Pins, unpins, archives, restores, moves, labels or trashes a note.</summary>
    /// <param name="userId">The owner.</param>
    /// <param name="noteId">The note.</param>
    /// <param name="request">The changes.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The updated note, or null when it does not exist or belongs to someone else.</returns>
    /// <exception cref="ApiValidationException">The kind is not valid, the move is to or from habits, or a label is not
    /// one of the owner's.</exception>
    public async Task<NoteResponse?> PatchAsync(Guid userId, Guid noteId, PatchNoteRequest request, CancellationToken cancellationToken)
    {
        if (request.Kind is { } kind)
        {
            ValidateKinds([kind]);
        }

        var note = await WithDetails(db.Notes).SingleOrDefaultAsync(n => n.Id == noteId && n.UserId == userId, cancellationToken);
        if (note is null)
        {
            return null;
        }

        // Habits and budgets have a fixed shape (a habit's days, a budget's cost lines), so they never move to or from
        // another kind.
        if (request.Kind is { } moveTo && moveTo != note.Kind && (IsFixedKind(moveTo) || IsFixedKind(note.Kind)))
        {
            throw new ApiValidationException(
                "kind", "Habits and budgets cannot become other kinds of notes, and notes cannot become habits or budgets.");
        }

        if (request.IsPinned is { } pinned)
        {
            note.IsPinned = pinned;
        }

        if (request.IsArchived is { } archived)
        {
            note.ArchivedAtUtc = archived ? note.ArchivedAtUtc ?? time.GetUtcNow().UtcDateTime : null;
        }

        if (request.IsTrashed is { } trashed)
        {
            note.TrashedAtUtc = trashed ? note.TrashedAtUtc ?? time.GetUtcNow().UtcDateTime : null;
        }

        if (request.LabelIds is { } labelIds)
        {
            await SetLabelsAsync(note, labelIds, cancellationToken);
        }

        note.Kind = request.Kind ?? note.Kind;
        if (note.Kind != NoteKind.Note || note.TrashedAtUtc is not null)
        {
            // A daily note moved out of the timeline, or to the trash, no longer holds its day, so the day can have a
            // new one; restored, it is an ordinary note.
            note.DailyDate = null;
        }

        if (!NoteMoods.Allowed(note.Kind))
        {
            // A note that becomes a todo list leaves its mood behind, as it could not show or change it there.
            note.Mood = NoteMood.None;
            note.EncryptedMood = null;
        }

        await db.SaveChangesAsync(cancellationToken);
        return await ToResponseAsync(note, cancellationToken);
    }

    /// <summary>Replaces a loaded note's labels.</summary>
    /// <param name="note">The note, loaded with its labels.</param>
    /// <param name="labelIds">The labels it should have.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>A task that completes when the note is updated in memory (the caller saves).</returns>
    /// <exception cref="ApiValidationException">Too many labels, or one is not the owner's.</exception>
    private async Task SetLabelsAsync(Note note, IReadOnlyList<Guid> labelIds, CancellationToken cancellationToken)
    {
        var ids = labelIds.Distinct().ToList();
        if (ids.Count > Label.MaxPerNote)
        {
            throw new ApiValidationException("labelIds", $"A note can have at most {Label.MaxPerNote} labels.");
        }

        var labels = ids.Count == 0
            ? []
            : await db.Labels.Where(l => l.UserId == note.UserId && ids.Contains(l.Id)).ToListAsync(cancellationToken);
        if (labels.Count != ids.Count)
        {
            throw new ApiValidationException("labelIds", "One or more labels do not exist.");
        }

        note.Labels.Clear();
        note.Labels.AddRange(labels);
    }

    /// <summary>Permanently deletes a note and its attachments.</summary>
    /// <param name="userId">The owner.</param>
    /// <param name="noteId">The note.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>False when the note does not exist or belongs to someone else.</returns>
    public async Task<bool> DeleteAsync(Guid userId, Guid noteId, CancellationToken cancellationToken)
    {
        var deleted = await DeleteWhereAsync(db.Notes.Where(n => n.Id == noteId && n.UserId == userId), cancellationToken);
        if (deleted.Notes == 0)
        {
            return false;
        }

        await RemoveUnusedTagsAsync(userId, cancellationToken);
        return true;
    }

    /// <summary>Permanently deletes every note in the user's trash, with their attachments.</summary>
    /// <param name="userId">The owner.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>How many notes and files were deleted.</returns>
    public async Task<EmptyTrashResponse> EmptyTrashAsync(Guid userId, CancellationToken cancellationToken)
    {
        var deleted = await DeleteWhereAsync(db.Notes.Where(n => n.UserId == userId && n.TrashedAtUtc != null), cancellationToken);
        await RemoveUnusedTagsAsync(userId, cancellationToken);
        return deleted;
    }

    /// <summary>
    /// Permanently deletes the notes that have been in the trash for longer than their owner's
    /// <see cref="UserPreferences.TrashDays"/> (30 by default; never for 0), a batch at a time.
    /// </summary>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>How many notes and files were deleted.</returns>
    public async Task<EmptyTrashResponse> PurgeExpiredTrashAsync(CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow().UtcDateTime;
        var (notes, files) = (0, 0);

        // Preferences are one JSON column, so each owner's retention is read here rather than in SQL. Only accounts
        // with something in the trash are read.
        var owners = await db.Notes.AsNoTracking().Where(n => n.TrashedAtUtc != null).Select(n => n.UserId).Distinct()
            .ToListAsync(cancellationToken);
        foreach (var owner in owners)
        {
            var preferences = await db.Users.AsNoTracking().Where(u => u.Id == owner).Select(u => u.Preferences)
                .SingleOrDefaultAsync(cancellationToken);
            var days = preferences?.TrashDays ?? 0;
            if (days <= 0)
            {
                continue; // kept until the owner empties the trash (or the account is gone)
            }

            var cutoff = now - TimeSpan.FromDays(days);
            while (true)
            {
                var ids = await db.Notes.AsNoTracking()
                    .Where(n => n.UserId == owner && n.TrashedAtUtc != null && n.TrashedAtUtc < cutoff)
                    .Select(n => n.Id)
                    .Take(200)
                    .ToListAsync(cancellationToken);
                if (ids.Count == 0)
                {
                    break;
                }

                // The trash condition is checked again: a note restored since the batch was read stays.
                var deleted = await DeleteWhereAsync(
                    db.Notes.Where(n => ids.Contains(n.Id) && n.TrashedAtUtc != null && n.TrashedAtUtc < cutoff), cancellationToken);
                (notes, files) = (notes + deleted.Notes, files + deleted.Files);
            }

            await RemoveUnusedTagsAsync(owner, cancellationToken);
        }

        return new EmptyTrashResponse(notes, files);
    }

    /// <summary>Permanently deletes notes and their attachments: the rows, then the stored files.</summary>
    /// <param name="notes">The notes to delete, already scoped to their owner.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>How many notes and files were deleted.</returns>
    private async Task<EmptyTrashResponse> DeleteWhereAsync(IQueryable<Note> notes, CancellationToken cancellationToken)
    {
        var doomed = await notes.Include(n => n.Attachments).ToListAsync(cancellationToken);
        if (doomed.Count == 0)
        {
            return new EmptyTrashResponse(0, 0);
        }

        var files = doomed.SelectMany(n => n.Attachments).Select(a => a.StorageKey).ToList();
        db.Notes.RemoveRange(doomed);
        await db.SaveChangesAsync(cancellationToken);

        foreach (var storageKey in files)
        {
            store.Delete(storageKey);
        }

        return new EmptyTrashResponse(doomed.Count, files.Count);
    }

    /// <summary>Lists the user's tags with the number of active notes using each.</summary>
    /// <param name="userId">The owner.</param>
    /// <param name="kinds">Count only notes of these kinds; null or empty for every kind except habits and budgets.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>Named tags in alphabetical order, then end-to-end tags (tokens and encrypted names).</returns>
    /// <exception cref="ApiValidationException">A kind is not valid.</exception>
    public async Task<IReadOnlyList<TagResponse>> ListTagsAsync(Guid userId, NoteKind[]? kinds, CancellationToken cancellationToken)
    {
        var counted = db.Notes.Where(n => n.UserId == userId && n.ArchivedAtUtc == null && n.TrashedAtUtc == null);
        counted = CountedKinds(counted, kinds);

        var tags = await db.Tags.AsNoTracking()
            .Where(t => t.UserId == userId)
            .Select(t => new { t.Id, t.Name, t.Token, t.EncryptedName })
            .ToListAsync(cancellationToken);
        if (tags.Count == 0)
        {
            return [];
        }

        // One pass over the notes and their tag links, grouped by tag. (Counting each tag with its own subquery read every
        // note once per tag: seconds for a few thousand notes, since each read decrypts database pages.)
        var counts = await counted
            .SelectMany(n => n.Tags.Select(t => t.Id))
            .GroupBy(id => id)
            .Select(g => new { TagId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(g => g.TagId, g => g.Count, cancellationToken);
        return tags
            .Where(t => counts.ContainsKey(t.Id))
            .OrderBy(t => t.Name is null)
            .ThenBy(t => t.Name, StringComparer.Ordinal)
            .ThenBy(t => t.Token, StringComparer.Ordinal)
            .Select(t => new TagResponse(t.Name, counts[t.Id], t.Token, t.EncryptedName))
            .ToList();
    }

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

    /// <summary>
    /// The position after a note in a list: its creation time, or in the trash, which lists the most recently deleted
    /// first, the time it was deleted.
    /// </summary>
    /// <param name="note">The last note of a page.</param>
    /// <param name="state">The list.</param>
    /// <returns>The cursor of the next page.</returns>
    private static NoteCursor CursorAfter(Note note, NoteState state) =>
        new(state == NoteState.Trash ? note.TrashedAtUtc ?? note.CreatedAtUtc : note.CreatedAtUtc, note.Id);

    private Task<List<Note>> LoadBatchAsync(
        Guid userId, NoteState state, NoteKind[] kinds, TagFilter filter, NoteCursor? cursor, int count, CancellationToken cancellationToken)
    {
        var notes = db.Notes.AsNoTracking().Where(n => n.UserId == userId);
        if (kinds.Length == 1)
        {
            var kind = kinds[0];
            notes = notes.Where(n => n.Kind == kind);
        }
        else if (kinds.Length < Enum.GetValues<NoteKind>().Length)
        {
            notes = notes.Where(n => kinds.Contains(n.Kind));
        }

        // Compared with a parameter, not as a bare flag, so that SQLite can seek the index on it (MapleDbContext).
        var pinned = state == NoteState.Pinned;
        notes = state switch
        {
            NoteState.Feed or NoteState.Pinned => notes.Where(n => n.IsPinned == pinned && n.ArchivedAtUtc == null && n.TrashedAtUtc == null),
            NoteState.Active => notes.Where(n => n.ArchivedAtUtc == null && n.TrashedAtUtc == null),
            NoteState.Archived => notes.Where(n => n.ArchivedAtUtc != null && n.TrashedAtUtc == null),
            NoteState.Trash => notes.Where(n => n.TrashedAtUtc != null),
            _ => throw new ApiValidationException("state", "The state must be feed, pinned, active, archived or trash."),
        };

        if (filter.CreatedFrom is { } from)
        {
            notes = notes.Where(n => n.CreatedAtUtc >= from);
        }

        if (filter.CreatedBefore is { } before)
        {
            notes = notes.Where(n => n.CreatedAtUtc < before);
        }

        if (filter.IsActive)
        {
            var (tag, tokens) = (filter.Name, filter.Tokens);
            var nestedPrefix = tag + "/";
            notes = notes.Where(n => n.Tags.Any(t =>
                (tag != null && t.Name != null && (t.Name == tag || t.Name.StartsWith(nestedPrefix)))
                || (t.Token != null && tokens.Contains(t.Token))));
        }

        if (filter.Label is { } labelId)
        {
            notes = notes.Where(n => n.Labels.Any(l => l.Id == labelId));
        }

        if (filter.HideLabelled)
        {
            // Only timeline notes and quick notes: todo lists and habits keep their own tabs.
            notes = notes.Where(n => (n.Kind != NoteKind.Note && n.Kind != NoteKind.Quick) || !n.Labels.Any(l => l.HideNotes));
        }

        if (state == NoteState.Trash)
        {
            if (cursor is { } deletedAt)
            {
                notes = notes.Where(n => n.TrashedAtUtc < deletedAt.CreatedAtUtc
                    || (n.TrashedAtUtc == deletedAt.CreatedAtUtc && n.Id.CompareTo(deletedAt.Id) < 0));
            }

            return WithDetails(notes)
                .OrderByDescending(n => n.TrashedAtUtc)
                .ThenByDescending(n => n.Id)
                .Take(count)
                .ToListAsync(cancellationToken);
        }

        if (cursor is { } position)
        {
            notes = notes.Where(n => n.CreatedAtUtc < position.CreatedAtUtc
                || (n.CreatedAtUtc == position.CreatedAtUtc && n.Id.CompareTo(position.Id) < 0));
        }

        return WithDetails(notes)
            .OrderByDescending(n => n.CreatedAtUtc)
            .ThenByDescending(n => n.Id)
            .Take(count)
            .ToListAsync(cancellationToken);
    }

    /// <summary>Counts the user's active notes per day, in a time zone, for the calendar.</summary>
    /// <param name="userId">The owner.</param>
    /// <param name="query">The days, time zone and kinds.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The days that have notes, in order.</returns>
    /// <exception cref="ApiValidationException">The range or the time zone is not valid.</exception>
    public async Task<IReadOnlyList<CalendarDayResponse>> CalendarAsync(Guid userId, CalendarQuery query, CancellationToken cancellationToken)
    {
        if (query.To < query.From || query.To.DayNumber - query.From.DayNumber > 62)
        {
            throw new ApiValidationException("to", "Ask for at most 62 days, ending on or after the first.");
        }

        var zone = Export.NoteExporter.ParseTimeZone(query.TimeZone);
        var start = Export.NoteExporter.StartOfDayUtc(query.From, zone);
        var end = Export.NoteExporter.StartOfDayUtc(query.To.AddDays(1), zone);
        var notes = db.Notes.AsNoTracking().Where(n =>
            n.UserId == userId && n.ArchivedAtUtc == null && n.TrashedAtUtc == null && n.CreatedAtUtc >= start && n.CreatedAtUtc < end);
        notes = CountedKinds(notes, query.Kinds);

        var times = await notes.Select(n => n.CreatedAtUtc).ToListAsync(cancellationToken);
        return times
            .GroupBy(t => DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(t, zone)))
            .OrderBy(g => g.Key)
            .Select(g => new CalendarDayResponse(g.Key, g.Count()))
            .ToList();
    }

    private static DateTime? Utc(DateTime? value) =>
        value is { } time ? DateTime.SpecifyKind(time.ToUniversalTime(), DateTimeKind.Utc) : null;

    /// <summary>Checks requested kinds.</summary>
    /// <param name="kinds">The kinds, possibly null or empty.</param>
    /// <returns>The distinct kinds, or null when none were given.</returns>
    /// <exception cref="ApiValidationException">A value is not a <see cref="NoteKind"/>.</exception>
    internal static NoteKind[]? ValidateKinds(NoteKind[]? kinds)
    {
        if (kinds is null || kinds.Length == 0)
        {
            return null;
        }

        if (!kinds.All(Enum.IsDefined))
        {
            throw new ApiValidationException("kind", "The kind must be Note, Todo, Quick, Habit or Budget.");
        }

        return kinds.Distinct().ToArray();
    }

    /// <summary>
    /// Narrows notes to the kinds a count asks for (tag, label and calendar counts): the given kinds, or every kind
    /// except habits and budgets when none are given.
    /// </summary>
    /// <param name="notes">The notes to narrow.</param>
    /// <param name="kinds">The requested kinds, possibly null or empty.</param>
    /// <returns>The narrowed query.</returns>
    /// <exception cref="ApiValidationException">A value is not a <see cref="NoteKind"/>.</exception>
    internal static IQueryable<Note> CountedKinds(IQueryable<Note> notes, NoteKind[]? kinds) =>
        ValidateKinds(kinds) is { } wanted
            ? notes.Where(n => wanted.Contains(n.Kind))
            : notes.Where(n => n.Kind != NoteKind.Habit && n.Kind != NoteKind.Budget);

    /// <summary>Kinds whose text has a fixed shape, which never change kind.</summary>
    private static bool IsFixedKind(NoteKind kind) => kind is NoteKind.Habit or NoteKind.Budget;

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
                throw new ApiValidationException("mood", "Only notes and quick notes can have a mood.");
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

    private async Task SetEncryptedTagsAsync(Note note, IReadOnlyList<EncryptedTag>? tags, CancellationToken cancellationToken)
    {
        tags ??= [];
        if (tags.Count > EndToEndContent.MaxTagsPerNote
            || !tags.All(t => EndToEndContent.IsTagToken(t.Token) && EndToEndContent.IsEnvelope(t.Name, EndToEndContent.MaxTagNameEnvelopeBytes)))
        {
            throw new ApiValidationException("encrypted.tags", "Each tag needs a 22-character token and an encrypted name, at most 100 per note.");
        }

        var tokens = tags.Select(t => t.Token).Distinct().ToList();
        var existing = tokens.Count == 0
            ? []
            : await db.Tags.Where(t => t.UserId == note.UserId && t.Token != null && tokens.Contains(t.Token)).ToListAsync(cancellationToken);

        note.Tags.Clear();
        foreach (var encrypted in tags.DistinctBy(t => t.Token))
        {
            var tag = existing.FirstOrDefault(t => t.Token == encrypted.Token);
            if (tag is null)
            {
                tag = new Tag { UserId = note.UserId, Token = encrypted.Token, EncryptedName = encrypted.Name };
                db.Tags.Add(tag);
            }

            note.Tags.Add(tag);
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

    private async Task SetTagsAsync(Note note, string content, CancellationToken cancellationToken)
    {
        var names = TagParser.Extract(content);
        var existing = names.Count == 0
            ? []
            : await db.Tags.Where(t => t.UserId == note.UserId && t.Name != null && names.Contains(t.Name)).ToListAsync(cancellationToken);

        note.Tags.Clear();
        foreach (var name in names)
        {
            var tag = existing.FirstOrDefault(t => t.Name == name);
            if (tag is null)
            {
                // Added explicitly: the ID is generated client-side, so EF would otherwise assume the tag already
                // exists when it discovers it through an already-tracked note.
                tag = new Tag { UserId = note.UserId, Name = name };
                db.Tags.Add(tag);
            }

            note.Tags.Add(tag);
        }
    }

    /// <summary>Deletes the user's tags that no note uses any more.</summary>
    /// <param name="userId">The owner.</param>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>A task that completes when they are deleted.</returns>
    /// <remarks>
    /// Looks for links in the <c>NoteTags</c> join table by tag (an index seek on <c>IX_NoteTags_TagId</c>) instead of
    /// scanning the user's notes once per tag. Same result: a user's tags are only ever linked to that user's notes
    /// (<see cref="SetTagsAsync"/> and <see cref="SetEncryptedTagsAsync"/> look tags up by the note's owner), and
    /// archived or trashed notes keep their links, so their tags stay.
    /// </remarks>
    internal Task RemoveUnusedTagsAsync(Guid userId, CancellationToken cancellationToken) =>
        db.Tags
            .Where(t => t.UserId == userId
                && !db.Set<Dictionary<string, object>>("NoteTags").Any(nt => EF.Property<Guid>(nt, "TagId") == t.Id))
            .ExecuteDeleteAsync(cancellationToken);

    /// <summary>
    /// A list filter: a tag name (plain-text notes) and blind tokens (end-to-end notes), matched with OR, an optional
    /// creation-time range and an optional label.
    /// </summary>
    private readonly record struct TagFilter(
        string? Name, string[] Tokens, DateTime? CreatedFrom = null, DateTime? CreatedBefore = null, Guid? Label = null, bool HideLabelled = false)
    {
        public bool IsActive => Name is not null || Tokens.Length > 0;
    }
}
