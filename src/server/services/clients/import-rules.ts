/**
 * Client CSV import: per-row validation (pure). Each row becomes create / update / error with
 * human messages, so the dry run can show exactly what will happen before anything is written.
 * Existing clients (matched by email) are only enriched: tags are added and empty fields filled.
 */
import type { ClientStatus, ClientType, PropertyType } from "@prisma/client";
import { z } from "zod";

import type { ImportField, ImportMapping } from "@/lib/client-import";
import { findZone, normalizePostal, type ZoneLike } from "@/lib/postal";

const TYPE_WORDS: Record<string, ClientType> = {
  property_manager: "PROPERTY_MANAGER",
  airbnb_host: "AIRBNB_HOST",
  residential: "RESIDENTIAL",
  home: "RESIDENTIAL",
  house: "RESIDENTIAL",
  commercial: "COMMERCIAL",
  business: "COMMERCIAL",
  office: "COMMERCIAL",
  "property manager": "PROPERTY_MANAGER",
  landlord: "PROPERTY_MANAGER",
  pm: "PROPERTY_MANAGER",
  airbnb: "AIRBNB_HOST",
  "airbnb host": "AIRBNB_HOST",
  "short term rental": "AIRBNB_HOST",
};
const STATUS_WORDS: Record<string, ClientStatus> = {
  lead: "LEAD",
  prospect: "LEAD",
  active: "ACTIVE",
  paused: "PAUSED",
  "on hold": "PAUSED",
  churned: "CHURNED",
  inactive: "CHURNED",
  former: "CHURNED",
  blacklisted: "BLACKLISTED",
  "do not serve": "BLACKLISTED",
  blocked: "BLACKLISTED",
};
const PROPERTY_WORDS: Record<string, PropertyType> = {
  house: "HOUSE",
  detached: "HOUSE",
  "semi detached": "HOUSE",
  townhouse: "TOWNHOUSE",
  town: "TOWNHOUSE",
  condo: "CONDO",
  apartment: "APARTMENT",
  apt: "APARTMENT",
  office: "OFFICE",
  retail: "RETAIL",
  store: "RETAIL",
  clinic: "CLINIC",
  medical: "CLINIC",
  commercial: "COMMERCIAL",
  other: "OTHER",
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[_\-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const email = z.email();

export type ImportRowValue = {
  displayName: string;
  firstName: string | null;
  lastName: string | null;
  companyName: string | null;
  email: string | null;
  phone: string | null;
  type: ClientType;
  status: ClientStatus;
  tags: string[];
  notes: string | null;
  property: {
    line1: string;
    line2: string | null;
    city: string;
    postalCode: string;
    fsa: string;
    zoneId: string | null;
    type: PropertyType;
    bedrooms: number;
    bathrooms: number;
  } | null;
};

export type ImportRowResult = {
  /** 1-based data row (header is row 0; the spreadsheet line is row + 1) */
  row: number;
  action: "create" | "update" | "error";
  errors: string[];
  warnings: string[];
  name: string;
  value?: ImportRowValue;
  existingId?: string;
};

export type ImportContext = { existingByEmail: Map<string, string>; zones: ZoneLike[] };

export function validateImportRow(
  cells: string[],
  mapping: ImportMapping,
  rowNumber: number,
  ctx: ImportContext,
  seenEmails: Set<string>,
): ImportRowResult {
  const get = (f: ImportField) => {
    const i = mapping[f];
    return i === undefined || i < 0 ? "" : (cells[i] ?? "").trim();
  };
  const errors: string[] = [];
  const warnings: string[] = [];

  const firstName = get("firstName") || null;
  const lastName = get("lastName") || null;
  const companyName = get("companyName") || null;
  const displayName = (
    get("displayName") ||
    [firstName, lastName].filter(Boolean).join(" ") ||
    companyName ||
    ""
  ).slice(0, 160);
  if (!displayName) errors.push("Name is missing (map Client name, First/Last name or Company)");

  const rawEmail = get("email").toLowerCase();
  if (rawEmail && !email.safeParse(rawEmail).success)
    errors.push(`Email "${rawEmail}" isn't valid`);
  else if (rawEmail && seenEmails.has(rawEmail))
    errors.push(`Email ${rawEmail} appears earlier in this file`);
  if (rawEmail) seenEmails.add(rawEmail);

  const rawPhone = get("phone");
  const digits = rawPhone.replace(/\D/g, "");
  let phone: string | null = null;
  if (rawPhone) {
    if (digits.length === 10) phone = `+1${digits}`;
    else if (digits.length === 11 && digits.startsWith("1")) phone = `+${digits}`;
    else errors.push(`Phone "${rawPhone}" needs 10 digits`);
  }

  const lookup = <T>(
    words: Record<string, T>,
    raw: string,
    label: string,
    allowed: string,
    fallback: T,
  ): T => {
    if (!raw) return fallback;
    const hit = words[norm(raw)];
    if (hit) return hit;
    errors.push(`${label} "${raw}" isn't one of ${allowed}`);
    return fallback;
  };
  const type = lookup(
    TYPE_WORDS,
    get("type"),
    "Type",
    "residential, commercial, property manager, airbnb",
    companyName ? "COMMERCIAL" : "RESIDENTIAL",
  );
  const status = lookup(
    STATUS_WORDS,
    get("status"),
    "Status",
    "lead, active, paused, churned, blacklisted",
    "ACTIVE",
  );

  const tags = [
    ...new Set(
      get("tags")
        .split(/[|;,]/)
        .map((t) => t.trim().toLowerCase().replace(/\s+/g, "-"))
        .filter(Boolean),
    ),
  ].slice(0, 20);
  if (tags.some((t) => t.length > 40)) errors.push("Tags must be 40 characters or fewer");
  const notes = get("notes").slice(0, 4000) || null;

  let property: ImportRowValue["property"] = null;
  const line1 = get("line1");
  const city = get("city");
  const rawPostal = get("postalCode");
  if (line1 || rawPostal) {
    const postalCode = rawPostal ? normalizePostal(rawPostal) : null;
    if (!line1) errors.push("Street address is missing (postal code given)");
    if (!city) errors.push("City is missing for the address");
    if (!rawPostal) errors.push("Postal code is missing for the address");
    else if (!postalCode) errors.push(`Postal code "${rawPostal}" isn't a Canadian postal code`);
    const num = (f: ImportField, label: string) => {
      const v = get(f);
      if (!v) return 0;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > 20) {
        errors.push(`${label} "${v}" must be a whole number 0–20`);
        return 0;
      }
      return n;
    };
    const bedrooms = num("bedrooms", "Bedrooms");
    const bathrooms = num("bathrooms", "Bathrooms");
    const propType = lookup(
      PROPERTY_WORDS,
      get("propertyType"),
      "Property type",
      "house, townhouse, condo, apartment, office, retail, clinic, commercial, other",
      type === "COMMERCIAL" ? "OFFICE" : "HOUSE",
    );
    if (line1 && city && postalCode) {
      const zone = findZone(postalCode, ctx.zones);
      if (!zone) warnings.push(`${postalCode} is outside every active service zone`);
      property = {
        line1: line1.slice(0, 200),
        line2: get("line2").slice(0, 100) || null,
        city: city.slice(0, 80),
        postalCode,
        fsa: postalCode.slice(0, 3),
        zoneId: zone?.id ?? null,
        type: propType,
        bedrooms,
        bathrooms,
      };
    }
  }
  if (!rawEmail && !phone) warnings.push("No email or phone: the client can't be contacted");

  const existingId = rawEmail ? ctx.existingByEmail.get(rawEmail) : undefined;
  if (errors.length)
    return { row: rowNumber, action: "error", errors, warnings, name: displayName || "(no name)" };
  if (existingId)
    warnings.push(
      "Matches an existing client by email: tags are added and empty fields filled; nothing is overwritten",
    );
  return {
    row: rowNumber,
    action: existingId ? "update" : "create",
    errors,
    warnings,
    name: displayName,
    existingId,
    value: {
      displayName,
      firstName,
      lastName,
      companyName,
      email: rawEmail || null,
      phone,
      type,
      status,
      tags,
      notes,
      property,
    },
  };
}

export function summarise(results: ImportRowResult[]) {
  return {
    total: results.length,
    create: results.filter((r) => r.action === "create").length,
    update: results.filter((r) => r.action === "update").length,
    errors: results.filter((r) => r.action === "error").length,
    warnings: results.filter((r) => r.warnings.length).length,
  };
}
