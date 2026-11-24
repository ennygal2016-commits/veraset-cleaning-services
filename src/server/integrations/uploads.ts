/** Upload validation (pure): size, declared type and the file's actual signature (magic bytes). */

export const UPLOAD_KINDS = {
  photo: { maxBytes: 5 * 1024 * 1024, types: ["image/jpeg", "image/png", "image/webp"] },
  /** Safety Data Sheets (WHMIS): PDF only */
  sds: { maxBytes: 10 * 1024 * 1024, types: ["application/pdf"] },
  resume: {
    maxBytes: 5 * 1024 * 1024,
    types: [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/msword",
    ],
  },
} as const;

export type UploadKind = keyof typeof UPLOAD_KINDS;

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/msword": "doc",
};

/** Detect the real type from the first bytes; the browser-supplied type can't be trusted. */
export function sniffType(bytes: Uint8Array): string | null {
  const b = (i: number) => bytes[i];
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "image/jpeg";
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return "image/png";
  if (
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
  )
    return "image/webp";
  if (String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-") return "application/pdf";
  if (b(0) === 0x50 && b(1) === 0x4b && b(2) === 0x03 && b(3) === 0x04)
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (b(0) === 0xd0 && b(1) === 0xcf && b(2) === 0x11 && b(3) === 0xe0) return "application/msword";
  return null;
}

export type UploadCheck =
  { ok: true; contentType: string; ext: string } | { ok: false; error: string };

export function checkUpload(
  kind: UploadKind,
  file: { size: number; bytes: Uint8Array },
): UploadCheck {
  const rules = UPLOAD_KINDS[kind];
  if (file.size === 0) return { ok: false, error: "The file is empty." };
  if (file.size > rules.maxBytes)
    return {
      ok: false,
      error: `Files must be under ${Math.round(rules.maxBytes / 1024 / 1024)} MB.`,
    };
  const type = sniffType(file.bytes);
  if (!type || !(rules.types as readonly string[]).includes(type)) {
    return {
      ok: false,
      error:
        kind === "photo"
          ? "Upload JPG, PNG or WebP photos."
          : "Upload your résumé as a PDF or Word document.",
    };
  }
  return { ok: true, contentType: type, ext: EXT[type]! };
}
