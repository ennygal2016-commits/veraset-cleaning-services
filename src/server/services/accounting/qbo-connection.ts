/**
 * The QuickBooks connection: OAuth connect/disconnect (settings.manage), encrypted token storage with
 * automatic refresh (access tokens last 1 h; an invalid refresh token flips the connection to
 * NEEDS_REAUTH), the mapping (services → QBO items, HST → tax code, deposit account) and API calls.
 */
import "server-only";

import { randomBytes } from "node:crypto";

import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { can, type AuthUser } from "@/server/auth/can";
import { decrypt, encrypt } from "@/server/crypto";
import { db } from "@/server/db";
import {
  authorizeUrl,
  exchangeCode,
  qboConfigured,
  qboFetch,
  QboError,
  refreshTokens,
  revokeToken,
  type QboTokens,
} from "@/server/integrations/quickbooks";
import { env } from "@/env";
import { logAudit } from "@/server/services/audit";

type Actor = Pick<AuthUser, "id" | "permissions">;
type Ctx = { ip?: string | null; userAgent?: string | null };

export const mappingSchema = z.object({
  items: z.record(z.string().max(64), z.string().max(32)).default({}),
  taxCodeId: z.string().max(32).optional(),
  exemptTaxCodeId: z.string().max(32).optional(),
  depositAccountId: z.string().max(32).optional(),
});
export type QboMapping = z.infer<typeof mappingSchema>;

export async function getConnection() {
  return db.integrationConnection.findUnique({ where: { provider: "QUICKBOOKS" } });
}

export const parseMapping = (raw: unknown): QboMapping =>
  mappingSchema.catch({ items: {} }).parse(raw ?? {});

function tokenData(t: QboTokens, now: Date) {
  return {
    accessTokenEnc: encrypt(t.access_token, "IntegrationConnection.accessToken"),
    refreshTokenEnc: encrypt(t.refresh_token, "IntegrationConnection.refreshToken"),
    accessExpiresAt: new Date(now.getTime() + (t.expires_in - 60) * 1000),
    refreshExpiresAt: t.x_refresh_token_expires_in
      ? new Date(now.getTime() + t.x_refresh_token_expires_in * 1000)
      : null,
  } satisfies Prisma.IntegrationConnectionUpdateInput;
}

/** Start OAuth: returns the Intuit URL and the state to keep in an httpOnly cookie. */
export function startConnect(user: Actor) {
  if (!can(user, "settings.manage"))
    return { ok: false as const, error: "Only owners can connect accounting." };
  if (!qboConfigured())
    return {
      ok: false as const,
      error: "Add QBO_CLIENT_ID and QBO_CLIENT_SECRET to the environment first.",
    };
  const state = randomBytes(24).toString("base64url");
  return { ok: true as const, state, url: authorizeUrl(state) };
}

export async function completeConnect(
  user: Actor,
  params: { code: string; realmId: string; state: string; expectedState: string | undefined },
  ctx: Ctx = {},
  now = new Date(),
) {
  if (!can(user, "settings.manage"))
    return { ok: false as const, error: "Only owners can connect accounting." };
  if (!params.expectedState || params.state !== params.expectedState)
    return { ok: false as const, error: "The connection request expired. Try again." };
  if (!/^\d{1,20}$/.test(params.realmId) || !params.code)
    return { ok: false as const, error: "QuickBooks didn't return a company." };
  const tokens = await exchangeCode(params.code);
  let companyName: string | null = null;
  try {
    const info = await qboFetch<{ CompanyInfo?: { CompanyName?: string } }>(
      tokens.access_token,
      params.realmId,
      "GET",
      `companyinfo/${params.realmId}`,
    );
    companyName = info.CompanyInfo?.CompanyName ?? null;
  } catch {
    /* name is cosmetic */
  }
  const data = {
    status: "CONNECTED" as const,
    realmId: params.realmId,
    companyName,
    environment: env.QBO_ENVIRONMENT,
    connectedById: user.id,
    lastError: null,
    ...tokenData(tokens, now),
  };
  const conn = await db.integrationConnection.upsert({
    where: { provider: "QUICKBOOKS" },
    create: { provider: "QUICKBOOKS", ...data },
    update: data,
  });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "IntegrationConnection",
    entityId: conn.id,
    after: {
      provider: "QUICKBOOKS",
      status: "CONNECTED",
      realmId: params.realmId,
      companyName,
      environment: env.QBO_ENVIRONMENT,
    },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true as const, companyName };
}

