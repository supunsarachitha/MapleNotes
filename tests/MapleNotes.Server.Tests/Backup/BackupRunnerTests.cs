using System.Formats.Tar;
using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using MapleNotes.Server.Domain;
using MapleNotes.Server.Features.Backup;
using MapleNotes.Server.Infrastructure.Configuration;
using MapleNotes.Server.Infrastructure.Crypto;
using MapleNotes.Server.Infrastructure.Persistence;
using MapleNotes.Server.Infrastructure.Storage;
using MapleNotes.Server.Tests.TestSupport;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace MapleNotes.Server.Tests.Backup;

/// <summary>The archive core: what a run writes, what it never writes, and how it stays consistent.</summary>
public sealed class BackupRunnerTests : IAsyncLifetime
{
    private readonly MapleAppFactory _app = new();
    private readonly TempDirectory _share = new();
    private ApiClient _admin = null!;

    public async ValueTask InitializeAsync()
    {
        _admin = new ApiClient(_app);
        await _admin.SignUpAsync("admin");
    }

    public async ValueTask DisposeAsync()
    {
        _admin.Dispose();
        await _app.DisposeAsync();
        _share.Dispose();
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task An_archive_holds_the_database_every_file_the_key_ring_and_a_matching_manifest()
    {
        await _admin.UploadAsync(RandomNumberGenerator.GetBytes(40_000), "a.png", "image/png");
        await _admin.UploadAsync(RandomNumberGenerator.GetBytes(3_000), "b.pdf", "application/pdf");

        var run = await RunAsync();

        Assert.Equal(BackupOutcome.Succeeded, run.Outcome);
        Assert.True(run.Verified);
        Assert.Matches(@"^maple-backup-[0-9a-f]{6}-\d{8}-\d{6}Z\.tar$", run.Name);
        var entries = ReadArchive(run.Name!);
        var storeKeys = _app.Services.GetRequiredService<AttachmentStore>().EnumerateStorageKeys().ToList();
        Assert.Equal(2, storeKeys.Count);
        Assert.Contains("maple.db", entries.Keys);
        Assert.All(storeKeys, key => Assert.Contains($"attachments/{key}", entries.Keys));
        Assert.Contains(entries.Keys, k => k.StartsWith("keys/key-", StringComparison.Ordinal) && k.EndsWith(".xml", StringComparison.Ordinal));
        Assert.Equal(BackupArchiveName.ManifestEntry, entries.Keys.Last());

        var manifest = JsonSerializer.Deserialize<BackupManifest>(entries[BackupArchiveName.ManifestEntry], ApiClient.Json)!;
        Assert.Equal(_app.Services.GetRequiredService<KeyMaterial>().Fingerprint, manifest.KeyFingerprint);
        Assert.Equal(BackupRunner.AppVersion, manifest.AppVersion);
        Assert.Equal(entries.Count - 1, manifest.Files.Count);
        Assert.Equal(run.Files, manifest.Files.Count);
        foreach (var file in manifest.Files)
        {
            Assert.Equal(file.Size, entries[file.Path].Length);
            Assert.Equal(file.Sha256, Convert.ToHexStringLower(SHA256.HashData(entries[file.Path])));
        }

        // The checksum file beside it is what `sha256sum -c` reads.
        var archiveBytes = File.ReadAllBytes(Path.Combine(_share.Path, run.Name!));
        Assert.Equal(run.Bytes, archiveBytes.Length);
        Assert.Equal($"{Convert.ToHexStringLower(SHA256.HashData(archiveBytes))}  {run.Name}\n",
            File.ReadAllText(Path.Combine(_share.Path, run.Name + BackupArchiveName.ChecksumSuffix)));
        Assert.DoesNotContain(Directory.GetFiles(_share.Path), f => f.EndsWith(BackupArchiveName.PartialSuffix, StringComparison.Ordinal));
    }

    [Fact]
    public async Task The_archive_never_holds_the_master_key_and_its_database_opens_only_with_that_key()
    {
        await RunAsync();
        var run = (await RunsAsync()).Single();
        var entries = ReadArchive(run.Name!);
        var masterKey = MasterKey.Parse(_app.MasterKeyBase64);

        Assert.DoesNotContain(entries.Keys, k => k.Contains("master", StringComparison.OrdinalIgnoreCase));
        var whole = File.ReadAllBytes(Path.Combine(_share.Path, run.Name!));
        Assert.Equal(-1, whole.AsSpan().IndexOf(masterKey));
        Assert.Equal(-1, whole.AsSpan().IndexOf(Encoding.ASCII.GetBytes(_app.MasterKeyBase64)));

        // Restore: extract maple.db and open it with the instance key, then with another.
        using var restore = new TempDirectory();
        var restored = restore.File("maple.db");
        File.WriteAllBytes(restored, entries["maple.db"]);
        using (var keys = new KeyMaterial(masterKey))
        {
            await using var db = new MapleDbContext(new DbContextOptionsBuilder<MapleDbContext>()
                .UseSqlite(SqlCipherConnectionString.Build(restored, keys.DatabaseKey, pooling: false)).Options);
            Assert.Equal("admin", (await db.Users.SingleAsync(Ct)).Username);
        }

        using var other = TestKeys.NewKeyMaterial();
        await using var wrong = new MapleDbContext(new DbContextOptionsBuilder<MapleDbContext>()
            .UseSqlite(SqlCipherConnectionString.Build(restored, other.DatabaseKey, pooling: false)).Options);
        var error = await Assert.ThrowsAsync<SqliteException>(() => wrong.Users.CountAsync(Ct));
        Assert.Equal(26, error.SqliteErrorCode); // SQLITE_NOTADB
        SqliteConnection.ClearAllPools();
    }

    [Fact]
    public async Task Scheduled_runs_never_push_out_the_copies_taken_before_upgrades_and_leave_no_staging_behind()
    {
        var options = _app.Services.GetRequiredService<MapleOptions>();
        await using (var scope = _app.Services.CreateAsyncScope())
        {
            var initializer = scope.ServiceProvider.GetRequiredService<DatabaseInitializer>();
            initializer.BackupDatabase("before-upgrade-1");
            initializer.BackupDatabase("manual");
        }

        var before = Directory.GetFiles(options.BackupsDirectory, "maple-*.db").Order().ToArray();
        for (var i = 0; i < 30; i++)
        {
            await RunAsync(trigger: BackupTrigger.Scheduled, verify: false);
        }

        Assert.Equal(before, Directory.GetFiles(options.BackupsDirectory, "maple-*.db").Order().ToArray());
        Assert.Empty(Directory.EnumerateFiles(Path.Combine(options.BackupsDirectory, "run")));
        Assert.Equal(BackupStateStore.MaxRuns, (await RunsAsync()).Count);
    }

    [Fact]
    public async Task A_file_deleted_during_a_run_is_still_in_the_archive_and_is_deleted_when_the_run_ends()
    {
        await _admin.UploadAsync(RandomNumberGenerator.GetBytes(10_000), "doomed.png", "image/png");
        var store = _app.Services.GetRequiredService<AttachmentStore>();
        var key = store.EnumerateStorageKeys().Single();
        var target = new HookedTarget(_share.Path) { BeforeCreate = () => store.Delete(key) };

        var run = await RunAsync(() => target);

        Assert.Equal(BackupOutcome.Succeeded, run.Outcome);
        Assert.Contains($"attachments/{key}", ReadArchive(run.Name!).Keys);
        Assert.False(store.Exists(key));
    }

    [Fact]
    public async Task Backups_and_compaction_never_overlap()
    {
        var gate = _app.Services.GetRequiredService<BackupRunGate>();
        Assert.True(gate.TryEnter(ExclusiveTask.Backup, out _));
        var compact = await _admin.PostAsync("/api/v1/admin/storage/compact");
        gate.Exit(ExclusiveTask.Backup);

        Assert.Equal(HttpStatusCode.Conflict, compact.StatusCode);
        Assert.Contains("A backup is running", await compact.Content.ReadAsStringAsync(Ct), StringComparison.Ordinal);

        Assert.True(gate.TryEnter(ExclusiveTask.Compaction, out _));
        try
        {
            var busy = await Assert.ThrowsAsync<BackupBusyException>(() => RunAsync());
            Assert.Contains("compacted", busy.Message, StringComparison.Ordinal);
        }
        finally
        {
            gate.Exit(ExclusiveTask.Compaction);
        }

        Assert.Equal(HttpStatusCode.OK, (await _admin.PostAsync("/api/v1/admin/storage/compact")).StatusCode);
        Assert.Empty(await RunsAsync()); // a busy start is not a failed run
    }

    [Fact]
    public async Task A_copy_that_reads_back_differently_fails_the_run_and_is_removed()
    {
        var target = new HookedTarget(_share.Path) { CorruptReads = true };

        var run = await RunAsync(() => target);

        Assert.Equal((BackupOutcome.Failed, BackupError.VerifyFailed), (run.Outcome, run.Error));
        Assert.Empty(Directory.GetFiles(_share.Path));
        Assert.Empty(await ArchivesAsync());
    }

    [Fact]
    public async Task Too_little_space_in_the_folder_fails_before_writing()
    {
        var target = new HookedTarget(_share.Path) { Free = 1_000 };

        var run = await RunAsync(() => target);

        Assert.Equal(BackupError.NoSpace, run.Error);
        Assert.StartsWith("The backup folder has 1000 bytes free; this backup needs about", run.Message, StringComparison.Ordinal);
        Assert.Empty(Directory.GetFiles(_share.Path));
    }

    [Fact]
    public async Task A_stopped_run_is_recorded_as_stopped_and_leaves_no_partial_file()
    {
        var activity = _app.Services.GetRequiredService<BackupActivity>();
        var target = new HookedTarget(_share.Path) { BeforeCreate = () => activity.Stop() };

        var run = await RunAsync(() => target);

        Assert.Equal((BackupOutcome.Stopped, BackupError.Stopped), (run.Outcome, run.Error));
        Assert.Empty(Directory.GetFiles(_share.Path));
        Assert.Null(activity.Current);
    }

    [Fact]
    public async Task Old_partial_files_of_this_instance_are_removed_but_nobody_elses()
    {
        await RunAsync();
        var tag = (await ArchivesAsync()).Single().Name[13..19];
        string[] leftovers =
        [
            $"maple-backup-{tag}-20200101-030000Z.tar.partial", // ours, old: removed
            "maple-backup-abcdef-20200101-030000Z.tar.partial", // another instance's
            "holiday-photos.tar.partial",
        ];
        foreach (var name in leftovers)
        {
            File.WriteAllText(Path.Combine(_share.Path, name), "x");
        }

        await RunAsync();

        Assert.False(File.Exists(Path.Combine(_share.Path, leftovers[0])));
        Assert.True(File.Exists(Path.Combine(_share.Path, leftovers[1])));
        Assert.True(File.Exists(Path.Combine(_share.Path, leftovers[2])));
    }

    private async Task<BackupRun> RunAsync(Func<IBackupTarget>? open = null, BackupTrigger trigger = BackupTrigger.Manual, bool verify = true)
    {
        await using var scope = _app.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<BackupRunner>()
            .RunAsync(open ?? (() => new FolderBackupTarget(_share.Path)), trigger, verify, Ct);
    }

    private async Task<IReadOnlyList<BackupRun>> RunsAsync()
    {
        await using var scope = _app.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<BackupStateStore>().GetRunsAsync(Ct);
    }

    private async Task<IReadOnlyList<BackupArchiveRecord>> ArchivesAsync()
    {
        await using var scope = _app.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<BackupStateStore>().GetArchivesAsync(Ct);
    }

    private Dictionary<string, byte[]> ReadArchive(string name)
    {
        var entries = new Dictionary<string, byte[]>(StringComparer.Ordinal);
        using var file = File.OpenRead(Path.Combine(_share.Path, name));
        using var reader = new TarReader(file);
        while (reader.GetNextEntry() is { } entry)
        {
            using var content = new MemoryStream();
            entry.DataStream?.CopyTo(content);
            Assert.Equal(BackupArchiveWriter.AppUserId, entry.Uid);
            entries.Add(entry.Name, content.ToArray());
        }

        return entries;
    }

    /// <summary>A folder target with hooks: runs code before the archive is created, corrupts reads, fakes free space.</summary>
    private sealed class HookedTarget(string folder) : FolderBackupTarget(folder)
    {
        public Action? BeforeCreate { get; init; }

        public bool CorruptReads { get; init; }

        public long? Free { get; init; }

        public override Stream Create(string name)
        {
            if (name.EndsWith(BackupArchiveName.PartialSuffix, StringComparison.Ordinal))
            {
                BeforeCreate?.Invoke();
            }

            return base.Create(name);
        }

        public override Stream OpenRead(string name)
        {
            if (!CorruptReads)
            {
                return base.OpenRead(name);
            }

            var bytes = File.ReadAllBytes(Path.Combine(Location, name));
            bytes[bytes.Length / 2] ^= 0xFF;
            return new MemoryStream(bytes);
        }

        public override long? FreeBytes() => Free ?? base.FreeBytes();
    }
}
