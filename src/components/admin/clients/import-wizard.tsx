"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Download, FileUp, XCircle } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import {
  IMPORT_FIELDS,
  MAX_IMPORT_ROWS,
  guessMapping,
  type ImportField,
  type ImportMapping,
} from "@/lib/client-import";
import { parseCsv, toCsv } from "@/lib/csv";
import { Button } from "@/components/ui/button";
import { importCommitAction, importDryRunAction } from "@/server/actions/clients";

import { nativeSelectClass as sel } from "../leads/native-select";

type Summary = {
  total: number;
  create: number;
  update: number;
  errors: number;
  warnings: number;
  created?: number;
  updated?: number;
};
type RowResult = {
  row: number;
  action: "create" | "update" | "error";
  errors: string[];
  warnings: string[];
  name: string;
};

const STEPS = ["Choose file", "Map columns", "Review", "Done"] as const;

/** 1 choose file → 2 map columns (auto-guessed) → 3 dry run with per-row errors → 4 import. */
export function ImportWizard() {
  const [step, setStep] = React.useState(0);
  const [fileName, setFileName] = React.useState("");
  const [header, setHeader] = React.useState<string[]>([]);
  const [rows, setRows] = React.useState<string[][]>([]);
  const [mapping, setMapping] = React.useState<ImportMapping>({});
  const [review, setReview] = React.useState<{ summary: Summary; results: RowResult[] } | null>(
    null,
  );
  const [onlyProblems, setOnlyProblems] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();

  const onFile = async (f: File | undefined) => {
    setError(null);
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) return setError("Files must be 5 MB or smaller.");
    const parsed = parseCsv(await f.text());
    if (parsed.length < 2)
      return setError("The file needs a header row and at least one data row.");
    if (parsed.length - 1 > MAX_IMPORT_ROWS)
      return setError(
        `Import at most ${MAX_IMPORT_ROWS.toLocaleString("en-CA")} rows at a time (this file has ${(parsed.length - 1).toLocaleString("en-CA")}).`,
      );
    const [h, ...data] = parsed;
    setFileName(f.name);
    setHeader(h!);
    setRows(data.map((r) => r.map((c) => c.slice(0, 4000))));
    setMapping(guessMapping(h!));
    setStep(1);
  };
  const run = (commit: boolean) =>
    start(async () => {
      setError(null);
      const r = commit
        ? await importCommitAction({ rows, mapping })
        : await importDryRunAction({ rows, mapping });
      if (!r.ok) return setError(r.error);
      const summary: Summary = r.summary;
      setReview({ summary, results: r.results });
      setStep(commit ? 3 : 2);
      if (commit)
        toast.success(`Imported: ${summary.created ?? 0} created, ${summary.updated ?? 0} updated`);
    });
  const errorReport = () => {
    const bad = review!.results.filter((r) => r.action === "error");
    const csv = toCsv([
      ["Row", "Line in file", "Name", "Errors", ...header],
      ...bad.map((b) => [
        b.row,
        b.row + 1,
        b.name,
        b.errors.join("; "),
        ...(rows[b.row - 1] ?? []),
      ]),
    ]);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), {
      href: url,
      download: `import-errors-${fileName.replace(/\.csv$/i, "")}.csv`,
    });
    a.click();
    URL.revokeObjectURL(url);
  };
  const shown = review
    ? onlyProblems
      ? review.results.filter((r) => r.action === "error" || r.warnings.length)
      : review.results
    : [];

  return (
    <div className="flex flex-col gap-5">
      <ol className="flex flex-wrap gap-2" aria-label="Import steps">
        {STEPS.map((s, i) => (
          <li
            key={s}
            aria-current={i === step ? "step" : undefined}
            className={cn(
              "rounded-pill px-3 py-1 text-sm font-semibold",
              i === step
                ? "bg-ink text-on-ink"
                : i < step
                  ? "bg-green-tint text-green-dark"
                  : "bg-neutral-tint text-ink-2",
            )}
          >
            {i + 1}. {s}
          </li>
        ))}
      </ol>
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-coral bg-coral-tint p-3 font-medium text-coral"
        >
          {error}
        </p>
      )}

      {step === 0 && (
        <section className="flex flex-col items-start gap-3 rounded-card-admin border border-dashed border-line-strong bg-surface p-8">
          <FileUp aria-hidden className="size-8 text-ink-muted" />
          <label htmlFor="csv" className="font-semibold text-ink">
            Choose a CSV file (UTF-8, comma, semicolon or tab separated)
          </label>
          <input
            id="csv"
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => void onFile(e.target.files?.[0])}
            className="text-[15px] file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-pill file:border-0 file:bg-green file:px-4 file:font-semibold file:text-white"
          />
          <p className="text-sm text-ink-muted">
            Up to {MAX_IMPORT_ROWS.toLocaleString("en-CA")} rows. Nothing is saved until you review
            the dry run and press Import. Rows whose email matches an existing client update it
            (tags added, empty fields filled) instead of creating a duplicate.
          </p>
        </section>
      )}

      {step === 1 && (
        <section className="rounded-card-admin border border-line bg-surface p-5">
          <h2 className="mb-1 font-display text-lg font-bold text-ink">Map columns</h2>
          <p className="mb-4 text-sm text-ink-2">
            {fileName} · {rows.length.toLocaleString("en-CA")} rows · {header.length} columns. We
            guessed what we could; check the samples.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <caption className="sr-only">Column mapping</caption>
              <thead className="text-xs tracking-[0.06em] text-ink-muted uppercase">
                <tr>
                  <th scope="col" className="py-2">
                    Brightnest field
                  </th>
                  <th scope="col">CSV column</th>
                  <th scope="col">Sample (first row)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {IMPORT_FIELDS.map((f) => {
                  const idx = mapping[f.key as ImportField] ?? -1;
                  return (
                    <tr key={f.key}>
                      <th scope="row" className="py-2 pr-3 font-semibold text-ink">
                        {f.label}
                        {"hint" in f && f.hint && (
                          <span className="block text-xs font-normal text-ink-muted">{f.hint}</span>
                        )}
                      </th>
                      <td className="pr-3">
                        <label className="sr-only" htmlFor={`map-${f.key}`}>
                          Column for {f.label}
                        </label>
                        <select
                          id={`map-${f.key}`}
                          className={sel}
                          value={idx}
                          onChange={(e) =>
                            setMapping((m) => ({ ...m, [f.key]: Number(e.target.value) }))
                          }
                        >
                          <option value={-1}>Don&apos;t import</option>
                          {header.map((h, i) => (
                            <option key={i} value={i}>
                              {h || `Column ${i + 1}`}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="max-w-[240px] truncate text-ink-2">
                        {idx >= 0 ? rows[0]?.[idx] || "—" : ""}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex gap-2">
            <Button onClick={() => run(false)} disabled={pending}>
              {pending ? "Checking…" : "Run dry run"}
            </Button>
            <Button variant="ghost" onClick={() => setStep(0)}>
              Choose another file
            </Button>
          </div>
        </section>
      )}

      {review && step >= 2 && (
        <section
          className="flex flex-col gap-4 rounded-card-admin border border-line bg-surface p-5"
          aria-labelledby="review-h"
        >
          <h2 id="review-h" className="font-display text-lg font-bold text-ink">
            {step === 3 ? "Import complete" : "Dry run — nothing saved yet"}
          </h2>
          <ul className="flex flex-wrap gap-3 text-[15px]" data-summary>
            <li className="rounded-xl bg-green-tint px-3 py-2 text-green-dark">
              <CheckCircle2 aria-hidden className="mr-1 inline size-4" />
              {step === 3 ? review.summary.created : review.summary.create}{" "}
              {step === 3 ? "created" : "to create"}
            </li>
            <li className="rounded-xl bg-blue-tint px-3 py-2 text-blue">
              {step === 3 ? review.summary.updated : review.summary.update}{" "}
              {step === 3 ? "updated" : "to update"}
            </li>
            <li
              className="rounded-xl bg-coral-tint px-3 py-2 text-coral"
              data-errors={review.summary.errors}
            >
              <XCircle aria-hidden className="mr-1 inline size-4" />
              {review.summary.errors} row{review.summary.errors === 1 ? "" : "s"} with errors
              {step === 3 ? " (skipped)" : ""}
            </li>
            <li className="rounded-xl bg-sun-tint px-3 py-2 text-sun-ink">
              <AlertTriangle aria-hidden className="mr-1 inline size-4" />
              {review.summary.warnings} with warnings
            </li>
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex min-h-11 items-center gap-2 text-[15px]">
              <input
                type="checkbox"
                className="size-5 accent-green"
                checked={onlyProblems}
                onChange={(e) => setOnlyProblems(e.target.checked)}
              />{" "}
              Only rows with errors or warnings
            </label>
            {review.summary.errors > 0 && (
              <Button size="sm" variant="secondary" onClick={errorReport}>
                <Download aria-hidden /> Download error report
              </Button>
            )}
          </div>
          <div className="max-h-[480px] overflow-auto rounded-xl border border-line">
            <table className="w-full min-w-[640px] text-left text-sm">
              <caption className="sr-only">Row results</caption>
              <thead className="sticky top-0 bg-surface text-xs tracking-[0.06em] text-ink-muted uppercase">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Row
                  </th>
                  <th scope="col">Name</th>
                  <th scope="col">Result</th>
                  <th scope="col">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shown.slice(0, 1000).map((r) => (
                  <tr key={r.row} data-row={r.row} data-action={r.action}>
                    <td className="px-3 py-2 tabular-nums">{r.row}</td>
                    <td className="pr-3">{r.name}</td>
                    <td
                      className={cn(
                        "pr-3 font-semibold",
                        r.action === "error"
                          ? "text-coral"
                          : r.action === "update"
                            ? "text-blue"
                            : "text-green-dark",
                      )}
                    >
                      {r.action === "error" ? "Error" : r.action === "update" ? "Update" : "Create"}
                    </td>
                    <td className="py-2 pr-3">
                      {r.errors.map((e) => (
                        <p key={e} className="text-coral">
                          {e}
                        </p>
                      ))}
                      {r.warnings.map((w) => (
                        <p key={w} className="text-sun-ink">
                          {w}
                        </p>
                      ))}
                    </td>
                  </tr>
                ))}
                {!shown.length && (
                  <tr>
                    <td colSpan={4} className="px-3 py-6 text-center text-ink-2">
                      No problems found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {step === 2 ? (
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => run(true)}
                disabled={pending || review.summary.create + review.summary.update === 0}
              >
                {pending
                  ? "Importing…"
                  : `Import ${review.summary.create + review.summary.update} row${review.summary.create + review.summary.update === 1 ? "" : "s"}${review.summary.errors ? ` (skip ${review.summary.errors})` : ""}`}
              </Button>
              <Button variant="ghost" onClick={() => setStep(1)}>
                Back to mapping
              </Button>
            </div>
          ) : (
            <Link href="/admin/clients?tag=imported" className="font-semibold text-green underline">
              View imported clients
            </Link>
          )}
        </section>
      )}
    </div>
  );
}