export async function disconnect(user: Actor, ctx: Ctx = {}) {
  if (!can(user, "settings.manage"))
    return { ok: false as const, error: "Only owners can disconnect accounting." };
  const conn = await getConnection();
  if (!conn) return { ok: true as const };
  try {
    await revokeToken(decrypt(conn.refreshTokenEnc, "IntegrationConnection.refreshToken"));
  } catch {
    /* already invalid */
  }
  await db.integrationConnection.update({
    where: { id: conn.id },
    data: { status: "DISCONNECTED" },
  });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "IntegrationConnection",
    entityId: conn.id,
    before: { status: conn.status },
    after: { status: "DISCONNECTED" },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true as const };
}

export async function saveMapping(user: Actor, raw: unknown, ctx: Ctx = {}) {
  if (!can(user, "settings.manage"))
    return { ok: false as const, error: "Only owners can change the accounting mapping." };
  const parsed = mappingSchema.safeParse(raw);
  if (!parsed.success) return { ok: false as const, error: "Check the mapping." };
  const conn = await getConnection();
  if (!conn) return { ok: false as const, error: "Connect QuickBooks first." };
  await db.integrationConnection.update({ where: { id: conn.id }, data: { mapping: parsed.data } });
  await logAudit({
    actor: { id: user.id },
    action: "UPDATE",
    entity: "IntegrationConnection",
    entityId: conn.id,
    before: { mapping: conn.mapping },
    after: { mapping: parsed.data },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  return { ok: true as const };
}

/** A live access token (refreshed when within a minute of expiry). */
export async function accessToken(now = new Date()) {
  const conn = await getConnection();
  if (!conn || conn.status !== "CONNECTED")
    throw new QboError("QuickBooks isn't connected.", 0, "not_connected");
  if (conn.accessExpiresAt > now)
    return { token: decrypt(conn.accessTokenEnc, "IntegrationConnection.accessToken"), conn };
  try {
    const t = await refreshTokens(
      decrypt(conn.refreshTokenEnc, "IntegrationConnection.refreshToken"),
    );
    const updated = await db.integrationConnection.update({
      where: { id: conn.id },
      data: { ...tokenData(t, now), lastError: null },
    });
    return { token: t.access_token, conn: updated };
  } catch (err) {
    if (
      err instanceof QboError &&
      (err.code === "invalid_grant" || err.status === 400 || err.status === 401)
    ) {
      await db.integrationConnection.update({
        where: { id: conn.id },
        data: {
          status: "NEEDS_REAUTH",
          lastError:
            "QuickBooks needs to be reconnected (the authorisation expired or was revoked).",
        },
      });
    }
    throw err;
  }
}

/** API call with the stored connection; one forced refresh on 401. */
export async function qbo<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const { token, conn } = await accessToken();
  try {
    return await qboFetch<T>(token, conn.realmId, method, path, body);
  } catch (err) {
    if (!(err instanceof QboError) || err.status !== 401) throw err;
    await db.integrationConnection.update({
      where: { id: conn.id },
      data: { accessExpiresAt: new Date(0) },
    });
    const again = await accessToken();
    return qboFetch<T>(again.token, again.conn.realmId, method, path, body);
  }
}

export type QboOption = { id: string; name: string };

/** Items, tax codes and deposit accounts for the mapping form. */
export async function mappingOptions(): Promise<
  { items: QboOption[]; taxCodes: QboOption[]; accounts: QboOption[] } | { error: string }
> {
  try {
    const q = (sql: string) =>
      qbo<{
        QueryResponse: Record<
          string,
          { Id: string; Name: string; FullyQualifiedName?: string }[] | undefined
        >;
      }>("GET", `query?query=${encodeURIComponent(sql)}`);
    const [items, codes, accounts] = await Promise.all([
      q(
        "select Id, Name from Item where Active = true and Type in ('Service', 'NonInventory') maxresults 500",
      ),
      q("select Id, Name from TaxCode where Active = true maxresults 200"),
      q(
        "select Id, Name, FullyQualifiedName from Account where Active = true and AccountType in ('Bank', 'Other Current Asset') maxresults 200",
      ),
    ]);
    const pick = (r: typeof items, key: string) =>
      (r.QueryResponse[key] ?? []).map((x) => ({ id: x.Id, name: x.FullyQualifiedName ?? x.Name }));
    return {
      items: pick(items, "Item"),
      taxCodes: pick(codes, "TaxCode"),
      accounts: pick(accounts, "Account"),
    };
  } catch (err) {
    return { error: (err as Error).message };
  }
}
