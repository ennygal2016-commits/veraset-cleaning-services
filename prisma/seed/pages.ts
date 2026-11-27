/** CMS pages (static routes) and content fragments. Legal pages are drafts for legal review. */
import type { BlockInput as Block } from "../../src/lib/content/blocks";

/** blocks: Block[] for pages; Comparison / OpenRole[] for fragments (validated with zod on read). */
type Page = {
  slug: string;
  title: string;
  seoTitle: string;
  seoDescription: string;
  blocks: unknown;
};

const p = (text: string): Block => ({ type: "paragraph", text });
const h = (text: string): Block => ({ type: "heading", level: 2, text });
const ul = (...items: string[]): Block => ({ type: "list", ordered: false, items });
const legalNote: Block = {
  type: "callout",
  tone: "sun",
  title: "Draft for legal review",
  text: "[Placeholder] This draft is a starting point. Have it reviewed by a lawyer before launch.",
};

/** PIPEDA's ten fair-information principles; retention periods match the Settings → Policies defaults. */
export const PRIVACY_BLOCKS: Block[] = [
  legalNote,
  p(
    "Veraset Cleaning Services (\"we\") follows Canada's Personal Information Protection and Electronic Documents Act (PIPEDA) and Canada's Anti-Spam Legislation (CASL). This policy explains what we collect, why, where it is kept, and the choices you have.",
  ),
  h("Who is responsible"),
  p(
    "Our Privacy Officer is accountable for how we handle personal information. Contact them through our [contact page](/contact) or by phone at (249) 979-3031.",
  ),
  h("What we collect and why"),
  ul(
    "Contact details (name, email, phone) — to book, confirm and remind you about cleans, and to answer your questions.",
    "Property details and access instructions — to do the work. Door, lockbox and alarm codes are encrypted and shown to your team only on the day of the visit; every view is logged.",
    "Payment information — card details go straight to our payment processor (Stripe); we never see or store full card numbers.",
    "Visit records — checklists, before/after photos, ratings and notes — to prove the work was done and handle re-clean or damage claims.",
    "Website data — essential cookies to run the site and, only if you agree in the cookie banner, analytics cookies.",
    "Job applicants — the details and documents you send through the careers page, to assess your application.",
  ),
  h("Consent"),
  p(
    'We collect only what we need for the purposes above, with your consent. Service messages about a booking (confirmations, reminders, "on our way" texts, receipts) are part of the service. Marketing email is sent only with your consent or within the limits of CASL implied consent, always includes an unsubscribe link, and stops as soon as you unsubscribe. Reply STOP to any text to stop texts. You can change your choices any time in your account under Notifications.',
  ),
  h("Who we share it with"),
  p(
    "We never sell personal information. We share it only with service providers who help us run the business, under contracts that require them to protect it:",
  ),
  ul(
    "Stripe (payments) — United States and Canada",
    "Twilio (text messages and masked calls) — United States",
    "Postmark (email delivery) — United States",
    "Google (maps, address lookup, and analytics only with your consent) — United States",
    "Intuit QuickBooks (accounting) — United States and Canada",
    "Mailchimp or Brevo (marketing email, only if you subscribed) — United States / European Union",
  ),
  p(
    "When information is processed outside Canada it is subject to the laws of that country, and may be accessed by its courts and authorities. Our own database, file storage and backups are in Canada (AWS ca-central-1, Montréal).",
  ),
  h("How long we keep it"),
  ul(
    "Job photos: 12 months after the visit (longer only while a damage claim is open).",
    "Email and text message logs: 24 months.",
    "Unfinished online bookings: 12 months, then deleted.",
    "Website chats with unidentified visitors: 24 months.",
    "Invoices and payment records: at least 6 years after the tax year, as Canadian tax law requires.",
    "Security audit records: 7 years.",
  ),
  h("How we protect it"),
  p(
    "Data is encrypted in transit (HTTPS) and at rest. Access codes, staff social insurance numbers and banking details are additionally encrypted field by field. Staff see only what their role requires, office accounts use two-factor sign-in, and every change to records is logged.",
  ),
  h("Your rights"),
  ul(
    "See your information: request a copy from your account (Profile → Your data) or ask us.",
    "Correct it: update your details in your account or ask us.",
    "Delete it: request deletion in your account or by contacting us. We remove or anonymise your information unless the law requires us to keep it (for example invoices).",
    "Withdraw consent: unsubscribe from marketing at any time; this doesn't affect messages about bookings you've made.",
  ),
  p(
    "We answer requests within 30 days. If you're not satisfied with our answer, you can contact the [Office of the Privacy Commissioner of Canada](https://www.priv.gc.ca).",
  ),
  h("Changes"),
  p("We'll post any changes here and, for significant changes, let customers know by email."),
];

