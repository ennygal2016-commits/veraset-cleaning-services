/** Office attachments (client files, job attachments): allowed types, size and a content check. Pure. */
export const ATTACHMENT_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "text/csv": "csv",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
};
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

/** Magic-byte check for binary types; CSV must not contain NUL bytes. */
export function attachmentContentOk(type: string, b: Uint8Array): boolean {
  const starts = (...sig: number[]) => sig.every((x, i) => b[i] === x);
  if (type === "application/pdf") return starts(0x25, 0x50, 0x44, 0x46);
  if (type === "image/png") return starts(0x89, 0x50, 0x4e, 0x47);
  if (type === "image/jpeg") return starts(0xff, 0xd8, 0xff);
  if (type === "image/webp") return starts(0x52, 0x49, 0x46, 0x46);
  if (type.includes("openxmlformats")) return starts(0x50, 0x4b);
  return !b.slice(0, 512).includes(0);
}
