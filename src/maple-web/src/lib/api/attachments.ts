import type { Attachment, AttachmentWire, ProblemDetails } from "../types";
import { ApiError } from "../apiError";
import { decodeAttachment, encodeUpload } from "../noteCrypto";
import { antiforgeryHeaders } from "./request";

/**
 * Uploads a file with progress reporting (fetch cannot report upload progress, so this uses XMLHttpRequest).
 * The server streams the file straight to encrypted storage. In end-to-end mode the file is encrypted here first, and
 * the ID and encrypted metadata travel as form fields ahead of it. A sticker is marked as one: with a form field, or in
 * the encrypted metadata in end-to-end mode.
 */
export async function uploadAttachment(
  file: File,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
  options: { sticker?: boolean } = {},
): Promise<Attachment> {
  const headers = await antiforgeryHeaders();
  const sticker = options.sticker === true;
  const encrypted = await encodeUpload(file, sticker);
  const wire = await new Promise<AttachmentWire>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/v1/attachments");
    xhr.responseType = "json";
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onload = () => {
      if (xhr.status === 201) resolve(xhr.response as AttachmentWire);
      else reject(new ApiError(xhr.status, (xhr.response as ProblemDetails | null) ?? {}));
    };
    xhr.onerror = () => reject(new ApiError(0, { title: "Upload failed. Check your connection and try again." }));
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    signal?.addEventListener("abort", () => xhr.abort());

    const form = new FormData();
    if (encrypted) {
      form.append("id", encrypted.id);
      form.append("metadata", encrypted.metadata);
      form.append("file", encrypted.body, "encrypted.bin");
    } else {
      if (sticker) form.append("sticker", "true");
      form.append("file", file, file.name);
    }
    xhr.send(form);
  });
  return decodeAttachment(wire);
}
