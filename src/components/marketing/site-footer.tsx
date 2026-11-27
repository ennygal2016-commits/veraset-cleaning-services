import Link from "next/link";

import { footerNav, legalNav, site } from "@/lib/site";
import { Logo } from "@/components/ui/logo";

import { CookieSettingsButton } from "./consent";

/** Ink footer (design: "Component — Site footer"). */
export function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="bg-ink text-on-ink">
      <div className="container-marketing flex flex-col gap-12 pt-[72px] pb-8">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-10">
          <div className="flex flex-col gap-4">
            <Logo variant="dark" />
            <p className="text-[15px] leading-relaxed text-on-ink-muted">{site.tagline}</p>
            <ul className="flex flex-wrap gap-2" aria-label="Trust badges">
              {site.trustBadges.map((b) => (
                <li
                  key={b}
                  className="rounded-pill border border-ink-line px-2.5 py-1.5 text-xs font-semibold"
                >
                  {b}
                </li>
              ))}
            </ul>
          </div>

          {footerNav.map((group) => (
            <nav key={group.title} aria-label={group.title} className="flex flex-col">
              <h2 className="mb-2 font-sans text-base font-semibold tracking-normal">
                {group.title}
              </h2>
              <ul>
                {group.items.map((item) => (
                  <li key={item.href}>
                    <FooterLink href={item.href}>{item.label}</FooterLink>
                  </li>
                ))}
              </ul>
            </nav>
          ))}

          <div className="flex flex-col gap-2">
            <h2 className="mb-2 font-sans text-base font-semibold tracking-normal">Get in touch</h2>
            <a
              href={site.phone.href}
              className="inline-flex min-h-8 w-fit items-center text-base font-semibold hover:text-sun"
            >
              {site.phone.display}
            </a>
            <p className="text-[15px] break-all text-on-ink-muted">{site.email}</p>
            <p className="text-[15px] text-on-ink-muted">{site.hours}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-ink-line pt-6 text-sm text-on-ink-muted">
          <p>
            © {year} {site.legalName}. HST # {site.hstNumber}
          </p>
          <nav aria-label="Legal">
            <ul className="flex flex-wrap gap-5">
              {legalNav.map((item) => (
                <li key={item.href}>
                  <FooterLink href={item.href} compact>
                    {item.label}
                  </FooterLink>
                </li>
              ))}
              <li>
                <CookieSettingsButton />
              </li>
            </ul>
          </nav>
        </div>
      </div>
    </footer>
  );
}

function FooterLink({
  href,
  children,
  compact,
}: {
  href: string;
  children: React.ReactNode;
  compact?: boolean;
}) {
  return (
    <Link
      href={href}
      className={
        compact
          ? "inline-flex min-h-11 items-center text-[15px] text-on-ink-muted hover:text-on-ink"
          : "inline-flex min-h-8 items-center text-[15px] leading-[2.1] text-on-ink-muted hover:text-on-ink"
      }
    >
      {children}
    </Link>
  );
}
