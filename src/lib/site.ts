/**
 * Public company details (NAP must stay consistent across the site for local SEO).
 * Moves to the Settings table in Phase 20; placeholders marked [—] are open questions in the PRD.
 */
export const site = {
  name: "Veraset",
  legalName: "Veraset Cleaning Services",
  tagline:
    "Residential and commercial cleaning across Greater Sudbury and surrounding communities.",
  phone: { display: "(249) 979-3031", href: "tel:+12499793031" },
  email: "verasetcleaningservices@gmail.com",
  address: { city: "Sudbury", province: "ON", postalCode: "P3B 2Z3" },
  hours: "Mon–Sat, 8 am – 7 pm",
  hstNumber: "[—]",
  trustBadges: ["Insured", "Bonded", "Police-checked"],
} as const;

export type NavItem = { label: string; href: string };

export const marketingNav: NavItem[] = [
  { label: "Home", href: "/" },
  { label: "Services", href: "/cleaning-services" },
  { label: "Service areas", href: "/service-areas" },
  { label: "About", href: "/about" },
  { label: "Reviews", href: "/reviews" },
  { label: "FAQs", href: "/faq" },
];

export const footerNav: { title: string; items: NavItem[] }[] = [
  {
    title: "Services",
    items: [
      { label: "Regular cleaning", href: "/cleaning-services/regular-cleaning" },
      { label: "Deep cleaning", href: "/cleaning-services/deep-cleaning" },
      { label: "Move-in / move-out", href: "/cleaning-services/move-in-move-out-cleaning" },
      { label: "Office cleaning", href: "/cleaning-services/office-cleaning" },
      { label: "Commercial cleaning", href: "/cleaning-services/commercial-cleaning" },
    ],
  },
  {
    title: "Areas",
    items: ["Sudbury", "Valley East", "Lively", "Chelmsford", "Garson"].map((c) => ({
      label: c,
      href: `/service-areas/${c.toLowerCase().replace(/\s+/g, "-")}`,
    })),
  },
  {
    title: "Company",
    items: [
      { label: "About", href: "/about" },
      { label: "Reviews", href: "/reviews" },
      { label: "Careers", href: "/careers" },
      { label: "Gift cards", href: "/gift-cards" },
      { label: "Cleaning resources", href: "/cleaning-resources" },
      { label: "FAQs", href: "/faq" },
    ],
  },
];

export const legalNav: NavItem[] = [
  { label: "Privacy", href: "/privacy" },
  { label: "Terms", href: "/terms" },
  { label: "Accessibility", href: "/accessibility" },
];

/** True when `pathname` is `href` or inside it ("/" only matches exactly). */
export function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export type PortalNavItem = { label: string; href: string; exact?: boolean };

/** Client portal tabs. The account layout hides Invoices / Quotes without those permissions. */
export const portalNav: PortalNavItem[] = [
  { label: "Home", href: "/account", exact: true },
  { label: "Bookings", href: "/account/bookings" },
  { label: "Invoices", href: "/account/invoices" },
  { label: "Properties", href: "/account/properties" },
  { label: "Quotes", href: "/account/quotes" },
  { label: "Support", href: "/account/support" },
  { label: "Profile", href: "/account/profile" },
];
