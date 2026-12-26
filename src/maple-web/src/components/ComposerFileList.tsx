import { X, FileText, AlertCircle } from "lucide-react";
import { AttachmentThumbnail } from "./AttachmentGallery";
import { formatBytes } from "../lib/format";
import type { Attachment } from "../lib/types";

export interface ComposerFile {
  key: string;
  name: string;
  size: number;
  isImage: boolean;
  previewUrl?: string;
  progress: number;
  attachment?: Attachment;
  error?: string;
  /** A sticker from a sticker pack: shown whole, not cropped. */
  sticker?: boolean;
  /** Already attached to the note being edited (so not deleted when the edit is cancelled). */
  existing: boolean;
  abort?: AbortController;
}

export function fromAttachment(attachment: Attachment): ComposerFile {
  return {
    key: `existing-${attachment.id}`,
    name: attachment.fileName,
    size: attachment.sizeBytes,
    isImage: attachment.isImage,
    // End-to-end images are decrypted by <AttachmentThumbnail>; plain ones load straight from their URL.
    previewUrl: attachment.isImage && !attachment.endToEnd ? attachment.url : undefined,
    progress: 1,
    attachment,
    sticker: attachment.isSticker === true,
    existing: true,
  };
}

/** The files attached to the note being written: previews, upload progress, errors and a remove button each. */
export function ComposerFileList({ files, removeFile }: { files: ComposerFile[]; removeFile: (file: ComposerFile) => void }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-2" aria-label="Attached files">
      {files.map((file) => (
        <li
          key={file.key}
          className="relative flex h-20 w-20 items-center justify-center overflow-hidden rounded-xl border border-stone-200 bg-stone-50 dark:border-stone-700 dark:bg-stone-800"
          title={`${file.name} (${formatBytes(file.size)})`}
        >
          {file.previewUrl ? (
            <img src={file.previewUrl} alt={file.name} className={file.sticker ? "size-full object-contain p-1" : "size-full object-cover"} />
          ) : file.attachment?.endToEnd && file.attachment.isImage ? (
            <AttachmentThumbnail attachment={file.attachment} />
          ) : (
            <div className="flex flex-col items-center gap-1 px-1 text-center">
              <FileText className="size-5 text-maple-600 dark:text-maple-400" aria-hidden="true" />
              <span className="line-clamp-2 break-all text-[10px] leading-tight text-stone-600 dark:text-stone-300">{file.name}</span>
            </div>
          )}

          {!file.attachment && !file.error && (
            <div className="absolute inset-x-1 bottom-1 h-1.5 overflow-hidden rounded-full bg-black/20">
              <div className="h-full bg-maple-500 transition-[width]" style={{ width: `${Math.round(file.progress * 100)}%` }} />
            </div>
          )}
          {file.error && (
            <div className="absolute inset-0 flex items-center justify-center bg-red-900/80 p-1" title={file.error}>
              <AlertCircle className="size-5 text-white" aria-label={`Upload failed: ${file.error}`} />
            </div>
          )}

          <button
            type="button"
            onClick={() => removeFile(file)}
            aria-label={`Remove ${file.name}`}
            className="absolute right-1 top-1 flex size-6 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
          >
            <X className="size-3.5" />
          </button>
        </li>
      ))}
    </ul>
  );
}
