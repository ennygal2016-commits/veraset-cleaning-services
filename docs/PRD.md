## PRD — Cleaning Services Website & Admin Platform

Nov 11, 2026 · @Thanks

### 1. Overview

We will build a lead-generating cleaning-company website for Toronto and the GTA. It comes with an admin back office that runs the whole business: clients, quotes, bookings, staff, scheduling, payroll inputs, invoicing, supplies and support. The public site keeps the structure of spotlesstoronto.com and adds online quoting, booking and a client portal. Brand name, logo, copy and photos will be our own. We will not reuse the reference site's text or assets.

What the reference site has today (reviewed 2026-11-11)

- Top nav: Home, Cleaning Services, Service Areas, About, Reviews, FAQs, and a Get a Quote button.

- Service pages: Residential, Commercial, Regular, Deep, Office, plus an Other Cleaning Services block.

- City pages: Toronto, Mississauga, Brampton, Vaughan, Markham, Richmond Hill.

- Supporting pages: How It Works (3 steps), Cleaning Resources (blog), Contact.

- Conversion is phone and email only. The phone number shows in the header, hero and footer. There is no quote form, booking, pricing or login.

Product vision: a client gets an instant estimate and books a clean in under 3 minutes. The office then runs every job from booking to payment in one system. Cleaners see their schedule, check in and complete checklists on their phones.

In scope: marketing website + CMS, quote and booking engine, client portal, admin back office, cleaner mobile web app (PWA), notifications, payments and reporting.

Out of scope for v1: native iOS/Android apps, full general-ledger accounting (we sync to QuickBooks instead), franchise or multi-company tenancy, and a marketplace of independent cleaners.

### 2. Goals, success metrics and non-goals

The platform succeeds when online bookings replace phone and email as the main source of leads, and the office runs without spreadsheets.

| Goal | Metric | Target (6 months after launch) |
|---|---|---|
| Generate leads | Quote requests per month | 150+ |
| Convert visitors | Visitor-to-quote conversion | 4% or higher |
| Close more quotes | Quote-to-booking conversion | 35% or higher |
| Grow recurring revenue | Share of clients on a recurring plan | 50% or higher |
| Cut admin time | Office hours per week spent on scheduling and invoicing | Down 50% from baseline |
| Get paid faster | Average days from job completion to payment | 3 days or fewer |
| Keep quality high | Average post-clean rating | 4.7/5 or higher |
| Hold on to staff | Monthly cleaner turnover | Under 5% |
| Rank locally | Top-3 Google position for "cleaning services [city]" in 6 core cities | 4 of 6 cities |

Non-goals

- Replacing an accountant or payroll provider. We export hours and pay data to them.

- Real-time GPS tracking of staff outside their shift.

- Supporting more than one brand or legal entity in v1.

### 3. Users and roles

The system has seven roles. Access is enforced on the server through role-based access control (RBAC). Admins can create custom roles from the same permission set.

| Role | Who | Main jobs |
|---|---|---|
| Visitor | Anyone on the site | Read service info, get an estimate, request a quote, book |
| Client | Residential or commercial customer | Manage bookings, pay invoices, rate cleans, raise tickets |
| Client contact (commercial) | Site manager at a business client | Same as Client, limited to assigned locations |
| Cleaner | Field staff, employee or contractor | See shifts, check in/out, complete checklists, upload photos, request time off |
| Team lead / Supervisor | Senior cleaner | Everything a cleaner can do, plus run inspections, approve checklists and see the team schedule |
| Office manager / Dispatcher | Office staff | Manage leads, quotes, bookings, scheduling, clients, support |
| Finance | Bookkeeper | Invoices, payments, refunds, payroll exports, financial reports |
| Owner / Super admin | Business owner | Everything, including settings, roles, pricing and audit log |

Permissions matrix (V = view, E = edit, — = none)

