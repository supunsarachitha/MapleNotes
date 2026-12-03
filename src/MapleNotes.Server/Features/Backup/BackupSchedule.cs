using System.Globalization;
using MapleNotes.Server.Features.Reminders;

namespace MapleNotes.Server.Features.Backup;

/// <summary>When the daily backup runs.</summary>
public static class BackupSchedule
{
    /// <summary>
    /// The first daily start after <paramref name="afterUtc"/>. Each day's local start time is turned into UTC on its
    /// own (as for reminders): a start that falls in a skipped spring-forward hour runs an hour later, and one in a
    /// repeated fall-back hour runs at its first occurrence.
    /// </summary>
    /// <param name="timeOfDay">Local start, <c>HH:mm</c>.</param>
    /// <param name="zone">The schedule's time zone.</param>
    /// <param name="afterUtc">Strictly after this.</param>
    /// <returns>The next start, UTC.</returns>
    public static DateTime Next(string timeOfDay, TimeZoneInfo zone, DateTime afterUtc)
    {
        var time = TimeOnly.ParseExact(timeOfDay, "HH:mm", CultureInfo.InvariantCulture);
        var localDay = TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(afterUtc, DateTimeKind.Utc), zone).Date;
        for (var day = localDay.AddDays(-1); ; day = day.AddDays(1))
        {
            var utc = ReminderSchedule.ToUtc(day.Add(time.ToTimeSpan()), zone);
            if (utc > afterUtc)
            {
                return utc;
            }
        }
    }

    /// <summary>The latest daily start at or before <paramref name="nowUtc"/>.</summary>
    /// <param name="timeOfDay">Local start, <c>HH:mm</c>.</param>
    /// <param name="zone">The schedule's time zone.</param>
    /// <param name="nowUtc">Now.</param>
    /// <returns>The previous start, UTC.</returns>
    public static DateTime Previous(string timeOfDay, TimeZoneInfo zone, DateTime nowUtc)
    {
        var time = TimeOnly.ParseExact(timeOfDay, "HH:mm", CultureInfo.InvariantCulture);
        var localDay = TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(nowUtc, DateTimeKind.Utc), zone).Date;
        for (var day = localDay.AddDays(1); ; day = day.AddDays(-1))
        {
            var utc = ReminderSchedule.ToUtc(day.Add(time.ToTimeSpan()), zone);
            if (utc <= nowUtc)
            {
                return utc;
            }
        }
    }
}

/// <summary>Reads the saved schedule; the settings endpoints tell it when the schedule changed.</summary>
/// <param name="scopes">Creates a scope to read the settings.</param>
/// <param name="time">Clock.</param>
public sealed class BackupScheduleClock(IServiceScopeFactory scopes, TimeProvider time)
{
    private long _version;

    /// <summary>Changes whenever the settings are saved or removed, so the scheduler can start over.</summary>
    public long Version => Interlocked.Read(ref _version);

    /// <summary>Notes that the settings changed.</summary>
    public void Changed() => Interlocked.Increment(ref _version);

    /// <summary>When the next scheduled run starts.</summary>
    /// <param name="cancellationToken">Cancels the operation.</param>
    /// <returns>The time, or null when no backup is set up.</returns>
    public async Task<DateTime?> NextRunAtUtcAsync(CancellationToken cancellationToken)
    {
        await using var scope = scopes.CreateAsyncScope();
        var settings = await scope.ServiceProvider.GetRequiredService<BackupStateStore>().GetSettingsAsync(cancellationToken);
        return settings is null
            ? null
            : BackupSchedule.Next(settings.TimeOfDay, BackupService.Zone(settings.TimeZone), time.GetUtcNow().UtcDateTime);
    }
}
