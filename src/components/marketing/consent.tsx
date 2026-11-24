"use client";

import * as React from "react";
import Link from "next/link";
import Script from "next/script";

// Only dependency-free modules here: this ships to every marketing page.
import {
  ATTRIBUTION_COOKIE,
  CONSENT_COOKIE,
  CONSENT_EVENT,
  OPEN_CONSENT_EVENT,
  parseConsent,
  serializeConsent,
  type Consent,
} from "@/lib/consent";
import { Button } from "@/components/ui/button";

function readConsent(): Consent | null {
  return typeof document === "undefined" ? null : parseConsent(document.cookie);
}

function useConsent() {
  const [consent, setConsent] = React.useState<Consent | null | undefined>(undefined); // undefined = not read yet
  React.useEffect(() => {
    setConsent(readConsent());
    const onChange = () => setConsent(readConsent());
    window.addEventListener(CONSENT_EVENT, onChange);
    return () => window.removeEventListener(CONSENT_EVENT, onChange);
  }, []);
  return consent;
}

/**
 * Runs during HTML parsing, before the banner is painted: visitors who already chose get
 * `data-consent="set"` on <html>, which hides the server-rendered banner via globals.css.
 * (Rendering the banner in the static HTML keeps it out of the hydration critical path —
 * otherwise a client-only banner becomes the LCP element for every first-time visitor.)
 */
export function ConsentPreflight() {
  const js = `try{if(document.cookie.indexOf("${CONSENT_COOKIE}=")>-1)document.documentElement.dataset.consent="set"}catch(e){}`;
  return <script dangerouslySetInnerHTML={{ __html: js }} />;
}

/** Bottom banner: essential cookies only, or also analytics. Reopened from the footer. */
export function ConsentBanner() {
  const consent = useConsent();
  // Server HTML always contains the banner; after mount it closes if a valid choice exists.
  const [open, setOpen] = React.useState(true);
  React.useEffect(() => {
    if (consent !== undefined) setOpen(consent === null);
  }, [consent]);
  React.useEffect(() => {
    const reopen = () => setOpen(true);
    window.addEventListener(OPEN_CONSENT_EVENT, reopen);
    return () => window.removeEventListener(OPEN_CONSENT_EVENT, reopen);
  }, []);
  React.useEffect(() => {
    // Stale/invalid cookie (e.g. new consent version) or reopened from the footer: un-hide.
    if (open && consent !== undefined) delete document.documentElement.dataset.consent;
  }, [open, consent]);

  const choose = (analytics: boolean) => {
    const hadAnalytics = readConsent()?.analytics;
    document.cookie = serializeConsent(analytics);
    if (!analytics) document.cookie = `${ATTRIBUTION_COOKIE}=; Path=/; Max-Age=0`;
    setOpen(false);
    window.dispatchEvent(new Event(CONSENT_EVENT));
    if (hadAnalytics && !analytics) window.location.reload(); // unload analytics scripts already running
  };

  if (!open) return null;
  return (
    <section
      role="region"
      aria-label="Cookie preferences"
      data-consent-banner=""
      className="fixed inset-x-3 bottom-[88px] z-50 mx-auto max-w-3xl rounded-card border border-line bg-surface p-5 shadow-pop sm:bottom-6 sm:p-6 md:bottom-6"
    >
      <h2 className="font-display text-xl font-bold text-ink">Your privacy</h2>
      <p className="mt-2 text-[15px] leading-relaxed text-ink-2">
        We use essential cookies to run this site. With your permission we&apos;d also use analytics
        (Google Analytics) and remember which ad or page brought you here, so we can improve the
        site. See our{" "}
        <Link href="/privacy" className="font-semibold text-green underline">
          privacy policy
        </Link>
        .
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button size="sm" onClick={() => choose(true)}>
          Accept analytics
        </Button>
        <Button size="sm" variant="secondary" onClick={() => choose(false)}>
          Essential only
        </Button>
      </div>
    </section>
  );
}

/** Footer link that reopens the banner. */
export function CookieSettingsButton() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(OPEN_CONSENT_EVENT))}
      className="inline-flex min-h-11 cursor-pointer items-center text-[15px] text-on-ink-muted hover:text-on-ink"
    >
      Cookie settings
    </button>
  );
}

const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const;

/** Loads GTM / GA4 and records ad attribution — only after analytics consent. */
export function Analytics() {
  const consent = useConsent();
  const allowed = consent?.analytics === true;

  React.useEffect(() => {
    if (!allowed) return;
    const params = new URLSearchParams(window.location.search);
    const utm = Object.fromEntries(
      UTM.flatMap((k) => (params.get(k) ? [[k, params.get(k)!.slice(0, 200)]] : [])),
    );
    const hasCookie = document.cookie.includes(`${ATTRIBUTION_COOKIE}=`);
    if (!Object.keys(utm).length && hasCookie) return; // keep first-touch attribution
    const referrer =
      document.referrer && !document.referrer.startsWith(window.location.origin)
        ? document.referrer.slice(0, 500)
        : undefined;
    const value = encodeURIComponent(
      JSON.stringify({ ...utm, landing: window.location.pathname.slice(0, 500), referrer }),
    );
    document.cookie = `${ATTRIBUTION_COOKIE}=${value}; Path=/; Max-Age=${30 * 24 * 60 * 60}; SameSite=Lax`;
  }, [allowed]);

  if (!allowed) return null;
  // Public IDs inlined at build time. (Importing "@/env" here would ship zod to every visitor.)
  const gtm = process.env.NEXT_PUBLIC_GTM_ID;
  const ga = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  return (
    <>
      {gtm && (
        <Script id="gtm" strategy="afterInteractive">
          {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer',${JSON.stringify(gtm)});`}
        </Script>
      )}
      {ga && (
        <>
          <Script
            src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga)}`}
            strategy="afterInteractive"
          />
          <Script id="ga4" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config',${JSON.stringify(ga)},{anonymize_ip:true});`}
          </Script>
        </>
      )}
    </>
  );
}
