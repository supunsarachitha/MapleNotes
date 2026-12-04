namespace MapleNotes.Server.Features.Backup;

/// <summary>The step a run is on.</summary>
public enum BackupStep
{
    /// <summary>Copying the database.</summary>
    Snapshot,

    /// <summary>Writing the archive (database copy and files).</summary>
    Files,

    /// <summary>Writing the key ring and the manifest.</summary>
    KeyRing,

    /// <summary>Reading the archive back from the backup folder and comparing hashes.</summary>
    Verify,

    /// <summary>Deleting old archives.</summary>
    Retention,
}

/// <summary>A running backup, as the status endpoint shows it.</summary>
/// <param name="RunId">Run ID.</param>
/// <param name="StartedAtUtc">Start.</param>
/// <param name="Trigger">What started it.</param>
/// <param name="Step">Current step.</param>
/// <param name="BytesDone">Bytes of the current step done.</param>
/// <param name="BytesTotal">Bytes of the current step in all (an estimate while writing).</param>
/// <param name="FilesDone">Files written.</param>
/// <param name="FilesTotal">Files to write, the database copy and key ring included.</param>
/// <param name="DatabaseBytes">Size of the database copy.</param>
/// <param name="StopRequested">An administrator asked it to stop.</param>
public sealed record BackupProgress(
    Guid RunId, DateTime StartedAtUtc, BackupTrigger Trigger, BackupStep Step, long BytesDone, long BytesTotal, int FilesDone, int FilesTotal,
    long DatabaseBytes, bool StopRequested);

/// <summary>
/// The one backup that may run at a time: its progress, and a way to stop it. A singleton, since a run outlives the
/// request or timer tick that started it.
/// </summary>
/// <param name="time">Clock for the run's time limit.</param>
public sealed class BackupActivity(TimeProvider time)
{
    /// <summary>The longest a run may take before it is stopped.</summary>
    public static readonly TimeSpan MaxRunTime = TimeSpan.FromHours(4);

    private readonly Lock _lock = new();
    private BackupProgress? _progress;
    private CancellationTokenSource? _stop;
    private CancellationTokenSource? _linked;

    /// <summary>The running backup, or null.</summary>
    public BackupProgress? Current
    {
        get
        {
            lock (_lock)
            {
                return _progress;
            }
        }
    }

    /// <summary>Whether the running backup ran out of time (rather than being stopped).</summary>
    public bool TimedOut { get; private set; }

    /// <summary>Starts tracking a run, unless one is running.</summary>
    /// <param name="runId">The new run's ID.</param>
    /// <param name="trigger">What started it.</param>
    /// <param name="cancellationToken">Stops it too (server shutdown).</param>
    /// <param name="runToken">Cancelled when it is stopped, times out or the server stops.</param>
    /// <returns>False when another run is going.</returns>
    public bool TryBegin(Guid runId, BackupTrigger trigger, CancellationToken cancellationToken, out CancellationToken runToken)
    {
        lock (_lock)
        {
            runToken = default;
            if (_progress is not null)
            {
                return false;
            }

            TimedOut = false;
            _stop = new CancellationTokenSource(MaxRunTime, time);
            _stop.Token.Register(() => TimedOut = _progress is { StopRequested: false });
            _linked = CancellationTokenSource.CreateLinkedTokenSource(_stop.Token, cancellationToken);
            runToken = _linked.Token;
            _progress = new BackupProgress(runId, time.GetUtcNow().UtcDateTime, trigger, BackupStep.Snapshot, 0, 0, 0, 0, 0, false);
            return true;
        }
    }

    /// <summary>Updates the running backup's progress.</summary>
    /// <param name="update">Makes the new progress from the old.</param>
    public void Report(Func<BackupProgress, BackupProgress> update)
    {
        lock (_lock)
        {
            if (_progress is not null)
            {
                _progress = update(_progress) with { StopRequested = _progress.StopRequested };
            }
        }
    }

    /// <summary>Asks the running backup to stop.</summary>
    /// <returns>False when none is running.</returns>
    public bool Stop()
    {
        lock (_lock)
        {
            if (_progress is null || _stop is null)
            {
                return false;
            }

            _progress = _progress with { StopRequested = true };
            _stop.Cancel();
            return true;
        }
    }

    /// <summary>Whether a stop was asked for the running backup.</summary>
    public bool StopRequested
    {
        get
        {
            lock (_lock)
            {
                return _progress?.StopRequested == true;
            }
        }
    }

    /// <summary>Stops tracking the run that ended.</summary>
    public void End()
    {
        lock (_lock)
        {
            _progress = null;
            _linked?.Dispose();
            _stop?.Dispose();
            _linked = _stop = null;
        }
    }
}