| Module | Cleaner | Team lead | Office mgr | Finance | Owner |
|---|---|---|---|---|---|
| Leads & quotes | — | — | E | V | E |
| Clients & properties | Assigned jobs only (V) | Team jobs (V) | E | V | E |
| Bookings & schedule | Own (V) | Team (E) | E | V | E |
| Staff profiles | Own (E, limited) | Team (V) | E | V | E |
| Timesheets | Own (V) | Team (E) | E | V | E |
| Payroll export | — | — | V | E | E |
| Invoices & payments | — | — | V | E | E |
| Inventory & supplies | Request | Request + V | E | V | E |
| Support tickets | Own | Team | E | V | E |
| Website CMS | — | — | E | — | E |
| Reports | — | Team KPIs | E | Financial | All |
| Settings, roles, pricing | — | — | — | — | E |

Sensitive fields need their own permission on top of the module permission. These include staff SIN numbers, banking details, client door codes and alarm codes.

### 4. Public website

The public site matches the reference sitemap and adds a booking flow, a pricing page and a client login. Every page is edited in the admin CMS, so no developer is needed to change copy, images, FAQs or city pages.

Sitemap

| URL | Page | Notes |
|---|---|---|
| / | Home | Hero, services, how it works, why us, areas, reviews, quote CTA |
| /cleaning-services/ | Services hub | Cards for every service |
| /cleaning-services/residential-cleaning/ | Residential | Houses, condos, apartments |
| /cleaning-services/regular-cleaning/ | Regular (recurring) | Weekly, bi-weekly, monthly |
| /cleaning-services/deep-cleaning/ | Deep cleaning | One-time, detailed checklist |
| /cleaning-services/commercial-cleaning/ | Commercial | Retail, clinics, common areas |
| /cleaning-services/office-cleaning/ | Office | After-hours, recurring contracts |
| /cleaning-services/{other}/ | Add-on services | Move-in/out, post-construction, Airbnb turnover, carpet, windows (CMS-driven) |
| /service-areas/ | Areas hub | Map + list of cities |
| /service-areas/{city}/ | City landing page | Toronto, Mississauga, Brampton, Vaughan, Markham, Richmond Hill; more added from the CMS |
| /pricing/ | Pricing (new) | Starting prices and an instant estimator |
| /how-it-works/ | How it works | 3 steps: tell us about your space, confirm needs, schedule |
| /about/ | About | Story, team, insurance and vetting, values |
| /reviews/ | Reviews | Verified reviews from the system + Google reviews feed |
| /faq/ | FAQs | Grouped, searchable, FAQ schema markup |
| /cleaning-resources/ | Blog | Articles, categories, author, related posts |
| /careers/ | Careers (new) | Open roles + application form feeding the hiring pipeline |
| /contact/ | Get a Quote / Contact | Quote form, phone, email, hours |
| /book/ | Online booking (new) | Multi-step booking wizard (section 5) |
| /login/ | Client and staff login (new) | Routes to portal or staff app by role |
| /privacy/, /terms/, /accessibility/ | Legal | Policy pages, cookie consent |

Global elements

- Sticky header with logo, nav, a click-to-call phone number and a "Get a Quote" button. The header collapses to a hamburger menu on mobile, with a sticky bottom bar holding Call and Book.

- Footer with service links, city links, contact details, hours, social links, trust badges (insured, bonded, background-checked) and legal links.

- Optional live chat or chatbot widget that creates a lead in the CRM.

- Every CTA records its source (page, button, UTM) on the lead.

Home page sections, in order

- Hero: H1, short intro, "Get a Quote" and "Book Online" buttons, phone number, 3 trust ticks.

- Residential vs commercial split, with two cards and a feature checklist each.

- Service grid: Residential, Regular, Deep, Commercial, Office, Other.

- How to book: 3 numbered steps.

- Why choose us: 6 tiles covering property types, tailored service, one-time or recurring, clear details, attention to requested areas, and GTA coverage.

