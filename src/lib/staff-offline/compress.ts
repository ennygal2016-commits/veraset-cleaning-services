/**
 * On-device photo compression before queueing: longest side ≤ 1600 px, JPEG ~0.75 (typically
 * 150–400 KB from a 4–12 MB camera photo). EXIF orientation is applied by createImageBitmap.
 */
const MAX_SIDE = 1600;

export async function compressImage(file: Blob, quality = 0.75): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return file; // unsupported format (e.g. HEIC on some browsers): upload as is, the server checks type
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas =
    typeof OffscreenCanvas !== "undefined"
      ? new OffscreenCanvas(w, h)
      : Object.assign(document.createElement("canvas"), { width: w, height: h });
  const ctx = canvas.getContext("2d") as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  if (canvas instanceof HTMLCanvasElement) {
    return new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b ?? file), "image/jpeg", quality),
    );
  }
  return canvas.convertToBlob({ type: "image/jpeg", quality });
}
