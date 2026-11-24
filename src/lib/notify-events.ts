/**
 * Notification events (pure; used by the engine, the seed and the admin template editor). Each event
 * names its audience, channels, the client preference group it falls under, whether it may break SMS
 * quiet hours (same-day job updates), the variables templates can use (with sample data for previews)
 * and the default wording per channel. Template rows (MessageTemplate key = event, channel) override
 * the defaults; "PUSH" = the in-app bell + Web Push.
 */
export type NotifyChannel = "EMAIL" | "SMS" | "PUSH";
export type Audience = "client" | "staff" | "office";
export type DefaultTemplate = { subject?: string; body: string };

export type EventDef = {
  key: string;
  label: string;
  description: string;
  audience: Audience;
  channels: Partial<Record<NotifyChannel, DefaultTemplate>>;
  /** Client preference group (portal → Notifications): reminders, onTheWay, changes, receipts */
  prefGroup?: "reminders" | "onTheWay" | "changes" | "receipts";
  /** SMS may go out during quiet hours when the data says the job is today */
  quietExemptSameDay?: boolean;
  /** Email button: label + URL template */
  cta?: { label: string; url: string };
  /**
   * CASL commercial electronic message (promotes the business, e.g. asks for a review). Sent on
   * implied consent from the recent purchase, so it carries the sender's mailing address, an
   * unsubscribe link + one-click header, and is suppressed once the person withdraws marketing consent.
   */
  commercial?: boolean;
  sample: Record<string, unknown>;
};

const company = {
  name: "Veraset Cleaning Services",
  phone: "(249) 979-3031",
  email: "verasetcleaningservices@gmail.com",
};
const recipient = { firstName: "Priya" };
const job = {
  number: "J-1042",
  date: "Thursday, November 19",
  dayName: "Thursday",
  window: "9:00–11:00 a.m.",
  service: "Regular clean",
  address: "12 Lasalle Blvd, Sudbury",
  team: "Maria and Ana",
  eta: "10:15 a.m.",
  reportUrl: "https://app.example/account/bookings/…",
  isToday: false,
};
const invoice = {
  number: "INV-0042",
  total: "$186.45",
  balance: "$186.45",
  dueDate: "November 20, 2026",
  url: "https://app.example/account/invoices/…",
  paymentNote: "",
  reason: "card declined",
};