- Reviews carousel with average rating and count.

- Service-area list with a map.

- FAQ teaser (top 5).

- Final CTA band with the quote form.

Service page template: hero, what's included (checklist by room), add-ons, starting price, how it works, FAQs for that service, reviews filtered to that service, CTA. Each page has an editable SEO title, meta description and schema.

City page template: local H1 ("Cleaning Services in Markham"), services offered in that city, neighbourhoods covered, local reviews, an embedded map and a CTA. Content must be unique per city to avoid thin-content SEO penalties.

Quote / contact form fields: name, email, phone, property type (house, condo, apartment, office, commercial, other), service type, frequency (one-time, weekly, bi-weekly, monthly), postal code (validated against service areas), approx. square footage, bedrooms and bathrooms (residential only), preferred date, notes, photo upload (optional), and consent to contact. Spam protection uses a honeypot plus invisible reCAPTCHA or Cloudflare Turnstile.

### 5. Quote, booking and pricing engine

Residential clients can book and pay a deposit online. Commercial clients and anything outside the pricing rules go through a quote request that the office prices manually.

Residential booking wizard (/book/)

- Postal code. Checked against service zones. Outside a zone, the client can join a waitlist (stored as a lead).

- Service. Regular, deep, move-in/out, post-construction or Airbnb turnover.

- Home details. Property type, bedrooms, bathrooms, square-footage band, pets, and level of dirtiness (1–3).

- Frequency. One-time, weekly (-15%), bi-weekly (-10%) or monthly (-5%). Discounts are set in admin.

- Add-ons. Inside oven, inside fridge, interior windows, baseboards, cabinets, laundry, balcony and so on. Each has a price and extra minutes.

- Date and arrival window. Only slots with enough cleaner capacity in that zone are shown. Arrival windows are 2 hours.

- Access and notes. Entry method (home, key, lockbox, concierge), parking, alarm, and special instructions. Encrypted at rest.

- Account and payment. Create an account or check out as a guest. Card saved with Stripe; deposit or pre-authorization taken. Promo or gift code field.

- Confirmation. Summary page, email and SMS, calendar invite, and a link to the client portal.

The live price summary stays visible on every step. Abandoned bookings (email captured but not finished) trigger a reminder email after 1 hour and 24 hours.

Commercial quote flow

- The client submits the quote form (business type, square footage, number of washrooms, frequency, hours of access).

- A lead is created and assigned to the office manager, with an SLA to respond within 4 business hours.

- Optional site walkthrough booked from the lead.

- The office builds a quote from line items and templates, then sends it as a branded PDF with an online accept link.

- On acceptance with e-signature, a service agreement and a recurring job schedule are created automatically.

Pricing engine (configured in admin)

Price = base price for the service and home size + per-bedroom and per-bathroom rates + add-ons + dirtiness and pet surcharges − frequency discount − promo, then HST (13% in Ontario) is added.

- Duration estimate = labour minutes from the same inputs ÷ team size. This drives scheduling capacity.

- Minimum job price and minimum hours.

- Surcharges for weekends, holidays, same-day and next-day jobs, and distance zones.

- Commercial pricing by square foot, by hour, or flat monthly contract.

- Every price change is versioned. Existing recurring bookings keep their old price until the office re-prices them.

Policies enforced by the system: a cancellation or reschedule window (for example, a fee if cancelled less than 48 hours before), lockout fees, a 24-hour re-clean guarantee claim window, and a deposit or card-on-file requirement. The admin sets all values.

### 6. Client portal

The client portal lets customers serve themselves, so the office handles fewer calls. Clients sign in with email and password or a magic link. Commercial accounts can have several contacts and locations.