export const PAGES: Page[] = [
  {
    slug: "pricing",
    title: "Pricing",
    seoTitle: "Cleaning Prices in Sudbury & Area",
    seoDescription:
      "How Veraset prices home and office cleaning: size, rooms, add-ons and frequency discounts. Get an instant price online.",
    blocks: [
      p(
        "Your price depends on the size of your home, the number of bedrooms and bathrooms, any add-ons and how often we visit. You see the exact total, including HST, before you book.",
      ),
      h("What changes the price"),
      {
        type: "list",
        items: [
          "Home size and room count",
          "Add-ons such as inside the oven or interior windows",
          "Pets and how much detail the home needs",
          "Weekend or same-day timing",
          "Recurring visits, which are discounted",
        ],
      },
      {
        type: "callout",
        tone: "info",
        title: "Businesses",
        text: "Offices and commercial spaces are quoted after a short walkthrough. [Request a quote](/contact).",
      },
    ],
  },
  {
    slug: "how-it-works",
    title: "How it works",
    seoTitle: "How Booking a Clean Works",
    seoDescription:
      "Tell us about your space, pick a time and relax. How online booking, arrival windows and photo reports work at Veraset.",
    blocks: [
      h("1. Tell us about your space"),
      p("Enter your postal code, home details and any add-ons. Your price updates as you go."),
      h("2. Pick a time that works"),
      p(
        "Choose a 2-hour arrival window and how often you'd like us to come. Free changes up to 48 hours before.",
      ),
      h("3. Relax. We'll handle it."),
      p(
        "You'll get reminders, an on-the-way text, and a photo report when the team is done. Rate every clean from your account.",
      ),
    ],
  },
  {
    slug: "about",
    title: "About us",
    seoTitle: "About Veraset Cleaning Services",
    seoDescription:
      "A Sudbury cleaning company built around vetted local teams, clear pricing and an account where you can manage everything.",
    blocks: [
      p(
        "[Placeholder] Veraset is a residential and commercial cleaning company serving Sudbury and surrounding communities. Replace this paragraph with your story.",
      ),
      h("Insured, bonded and background-checked"),
      p(
        "Every cleaner passes a police vulnerable-sector check and is trained before their first clean. We carry liability insurance and bonding.",
      ),
      h("What we believe"),
      {
        type: "list",
        items: [
          "Clear prices before you book",
          "The same small team each visit",
          "A re-clean within 24 hours if anything is missed",
        ],
      },
    ],
  },
  {
    slug: "reviews",
    title: "Reviews",
    seoTitle: "Customer Reviews",
    seoDescription: "Reviews from verified Veraset bookings and Google.",
    blocks: [p("Every review here comes from a verified booking or our Google Business Profile.")],
  },
  {
    slug: "faq",
    title: "Frequently asked questions",
    seoTitle: "Cleaning FAQs",
    seoDescription: "Answers about booking, pricing, cancellations, supplies and our cleaners.",
    blocks: [
      p("Can't find your answer? [Contact us](/contact) and we'll reply within one business day."),
    ],
  },
  {
    slug: "cleaning-resources",
    title: "Cleaning resources",
    seoTitle: "Cleaning Tips & Guides",
    seoDescription: "Practical cleaning tips and guides from the Veraset team.",
    blocks: [p("Practical guides for keeping your home and workplace clean between visits.")],
  },
  {
    slug: "careers",
    title: "Careers",
    seoTitle: "Cleaning Jobs in Sudbury & Area",
    seoDescription:
      "Join Veraset: steady hours, local routes, training and fair pay. Apply online.",
    blocks: [
      p(
        "We hire reliable people who take pride in their work. Paid training, local routes close to home, and a team that has your back.",
      ),
      h("What we offer"),
      {
        type: "list",
        items: [
          "Paid training and supplies provided",
          "Steady schedules with local routes",
          "Overtime paid under the Ontario ESA",
          "Tips passed through in full",
        ],
      },
    ],
  },
  {
    slug: "fragments/open-roles",
    title: "Open roles",
    seoTitle: "Open roles",
    seoDescription: "Open roles",
    blocks: [
      {
        title: "Residential cleaner",
        type: "Full-time or part-time",
        location: "Sudbury & Area",
        summary: "Clean homes on a regular route with a small team.",
      },
      {
        title: "Team lead",
        type: "Full-time",
        location: "Sudbury",
        summary: "Lead a team of 2–3, run quality inspections and train new cleaners.",
      },
      {
        title: "Commercial cleaner (evenings)",
        type: "Part-time",
        location: "Sudbury & Valley East",
        summary: "After-hours office and clinic cleaning.",
      },
    ],
  },
  {
    slug: "contact",
    title: "Get a quote",
    seoTitle: "Get a Cleaning Quote",
    seoDescription:
      "Request a quote for home or office cleaning in Sudbury and surrounding communities. We reply within one business day.",
    blocks: [
      p(
        "Tell us about your space and we'll reply within one business day. Homes can also [book online](/book) with an instant price.",
      ),
    ],
  },
  {
    slug: "privacy",
    title: "Privacy policy",
    seoTitle: "Privacy Policy",
    seoDescription:
      "How Veraset collects, uses, stores and protects personal information under PIPEDA and CASL.",
    blocks: PRIVACY_BLOCKS,
  },
  {
    slug: "terms",
    title: "Terms of service",
    seoTitle: "Terms of Service",
    seoDescription:
      "Terms for booking home and office cleaning with Veraset Cleaning Services in Greater Sudbury.",
    blocks: [
      legalNote,
      h("Bookings"),
      p("Prices shown at checkout include HST. Arrival windows are 2 hours."),
      h("Cancellations"),
      p("Changes are free up to 48 hours before your clean. Later cancellations may incur a fee."),
      h("Re-clean guarantee"),
      p(
        "Tell us within 24 hours of your clean and we'll return to fix anything missed at no charge.",
      ),
    ],
  },
  {
    slug: "accessibility",
    title: "Accessibility",
    seoTitle: "Accessibility Statement",
    seoDescription: "Veraset's commitment to accessibility under AODA and WCAG 2.1 AA.",
    blocks: [
      p(
        "We aim to meet the Web Content Accessibility Guidelines (WCAG) 2.1 level AA and the Accessibility for Ontarians with Disabilities Act (AODA).",
      ),
      h("Feedback"),
      p(
        "If anything on this site is hard to use, call [(249) 979-3031](tel:+12499793031) and we'll help, and we'll fix the problem.",
      ),
    ],
  },
  {
    slug: "fragments/regular-vs-deep",
    title: "Deep vs regular clean",
    seoTitle: "Deep vs regular",
    seoDescription: "Comparison",
    blocks: {
      rows: [
        { task: "Dust and wipe surfaces", regular: true, deep: true },
        { task: "Kitchen and bathrooms", regular: true, deep: true },
        { task: "Floors vacuumed and mopped", regular: true, deep: true },
        { task: "Baseboards and door frames", regular: false, deep: true },
        { task: "Grout and descaling", regular: false, deep: true },
        { task: "Vents and light fixtures", regular: false, deep: true },
        { task: "Window sills and tracks", regular: false, deep: true },
      ],
    },
  },
];
