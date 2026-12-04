using MapleNotes.Server.Features.Backup;
using MapleNotes.Server.Infrastructure.Storage;

namespace MapleNotes.Server.Tests.Backup;

/// <summary>Grandfather-father-son retention and archive names: pure functions, table-tested.</summary>
public sealed class GfsRetentionTests
{
    private static readonly TimeZoneInfo Colombo = TimeZoneInfo.FindSystemTimeZoneById("Asia/Colombo");
    private static readonly TimeZoneInfo NewYork = TimeZoneInfo.FindSystemTimeZoneById("America/New_York");

    [Fact]
    public void Four_hundred_daily_runs_keep_seven_days_four_weeks_and_twelve_months()
    {
        // One run a day at 03:00 New York time, for 400 days, applying retention after each, like the scheduler.
        var kept = new List<(string Name, DateTime StartedUtc)>();
        var start = new DateTime(2025, 10, 1, 3, 0, 0);
        for (var day = 0; day < 400; day++)
        {
            var utc = TimeZoneInfo.ConvertTimeToUtc(start.AddDays(day), NewYork);
            kept.Add((BackupArchiveName.For("a1b2c3", utc), utc));
            var plan = GfsRetention.Plan(kept, NewYork);
            kept.RemoveAll(a => plan[a.Name] == BackupSlot.None);
            Assert.True(plan[kept[^1].Name].HasFlag(BackupSlot.Newest));
        }

        var final = GfsRetention.Plan(kept, NewYork);
        var local = kept.Select(a => TimeZoneInfo.ConvertTimeFromUtc(a.StartedUtc, NewYork)).OrderDescending().ToList();
        var last = start.AddDays(399).Date; // 2026-11-04

        Assert.InRange(kept.Count, 19, 23);
        Assert.Equal(Enumerable.Range(0, 7).Select(d => last.AddDays(-d)), local.Take(7).Select(l => l.Date));
        Assert.Equal(7, final.Values.Count(s => s.HasFlag(BackupSlot.Daily)));
        Assert.Equal(4, final.Values.Count(s => s.HasFlag(BackupSlot.Weekly)));
        Assert.Equal(12, final.Values.Count(s => s.HasFlag(BackupSlot.Monthly)));
        // Every month from 2025-12 to 2026-11 is still represented, by its last day (the newest of that month).
        foreach (var month in Enumerable.Range(0, 12).Select(m => new DateTime(2025, 12, 1).AddMonths(m)))
        {
            Assert.Contains(local, l => l.Year == month.Year && l.Month == month.Month);
        }

        Assert.Contains(local, l => l.Date == new DateTime(2025, 12, 31));
        Assert.DoesNotContain(local, l => l < new DateTime(2025, 12, 1));
    }

    [Fact]
    public void A_gap_of_failed_days_never_shortens_what_is_kept()
    {
        // Daily runs until 1 March, then nothing for 20 days: the last 7 days WITH a backup stay.
        var archives = Enumerable.Range(0, 60)
            .Select(d => new DateTime(2026, 1, 1, 21, 30, 0, DateTimeKind.Utc).AddDays(d))
            .Select(utc => (BackupArchiveName.For("a1b2c3", utc), utc)).ToList();

        var plan = GfsRetention.Plan(archives, Colombo);

        Assert.Equal(7, plan.Values.Count(s => s.HasFlag(BackupSlot.Daily)));
        Assert.Equal(archives.TakeLast(7).Select(a => a.Item1).Order(), plan.Where(p => p.Value.HasFlag(BackupSlot.Daily)).Select(p => p.Key).Order());
    }