| Area | Features |
|---|---|
| Dashboard | Next clean (date, window, assigned team first names and photos), balance due, open tickets |
| Bookings | Upcoming and past jobs; reschedule or cancel within policy; skip one visit of a recurring plan; pause the plan; book again |
| Properties | Multiple addresses; access instructions; pets; room-by-room preferences; preferred or blocked cleaners |
| Invoices & payments | View and download PDF invoices and receipts; pay online; manage saved cards; auto-pay toggle; statements for commercial accounts |
| Quotes & agreements | View, accept and e-sign quotes; download signed service agreements |
| Job reports | Completed checklist, before/after photos, time on site, cleaner notes |
| Feedback | Rate each clean 1–5 with a comment; ratings of 3 or below open a ticket automatically; 5-star ratings prompt a Google review |
| Support | Raise a ticket (complaint, re-clean request, damage claim, billing question, lost item); see status; message thread |
| Referrals & credits | Unique referral link; credit balance; gift cards |
| Profile | Contact details, notification preferences (email/SMS), password, delete account request |

### 7. Admin back office

The admin is one web app with a left-hand menu of 14 modules, global search across clients, jobs, invoices and staff, and a notification bell. Each module is listed below with its required features.

#### 7.1 Dashboard

- Today's jobs on a map and a list, with live status: scheduled, en route, in progress, completed, issue.

- Alerts: unassigned jobs, late check-ins (15 minutes after the window starts), overdue invoices, low stock, expiring staff documents, open tickets past SLA.

- KPI tiles: revenue this week and month, bookings, new leads, quote conversion, average rating, utilization.

#### 7.2 Leads and quotes (CRM pipeline)

- Kanban pipeline: New → Contacted → Walkthrough booked → Quote sent → Won / Lost (with a lost reason).

- Lead sources: website form, booking abandonment, phone (manual entry), chat, referral, Google Local Services, Facebook.

- Assignment, follow-up tasks with due dates, notes, call and email log, and auto-reminders.

- Quote builder: templates, line items, room checklists, optional items, discounts, tax, expiry date, PDF, e-sign, and versions.

- Convert to client and booking in one click.

#### 7.3 Clients and properties

- Client types: residential, commercial (company with contacts and locations), property manager or landlord, Airbnb host.

- Client profile: contacts, properties, service history, recurring plans, invoices, payments, credits, tickets, ratings, notes, tags, documents, and a communication timeline.

- Property record: address with geocode, type, size, rooms, access details (encrypted, shown only to the assigned team on the day), pets, parking, hazards, photos, checklist template.

- Preferred and do-not-send cleaner lists.

- Client status: lead, active, paused, churned, blacklisted. Import and export via CSV.

#### 7.4 Jobs and bookings

- Create one-time or recurring jobs (weekly, bi-weekly, every 4 weeks, monthly, custom RRULE).

- Edit one visit or all future visits; skip; pause; end a plan.

- Job fields: service, checklist, add-ons, price, estimated duration, team, arrival window, instructions, internal notes, attachments.

- Job lifecycle: Requested → Confirmed → Scheduled → En route → In progress → Completed → Invoiced → Paid. Cancelled and No-access are side states.

- Re-clean jobs are linked to the original job and are non-billable by default.

#### 7.5 Scheduling and dispatch

- Calendar views by day, week and month, plus a staff timeline view where each row is a cleaner. Drag and drop to assign or move jobs.

- Map view with clustering and suggested route order per team.

- Conflict checks: double-booking, time off, availability, skills (for example, post-construction certified), travel time between jobs, and maximum hours per day or week.

- Auto-assign suggestion based on zone, availability, client preference, skills and workload balance.

- Team management: build 1–4 person teams; split pay rules.

- Publish schedule: staff are notified of new or changed shifts and must acknowledge them.

- Open-shift board: post an unfilled job, and eligible cleaners claim it.

#### 7.6 Staff management (HR)

- Staff profile: personal details, employment type (employee or contractor), role, pay rate(s), skills, service zones, availability, languages, emergency contact, uniform sizes, photo.

