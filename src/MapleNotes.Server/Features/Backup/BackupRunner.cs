using System.Globalization;
using MapleNotes.Server.Domain;
using MapleNotes.Server.Features.Audit;
using MapleNotes.Server.Infrastructure.Configuration;
using MapleNotes.Server.Infrastructure.Crypto;
using MapleNotes.Server.Infrastructure.Persistence;
using MapleNotes.Server.Infrastructure.Storage;

namespace MapleNotes.Server.Features.Backup;

/// <summary>Another run, or a database compaction, is going; nothing was started.</summary>
/// <param name="message">What is busy, in a sentence.</param>
public sealed class BackupBusyException(string message) : Exception(message);

/// <summary>
/// Carries out one backup run: a database snapshot, then one archive with the database, the attachment files, the key
/// ring and a manifest, streamed to the target, renamed into place, checked, and recorded in the history.
/// </summary>
/// <remarks>
/// Order matters for consistency: the run first takes the <see cref="BackupRunGate"/> (attachment deletions wait from
/// then on, and compaction cannot start), then snapshots the database, then lists and copies the files, so every file
/// the snapshot refers to is still there. Files created after the snapshot are copied too; after a restore they are
/// orphans, which the hourly cleanup removes. The snapshot is staged in <c>backups/run/</c> under a <c>.tmp</c> name,
/// outside the <c>maple-*.db</c> pattern, so it never pushes out the copies taken before upgrades, and it is deleted
/// when the run ends. The master key is never in the archive: the server only holds keys derived from it.
/// </remarks>
/// <param name="options">Where the data lives.</param>
/// <param name="keys">The database key and the key fingerprint.</param>
/// <param name="gate">Keeps backups and compaction apart and holds attachment deletions back.</param>
/// <param name="store">The attachment files.</param>
/// <param name="activity">The running backup's progress and stop switch.</param>
/// <param name="state">History and the archives this feature wrote.</param>
/// <param name="audit">Records retention deletions and archives that went missing.</param>
/// <param name="time">Clock.</param>
/// <param name="logger">Logger.</param>
public sealed class BackupRunner(
    MapleOptions options, KeyMaterial keys, BackupRunGate gate, AttachmentStore store, BackupActivity activity, BackupStateStore state,
    AuditLog audit, TimeProvider time, ILogger<BackupRunner> logger)
{
    /// <summary>The run's warning when the backup folder does not allow deleting.</summary>
    public const string CannotDeleteWarning =
        "Couldn't remove old backups: Maple Notes isn't allowed to delete files in the backup folder. Old copies are kept.";

    /// <summary>Partial archives of this instance older than this are deleted by the next run.</summary>
    public static readonly TimeSpan StalePartialAge = TimeSpan.FromHours(24);

    /// <summary>The folder in the backups directory where a run stages its database copy.</summary>
    public string StagingDirectory => Path.Combine(options.BackupsDirectory, "run");

    /// <summary>Runs a backup and records it in the history.</summary>
    /// <param name="openTarget">Opens the target (connects on first use).</param>
    /// <param name="trigger">What started it.</param>
    /// <param name="verify">Read the archive back and compare hashes.</param>
    /// <param name="cancellationToken">Stops the run (server shutdown).</param>
    /// <param name="retentionZone">Apply retention after a successful run, judging days in this zone; null for none.</param>
    /// <returns>The recorded run; failures are recorded, not thrown.</returns>
    /// <exception cref="BackupBusyException">Another run or a compaction is going.</exception>
    public async Task<BackupRun> RunAsync(
        Func<IBackupTarget> openTarget, BackupTrigger trigger, bool verify, CancellationToken cancellationToken, TimeZoneInfo? retentionZone = null)
    {
        var runId = Guid.CreateVersion7();
        if (!activity.TryBegin(runId, trigger, cancellationToken, out var runToken))
        {
            throw new BackupBusyException("A backup is already running.");
        }

        try
        {
            if (!gate.TryEnter(ExclusiveTask.Backup, out _))
            {
                throw new BackupBusyException("The database is being compacted. Try again when it has finished.");
            }

            var started = time.GetUtcNow().UtcDateTime;
            var staging = Path.Combine(StagingDirectory, $"{runId:N}.tmp");
            BackupRun run;
            Written? written = null;
            var tag = "";
            try
            {
                tag = await state.GetOrCreateTagAsync(cancellationToken);
                var known = await state.GetArchivesAsync(cancellationToken);
                try
                {
                    written = await Task.Run(() => Execute(openTarget, tag, started, staging, verify, known, retentionZone, runToken), runToken);
                    run = new BackupRun(runId, started, time.GetUtcNow().UtcDateTime, trigger, BackupOutcome.Succeeded, written.Bytes,
                        written.Files, written.Name, written.Sha256, written.Verified, null, null, written.Warning, written.Deleted.Count,
                        written.FreeBytes);
                }
                catch (Exception ex) when (Classify(ex, cancellationToken) is { } failure)
                {
                    run = new BackupRun(runId, started, time.GetUtcNow().UtcDateTime, trigger,
                        failure.Code == BackupError.Stopped ? BackupOutcome.Stopped : BackupOutcome.Failed, 0, 0, null, null, false,
                        failure.Code, failure.Message, null);
                    logger.LogWarning(ex, "Backup run {RunId} failed: {Message}", runId, failure.Message);
                }
            }
            finally
            {
                DeleteStaging(staging);
                gate.Exit(ExclusiveTask.Backup);
            }

            // Saved without the run's token: a stopped run is still recorded.
            if (run is { Outcome: BackupOutcome.Succeeded, Name: { } name } && written is not null)
            {
                var gone = written.Deleted.Concat(written.Missing).ToHashSet(StringComparer.Ordinal);
                var archives = await state.GetArchivesAsync(CancellationToken.None);
                await state.SaveArchivesAsync(
                    archives.Where(a => a.Name != name && !gone.Contains(a.Name)).Append(new BackupArchiveRecord(name, run.StartedAtUtc, run.Bytes)),
                    CancellationToken.None);
                await RecordRetentionAsync(written, written.Location);
            }

            await state.AddRunAsync(run, CancellationToken.None);
            return run;
        }
        finally
        {
            activity.End();
        }
    }

    private (BackupError Code, string Message)? Classify(Exception ex, CancellationToken serverStopping) => ex switch
    {
        OperationCanceledException when activity.StopRequested => (BackupError.Stopped, "Stopped by an administrator."),
        OperationCanceledException when activity.TimedOut =>
            (BackupError.TimedOut, $"The backup took longer than {BackupActivity.MaxRunTime.TotalHours:0} hours and was stopped."),
        OperationCanceledException when serverStopping.IsCancellationRequested => (BackupError.Stopped, "The server stopped during the backup."),
        BackupTargetException target => (target.Code, target.Message),
        IOException or UnauthorizedAccessException => (BackupError.Failed, $"Couldn't write the backup: {ex.Message}"),
        BackupBusyException => null,
        _ => (BackupError.Failed, $"The backup failed: {ex.Message}"),
    };

    private sealed record Written(
        long Bytes, int Files, string Name, string Sha256, bool Verified, string? Warning, long? FreeBytes, IReadOnlyList<string> Deleted,
        IReadOnlyList<string> Missing, string Location);

    private async Task RecordRetentionAsync(Written written, string location)
    {
        if (written.Deleted.Count > 0)
        {
            await audit.RecordAsync(AuditEvent.BackupPruned, "",
                $"Deleted {written.Deleted.Count} old backup(s) from {location}: {string.Join(", ", written.Deleted)}.", CancellationToken.None);
        }

        if (written.Missing.Count > 0)
        {
            await audit.RecordAsync(AuditEvent.BackupPruned, "",
                $"{written.Missing.Count} backup(s) this server wrote are no longer in {location}: {string.Join(", ", written.Missing)}. " +
                "Something else deleted them.", CancellationToken.None);
        }
    }

    private Written Execute(
        Func<IBackupTarget> openTarget, string tag, DateTime started, string staging, bool verify, IReadOnlyList<BackupArchiveRecord> known,
        TimeZoneInfo? retentionZone, CancellationToken token)
    {
        CleanStagingDirectory();
        activity.Report(p => p with { Step = BackupStep.Snapshot });
        DatabaseInitializer.WriteSnapshot(options, keys, staging);
        var databaseBytes = new FileInfo(staging).Length;
        token.ThrowIfCancellationRequested();

        var files = new List<BackupSourceFile> { new("maple.db", staging) };
        files.AddRange(store.EnumerateStorageKeys().Order(StringComparer.Ordinal)
            .Select(key => new BackupSourceFile($"attachments/{key}", Path.Combine(options.AttachmentsDirectory, key.Replace('/', Path.DirectorySeparatorChar)))));
        var keyRingStart = files.Count;
        if (Directory.Exists(options.KeysDirectory))
        {
            files.AddRange(Directory.GetFiles(options.KeysDirectory, "key-*.xml").Order(StringComparer.Ordinal)
                .Select(path => new BackupSourceFile($"keys/{Path.GetFileName(path)}", path)));
        }

        var estimate = files.Sum(f => File.Exists(f.SourcePath) ? new FileInfo(f.SourcePath).Length + 1024 : 0) + 64 * 1024;
        activity.Report(p => p with
        {
            Step = BackupStep.Files, BytesTotal = estimate, BytesDone = 0, FilesTotal = files.Count, FilesDone = 0, DatabaseBytes = databaseBytes,
        });

        using var target = openTarget();
        target.EnsureFolder();
        if (target.FreeBytes() is { } free && free < estimate)
        {
            throw new BackupTargetException(BackupError.NoSpace,
                $"The backup folder has {Size(free)} free; this backup needs about {Size(estimate)}.");
        }

        RemoveStalePartials(target, tag, started);

        var name = BackupArchiveName.For(tag, started);
        var partial = name + BackupArchiveName.PartialSuffix;
        BackupArchiveResult result;
        try
        {
            using (var output = target.Create(partial))
            {
                result = BackupArchiveWriter.Write(output, files, AppVersion, keys.Fingerprint, started, time,
                    (bytes, done) => activity.Report(p => p with
                    {
                        Step = done >= keyRingStart ? BackupStep.KeyRing : BackupStep.Files, BytesDone = Math.Min(bytes, estimate), FilesDone = done,
                    }), token);
            }

            target.Rename(partial, name);
        }
        catch
        {
            TryDelete(target, partial);
            throw;
        }

        using (var checksum = target.Create(name + BackupArchiveName.ChecksumSuffix))
        {
            checksum.Write(BackupArchiveWriter.ChecksumFile(result.Sha256, name));
        }

        if (verify)
        {
            activity.Report(p => p with { Step = BackupStep.Verify, BytesDone = 0, BytesTotal = result.Bytes });
            (string Sha256, long Length) readBack;
            using (var input = target.OpenRead(name))
            {
                readBack = BackupArchiveWriter.Hash(input, bytes => activity.Report(p => p with { BytesDone = bytes }), token);
            }

            if (readBack.Sha256 != result.Sha256 || readBack.Length != result.Bytes)
            {
                TryDelete(target, name);
                TryDelete(target, name + BackupArchiveName.ChecksumSuffix);
                throw new BackupTargetException(BackupError.VerifyFailed,
                    $"The copy read back from the backup folder did not match what was written ({Size(readBack.Length)} of {Size(result.Bytes)}). It was deleted.");
            }
        }

        long? freeAfter;
        try
        {
            freeAfter = target.FreeBytes();
        }
        catch (Exception ex) when (ex is IOException or BackupTargetException)
        {
            freeAfter = null;
        }

        (List<string> Deleted, List<string> Missing, string? Warning) retention = retentionZone is null
            ? ([], [], null)
            : ApplyRetention(target, tag, known, new BackupArchiveRecord(name, started, result.Bytes), retentionZone);
        var (deleted, missing, warning) = retention;
        if (deleted.Count > 0)
        {
            try
            {
                freeAfter = target.FreeBytes();
            }
            catch (Exception ex) when (ex is IOException or BackupTargetException)
            {
                // Keep the earlier reading.
            }
        }

        return new Written(result.Bytes, result.Files, name, result.Sha256, verify, warning, freeAfter, deleted, missing, target.Location);
    }

    /// <summary>
    /// Deletes this server's archives that GFS retention no longer keeps. Only archives named with this instance's tag
    /// and recorded as written by it are considered; any other file in the folder is never touched. Archives recorded
    /// but no longer in the folder are reported as missing. If the folder does not allow deleting, the run still succeeds, with
    /// a warning, and the old copies stay.
    /// </summary>
    private (List<string> Deleted, List<string> Missing, string? Warning) ApplyRetention(
        IBackupTarget target, string tag, IReadOnlyList<BackupArchiveRecord> known, BackupArchiveRecord latest, TimeZoneInfo zone)
    {
        activity.Report(p => p with { Step = BackupStep.Retention, BytesDone = 0, BytesTotal = 0 });
        var present = target.List().Select(f => f.Name).ToHashSet(StringComparer.Ordinal);
        var own = known
            .Where(a => a.Name != latest.Name && BackupArchiveName.TryParse(a.Name, out var fileTag, out _, out var suffix) && fileTag == tag && suffix.Length == 0)
            .ToList();
        var missing = own.Where(a => !present.Contains(a.Name)).Select(a => a.Name).ToList();
        var plan = GfsRetention.Plan(own.Where(a => present.Contains(a.Name)).Append(latest).Select(a => (a.Name, a.StartedAtUtc)), zone);
        var deleted = new List<string>();
        string? warning = missing.Count > 0
            ? $"{missing.Count} older backup(s) are no longer in the backup folder; something else deleted them."
            : null;
        foreach (var name in plan.Where(p => p.Value == BackupSlot.None).Select(p => p.Key).Order(StringComparer.Ordinal))
        {
            try
            {
                target.Delete(name);
            }
            catch (BackupTargetException ex) when (ex.Code == BackupError.AccessDenied)
            {
                warning = CannotDeleteWarning;
                break;
            }
            catch (Exception ex) when (ex is BackupTargetException or IOException or UnauthorizedAccessException)
            {
                warning = $"Couldn't remove the old backup {name}: {ex.Message}";
                break;
            }

            deleted.Add(name);
            TryDelete(target, name + BackupArchiveName.ChecksumSuffix);
        }

        return (deleted, missing, warning);
    }

    /// <summary>The server's version, written into each manifest.</summary>
    public static string AppVersion => typeof(BackupRunner).Assembly.GetName().Version?.ToString(3) ?? "0.0.0";

    /// <summary>A size for messages: "2.1 GB", "640 MB".</summary>
    /// <param name="bytes">Bytes.</param>
    /// <returns>The size in words.</returns>
    public static string Size(long bytes) => bytes switch
    {
        >= 1L << 30 => string.Create(CultureInfo.InvariantCulture, $"{bytes / (double)(1L << 30):0.#} GB"),
        >= 1L << 20 => string.Create(CultureInfo.InvariantCulture, $"{bytes / (double)(1L << 20):0} MB"),
        >= 1L << 10 => string.Create(CultureInfo.InvariantCulture, $"{bytes / (double)(1L << 10):0} KB"),
        _ => string.Create(CultureInfo.InvariantCulture, $"{bytes} bytes"),
    };

    private static void RemoveStalePartials(IBackupTarget target, string tag, DateTime now)
    {
        foreach (var file in target.List())
        {
            if (BackupArchiveName.TryParse(file.Name, out var fileTag, out var startedUtc, out var suffix)
                && fileTag == tag && suffix == BackupArchiveName.PartialSuffix && now - startedUtc > StalePartialAge)
            {
                TryDelete(target, file.Name);
            }
        }
    }

    private static void TryDelete(IBackupTarget target, string name)
    {
        try
        {
            target.Delete(name);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or BackupTargetException)
        {
            // The next run removes a stale partial; anything else stays for the administrator.
        }
    }

    private void CleanStagingDirectory()
    {
        if (!Directory.Exists(StagingDirectory))
        {
            return;
        }

        foreach (var leftover in Directory.GetFiles(StagingDirectory, "*.tmp*"))
        {
            DeleteFile(leftover); // a run that died with the process
        }
    }

    private static void DeleteStaging(string staging)
    {
        foreach (var path in new[] { staging, staging + "-wal", staging + "-shm", staging + "-journal" })
        {
            DeleteFile(path);
        }
    }

    private static void DeleteFile(string path)
    {
        try
        {
            File.Delete(path);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // Removed by the next run.
        }
    }
}
