namespace MapleNotes.Server.Infrastructure.Storage;

/// <summary>A long task that must not overlap another one of its kind.</summary>
public enum ExclusiveTask
{
    /// <summary>A backup run is copying the database and the files.</summary>
    Backup,

    /// <summary>The database is being compacted (<c>VACUUM</c>).</summary>
    Compaction,
}

/// <summary>
/// Keeps a backup run and database compaction apart, and holds back attachment deletions while a backup runs.
/// </summary>
/// <remarks>
/// <para>
/// A run takes a snapshot of the database first and copies the attachment files afterwards. Files never change in
/// place, but they are deleted (a replaced photo, an emptied trash, an encryption change, a deleted account): a file
/// the snapshot still points at could vanish before the run copies it. While a backup holds the gate,
/// <see cref="AttachmentStore.Delete"/> therefore only records the deletion, and the deletions are carried out when the
/// run ends. If the process stops first, the hourly orphan cleanup removes those files, so a deletion is delayed by at
/// most one run.
/// </para>
/// <para>The server is a single process, so one in-memory gate per process is enough.</para>
/// </remarks>
public sealed class BackupRunGate
{
    private readonly Lock _lock = new();
    private readonly List<Action> _deferred = [];
    private ExclusiveTask? _holder;

    /// <summary>The task holding the gate, or null when it is free.</summary>
    public ExclusiveTask? Holder
    {
        get
        {
            lock (_lock)
            {
                return _holder;
            }
        }
    }

    /// <summary>Takes the gate for a task, unless another task holds it.</summary>
    /// <param name="task">The task starting.</param>
    /// <param name="busyWith">The task holding the gate when it was not free.</param>
    /// <returns>True when the gate was taken.</returns>
    public bool TryEnter(ExclusiveTask task, out ExclusiveTask? busyWith)
    {
        lock (_lock)
        {
            busyWith = _holder;
            if (_holder is not null)
            {
                return false;
            }

            _holder = task;
            return true;
        }
    }

    /// <summary>Releases the gate. Leaving a backup carries out the deletions held back meanwhile.</summary>
    /// <param name="task">The task that held the gate.</param>
    /// <returns>How many held-back deletions were carried out.</returns>
    public int Exit(ExclusiveTask task)
    {
        List<Action> deferred;
        lock (_lock)
        {
            if (_holder != task)
            {
                return 0;
            }

            _holder = null;
            deferred = [.. _deferred];
            _deferred.Clear();
        }

        foreach (var delete in deferred)
        {
            try
            {
                delete();
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                // The orphan cleanup removes it later.
            }
        }

        return deferred.Count;
    }

    /// <summary>Holds a deletion back while a backup runs.</summary>
    /// <param name="delete">The deletion.</param>
    /// <returns>True when it was held back; false when no backup runs and the caller should delete now.</returns>
    public bool DeferWhileBackingUp(Action delete)
    {
        lock (_lock)
        {
            if (_holder != ExclusiveTask.Backup)
            {
                return false;
            }

            _deferred.Add(delete);
            return true;
        }
    }
}