- Sensitive data with restricted access: SIN, banking details for direct deposit, and the date of a police background check.

- Documents with expiry tracking and reminders: police check, WHMIS training, contract, insurance (contractors), driver's licence.

- Hiring pipeline: careers form → Applied → Phone screen → Interview → Background check → Trial shift → Hired / Rejected.

- Onboarding checklist: contract e-signed, training modules completed, uniform and kit issued.

- Time-off requests and approvals; availability calendar; statutory holidays for Ontario.

- Performance: client ratings, inspection scores, punctuality, complaints, re-clean rate, and a log of warnings and commendations.

- Offboarding: deactivate login, recover keys and equipment, final pay.

#### 7.7 Time tracking and payroll inputs

- Clock in and out per job, captured by the staff app with a GPS geofence check (within 150 m of the property). Manual corrections need a reason and approval.

- Timesheet approval by week or pay period.

- Pay rules: hourly, per job, or percentage of job value; overtime under Ontario ESA (over 44 hours a week); travel time; mileage; bonuses; tips passed through.

- Payroll export to the payroll provider (for example Wagepoint, ADP or QuickBooks Payroll) as CSV or through an API. Contractor statements as PDF.

#### 7.8 Invoicing and payments

- Automatic invoice when a job is completed, or a consolidated monthly invoice for commercial clients.

- Charge the saved card automatically, or send an invoice link. Payment by card, Interac e-Transfer (marked manually or matched), or cheque.

- Partial payments, deposits, refunds, credits, gift cards, promo codes, cancellation and lockout fees.

- HST calculation and display of the HST number; credit notes.

- Dunning: reminders at 3, 7 and 14 days overdue; late fee option; accounts receivable aging report.

- Two-way sync of invoices and payments with QuickBooks Online or Xero.

#### 7.9 Quality control

- Checklist templates by service and by room. Cleaners tick items and add photos.

- Supervisor inspections with a scored form (0–100) and photos.

- Automatic re-clean workflow from low ratings or complaints.

- Damage and incident reports with photos, cost and insurance-claim tracking.

#### 7.10 Inventory, supplies and equipment

- Catalogue of supplies (chemicals with SDS sheets, cloths, bags) and equipment (vacuums, steamers) with serial numbers.

- Stock per location or van; reorder points and low-stock alerts.

- Staff supply requests and approvals; issued-to tracking for equipment; maintenance log.

- Supplier list and purchase orders; cost per job estimate.

- Key and lockbox register: which client keys are held, who has them, and sign-out history.

#### 7.11 Support and communications

- Unified ticket inbox: portal tickets, website chat, email to support@, and logged calls.

- Ticket types: complaint, re-clean, damage, billing, lost and found, schedule change, general. Priority, SLA timers, assignment, internal notes, canned replies.

- Two-way SMS with clients and staff from one business number; message history on the client record.

- Internal announcements to staff (broadcast to the staff app).

#### 7.12 Marketing

- Website CMS: pages, services, city pages, blog, FAQs, reviews, team bios, media library, redirects, SEO fields.

- Promo codes (percentage or amount, limits, expiry, first-clean only).

- Referral programme settings; review-request automation.

- Email campaigns to segments (for example, one-time clients not seen in 90 days), using Mailchimp or Brevo sync or built-in sending. Unsubscribe and consent handled under CASL.

#### 7.13 Reports and analytics

- Revenue by period, service, city and client type; recurring revenue (MRR); average job value.

- Lead funnel and conversion by source; cost per lead if ad spend is entered.

- Staff utilization (billable hours ÷ paid hours), labour cost percentage, hours per job compared with estimate.

- Client retention and churn, ratings trend, complaints and re-clean rate.

- Receivables aging, payments, refunds, tax collected.

- Every report can be filtered by date and exported to CSV or PDF; reports can be scheduled by email.

#### 7.14 Settings

- Company profile, logo, HST number, business hours, holidays.

