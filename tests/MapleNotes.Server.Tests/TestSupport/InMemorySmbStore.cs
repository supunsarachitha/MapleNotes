using SMBLibrary;
using FileAttributes = SMBLibrary.FileAttributes;

namespace MapleNotes.Server.Tests.TestSupport;

/// <summary>
/// An in-memory file system for SMBLibrary's own SMB server, so the backup's SMB client can be tested over the real
/// protocol (negotiate, NTLMv2 sign-in, signing, create, write, rename, list, delete, free space) on loopback.
/// Only what a backup uses is implemented.
/// </summary>
internal sealed class InMemorySmbStore : INTFileStore
{
    private readonly Dictionary<string, Node> _nodes = new(StringComparer.OrdinalIgnoreCase) { [""] = new Node(true) };
    private readonly Lock _lock = new();

    /// <summary>Free space reported to the client.</summary>
    public long FreeBytes { get; set; } = 10L << 30;

    /// <summary>Refuse to create files (an account that cannot write).</summary>
    public bool DenyWrites { get; set; }

    /// <summary>Refuse to delete files (an account that cannot delete).</summary>
    public bool DenyDeletes { get; set; }

    /// <summary>Files in the store, by path.</summary>
    public IReadOnlyDictionary<string, byte[]> Files
    {
        get
        {
            lock (_lock)
            {
                return _nodes.Where(n => !n.Value.Directory).ToDictionary(n => n.Key, n => n.Value.Data.ToArray(), StringComparer.OrdinalIgnoreCase);
            }
        }
    }

    public NTStatus CreateFile(
        out object handle, out FileStatus fileStatus, string path, AccessMask desiredAccess, FileAttributes fileAttributes, ShareAccess shareAccess,
        CreateDisposition createDisposition, CreateOptions createOptions, SecurityContext securityContext)
    {
        lock (_lock)
        {
            handle = null!;
            fileStatus = FileStatus.FILE_DOES_NOT_EXIST;
            path = Normalize(path);
            var wantsDirectory = (createOptions & CreateOptions.FILE_DIRECTORY_FILE) != 0;
            if (!_nodes.TryGetValue(Parent(path), out var parent) || !parent.Directory)
            {
                return NTStatus.STATUS_OBJECT_PATH_NOT_FOUND;
            }

            var exists = _nodes.TryGetValue(path, out var node);
            if (exists && wantsDirectory && !node!.Directory)
            {
                return NTStatus.STATUS_NOT_A_DIRECTORY;
            }

            switch (createDisposition)
            {
                case CreateDisposition.FILE_OPEN when !exists:
                case CreateDisposition.FILE_OVERWRITE when !exists:
                    return NTStatus.STATUS_OBJECT_NAME_NOT_FOUND;
                case CreateDisposition.FILE_CREATE when exists:
                    return NTStatus.STATUS_OBJECT_NAME_COLLISION;
            }

            if (!exists)
            {
                if (DenyWrites)
                {
                    return NTStatus.STATUS_ACCESS_DENIED;
                }

                node = new Node(wantsDirectory);
                _nodes[path] = node;
                fileStatus = FileStatus.FILE_CREATED;
            }
            else if (createDisposition is CreateDisposition.FILE_OVERWRITE or CreateDisposition.FILE_OVERWRITE_IF or CreateDisposition.FILE_SUPERSEDE)
            {
                if (DenyWrites)
                {
                    return NTStatus.STATUS_ACCESS_DENIED;
                }

                node!.Data.SetLength(0);
                fileStatus = FileStatus.FILE_OVERWRITTEN;
            }
            else
            {
                fileStatus = FileStatus.FILE_OPENED;
            }

            handle = new Handle(path);
            return NTStatus.STATUS_SUCCESS;
        }
    }

    public NTStatus CloseFile(object handle)
    {
        lock (_lock)
        {
            if (handle is Handle { DeletePending: true } h)
            {
                _nodes.Remove(h.Path);
            }

            return NTStatus.STATUS_SUCCESS;
        }
    }

