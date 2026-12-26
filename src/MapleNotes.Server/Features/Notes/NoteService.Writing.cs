using MapleNotes.Server.Domain;
using MapleNotes.Server.Features.EndToEnd;
using MapleNotes.Server.Infrastructure.Web;
using Microsoft.EntityFrameworkCore;

namespace MapleNotes.Server.Features.Notes;

// Writing notes: create, restore from an export, edit, and pin/archive/move/label/trash.
public sealed partial class NoteService
{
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
}