- Service catalogue, pricing rules, add-ons, checklists, service zones (drawn on a map or by postal-code prefix such as M4, L5).

- Policies (cancellation, deposit, re-clean), email and SMS templates, notification rules.

- Users, roles and permissions, two-factor authentication enforcement.

- Integrations and API keys; audit log of every create, update and delete with user, time and before/after values.

### 8. Cleaner app (mobile PWA)

Cleaners use a mobile-first progressive web app. It installs to the home screen, sends push notifications and works offline for checklists and photos, syncing when the signal returns.

| Screen | Features |
|---|---|
| Today | Jobs in route order, arrival windows, address with one-tap directions (Google/Apple Maps), team members |
| Job detail | Service, checklist, add-ons, client notes, pets, parking; access codes revealed only on the job day after check-in is near |
| Status buttons | On my way (sends an ETA SMS to the client) → Check in (geofenced) → Check out |
| Checklist | Room-by-room tasks, required before/after photos, notes, report an issue or damage |
| Schedule | Week view, open shifts to claim, accept new or changed shifts |
| Time & pay | Hours this pay period, tips, pay stubs or contractor statements |
| Requests | Time off, availability changes, supply requests |
| Messages | Office chat and announcements; client contact goes through the office or a masked number, never personal phones |
| Profile & docs | Documents, training modules, expiring certificates |

Team leads also see their team's jobs, can reassign checklist tasks, and complete inspections.

### 9. Notifications and integrations

Every automated message has an editable template in admin. Each one can be switched on or off and sent by email, SMS or push. Clients choose their channels in the portal.

Key automated notifications

| Trigger | To | Channel |
|---|---|---|
| New lead or quote request | Office | Email + push |
| Quote sent / expiring in 2 days | Client | Email |
| Booking confirmed | Client | Email + SMS + calendar invite |
| Reminder 48 h and 24 h before | Client | Email + SMS |
| Cleaner on the way, with ETA | Client | SMS |
| Job completed, with photos and invoice | Client | Email |
| Rating request (2 h after completion) | Client | SMS + email |
| Payment failed / invoice overdue | Client, Finance | Email + SMS |
| New or changed shift | Cleaner | Push + SMS |
| Late check-in (15 min) | Office | Push |
| Low rating or new ticket | Office | Email + push |
| Document expiring in 30 days | Staff, Office | Email |
| Low stock | Office | Email |

Integrations

| Need | Recommended service |
|---|---|
| Card payments, saved cards, auto-pay | Stripe (Canadian account, CAD) |
| SMS and masked numbers | Twilio |
| Transactional email | Postmark or Amazon SES |
| Maps, geocoding, address autocomplete, routing | Google Maps Platform |
| Accounting sync | QuickBooks Online or Xero |
| Payroll export | Wagepoint, ADP or QuickBooks Payroll (CSV/API) |
| E-signature | Built-in click-to-sign or Dropbox Sign |
| Reviews | Google Business Profile API |
| Marketing email | Mailchimp or Brevo |
| Analytics | Google Analytics 4, Google Tag Manager, Search Console, Meta Pixel |
| Calendar | ICS feeds for staff; Google Calendar sync for office |
| Background checks | Certn or similar Canadian provider |
| Error monitoring | Sentry |

A documented REST API and outgoing webhooks (booking.created, job.completed, invoice.paid and similar) allow future integrations, such as Zapier.

### 10. Data model

The core of the data model is Client → Property → Recurring plan → Job → Invoice → Payment, with staff attached to jobs through assignments and time entries. All tables carry id (UUID), created_at, updated_at, created_by and soft-delete fields.