    public NTStatus ReadFile(out byte[] data, object handle, long offset, int maxCount)
    {
        lock (_lock)
        {
            var node = _nodes[((Handle)handle).Path];
            if (offset >= node.Data.Length)
            {
                data = [];
                return NTStatus.STATUS_END_OF_FILE;
            }

            data = node.Data.GetBuffer().AsSpan((int)offset, (int)Math.Min(maxCount, node.Data.Length - offset)).ToArray();
            return NTStatus.STATUS_SUCCESS;
        }
    }

    public NTStatus WriteFile(out int numberOfBytesWritten, object handle, long offset, byte[] data)
    {
        lock (_lock)
        {
            var node = _nodes[((Handle)handle).Path];
            node.Data.Position = offset;
            node.Data.Write(data);
            numberOfBytesWritten = data.Length;
            return NTStatus.STATUS_SUCCESS;
        }
    }

    public NTStatus FlushFileBuffers(object handle) => NTStatus.STATUS_SUCCESS;

    public NTStatus LockFile(object handle, long byteOffset, long length, bool exclusiveLock) => NTStatus.STATUS_NOT_SUPPORTED;

    public NTStatus UnlockFile(object handle, long byteOffset, long length) => NTStatus.STATUS_NOT_SUPPORTED;

    public NTStatus QueryDirectory(out List<QueryDirectoryFileInformation> result, object handle, string fileName, FileInformationClass informationClass)
    {
        lock (_lock)
        {
            var directory = ((Handle)handle).Path;
            result = [.. _nodes.Where(n => n.Key.Length > 0 && Parent(n.Key).Equals(directory, StringComparison.OrdinalIgnoreCase))
                .Select(n => (QueryDirectoryFileInformation)new FileDirectoryInformation
                {
                    FileName = n.Key[(n.Key.LastIndexOf('\\') + 1)..],
                    EndOfFile = n.Value.Data.Length,
                    AllocationSize = n.Value.Data.Length,
                    FileAttributes = n.Value.Directory ? FileAttributes.Directory : FileAttributes.Normal,
                    CreationTime = n.Value.Modified,
                    LastAccessTime = n.Value.Modified,
                    LastWriteTime = n.Value.Modified,
                    ChangeTime = n.Value.Modified,
                })];
            return informationClass == FileInformationClass.FileDirectoryInformation ? NTStatus.STATUS_SUCCESS : NTStatus.STATUS_NOT_SUPPORTED;
        }
    }

    public NTStatus GetFileInformation(out FileInformation result, object handle, FileInformationClass informationClass)
    {
        lock (_lock)
        {
            var node = _nodes[((Handle)handle).Path];
            var attributes = node.Directory ? FileAttributes.Directory : FileAttributes.Normal;
            result = informationClass switch
            {
                FileInformationClass.FileBasicInformation => new FileBasicInformation
                {
                    CreationTime = node.Modified, LastAccessTime = node.Modified, LastWriteTime = node.Modified, ChangeTime = node.Modified,
                    FileAttributes = attributes,
                },
                FileInformationClass.FileStandardInformation => new FileStandardInformation
                {
                    AllocationSize = node.Data.Length, EndOfFile = node.Data.Length, Directory = node.Directory, NumberOfLinks = 1,
                },
                FileInformationClass.FileNetworkOpenInformation => new FileNetworkOpenInformation
                {
                    CreationTime = node.Modified, LastAccessTime = node.Modified, LastWriteTime = node.Modified, ChangeTime = node.Modified,
                    AllocationSize = node.Data.Length, EndOfFile = node.Data.Length, FileAttributes = attributes,
                },
                _ => null!,
            };
            return result is null ? NTStatus.STATUS_NOT_SUPPORTED : NTStatus.STATUS_SUCCESS;
        }
    }

