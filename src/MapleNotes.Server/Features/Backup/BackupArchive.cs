using System.Formats.Tar;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace MapleNotes.Server.Features.Backup;

/// <summary>One file in an archive, as listed in its manifest.</summary>
/// <param name="Path">Path inside the archive (<c>maple.db</c>, <c>attachments/3f/9a/….bin</c>, <c>keys/key-….xml</c>).</param>
/// <param name="Size">Size in bytes.</param>
/// <param name="Sha256">SHA-256 of the content, lowercase hex.</param>
public sealed record BackupManifestFile(string Path, long Size, string Sha256);

/// <summary>
/// <c>MANIFEST.json</c>, the last entry of every archive: what it holds and which master key opens it.
/// </summary>
/// <param name="Format">Manifest format version.</param>
/// <param name="AppVersion">Version of the server that wrote it.</param>
/// <param name="KeyFingerprint">Fingerprint of the master key (8 hex characters, safe to show). The archive opens only
/// with that key; the server logs its own fingerprint at startup.</param>
/// <param name="StartedAtUtc">When the run began.</param>
/// <param name="FinishedAtUtc">When the last file was written.</param>
/// <param name="Files">Every other entry.</param>
public sealed record BackupManifest(
    int Format, string AppVersion, string KeyFingerprint, DateTime StartedAtUtc, DateTime FinishedAtUtc, IReadOnlyList<BackupManifestFile> Files);

/// <summary>A file on this server to put into the archive.</summary>
/// <param name="EntryPath">Path inside the archive, with forward slashes.</param>
/// <param name="SourcePath">Absolute path on disk.</param>
public sealed record BackupSourceFile(string EntryPath, string SourcePath);

/// <summary>What was written.</summary>
/// <param name="Bytes">Size of the archive.</param>
/// <param name="Files">Entries, the manifest not counted.</param>
/// <param name="Sha256">SHA-256 of the whole archive, lowercase hex.</param>
/// <param name="Manifest">The manifest written as the last entry.</param>
public sealed record BackupArchiveResult(long Bytes, int Files, string Sha256, BackupManifest Manifest);

/// <summary>Names of the files a run writes, and how to recognise them later.</summary>
public static partial class BackupArchiveName
{
    /// <summary>Name of the manifest entry.</summary>
    public const string ManifestEntry = "MANIFEST.json";

    /// <summary>Suffix while an archive is being written.</summary>
    public const string PartialSuffix = ".partial";

    /// <summary>Suffix of the checksum file beside each archive (<c>sha256sum -c</c> format).</summary>
    public const string ChecksumSuffix = ".sha256";

    /// <summary>The archive name for a run: <c>maple-backup-&lt;tag&gt;-YYYYMMDD-HHmmssZ.tar</c>, in UTC.</summary>
    /// <param name="tag">This instance's tag (6 hex characters).</param>
    /// <param name="startedUtc">When the run began.</param>
    /// <returns>The file name.</returns>
    public static string For(string tag, DateTime startedUtc) =>
        string.Create(CultureInfo.InvariantCulture, $"maple-backup-{tag}-{startedUtc:yyyyMMdd-HHmmss}Z.tar");

    /// <summary>Reads an archive name (also with the partial or checksum suffix).</summary>
    /// <param name="name">A file name.</param>
    /// <param name="tag">Its instance tag.</param>
    /// <param name="startedUtc">When its run began.</param>
    /// <param name="suffix">"", <see cref="PartialSuffix"/> or <see cref="ChecksumSuffix"/>.</param>
    /// <returns>False for any other file, which the feature never touches.</returns>
    public static bool TryParse(string name, out string tag, out DateTime startedUtc, out string suffix)
    {
        var match = Pattern().Match(name);
        tag = suffix = "";
        startedUtc = default;
        if (!match.Success
            || !DateTime.TryParseExact(match.Groups[2].Value + match.Groups[3].Value, "yyyyMMddHHmmss", CultureInfo.InvariantCulture,
                DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out startedUtc))
        {
            return false;
        }

        tag = match.Groups[1].Value;
        suffix = match.Groups[4].Value;
        return true;
    }

