using System.Security.Cryptography;
using System.Text;
using MapleNotes.Server.Domain;
using MapleNotes.Server.Features.EndToEnd;
using MapleNotes.Server.Infrastructure.Web;
using Microsoft.EntityFrameworkCore;

namespace MapleNotes.Server.Features.Notes;

// Reading notes: lists, search, single notes, versions, daily notes and the calendar.
public sealed partial class NoteService
{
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
            // Only timeline notes and quick notes (NoteKindInfo.HiddenByLabels): todo lists and habits keep their own tabs.
            var hidden = NoteKinds.HiddenByLabels;
            notes = notes.Where(n => !hidden.Contains(n.Kind) || !n.Labels.Any(l => l.HideNotes));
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
            throw new ApiValidationException("kind", NoteKinds.UnknownKindMessage);
        }

        return kinds.Distinct().ToArray();
    }

    /// <summary>
    /// Narrows notes to the kinds a count asks for (tag, label and calendar counts): the given kinds, or every kind
    /// counted by default (<see cref="NoteKindInfo.CountedByDefault"/>: all but habits and budgets) when none are given.
    /// </summary>
    /// <param name="notes">The notes to narrow.</param>
    /// <param name="kinds">The requested kinds, possibly null or empty.</param>
    /// <returns>The narrowed query.</returns>
    /// <exception cref="ApiValidationException">A value is not a <see cref="NoteKind"/>.</exception>
    internal static IQueryable<Note> CountedKinds(IQueryable<Note> notes, NoteKind[]? kinds)
    {
        if (ValidateKinds(kinds) is { } wanted)
        {
            return notes.Where(n => wanted.Contains(n.Kind));
        }

        var leftOut = NoteKinds.NotCountedByDefault;
        return notes.Where(n => !leftOut.Contains(n.Kind));
    }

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
