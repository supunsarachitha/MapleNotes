using MapleNotes.Server.Domain;
using MapleNotes.Server.Infrastructure.Persistence;
using MapleNotes.Server.Infrastructure.Storage;
using MapleNotes.Server.Infrastructure.Web;
using Microsoft.EntityFrameworkCore;

namespace MapleNotes.Server.Features.Notes;

// Deleting notes for good: one note, the trash, and trash past its retention.
public sealed partial class NoteService
{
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
}
