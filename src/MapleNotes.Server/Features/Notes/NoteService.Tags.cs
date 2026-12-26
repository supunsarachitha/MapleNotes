using MapleNotes.Server.Domain;
using MapleNotes.Server.Features.EndToEnd;
using MapleNotes.Server.Infrastructure.Web;
using Microsoft.EntityFrameworkCore;

namespace MapleNotes.Server.Features.Notes;

// Tags: the tag list and keeping a note's tags in step with its text.
public sealed partial class NoteService
{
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
}
