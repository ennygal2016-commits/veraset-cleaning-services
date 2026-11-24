/** "Skip to content" link — first focusable element on every shell (WCAG 2.4.1). */
export function SkipLink({ href = "#main" }: { href?: string }) {
  return (
    <a
      href={href}
      className="fixed top-3 left-3 z-[100] -translate-y-24 rounded-pill bg-ink px-5 py-3 font-semibold text-on-ink transition-transform focus:translate-y-0"
    >
      Skip to content
    </a>
  );
}
