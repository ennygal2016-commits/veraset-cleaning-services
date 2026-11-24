/**
 * The branded email every notification uses (React rendered to HTML with @react-email/render).
 * Template bodies stay plain text: blank lines make paragraphs, single newlines line breaks, so the
 * office can edit wording without touching HTML. Table layout + inline styles for email clients;
 * colours come from BRAND (globals.css tokens can't reach an inbox).
 */
import "server-only";

import { render } from "@react-email/render";

import { BRAND } from "@/lib/brand";

type Props = {
  subject: string;
  body: string;
  cta?: { label: string; url: string } | null;
  company: { name: string; phone?: string | null; email?: string | null };
  footer?: string;
  /** Marketing email: visible unsubscribe link (CASL) under the footer. */
  unsubscribeUrl?: string;
  preheader?: string;
};

function Email({ subject, body, cta, company, footer, unsubscribeUrl, preheader }: Props) {
  const paragraphs = body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  return (
    <html lang="en-CA">
      {/* An email document, not a Next page: a plain <head> is correct here. */}
      {/* eslint-disable-next-line @next/next/no-head-element */}
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{subject}</title>
      </head>
      <body
        style={{
          margin: 0,
          background: BRAND.ground,
          fontFamily: "Inter, Arial, sans-serif",
          color: BRAND.ink,
        }}
      >
        {preheader && (
          <div style={{ display: "none", maxHeight: 0, overflow: "hidden" }}>{preheader}</div>
        )}
        <table role="presentation" width="100%" cellPadding={0} cellSpacing={0}>
          <tbody>
            <tr>
              <td align="center" style={{ padding: "32px 16px" }}>
                <table
                  role="presentation"
                  width="100%"
                  style={{ maxWidth: 560, background: "#FFFFFF", borderRadius: 20, padding: 32 }}
                >
                  <tbody>
                    <tr>
                      <td>
                        <p
                          style={{
                            fontSize: 20,
                            fontWeight: 700,
                            margin: "0 0 24px",
                            color: BRAND.ink,
                          }}
                        >
                          <span
                            style={{
                              display: "inline-block",
                              width: 12,
                              height: 12,
                              borderRadius: 4,
                              background: BRAND.green,
                              marginRight: 8,
                            }}
                          />
                          {company.name}
                        </p>
                        {paragraphs.map((p, i) => (
                          <p
                            key={i}
                            style={{
                              fontSize: 16,
                              lineHeight: 1.6,
                              color: BRAND.ink2,
                              margin: "0 0 16px",
                            }}
                          >
                            {p.split("\n").map((line, j, all) => (
                              <span key={j}>
                                {line}
                                {j < all.length - 1 && <br />}
                              </span>
                            ))}
                          </p>
                        ))}
                        {cta && cta.url && (
                          <p style={{ margin: "24px 0 8px" }}>
                            <a
                              href={cta.url}
                              style={{
                                display: "inline-block",
                                background: BRAND.green,
                                color: "#FFFFFF",
                                textDecoration: "none",
                                fontWeight: 600,
                                padding: "14px 26px",
                                borderRadius: 999,
                              }}
                            >
                              {cta.label}
                            </a>
                          </p>
                        )}
                        <p
                          style={{
                            fontSize: 13,
                            color: BRAND.muted,
                            margin: "24px 0 0",
                            borderTop: `1px solid ${BRAND.line}`,
                            paddingTop: 16,
                          }}
                        >
                          {[company.name, company.phone, company.email].filter(Boolean).join(" · ")}
                          {footer ? (
                            <>
                              <br />
                              {footer}
                            </>
                          ) : null}
                          {unsubscribeUrl ? (
                            <>
                              <br />
                              <a
                                href={unsubscribeUrl}
                                style={{ color: BRAND.muted, textDecoration: "underline" }}
                              >
                                Unsubscribe
                              </a>{" "}
                              from marketing email
                            </>
                          ) : null}
                        </p>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </tbody>
        </table>
      </body>
    </html>
  );
}

/** HTML + plain-text versions of a notification email. */
export async function renderEmail(p: Props): Promise<{ html: string; text: string }> {
  const html = await render(<Email {...p} />);
  const text = [
    p.body.trim(),
    p.cta?.url ? `${p.cta.label}: ${p.cta.url}` : "",
    [p.company.name, p.company.phone].filter(Boolean).join(" · "),
    p.footer ?? "",
    p.unsubscribeUrl ? `Unsubscribe from marketing email: ${p.unsubscribeUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return { html, text };
}
