using System.Globalization;

namespace MapleNotes.Server.Features.Backup;

/// <summary>Why an archive is kept.</summary>
[Flags]
public enum BackupSlot
{
    /// <summary>Not kept.</summary>
    None = 0,

    /// <summary>The newest archive of one of the last 7 days with a backup.</summary>
    Daily = 1,

    /// <summary>The newest archive of one of the last 4 weeks (ISO, Monday to Sunday) with a backup.</summary>
    Weekly = 2,

    /// <summary>The newest archive of one of the last 12 months with a backup.</summary>
    Monthly = 4,

    /// <summary>The newest archive of all, which is never deleted.</summary>
    Newest = 8,
}

/// <summary>
/// Grandfather-father-son retention: which of this feature's archives to keep in the backup folder. It works like restic's
/// <c>--keep-daily 7 --keep-weekly 4 --keep-monthly 12</c>: for each kind of period, the newest archive of each of the
/// last N periods that have one is kept, so a week of failed runs never deletes older copies early. At most about 23
/// archives remain (7 + 4 + 12, fewer when they overlap). Days, weeks and months are judged in the schedule's zone.
/// </summary>
public static class GfsRetention
{
    /// <summary>Days kept.</summary>
    public const int Daily = 7;

    /// <summary>Weeks kept.</summary>
    public const int Weekly = 4;

    /// <summary>Months kept.</summary>
    public const int Monthly = 12;

    /// <summary>Works out which archives to keep.</summary>
    /// <param name="archives">Successful archives this feature wrote (name and run start).</param>
    /// <param name="zone">The schedule's time zone.</param>
    /// <returns>Every archive with its slots; <see cref="BackupSlot.None"/> means it may be deleted.</returns>
    public static IReadOnlyDictionary<string, BackupSlot> Plan(IEnumerable<(string Name, DateTime StartedUtc)> archives, TimeZoneInfo zone)
    {
        var newestFirst = archives
            .Select(a => (a.Name, a.StartedUtc, Local: TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(a.StartedUtc, DateTimeKind.Utc), zone)))
            .OrderByDescending(a => a.StartedUtc).ThenByDescending(a => a.Name, StringComparer.Ordinal)
            .ToList();
        var slots = newestFirst.ToDictionary(a => a.Name, _ => BackupSlot.None, StringComparer.Ordinal);
        if (newestFirst.Count == 0)
        {
            return slots;
        }

        slots[newestFirst[0].Name] |= BackupSlot.Newest;
        Keep(BackupSlot.Daily, Daily, local => local.Date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture));
        Keep(BackupSlot.Weekly, Weekly, local => $"{ISOWeek.GetYear(local)}-W{ISOWeek.GetWeekOfYear(local):00}");
        Keep(BackupSlot.Monthly, Monthly, local => local.ToString("yyyy-MM", CultureInfo.InvariantCulture));
        return slots;

        void Keep(BackupSlot slot, int periods, Func<DateTime, string> periodOf)
        {
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var archive in newestFirst)
            {
                if (seen.Count == periods && !seen.Contains(periodOf(archive.Local)))
                {
                    break;
                }

                if (seen.Add(periodOf(archive.Local)))
                {
                    slots[archive.Name] |= slot; // the first seen in a period is its newest
                }
            }
        }
    }

    /// <summary>The slot to show for a kept archive: the shortest one, since the longer ones take over as it ages.</summary>
    /// <param name="slot">Its slots.</param>
    /// <returns>"Daily", "Weekly", "Monthly", "Newest" or null when it is not kept.</returns>
    public static string? Label(BackupSlot slot) =>
        slot.HasFlag(BackupSlot.Daily) ? "Daily"
        : slot.HasFlag(BackupSlot.Weekly) ? "Weekly"
        : slot.HasFlag(BackupSlot.Monthly) ? "Monthly"
        : slot.HasFlag(BackupSlot.Newest) ? "Newest"
        : null;
}
