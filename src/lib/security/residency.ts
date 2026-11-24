/**
 * Canadian data residency (pure, tested). In a production deployment (DEPLOY_ENV=production) the
 * database, Redis and file storage must declare a Canadian region; the app refuses to start
 * otherwise (src/env.ts) and `pnpm check:residency` gates the deploy pipeline.
 */
export const CANADIAN_REGIONS = new Set([
  // AWS
  "ca-central-1",
  "ca-west-1",
  // Google Cloud (Montréal, Toronto)
  "northamerica-northeast1",
  "northamerica-northeast2",
  // Azure
  "canadacentral",
  "canadaeast",
  // DigitalOcean, Render / Fly.io / Upstash style names
  "tor1",
  "yul",
  "yyz",
  "ca-toronto-1",
  "ca-montreal-1",
]);

export type ResidencyInput = {
  DEPLOY_ENV?: string;
  AWS_REGION?: string;
  S3_BUCKET?: string;
  DATABASE_REGION?: string;
  REDIS_REGION?: string;
};

/** Problems that block a production deployment ([] = compliant or not a production deploy). */
export function residencyProblems(v: ResidencyInput): string[] {
  if (v.DEPLOY_ENV !== "production") return [];
  const out: string[] = [];
  const check = (name: keyof ResidencyInput, value: string | undefined, what: string) => {
    if (!value) out.push(`${name} is required in production (${what} region)`);
    else if (!CANADIAN_REGIONS.has(value.toLowerCase()))
      out.push(`${name}="${value}" is not a Canadian region (${what})`);
  };
  check("DATABASE_REGION", v.DATABASE_REGION, "PostgreSQL");
  check("REDIS_REGION", v.REDIS_REGION, "Redis");
  if (!v.S3_BUCKET) out.push("S3_BUCKET is required in production (file storage)");
  check("AWS_REGION", v.AWS_REGION, "S3 file storage");
  return out;
}
