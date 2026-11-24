import { describe, expect, it } from "vitest";

import { guessMapping } from "@/lib/client-import";
import { csvCell, parseCsv, toCsv } from "@/lib/csv";

import { summarise, validateImportRow, type ImportContext } from "./import-rules";

describe("parseCsv", () => {
  it("handles quotes, escaped quotes, embedded newlines, CRLF, BOM and blank lines", () => {
    const text = '﻿name,notes\r\n"Shah, Priya","said ""hi""\nthen left"\r\n\r\nBo,plain\n';
    expect(parseCsv(text)).toEqual([
      ["name", "notes"],
      ["Shah, Priya", 'said "hi"\nthen left'],
      ["Bo", "plain"],
    ]);
  });
  it("detects ; and tab delimiters", () => {
    expect(parseCsv("a;b\n1;2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(parseCsv("a\tb\n1\t2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
  it("round-trips through toCsv and neutralises formulas", () => {
    const rows = [["x", 'a "b"', "=1+1"]];
    expect(parseCsv(toCsv(rows))).toEqual([["x", 'a "b"', "'=1+1"]]);
    expect(csvCell("@cmd")).toBe(`"'@cmd"`);
  });
});

describe("guessMapping", () => {
  it("maps common header spellings, each column once", () => {
    const m = guessMapping([
      "First Name",
      "Last_Name",
      "E-mail",
      "Mobile",
      "Address",
      "Postal Code",
      "City",
      "Tags",
      "Beds",
    ]);
    expect(m).toMatchObject({
      firstName: 0,
      lastName: 1,
      email: 2,
      phone: 3,
      line1: 4,
      postalCode: 5,
      city: 6,
      tags: 7,
      bedrooms: 8,
    });
    expect(m.displayName).toBeUndefined();
  });
});

describe("validateImportRow", () => {
  const headers = [
    "first",
    "last",
    "company",
    "email",
    "phone",
    "type",
    "status",
    "tags",
    "address",
    "city",
    "postal",
    "beds",
    "baths",
  ];
  const mapping = guessMapping(headers);
  const ctx: ImportContext = {
    existingByEmail: new Map([["old@example.com", "client-1"]]),
    zones: [{ id: "z1", fsaPrefixes: ["P3A"], active: true }],
  };
  const row = (o: Partial<Record<string, string>>) => headers.map((h) => o[h] ?? "");

  it("creates a client with a property in a zone", () => {
    const r = validateImportRow(
      row({
        first: "Ana",
        last: "Lima",
        email: "ANA@Example.com",
        phone: "(416) 555-0101",
        tags: "VIP | Key holder",
        address: "1 Main St",
        city: "Sudbury",
        postal: "p3a1a1",
        beds: "3",
        baths: "2",
      }),
      mapping,
      1,
      ctx,
      new Set(),
    );
    expect(r.action).toBe("create");
    expect(r.value).toMatchObject({
      displayName: "Ana Lima",
      email: "ana@example.com",
      phone: "+14165550101",
      type: "RESIDENTIAL",
      status: "ACTIVE",
      tags: ["vip", "key-holder"],
    });
    expect(r.value?.property).toMatchObject({
      postalCode: "P3A 1A1",
      fsa: "P3A",
      zoneId: "z1",
      type: "HOUSE",
      bedrooms: 3,
      bathrooms: 2,
    });
  });

  it("reports every problem on the row", () => {
    const r = validateImportRow(
      row({
        email: "not-an-email",
        phone: "555",
        type: "spaceship",
        status: "zombie",
        postal: "12345",
        beds: "2.5",
      }),
      mapping,
      7,
      ctx,
      new Set(),
    );
    expect(r.action).toBe("error");
    expect(r.row).toBe(7);
    expect(r.errors).toEqual([
      expect.stringContaining("Name is missing"),
      expect.stringContaining("isn't valid"),
      expect.stringContaining("needs 10 digits"),
      expect.stringContaining('Type "spaceship"'),
      expect.stringContaining('Status "zombie"'),
      "Street address is missing (postal code given)",
      "City is missing for the address",
      expect.stringContaining("isn't a Canadian postal code"),
      expect.stringContaining('Bedrooms "2.5"'),
    ]);
  });

  it("matches existing clients by email (update), flags in-file duplicates, warns outside zones", () => {
    const seen = new Set<string>();
    expect(
      validateImportRow(row({ company: "Acme", email: "old@example.com" }), mapping, 1, ctx, seen),
    ).toMatchObject({
      action: "update",
      existingId: "client-1",
      value: { type: "COMMERCIAL", displayName: "Acme" },
    });
    expect(
      validateImportRow(row({ first: "Dup", email: "old@example.com" }), mapping, 2, ctx, seen)
        .errors[0],
    ).toContain("appears earlier");
    const far = validateImportRow(
      row({
        first: "Far",
        email: "far@example.com",
        address: "1 Elgin",
        city: "Ottawa",
        postal: "K2P 1L4",
      }),
      mapping,
      3,
      ctx,
      seen,
    );
    expect(far.action).toBe("create");
    expect(far.warnings[0]).toContain("outside every active service zone");
  });

  it("validates 500 rows quickly with a correct summary", () => {
    const seen = new Set<string>();
    const results = Array.from({ length: 500 }, (_, i) =>
      validateImportRow(
        row({ first: `P${i}`, email: i % 50 === 49 ? "bad" : `p${i}@example.com` }),
        mapping,
        i + 1,
        ctx,
        seen,
      ),
    );
    expect(summarise(results)).toMatchObject({ total: 500, create: 490, errors: 10 });
  });
});
