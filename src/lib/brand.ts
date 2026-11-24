/**
 * Brand colours as plain values for places CSS variables can't reach (next/og images, emails,
 * manifest). Must match the tokens in src/app/globals.css.
 */
export const BRAND = {
  ink: "#0B2230",
  ink2: "#3C5260",
  muted: "#5B6E7A",
  line: "#E3E9EC",
  onInkMuted: "#B9C7CE",
  ground: "#F5F8F7",
  green: "#0E7C66",
  coral: "#C2410C",
  sun: "#FFC94A",
  sunTint: "#FFF4D6",
} as const;