export const EVENTS: EventDef[] = [
  {
    key: "office.new_lead",
    label: "New lead or quote request",
    description: "A website form, booking abandonment or manual lead comes in.",
    audience: "office",
    channels: {
      EMAIL: {
        subject: "New lead: {{lead.name}} ({{lead.service}})",
        body: "{{lead.name}} asked about {{lead.service}}.\n\nEmail: {{lead.email}}\nPhone: {{lead.phone}}\nSource: {{lead.source}}\n\n{{lead.message}}",
      },
      PUSH: { subject: "New lead: {{lead.name}}", body: "{{lead.service}} · {{lead.source}}" },
    },
    cta: { label: "Open the lead", url: "{{lead.url}}" },
    sample: {
      company,
      lead: {
        name: "Jordan Lee",
        service: "Deep clean",
        email: "jordan@example.com",
        phone: "(647) 555-0199",
        source: "Website form",
        message: "3 bed semi, moving in December.",
        url: "https://app.example/admin/leads/…",
      },
    },
  },
  {
    key: "quote.sent",
    label: "Quote sent",
    description: "A quote goes out to a lead or client.",
    audience: "client",
    channels: {
      EMAIL: {
        subject: "Your {{quote.title}} quote from {{company.name}}",
        body: 'Hi {{recipient.firstName}},\n\nYour quote "{{quote.title}}" ({{quote.number}}) is ready: {{quote.total}} including HST, valid until {{quote.expiresOn}}.\n\nView it, choose any optional extras and accept with your e-signature. Sign in with this email address; we\'ll email you a one-time sign-in link.',
      },
    },
    cta: { label: "View and accept", url: "{{quote.url}}" },
    sample: {
      company,
      recipient,
      quote: {
        number: "Q-2026-0012",
        title: "Bi-weekly cleaning",
        total: "$165.00",
        expiresOn: "November 30, 2026",
        url: "https://app.example/account/quotes/…",
      },
    },
  },
  {
    key: "quote.expiring",
    label: "Quote expiring in 2 days",
    description: "Sent once, two days before a sent quote expires.",
    audience: "client",
    channels: {
      EMAIL: {
        subject: "Your quote {{quote.number}} expires {{quote.expiresOn}}",
        body: "Hi {{recipient.firstName}},\n\nJust a reminder that your quote for {{quote.title}} ({{quote.total}} including HST) expires on {{quote.expiresOn}}. Accept it online to lock in the price.",
      },
    },
    cta: { label: "View your quote", url: "{{quote.url}}" },
    sample: {
      company,
      recipient,
      quote: {
        number: "Q-2026-0012",
        title: "Bi-weekly cleaning",
        total: "$165.00",
        expiresOn: "November 30, 2026",
        url: "https://app.example/account/quotes/…",
      },
    },
  },
  {
    key: "booking.confirmed",
    label: "Booking confirmed",
    description:
      "A booking is confirmed (online or by the office). The email includes a calendar invite.",
    audience: "client",
    channels: {
      EMAIL: {
        subject: "You're booked: {{job.date}}, {{job.window}}",
        body: "Hi {{recipient.firstName}}, you're all set. Booking {{job.number}}.\n\n{{job.service}} · {{job.frequency}}\n{{job.date}}, {{job.window}} (arrival window)\n{{job.address}}\nAbout {{job.hours}} hours with a team of {{job.teamSize}}\n\nTotal: {{job.total}}{{job.planNote}}\n\nYour card is on file and is charged after the clean. Free changes up to {{policy.freeHours}} hours before your window. 24-hour re-clean guarantee.",
      },
      SMS: {
        body: "{{company.name}}: you're booked for {{job.date}}, {{job.window}} ({{job.number}}). Manage: {{portalUrl}}",
      },
    },
    cta: { label: "Manage booking", url: "{{portalUrl}}" },
    sample: {
      company,
      recipient,
      job: {
        ...job,
        frequency: "Every 2 weeks",
        hours: "3",
        teamSize: 2,
        total: "$186.45",
        planNote: "",
      },
      policy: { freeHours: 48 },
      portalUrl: "https://app.example/account",
    },
  },
  {
    key: "booking.reminder_48h",
    label: "Reminder 48 h before",
    description: "Two days before the arrival window (skipped if booked later than that).",
    audience: "client",
    prefGroup: "reminders",
    channels: {
      EMAIL: {
        subject: "See you {{job.dayName}}",
        body: "Hi {{recipient.firstName}},\n\nReminder: your {{job.service}} is on {{job.date}}, arriving {{job.window}}.\n\nFree changes until {{job.changeDeadline}}.",
      },
      SMS: {
        body: "{{company.name}}: reminder, your clean is {{job.date}}, {{job.window}}. Changes: {{portalUrl}}",
      },
    },
    cta: { label: "Manage booking", url: "{{portalUrl}}" },
    sample: {
      company,
      recipient,
      job: { ...job, changeDeadline: "Tuesday 9:00 a.m." },
      portalUrl: "https://app.example/account",
    },
  },
  {
    key: "booking.reminder_24h",
    label: "Reminder 24 h before",
    description: "The day before the arrival window.",
    audience: "client",
    prefGroup: "reminders",
    channels: {
      EMAIL: {
        subject: "See you tomorrow, {{job.window}}",
        body: "Hi {{recipient.firstName}},\n\nYour {{job.service}} is tomorrow, {{job.date}}, arriving {{job.window}}. Please leave access as arranged.",
      },
      SMS: {
        body: "{{company.name}}: see you tomorrow {{job.window}}. Reply here if anything changed.",
      },
    },
    cta: { label: "Manage booking", url: "{{portalUrl}}" },
    sample: { company, recipient, job, portalUrl: "https://app.example/account" },
  },
  {
    key: "job.on_the_way",
    label: "Team on the way",
    description:
      "The cleaner taps \"I'm on my way\" (allowed during quiet hours: it's a same-day update).",
    audience: "client",
    prefGroup: "onTheWay",
    quietExemptSameDay: true,
    channels: {
      SMS: { body: "{{company.name}}: {{job.team}} are on the way, arriving around {{job.eta}}" },
    },
    sample: { company, recipient, job: { ...job, isToday: true } },
  },
  {
    key: "job.completed",
    label: "Job completed",
    description: "The visit is checked out: photo report and invoice.",
    audience: "client",
    prefGroup: "receipts",
    channels: {
      EMAIL: {
        subject: "Your clean is done",
        body: "Hi {{recipient.firstName}},\n\n{{job.team}} finished your {{job.service}} ({{job.number}}). Your photo report is ready{{job.invoiceNote}}.",
      },
    },
    cta: { label: "See the report", url: "{{job.reportUrl}}" },
    sample: {
      company,
      recipient,
      job: { ...job, invoiceNote: " and invoice INV-0042 is in your account" },
    },
  },
  {
    key: "job.rating_request",
    label: "Rating request",
    description: "Two hours after the visit is completed.",
    audience: "client",
    channels: {
      SMS: { body: "{{company.name}}: how did we do today? Rate your clean: {{job.rateUrl}}" },
      EMAIL: {
        subject: "How did we do?",
        body: "Hi {{recipient.firstName}},\n\nHow was your {{job.service}} today? A quick rating helps your team and lets us fix anything we missed.",
      },
    },
    cta: { label: "Rate your clean", url: "{{job.rateUrl}}" },
    sample: {
      company,
      recipient,
      job: { ...job, rateUrl: "https://app.example/account/bookings/…" },
    },
  },
  {
    key: "invoice.issued",
    label: "Invoice issued",
    description: "A new invoice (pay link, or auto-pay note).",
    audience: "client",
    prefGroup: "receipts",
    channels: {
      EMAIL: {
        subject: "Invoice {{invoice.number}} from {{company.name}}",
        body: "Hi {{recipient.firstName}},\n\nYour invoice {{invoice.number}} for {{invoice.total}} is ready. {{invoice.paymentNote}}",
      },
    },
    cta: { label: "View and pay", url: "{{payUrl}}" },
    sample: {
      company,
      recipient,
      invoice: { ...invoice, paymentNote: "Amount due: $186.45 by November 20, 2026." },
      payUrl: "https://app.example/pay/…",
    },
  },
  {
    key: "invoice.receipt",
    label: "Payment receipt",
    description: "A payment is received.",
    audience: "client",
    prefGroup: "receipts",
    channels: {
      EMAIL: {
        subject: "Receipt for {{invoice.number}}",
        body: "Hi {{recipient.firstName}},\n\nWe received {{payment.amount}} for invoice {{invoice.number}}. {{invoice.balanceNote}}",
      },
    },
    cta: { label: "View receipt", url: "{{payUrl}}" },
    sample: {
      company,
      recipient,
      invoice: { ...invoice, balanceNote: "Your invoice is paid in full. Thank you!" },
      payment: { amount: "$186.45" },
      payUrl: "https://app.example/pay/…",
    },
  },
  {
    key: "invoice.auth_required",
    label: "Card needs authentication",
    description: "An auto-pay charge needs 3-D Secure.",
    audience: "client",
    channels: {
      EMAIL: {
        subject: "Please confirm your payment for {{invoice.number}}",
        body: "Hi {{recipient.firstName}},\n\nYour bank needs you to confirm the {{invoice.balance}} payment for invoice {{invoice.number}} (3-D Secure). It takes a few seconds: open the link and approve it with your bank.",
      },
      SMS: {
        body: "{{company.name}}: your bank needs you to confirm the {{invoice.balance}} payment for {{invoice.number}}: {{payUrl}}",
      },
    },
    cta: { label: "Confirm payment", url: "{{payUrl}}" },
    sample: { company, recipient, invoice, payUrl: "https://app.example/pay/…" },
  },
  {
    key: "invoice.payment_failed",
    label: "Payment failed",
    description: "A card charge is declined.",
    audience: "client",
    channels: {
      EMAIL: {
        subject: "Payment for {{invoice.number}} didn't go through",
        body: "Hi {{recipient.firstName}},\n\nWe couldn't charge your card for invoice {{invoice.number}} ({{invoice.reason}}). Please pay {{invoice.balance}} online or update your card.",
      },
      SMS: {
        body: "{{company.name}}: the payment for {{invoice.number}} ({{invoice.balance}}) didn't go through. Pay securely: {{payUrl}}",
      },
    },
    cta: { label: "Pay now", url: "{{payUrl}}" },
    sample: { company, recipient, invoice, payUrl: "https://app.example/pay/…" },
  },
  {
    key: "invoice.overdue",
    label: "Invoice overdue",
    description: "Dunning reminders at 3, 7 and 14 days overdue.",
    audience: "client",
    channels: {
      EMAIL: {
        subject: "Invoice {{invoice.number}} is overdue",
        body: "Hi {{recipient.firstName}},\n\nInvoice {{invoice.number}} was due on {{invoice.dueDate}} and {{invoice.balance}} is still outstanding.\n\nIf you've already paid, thank you and please ignore this message.",
      },
      SMS: {
        body: "{{company.name}}: invoice {{invoice.number}} ({{invoice.balance}}) is overdue. Pay securely: {{payUrl}}",
      },
    },
    cta: { label: "Pay now", url: "{{payUrl}}" },
    sample: { company, recipient, invoice, payUrl: "https://app.example/pay/…" },
  },
  {
    key: "office.payment_problem",
    label: "Payment failed / overdue (finance)",
    description: "A card is declined, or the final overdue reminder goes out.",
    audience: "office",
    channels: {
      EMAIL: {
        subject: "{{problem.title}}",
        body: "{{problem.client}} · {{invoice.number}} · {{invoice.balance}}\n\n{{problem.detail}}",
      },
      PUSH: { subject: "{{problem.title}}", body: "{{problem.client}} · {{invoice.balance}}" },
    },
    cta: { label: "Open the invoice", url: "{{invoice.adminUrl}}" },
    sample: {
      company,
      invoice: { ...invoice, adminUrl: "https://app.example/admin/invoices/…" },
      problem: {
        title: "Card declined: INV-0042",
        client: "Priya Shah",
        detail: "Your card was declined.",
      },
    },
  },
  {
    key: "shift.changed",
    label: "New or changed shift",
    description:
      "Published schedule changes for a cleaner (allowed in quiet hours when the visit is today).",
    audience: "staff",
    quietExemptSameDay: true,
    channels: {
      PUSH: {
        subject: "Schedule updated, please acknowledge",
        body: "{{shift.summary}}. Tap to review and acknowledge.",
      },
      SMS: {
        body: "{{company.name}}: your schedule changed ({{shift.summary}}). Open the app to acknowledge: {{shift.url}}",
      },
    },
    sample: {
      company,
      recipient: { firstName: "Maria" },
      shift: { summary: "J-1042 Thu 9:00 a.m. added", url: "https://app.example/staff/schedule" },
      job: { isToday: false },
    },
  },
  {
    key: "office.late_checkin",
    label: "Late check-in",
    description: "Nobody checked in 15 minutes after the window started.",
    audience: "office",
    channels: {
      PUSH: {
        subject: "Late check-in: {{job.number}}",
        body: "{{job.client}} · window {{job.window}} · {{job.team}}",
      },
    },
    sample: { company, job: { ...job, client: "Priya Shah" } },
  },
  {
    key: "office.new_ticket",
    label: "New ticket",
    description: "A ticket comes in from the portal, email, SMS, chat or the staff app.",
    audience: "office",
    channels: {
      EMAIL: {
        subject: "New ticket T-{{ticket.number}}: {{ticket.subject}}",
        body: "{{ticket.from}} · {{ticket.channel}} · {{ticket.priority}} priority\n\n{{ticket.message}}",
      },
      PUSH: {
        subject: "New ticket T-{{ticket.number}}",
        body: "{{ticket.from}}: {{ticket.message}}",
      },
    },
    cta: { label: "Open in the inbox", url: "{{ticket.url}}" },
    sample: {
      company,
      ticket: {
        number: 218,
        subject: "Mirror still streaky",
        from: "Priya Shah",
        channel: "Portal",
        priority: "High",
        message: "The bathroom mirror still has streaks.",
        url: "https://app.example/admin/support/…",
      },
    },
  },
  {
    key: "office.low_rating",
    label: "Low rating",
    description: "A client rates a visit 3 stars or fewer.",
    audience: "office",
    channels: {
      EMAIL: {
        subject: "{{rating.stars}}★ rating on {{job.number}}",
        body: '{{job.client}} rated {{job.number}} {{rating.stars}}/5.\n\n"{{rating.comment}}"\n\nA re-clean ticket was opened.',
      },
      PUSH: {
        subject: "{{rating.stars}}★ on {{job.number}}",
        body: "{{job.client}}: {{rating.comment}}",
      },
    },
    cta: { label: "Open the ticket", url: "{{ticket.url}}" },
    sample: {
      company,
      job: { ...job, client: "Priya Shah" },
      rating: { stars: 2, comment: "Hallway was missed." },
      ticket: { url: "https://app.example/admin/support/…" },
    },
  },
  {
    key: "staff.document_expiring",
    label: "Document expiring (staff)",
    description: "30 and 7 days before a staff document expires.",
    audience: "staff",
    channels: {
      EMAIL: {
        subject: "Your {{document.name}} expires {{document.expiresOn}}",
        body: "Hi {{recipient.firstName}},\n\nYour {{document.name}} expires on {{document.expiresOn}}. Please send the office an updated copy.",
      },
    },
    sample: {
      company,
      recipient: { firstName: "Maria" },
      document: { name: "Police check", expiresOn: "December 16, 2026" },
    },
  },
  {
    key: "office.document_expiring",
    label: "Document expiring (office)",
    description: "Staff documents expiring within 30 days.",
    audience: "office",
    channels: {
      EMAIL: {
        subject: "{{document.staffName}}: {{document.name}} expires {{document.expiresOn}}",
        body: "{{document.staffName}}'s {{document.name}} expires on {{document.expiresOn}}.",
      },
    },
    cta: { label: "Open their documents", url: "{{document.url}}" },
    sample: {
      company,
      document: {
        name: "Police check",
        expiresOn: "December 16, 2026",
        staffName: "Maria Santos",
        url: "https://app.example/admin/staff/…/documents",
      },
    },
  },
  {
    key: "review.request",
    label: "Google review request",
    description:
      "After a 5-star rating (at most once per client every 90 days). CASL: includes an unsubscribe link and isn't sent to people who unsubscribed from marketing.",
    audience: "client",
    commercial: true,
    channels: {
      EMAIL: {
        subject: "Thank you, {{recipient.firstName}}! Would you share it on Google?",
        body: "Hi {{recipient.firstName}},\n\nThank you for the 5 stars for your {{job.service}}. Your team will be thrilled.\n\nIf you have a minute, a Google review helps neighbours find a cleaner they can trust.",
      },
    },
    cta: { label: "Review us on Google", url: "{{review.url}}" },
    sample: { company, recipient, job, review: { url: "https://g.page/r/…/review" } },
  },
  {
    key: "referral.rewarded",
    label: "Referral credit",
    description: "Both clients get account credit after the friend's first paid clean.",
    audience: "client",
    prefGroup: "receipts",
    channels: {
      EMAIL: {
        subject: "You've earned {{referral.amount}} in credit",
        body: "Hi {{recipient.firstName}},\n\n{{referral.reason}} We've added {{referral.amount}} to your account. It comes off your next invoice automatically.",
      },
    },
    cta: { label: "Share your link again", url: "{{portalUrl}}" },
    sample: {
      company,
      recipient,
      referral: { amount: "$25", reason: "Your friend Jordan just had their first clean with us." },
      portalUrl: "https://app.example/account",
    },
  },
  {
    key: "giftcard.delivered",
    label: "Gift card",
    description: "A gift card bought online is delivered to its recipient.",
    audience: "client",
    channels: {
      EMAIL: {
        subject: "{{giftCard.from}} sent you a {{company.name}} gift card",
        body: 'Hi {{giftCard.recipientName}},\n\n{{giftCard.from}} sent you a {{giftCard.amount}} gift card for a home clean.\n\n"{{giftCard.message}}"\n\nYour code: {{giftCard.code}}\n\nEnter it when you book online — the balance comes off your invoice after the visit.',
      },
    },
    cta: { label: "Book a clean", url: "{{bookUrl}}" },
    sample: {
      company,
      giftCard: {
        from: "Sam",
        recipientName: "Priya",
        amount: "$150",
        message: "Happy housewarming!",
        code: "BN-ABCD-EFGH-JKLM",
      },
      bookUrl: "https://app.example/book",
    },
  },
  {
    key: "giftcard.receipt",
    label: "Gift card receipt",
    description: "Confirmation to the buyer of a gift card.",
    audience: "client",
    prefGroup: "receipts",
    channels: {
      EMAIL: {
        subject: "Your gift card for {{giftCard.recipientName}}",
        body: "Hi {{recipient.firstName}},\n\nThanks for your purchase. We've emailed a {{giftCard.amount}} gift card to {{giftCard.recipientName}} ({{giftCard.recipientEmail}}).\n\nCode (keep for your records): {{giftCard.code}}",
      },
    },
    sample: {
      company,
      recipient: { firstName: "Sam" },
      giftCard: {
        recipientName: "Priya",
        recipientEmail: "priya@example.com",
        amount: "$150",
        code: "BN-ABCD-EFGH-JKLM",
      },
    },
  },
  {
    key: "office.referral_flagged",
    label: "Referral flagged",
    description: "A referral failed a fraud check and needs a decision.",
    audience: "office",
    channels: {
      EMAIL: {
        subject: "Referral needs review: {{referral.referee}}",
        body: "{{referral.referrer}} referred {{referral.referee}}, but: {{referral.flags}}.\n\nNo credit was issued. Approve or reject it in Marketing → Referrals.",
      },
      PUSH: { subject: "Referral flagged", body: "{{referral.referee}}: {{referral.flags}}" },
    },
    cta: { label: "Review referral", url: "{{referral.url}}" },
    sample: {
      company,
      referral: {
        referrer: "Priya Shah",
        referee: "Jordan Lee",
        flags: "Same address as the referrer",
        url: "https://app.example/admin/marketing/referrals",
      },
    },
  },
  {
    key: "office.low_stock",
    label: "Low stock",
    description: "Warehouse + office stock of an item drops to its reorder point.",
    audience: "office",
    channels: {
      EMAIL: {
        subject: "Low stock: {{item.name}}",
        body: "{{item.name}} ({{item.sku}}) is down to {{item.inStock}} {{item.unit}} in the warehouse and office (reorder at {{item.reorderPoint}}).",
      },
    },
    cta: { label: "Reorder", url: "{{item.url}}" },
    sample: {
      company,
      item: {
        name: "Glass & mirror cleaner",
        sku: "CHM-002",
        inStock: 4,
        unit: "bottles",
        reorderPoint: 12,
        url: "https://app.example/admin/inventory/…",
      },
    },
  },
];

export const EVENT_BY_KEY = new Map(EVENTS.map((e) => [e.key, e]));
export type EventKey = string;

/** "a.b.c" paths available in an event's sample data (variable chips in the editor). */
export function variablePaths(sample: Record<string, unknown>, prefix = ""): string[] {
  return Object.entries(sample).flatMap(([k, v]) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? variablePaths(v as Record<string, unknown>, `${prefix}${k}.`)
      : [`${prefix}${k}`],
  );
}

export const CHANNEL_LABEL: Record<NotifyChannel, string> = {
  EMAIL: "Email",
  SMS: "SMS",
  PUSH: "Push + bell",
};
