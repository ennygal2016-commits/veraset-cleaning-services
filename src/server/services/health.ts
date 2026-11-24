export type CheckStatus = "ok" | "error";

export interface CheckResult {
  status: CheckStatus;
  latencyMs: number;
  error?: string;
}

export interface HealthReport {
  status: CheckStatus;
  checks: Record<string, CheckResult>;
  timestamp: string;
}

export type HealthCheck = () => Promise<unknown>;

const DEFAULT_TIMEOUT_MS = 3_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function runCheck(check: HealthCheck, timeoutMs: number): Promise<CheckResult> {
  const started = performance.now();
  try {
    await withTimeout(Promise.resolve().then(check), timeoutMs);
    return { status: "ok", latencyMs: Math.round(performance.now() - started) };
  } catch (err) {
    return {
      status: "error",
      latencyMs: Math.round(performance.now() - started),
      error: err instanceof Error ? err.message : "Unknown error",
    };
  }
}

/** Runs all checks in parallel; overall status is "ok" only if every check passes. */
export async function getHealthReport(
  checks: Record<string, HealthCheck>,
  { timeoutMs = DEFAULT_TIMEOUT_MS, now = () => new Date() } = {},
): Promise<HealthReport> {
  const names = Object.keys(checks);
  const results = await Promise.all(names.map((n) => runCheck(checks[n]!, timeoutMs)));
  const report: Record<string, CheckResult> = {};
  names.forEach((n, i) => (report[n] = results[i]!));

  return {
    status: results.every((r) => r.status === "ok") ? "ok" : "error",
    checks: report,
    timestamp: now().toISOString(),
  };
}