    [GeneratedRegex(@"^maple-backup-([0-9a-f]{6})-(\d{8})-(\d{6})Z\.tar(\.partial|\.sha256)?$", RegexOptions.CultureInvariant)]
    private static partial Regex Pattern();
}

/// <summary>
/// Writes one backup as an uncompressed tar archive (POSIX pax), streamed straight to the target: nothing but the
/// database snapshot is staged on this server. The content is ciphertext already (the database is SQLCipher, the files
/// are encrypted, the key ring is wrapped), so compression would gain nothing. Each entry's SHA-256 goes into the
/// manifest and the whole archive's SHA-256 is computed while writing, so the copy can be checked after upload and on
/// the NAS (<c>sha256sum -c</c>).
/// </summary>
public static class BackupArchiveWriter
{
    /// <summary>Owner of the entries: the container's app user, so <c>tar xf</c> as root restores files it can read.</summary>
    public const int AppUserId = 1654;

    private static readonly JsonSerializerOptions ManifestJson = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    /// <summary>Writes the archive.</summary>
    /// <param name="output">Where to write; not closed.</param>
    /// <param name="files">Files in order; the manifest is added last.</param>
    /// <param name="appVersion">For the manifest.</param>
    /// <param name="keyFingerprint">For the manifest.</param>
    /// <param name="startedUtc">For the manifest.</param>
    /// <param name="clock">Clock for the manifest's end time.</param>
    /// <param name="progress">Called after each file with the bytes and files written so far.</param>
    /// <param name="cancellationToken">Stops between and within files.</param>
    /// <returns>What was written. Files that vanished before they were copied are left out (and from the manifest).</returns>
    public static BackupArchiveResult Write(
        Stream output, IReadOnlyList<BackupSourceFile> files, string appVersion, string keyFingerprint, DateTime startedUtc,
        TimeProvider clock, Action<long, int> progress, CancellationToken cancellationToken)
    {
        using var archiveHash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        using var counted = new HashingWriteStream(output, archiveHash, cancellationToken);
        var listed = new List<BackupManifestFile>(files.Count);
        using (var tar = new TarWriter(counted, TarEntryFormat.Pax, leaveOpen: true))
        {
            foreach (var file in files)
            {
                cancellationToken.ThrowIfCancellationRequested();
                FileStream source;
                try
                {
                    source = new FileStream(file.SourcePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16);
                }
                catch (FileNotFoundException)
                {
                    continue; // held back by the run gate, so this is a file created and removed during the run
                }
                catch (DirectoryNotFoundException)
                {
                    continue;
                }

                using (source)
                using (var entryHash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256))
                using (var hashed = new HashingReadStream(source, entryHash))
                {
                    var entry = NewEntry(file.EntryPath, File.GetLastWriteTimeUtc(file.SourcePath));
                    entry.DataStream = hashed;
                    tar.WriteEntry(entry);
                    listed.Add(new BackupManifestFile(file.EntryPath, hashed.Length, Convert.ToHexStringLower(entryHash.GetHashAndReset())));
                }

                progress(counted.Written, listed.Count);
            }

            var manifest = new BackupManifest(1, appVersion, keyFingerprint, startedUtc, clock.GetUtcNow().UtcDateTime, listed);
            using var manifestBytes = new MemoryStream(JsonSerializer.SerializeToUtf8Bytes(manifest, ManifestJson));
            var manifestEntry = NewEntry(BackupArchiveName.ManifestEntry, clock.GetUtcNow().UtcDateTime);
            manifestEntry.DataStream = manifestBytes;
            tar.WriteEntry(manifestEntry);
            tar.Dispose(); // writes the end-of-archive blocks, so they are part of the hash and the count
            counted.Flush();
            return new BackupArchiveResult(counted.Written, listed.Count, Convert.ToHexStringLower(archiveHash.GetHashAndReset()), manifest);
        }
    }

    /// <summary>Reads a stream to its end and returns its SHA-256 and length.</summary>
    /// <param name="input">The stream.</param>
    /// <param name="progress">Called with the bytes read so far, every few megabytes.</param>
    /// <param name="cancellationToken">Stops reading.</param>
    /// <returns>Hash (lowercase hex) and length.</returns>
    public static (string Sha256, long Length) Hash(Stream input, Action<long> progress, CancellationToken cancellationToken)
    {
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        var buffer = new byte[1 << 20];
        long total = 0, reported = 0;
        int read;
        while ((read = input.Read(buffer)) > 0)
        {
            cancellationToken.ThrowIfCancellationRequested();
            hash.AppendData(buffer, 0, read);
            total += read;
            if (total - reported >= 8 << 20)
            {
                progress(total);
                reported = total;
            }
        }

        progress(total);
        return (Convert.ToHexStringLower(hash.GetHashAndReset()), total);
    }

    /// <summary>The checksum file's text, as <c>sha256sum</c> writes it.</summary>
    /// <param name="sha256">The archive's hash.</param>
    /// <param name="archiveName">The archive's file name.</param>
    /// <returns>One line.</returns>
    public static byte[] ChecksumFile(string sha256, string archiveName) => Encoding.UTF8.GetBytes($"{sha256}  {archiveName}\n");

    private static PaxTarEntry NewEntry(string path, DateTime modifiedUtc) =>
        new(TarEntryType.RegularFile, path)
        {
            ModificationTime = new DateTimeOffset(DateTime.SpecifyKind(modifiedUtc, DateTimeKind.Utc)),
            Mode = UnixFileMode.UserRead | UnixFileMode.UserWrite,
            Uid = AppUserId,
            Gid = AppUserId,
        };

    /// <summary>Hashes what is read through it; reports the source's length so the tar writer knows the entry size.</summary>
    private sealed class HashingReadStream(Stream inner, IncrementalHash hash) : Stream
    {
        private readonly long _length = inner.Length;
        private long _read;

        public override bool CanRead => true;

        public override bool CanSeek => true; // only so TarWriter can read Length; the position never moves backwards

        public override bool CanWrite => false;

        public override long Length => _length;

        public override long Position
        {
            get => _read;
            set
            {
                if (value != _read)
                {
                    throw new NotSupportedException();
                }
            }
        }

        public override int Read(byte[] buffer, int offset, int count) => Read(buffer.AsSpan(offset, count));

        public override int Read(Span<byte> buffer)
        {
            // Never past the length measured at the start: a file is never appended to, but the entry size is fixed.
            var max = (int)Math.Min(buffer.Length, _length - _read);
            var read = max <= 0 ? 0 : inner.Read(buffer[..max]);
            if (read == 0 && _read < _length)
            {
                throw new IOException("A file became shorter while it was being backed up.");
            }

            hash.AppendData(buffer[..read]);
            _read += read;
            return read;
        }

        public override long Seek(long offset, SeekOrigin origin) =>
            origin == SeekOrigin.Begin && offset == _read ? _read
            : origin == SeekOrigin.Current && offset == 0 ? _read
            : throw new NotSupportedException();

        public override void Flush()
        {
        }

        public override void SetLength(long value) => throw new NotSupportedException();

        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }

    /// <summary>Hashes and counts what is written through it.</summary>
    private sealed class HashingWriteStream(Stream inner, IncrementalHash hash, CancellationToken cancellationToken) : Stream
    {
        public long Written { get; private set; }

        public override bool CanRead => false;

        public override bool CanSeek => false;

        public override bool CanWrite => true;

        public override long Length => throw new NotSupportedException();

        public override long Position
        {
            get => Written;
            set => throw new NotSupportedException();
        }

        public override void Write(byte[] buffer, int offset, int count) => Write(buffer.AsSpan(offset, count));

        public override void Write(ReadOnlySpan<byte> buffer)
        {
            cancellationToken.ThrowIfCancellationRequested();
            inner.Write(buffer);
            hash.AppendData(buffer);
            Written += buffer.Length;
        }

        public override void Flush() => inner.Flush();

        public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

        public override void SetLength(long value) => throw new NotSupportedException();
    }
}
