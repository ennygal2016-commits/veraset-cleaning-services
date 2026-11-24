/**
 * Client CSV import vocabulary (pure; used by the mapping UI and the server validator):
 * importable fields, and a best guess of which CSV column feeds each field.
 */
export const IMPORT_FIELDS = [
  {
    key: "displayName",
    label: "Client name",
    hint: "Full name or company; built from first + last name if empty",
  },
  { key: "firstName", label: "First name" },
  { key: "lastName", label: "Last name" },
  { key: "companyName", label: "Company" },
  { key: "email", label: "Email", hint: "Used to match existing clients" },
  { key: "phone", label: "Phone" },
  { key: "type", label: "Type", hint: "residential, commercial, property manager, airbnb" },
  { key: "status", label: "Status", hint: "lead, active, paused, churned, blacklisted" },
  { key: "tags", label: "Tags", hint: "Separated by | or ;" },
  { key: "notes", label: "Notes" },
  { key: "line1", label: "Street address", hint: "Creates the client's property" },
  { key: "line2", label: "Unit / suite" },
  { key: "city", label: "City" },
  { key: "postalCode", label: "Postal code" },
  { key: "propertyType", label: "Property type", hint: "house, condo, office…" },
  { key: "bedrooms", label: "Bedrooms" },
  { key: "bathrooms", label: "Bathrooms" },
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number]["key"];
/** field → CSV column index (or -1 = not imported) */
export type ImportMapping = Partial<Record<ImportField, number>>;

const ALIASES: Record<ImportField, string[]> = {
  displayName: ["name", "client", "client name", "full name", "display name", "customer"],
  firstName: ["first", "first name", "firstname", "given name"],
  lastName: ["last", "last name", "lastname", "surname", "family name"],
  companyName: ["company", "company name", "business", "organisation", "organization"],
  email: ["email", "e-mail", "email address"],
  phone: ["phone", "phone number", "mobile", "cell", "telephone", "tel"],
  type: ["type", "client type", "customer type"],
  status: ["status", "client status"],
  tags: ["tags", "tag", "labels"],
  notes: ["notes", "note", "comments"],
  line1: ["address", "street", "address 1", "address line 1", "line1", "street address"],
  line2: ["unit", "suite", "apt", "address 2", "address line 2", "line2"],
  city: ["city", "town", "municipality"],
  postalCode: ["postal", "postal code", "postcode", "zip", "zip code"],
  propertyType: ["property type", "home type", "building type"],
  bedrooms: ["bedrooms", "beds", "bed"],
  bathrooms: ["bathrooms", "baths", "bath"],
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[_\-.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Exact alias matches win; each column feeds at most one field. */
export function guessMapping(headers: string[]): ImportMapping {
  const used = new Set<number>();
  const mapping: ImportMapping = {};
  for (const f of IMPORT_FIELDS) {
    const idx = headers.findIndex(
      (h, i) =>
        !used.has(i) &&
        (norm(h) === norm(f.label) || ALIASES[f.key].some((a) => norm(a) === norm(h))),
    );
    if (idx >= 0) {
      mapping[f.key] = idx;
      used.add(idx);
    }
  }
  return mapping;
}

export const MAX_IMPORT_ROWS = 2000;
