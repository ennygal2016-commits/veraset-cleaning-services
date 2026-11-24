import { describe, expect, it } from "vitest";

import { checkUpload, sniffType } from "./uploads";

const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);
const ascii = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));

describe("sniffType", () => {
  it("recognises common signatures", () => {
    expect(sniffType(bytes(0xff, 0xd8, 0xff))).toBe("image/jpeg");
    expect(sniffType(bytes(0x89, 0x50, 0x4e, 0x47))).toBe("image/png");
    expect(sniffType(ascii("RIFF....WEBPVP8 "))).toBe("image/webp");
    expect(sniffType(ascii("%PDF-1.7"))).toBe("application/pdf");
    expect(sniffType(ascii("<html>"))).toBeNull();
  });
});

describe("checkUpload", () => {
  it("accepts a real PDF résumé", () => {
    expect(checkUpload("resume", { size: 1000, bytes: ascii("%PDF-1.7 ...") })).toMatchObject({
      ok: true,
      ext: "pdf",
    });
  });

  it("rejects a disguised file whatever its name or declared type", () => {
    expect(checkUpload("resume", { size: 1000, bytes: ascii("MZ executable") })).toMatchObject({
      ok: false,
    });
    expect(checkUpload("photo", { size: 1000, bytes: ascii("%PDF-1.7") })).toMatchObject({
      ok: false,
      error: expect.stringContaining("JPG"),
    });
  });

  it("enforces size limits", () => {
    expect(checkUpload("photo", { size: 0, bytes: new Uint8Array() })).toMatchObject({ ok: false });
    expect(checkUpload("resume", { size: 6 * 1024 * 1024, bytes: ascii("%PDF-") })).toMatchObject({
      ok: false,
      error: expect.stringContaining("5 MB"),
    });
  });
});