    public NTStatus SetFileInformation(object handle, FileInformation information)
    {
        lock (_lock)
        {
            var h = (Handle)handle;
            switch (information)
            {
                case FileDispositionInformation disposition:
                    if (DenyDeletes)
                    {
                        return NTStatus.STATUS_ACCESS_DENIED;
                    }

                    h.DeletePending = disposition.DeletePending;
                    return NTStatus.STATUS_SUCCESS;
                case FileRenameInformationType2 rename:
                    var to = Normalize(rename.FileName);
                    if (_nodes.ContainsKey(to) && !rename.ReplaceIfExists)
                    {
                        return NTStatus.STATUS_OBJECT_NAME_COLLISION;
                    }

                    _nodes[to] = _nodes[h.Path];
                    _nodes.Remove(h.Path);
                    h.Path = to;
                    return NTStatus.STATUS_SUCCESS;
                case FileBasicInformation:
                    return NTStatus.STATUS_SUCCESS;
                default:
                    return NTStatus.STATUS_NOT_SUPPORTED;
            }
        }
    }

    public NTStatus GetFileSystemInformation(out FileSystemInformation result, FileSystemInformationClass informationClass)
    {
        const uint bytesPerSector = 512;
        result = informationClass switch
        {
            FileSystemInformationClass.FileFsFullSizeInformation => new FileFsFullSizeInformation
            {
                TotalAllocationUnits = (100L << 30) / bytesPerSector,
                CallerAvailableAllocationUnits = FreeBytes / bytesPerSector,
                ActualAvailableAllocationUnits = FreeBytes / bytesPerSector,
                SectorsPerAllocationUnit = 1,
                BytesPerSector = bytesPerSector,
            },
            FileSystemInformationClass.FileFsSizeInformation => new FileFsSizeInformation
            {
                TotalAllocationUnits = (100L << 30) / bytesPerSector,
                AvailableAllocationUnits = FreeBytes / bytesPerSector,
                SectorsPerAllocationUnit = 1,
                BytesPerSector = bytesPerSector,
            },
            FileSystemInformationClass.FileFsAttributeInformation => new FileFsAttributeInformation
            {
                FileSystemAttributes = FileSystemAttributes.CasePreservedNames | FileSystemAttributes.UnicodeOnDisk,
                MaximumComponentNameLength = 255,
                FileSystemName = "NTFS",
            },
            FileSystemInformationClass.FileFsVolumeInformation => new FileFsVolumeInformation { VolumeLabel = "test" },
            FileSystemInformationClass.FileFsDeviceInformation => new FileFsDeviceInformation { DeviceType = DeviceType.Disk },
            _ => null!,
        };
        return result is null ? NTStatus.STATUS_NOT_SUPPORTED : NTStatus.STATUS_SUCCESS;
    }

    public NTStatus SetFileSystemInformation(FileSystemInformation information) => NTStatus.STATUS_NOT_SUPPORTED;

    public NTStatus GetSecurityInformation(out SecurityDescriptor result, object handle, SecurityInformation securityInformation)
    {
        result = null!;
        return NTStatus.STATUS_NOT_SUPPORTED;
    }

    public NTStatus SetSecurityInformation(object handle, SecurityInformation securityInformation, SecurityDescriptor securityDescriptor) =>
        NTStatus.STATUS_NOT_SUPPORTED;

    public NTStatus NotifyChange(
        out object ioRequest, object handle, NotifyChangeFilter completionFilter, bool watchTree, int outputBufferSize,
        OnNotifyChangeCompleted onNotifyChangeCompleted, object context)
    {
        ioRequest = null!;
        return NTStatus.STATUS_NOT_SUPPORTED;
    }

    public NTStatus Cancel(object ioRequest) => NTStatus.STATUS_NOT_SUPPORTED;

    public NTStatus DeviceIOControl(object handle, uint ctlCode, byte[] input, out byte[] output, int maxOutputLength)
    {
        output = null!;
        return NTStatus.STATUS_NOT_SUPPORTED;
    }

    private static string Normalize(string path) => path.Replace('/', '\\').Trim('\\');

    private static string Parent(string path) => path.LastIndexOf('\\') is var i and >= 0 ? path[..i] : "";

    private sealed class Node(bool directory)
    {
        public bool Directory { get; } = directory;

        public MemoryStream Data { get; } = new();

        public DateTime Modified { get; } = DateTime.UtcNow;
    }

    private sealed class Handle(string path)
    {
        public string Path { get; set; } = path;

        public bool DeletePending { get; set; }
    }
}