| Entity | Key fields | Relations |
|---|---|---|
| User | email, phone, password hash, 2FA, role ids, status | One-to-one with Client contact or Staff |
| Role / Permission | name, permission keys | Many-to-many with User |
| Lead | source, UTM, service, property type, postal code, status, owner, lost reason | Becomes Client; has Quotes, Tasks |
| Client | type, name, company, billing address, tags, status, credit balance, Stripe customer id | Has Contacts, Properties, Plans, Jobs, Invoices, Tickets |
| Contact | name, email, phone, role, notification prefs | Belongs to Client; may be a User |
| Property | address, lat/lng, zone, type, sq ft, beds, baths, pets, access (encrypted), checklist template | Belongs to Client |
| Service / Add-on | name, base price, duration rules, tax class, active | Used by Quote lines and Jobs |
| Pricing rule | type, conditions, amount/percent, valid from/to, version | Applied by pricing engine |
| Quote | number, lines, subtotal, tax, total, status, expiry, signed_at, signature | Belongs to Lead/Client; creates Plan or Job |
| Recurring plan | RRULE, start/end, price, default team, status | Generates Jobs |
| Job | date, window, duration est., status, price, checklist, notes, rating | Property, Plan, Assignments, Time entries, Photos, Invoice |
| Assignment | job, staff, role on job, pay rule | Job ↔ Staff |
| Staff | employment type, pay rates, skills, zones, availability, hire date, status | User; Documents, Time-off, Time entries |
| Staff document | type, file, issued, expires, verified by | Belongs to Staff |
| Time entry | clock in/out, geo, method, approved by | Staff + Job |
| Pay period / Payroll export | dates, totals, file, status | Contains Time entries |
| Invoice | number, lines, tax, total, due date, status | Client; Jobs; Payments; Credit notes |
| Payment | amount, method, processor id, status, refund of | Invoice |
| Checklist / Inspection | items, results, score, photos | Job |
| Ticket | type, priority, status, SLA due, assignee, messages | Client and/or Job, Staff |
| Inventory item / Stock movement | SKU, unit, reorder point / qty, location, reason | Supplier, Staff, Job |
| Equipment / Key | serial or key tag, holder, status, history | Staff, Property |
| Message / Notification | channel, template, recipient, status, sent_at | Any entity |
| Promo / Referral / Gift card | code, rules, usage | Client, Invoice |
| CMS page / Post / FAQ / Review | slug, content blocks, SEO fields, publish state | Service, City |
| Audit log | actor, action, entity, before/after, IP | All |

### 11. Non-functional requirements

The platform must be fast, secure and compliant with Canadian and Ontario rules from day one, because it stores home access codes and staff financial data.

Security

- HTTPS everywhere, HSTS, OWASP Top 10 protections, rate limiting on login and forms.

- Two-factor authentication required for every admin and finance user.

- Field-level encryption (AES-256) for access codes, SIN and bank details; role-gated reveal is logged.

- Card data never touches our servers: Stripe Elements keeps us at PCI SAQ-A scope.

- Daily encrypted backups kept 30 days; point-in-time recovery; restore tested quarterly.

- Sessions expire after 30 minutes of admin inactivity; full audit log.

Privacy and compliance

- PIPEDA: privacy policy, consent capture, data-access and deletion requests handled from admin, and Canadian data residency (for example AWS ca-central-1).

- CASL: express consent for marketing email and SMS, with a one-click unsubscribe and a record of consent.

- AODA and WCAG 2.1 AA for the public site and client portal.

- Ontario ESA rules reflected in overtime and public-holiday pay calculations.

- HST registration number on all invoices.

Performance and reliability

- Public pages: Lighthouse score of 90+ on mobile; Largest Contentful Paint under 2.5 s on 4G.

- Admin and API: p95 response under 500 ms.

- 99.9% monthly uptime; status monitoring and alerting.

- Sized for 50 staff, 2,000 active clients and 1,500 jobs a month at launch, scaling to 10 times that.

SEO

- Server-rendered or static pages; clean URLs that keep the reference site's structure (/cleaning-services/, /service-areas/{city}/).

