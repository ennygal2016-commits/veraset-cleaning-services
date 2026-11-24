/**
 * Deploy gate: every data store must be in a Canadian region. Reads the deployment's environment
 * (process.env, or a dotenv file passed as the first argument) and fails with the problems.
 *   node scripts/check-residency.mjs deploy/production.env
 */
import { readFileSync } from "node:fs";

const file = process.argv[2];
const vars = { ...process.env };
if (file)
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"#]*)"?\s*(#.*)?$/);
    if (m) vars[m[1]] = m[2].trim();
  }
const { residencyProblems } = await import("../src/lib/security/residency.ts");
const problems = residencyProblems({ ...vars, DEPLOY_ENV: vars.DEPLOY_ENV ?? "production" });
if (problems.length) {
  console.error(`Data residency check failed:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log(
  `Data residency OK: database ${vars.DATABASE_REGION}, Redis ${vars.REDIS_REGION}, files ${vars.AWS_REGION} (${vars.S3_BUCKET}).`,
);
