/** Client vocabulary for the admin UI (pure; safe in client components). */
export const CLIENT_TYPE_LABEL: Record<string, string> = {
  RESIDENTIAL: "Residential",
  COMMERCIAL: "Commercial",
  PROPERTY_MANAGER: "Property manager",
  AIRBNB_HOST: "Airbnb host",
};

export const CLIENT_STATUS: Record<
  string,
  { label: string; tone: "blue" | "green" | "sun" | "grey" | "coral" }
> = {
  LEAD: { label: "Lead", tone: "blue" },
  ACTIVE: { label: "Active", tone: "green" },
  PAUSED: { label: "Paused", tone: "sun" },
  CHURNED: { label: "Churned", tone: "grey" },
  BLACKLISTED: { label: "Blacklisted", tone: "coral" },
};

export const PLAN_LABEL: Record<string, string> = {
  ONE_TIME: "One-time",
  WEEKLY: "Weekly",
  BIWEEKLY: "Bi-weekly",
  EVERY_4_WEEKS: "Every 4 weeks",
  MONTHLY: "Monthly",
  CUSTOM: "Custom",
};

export const PROPERTY_TYPE_LABEL: Record<string, string> = {
  HOUSE: "House",
  TOWNHOUSE: "Townhouse",
  CONDO: "Condo",
  APARTMENT: "Apartment",
  OFFICE: "Office",
  RETAIL: "Retail",
  CLINIC: "Clinic",
  COMMERCIAL: "Commercial",
  OTHER: "Other",
};

export const ENTRY_LABEL: Record<string, string> = {
  HOME: "Someone home",
  KEY: "Key",
  LOCKBOX: "Lockbox",
  CONCIERGE: "Concierge",
  DOOR_CODE: "Door code",
  OTHER: "Other",
};

export const TONE_CLASS = {
  blue: "bg-blue-tint text-blue",
  green: "bg-green-tint text-green-dark",
  sun: "bg-sun-tint text-sun-ink",
  grey: "bg-neutral-tint text-ink-2",
  coral: "bg-coral-tint text-coral",
} as const;