    [Fact]
    public void Days_are_judged_in_the_schedule_zone()
    {
        // 21:30 UTC is 03:00 the next day in Colombo (+5:30): two runs on one UTC day are two Colombo days.
        var first = new DateTime(2026, 3, 1, 0, 30, 0, DateTimeKind.Utc); // 06:00 on 1 March in Colombo
        var second = new DateTime(2026, 3, 1, 21, 30, 0, DateTimeKind.Utc); // 03:00 on 2 March in Colombo
        var plan = GfsRetention.Plan([("a", first), ("b", second)], Colombo);
        Assert.True(plan["a"].HasFlag(BackupSlot.Daily));

        // 00:30 EST and 03:30 EDT on New York's spring-forward day are one local day: only the newer is its daily copy.
        var sameDay = GfsRetention.Plan(
            [("c", new DateTime(2026, 3, 8, 5, 30, 0, DateTimeKind.Utc)), ("d", new DateTime(2026, 3, 8, 7, 30, 0, DateTimeKind.Utc))], NewYork);
        Assert.False(sameDay["c"].HasFlag(BackupSlot.Daily)); // 00:30 EST and 03:30 EDT on the spring-forward day: one day
        Assert.True(sameDay["d"].HasFlag(BackupSlot.Daily));
    }

    [Fact]
    public void The_newest_archive_is_always_kept_and_labels_name_the_shortest_slot()
    {
        var plan = GfsRetention.Plan([("only", DateTime.UtcNow)], Colombo);

        Assert.Equal(BackupSlot.Newest | BackupSlot.Daily | BackupSlot.Weekly | BackupSlot.Monthly, plan["only"]);
        Assert.Equal("Daily", GfsRetention.Label(plan["only"]));
        Assert.Equal("Weekly", GfsRetention.Label(BackupSlot.Weekly | BackupSlot.Monthly));
        Assert.Equal("Monthly", GfsRetention.Label(BackupSlot.Monthly));
        Assert.Null(GfsRetention.Label(BackupSlot.None));
        Assert.Empty(GfsRetention.Plan([], Colombo));
    }

    [Theory]
    [InlineData("maple-backup-a1b2c3-20261203-030000Z.tar", true, "")]
    [InlineData("maple-backup-a1b2c3-20261203-030000Z.tar.partial", true, ".partial")]
    [InlineData("maple-backup-a1b2c3-20261203-030000Z.tar.sha256", true, ".sha256")]
    [InlineData("maple-backup-A1B2C3-20261203-030000Z.tar", false, "")]
    [InlineData("maple-backup-a1b2c3-20261203-030000.tar", false, "")]
    [InlineData("maple-backup-a1b2c3-20261303-030000Z.tar", false, "")]
    [InlineData("maple-backup-a1b2c3-20261203-030000Z.tar.bak", false, "")]
    [InlineData("photos.tar", false, "")]
    public void Only_archive_names_this_feature_writes_are_recognised(string name, bool valid, string suffix)
    {
        Assert.Equal(valid, BackupArchiveName.TryParse(name, out var tag, out var started, out var parsedSuffix));
        if (valid)
        {
            Assert.Equal(("a1b2c3", new DateTime(2026, 12, 3, 3, 0, 0, DateTimeKind.Utc), suffix), (tag, started, parsedSuffix));
            Assert.Equal(DateTimeKind.Utc, started.Kind);
        }
    }

    [Fact]
    public void Names_round_trip()
    {
        var started = new DateTime(2026, 1, 2, 3, 4, 5, DateTimeKind.Utc);
        Assert.Equal("maple-backup-0a0b0c-20260102-030405Z.tar", BackupArchiveName.For("0a0b0c", started));
    }

    [Fact]
    public void The_gate_holds_deletions_only_while_a_backup_runs()
    {
        var gate = new BackupRunGate();
        var deleted = 0;

        Assert.False(gate.DeferWhileBackingUp(() => deleted++));
        Assert.True(gate.TryEnter(ExclusiveTask.Compaction, out _));
        Assert.False(gate.DeferWhileBackingUp(() => deleted++)); // compaction does not hold deletions
        Assert.False(gate.TryEnter(ExclusiveTask.Backup, out var busy));
        Assert.Equal(ExclusiveTask.Compaction, busy);
        gate.Exit(ExclusiveTask.Compaction);

        Assert.True(gate.TryEnter(ExclusiveTask.Backup, out _));
        Assert.True(gate.DeferWhileBackingUp(() => deleted++));
        Assert.True(gate.DeferWhileBackingUp(() => throw new IOException("locked")));
        Assert.Equal(0, deleted);
        Assert.Equal(2, gate.Exit(ExclusiveTask.Backup));
        Assert.Equal(1, deleted);
        Assert.Null(gate.Holder);
    }
}
