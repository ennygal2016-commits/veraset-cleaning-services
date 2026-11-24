/**
 * Dependency audit gate (CI). Runs `pnpm audit --json` and fails on any high/critical advisory
 * that isn't in ACCEPTED below. Every accepted entry says why it can't be reached at runtime and
 * expires, so it gets re-checked. Moderate advisories are reported, not failed.
 */
import { execSync } from "node:child_process";

const ACCEPTED = [
  {
    module: "zod",
    via: "@serwist/",
    why: "zod 3 inside Serwist (@serwist/next, @serwist/build): validates our own next.config/service-worker options at build time, never request data. Re-check when Serwist moves to zod 4.",
    expires: "2027-03-31",
  },
];

let raw;
try {
  raw = execSync("pnpm audit --json", {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    maxBuffer: 64 * 1024 * 1024,
  });
} catch (err) {
  raw = err.stdout; // pnpm audit exits 1 when it finds anything
}
const report = JSON.parse(raw || "{}");
const today = new Date().toISOString().slice(0, 10);
const failures = [];
for (const adv of Object.values(report.advisories ?? {})) {
  const paths = adv.findings.flatMap((f) => f.paths);
  const line = `${adv.severity.padEnd(8)} ${adv.module_name} ${adv.vulnerable_versions} — ${adv.title} (${adv.url})\n           via ${[...new Set(paths.map((p) => p.split(">").slice(1, 3).join(" > ")))].join(", ")}`;
  if (adv.severity !== "high" && adv.severity !== "critical") {
    console.log(`note     ${line}`);
    continue;
  }
  const ok = ACCEPTED.find(
    (a) =>
      a.module === adv.module_name && paths.every((p) => p.includes(a.via)) && a.expires >= today,
  );
  if (ok) console.log(`accepted ${line}\n           ${ok.why} (until ${ok.expires})`);
  else failures.push(line);
}
if (failures.length) {
  console.error(
    `\n${failures.length} high/critical advisories:\n${failures.map((f) => `  ${f}`).join("\n")}`,
  );
  process.exit(1);
}
console.log("\nNo unaccepted high/critical advisories.");
