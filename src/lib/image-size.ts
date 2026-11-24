/** Width/height from PNG, JPEG or WebP headers (pure, no native deps). Null when unknown. */
export function imageSize(bytes: Uint8Array): { width: number; height: number } | null {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (o: number, n: number) => String.fromCharCode(...bytes.slice(o, o + n));
  try {
    // PNG: IHDR at byte 16
    if (bytes[0] === 0x89 && ascii(1, 3) === "PNG")
      return { width: dv.getUint32(16), height: dv.getUint32(20) };
    // JPEG: walk segments to a SOFn marker
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
      let o = 2;
      while (o + 9 < bytes.length) {
        if (bytes[o] !== 0xff) return null;
        const marker = bytes[o + 1]!;
        const len = dv.getUint16(o + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
          return { height: dv.getUint16(o + 5), width: dv.getUint16(o + 7) };
        o += 2 + len;
      }
      return null;
    }
    // WebP: VP8 / VP8L / VP8X
    if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
      const chunk = ascii(12, 4);
      if (chunk === "VP8 ")
        return { width: dv.getUint16(26, true) & 0x3fff, height: dv.getUint16(28, true) & 0x3fff };
      if (chunk === "VP8L") {
        const b = dv.getUint32(21, true);
        return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
      }
      if (chunk === "VP8X") {
        const w = 1 + (bytes[24]! | (bytes[25]! << 8) | (bytes[26]! << 16));
        const h = 1 + (bytes[27]! | (bytes[28]! << 8) | (bytes[29]! << 16));
        return { width: w, height: h };
      }
    }
  } catch {
    return null;
  }
  return null;
}