- Schema.org markup: LocalBusiness/CleaningService, Service, FAQPage, Review/AggregateRating, BreadcrumbList.

- XML sitemap, robots.txt, canonical tags, Open Graph tags, 301 redirect manager.

- Unique copy per city and service page; image alt text and WebP images.

- Google Business Profile linked and NAP (name, address, phone) consistent across the site.

Usability

- Mobile-first for the public site and staff app; admin works on tablet.

- English at launch; content model supports adding French and other languages later.

- All dates and times in America/Toronto; currency CAD.

### 12. Tech stack, roadmap, risks and open questions

Recommended stack

| Layer | Choice | Why |
|---|---|---|
| Public site + portal + admin | Next.js (React, TypeScript), Tailwind CSS | Server rendering for SEO; one codebase for all web surfaces |
| Staff app | Same Next.js app as a PWA | No app-store delay; offline support |
| Backend / API | Node.js (NestJS) or Laravel | Mature, plenty of Toronto developers |
| Database | PostgreSQL (+ PostGIS for zones and routing) | Relational data, geospatial queries |
| Jobs and queues | Redis + BullMQ (or Laravel Queues) | Reminders, recurring job generation, syncs |
| CMS | Built-in, or headless Payload / Sanity | Non-technical content editing |
| Files | Amazon S3 (ca-central-1) with signed URLs | Photos, documents, PDFs |
| Hosting | AWS Canada or Vercel + AWS RDS Canada | Data residency, scaling |
| Search | PostgreSQL full-text (Meilisearch later) | Global admin search |

Buy-versus-build check: platforms such as Jobber, Launch27 or BookingKoala cover much of section 7 off the shelf. A custom build is justified if you need your own pricing logic, branding and data ownership. Compare total cost before committing.

Phased roadmap

| Phase | Duration | Delivers | Exit gate |
|---|---|---|---|
| 0. Discovery & design | 3–4 weeks | Brand, wireframes, UI design, pricing rules, final scope | Designs and pricing signed off |
| 1. MVP | 10–12 weeks | Public site + CMS, quote form, booking wizard, Stripe, client portal (bookings, invoices), admin: CRM, clients, jobs, scheduling calendar, staff profiles, invoicing, email/SMS notifications | 10 real bookings processed end to end |
| 2. Operations | 6–8 weeks | Staff PWA (check-in, checklists, photos), time tracking, payroll export, quality control, support tickets, QuickBooks sync | Office runs a full pay period in the system |
| 3. Growth | 6 weeks | Inventory and keys, referrals, promo codes, review automation, marketing campaigns, full reporting, auto-assign and route suggestions | Targets in section 2 tracked on the dashboard |
| 4. Later | Ongoing | Native apps, French, AI chat quoting, franchise/multi-location support | — |

Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Online prices are wrong for unusual homes | Lost margin or angry clients | Price ranges for edge cases, "final price confirmed after first clean" rule, office review of jobs over a set size |
| Access codes or keys leak | Security incident, liability | Encryption, day-of reveal, audit log, key register |
| Cleaners don't adopt the app | Bad time and checklist data | Simple UI, training, tie pay to clock-ins |
| Scope creep in admin | Delay and cost overrun | Strict phase gates; parking lot for new requests |
| Copying the reference site too closely | Copyright and SEO duplicate-content issues | Original brand, copy and photos; use the reference for structure only |

Open questions

- ☐ Business name, domain, brand colours and logo?

- ☐ Are cleaners employees, contractors or both? This drives payroll and tax handling.

- ☐ Which payroll provider and accounting system are in use today?

- ☐ Starting prices, add-on list and discounts for each service?

- ☐ Service cities at launch, beyond the six reference cities?

- ☐ Deposit, cancellation and re-clean policy values?

- ☐ Custom build, or configure an existing platform plus a custom marketing site?

- ☐ Budget and target launch date?

Sources: spotlesstoronto.com home page and contact page, reviewed 2026-11-11.
