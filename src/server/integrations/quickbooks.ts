/**
 * QuickBooks Online: OAuth 2.0 (authorization code) + the v3 Accounting REST API. Pure transport;
 * token storage, refresh and record mapping live in services/accounting/qbo.ts.
 */
import "server-only";

import { env } from "@/env";

export const QBO_SCOPE = "com.intuit.quickbooks.accounting";
const AUTHORIZE_URL = "https://appcenter.intuit.com/connect/oauth2";
const TOKEN_URL = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
const REVOKE_URL = "https://developer.api.intuit.com/v2/oauth2/tokens/revoke";
export const QBO_MINOR_VERSION = "75";

export const qboConfigured = () => Boolean(env.QBO_CLIENT_ID && env.QBO_CLIENT_SECRET);
export const qboApiBase = () =>
  env.QBO_ENVIRONMENT === "production"
    ? "https://quickbooks.api.intuit.com"
    : "https://sandbox-quickbooks.api.intuit.com";
export const qboRedirectUri = () =>
  `${env.NEXT_PUBLIC_APP_URL}/api/integrations/quickbooks/callback`;

export function authorizeUrl(state: string) {
  const q = new URLSearchParams({
    client_id: env.QBO_CLIENT_ID ?? "",
    response_type: "code",
    scope: QBO_SCOPE,
    redirect_uri: qboRedirectUri(),
    state,
  });
  return `${AUTHORIZE_URL}?${q}`;
}

export type QboTokens = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  x_refresh_token_expires_in?: number;
};

export class QboError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

const basic = () =>
  `Basic ${Buffer.from(`${env.QBO_CLIENT_ID}:${env.QBO_CLIENT_SECRET}`).toString("base64")}`;

async function tokenRequest(body: Record<string, string>): Promise<QboTokens> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: basic(),
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => ({}))) as Partial<QboTokens> & {
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !json.access_token)
    throw new QboError(
      json.error_description ?? json.error ?? `Token request failed (${res.status})`,
      res.status,
      json.error,
    );
  return json as QboTokens;
}

export const exchangeCode = (code: string) =>
  tokenRequest({ grant_type: "authorization_code", code, redirect_uri: qboRedirectUri() });
export const refreshTokens = (refreshToken: string) =>
  tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });

export async function revokeToken(token: string) {
  await fetch(REVOKE_URL, {
    method: "POST",
    headers: {
      Authorization: basic(),
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ token }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
}

type Fault = {
  Fault?: { Error?: { Message?: string; Detail?: string; code?: string }[]; type?: string };
};

/** One API call. Throws QboError with QuickBooks' own message (shown per record in the sync log). */
export async function qboFetch<T>(
  accessToken: string,
  realmId: string,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<T> {
  const sep = path.includes("?") ? "&" : "?";
  const res = await fetch(
    `${qboApiBase()}/v3/company/${realmId}/${path}${sep}minorversion=${QBO_MINOR_VERSION}`,
    {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    },
  );
  const json = (await res.json().catch(() => ({}))) as T & Fault;
  if (!res.ok || json.Fault) {
    const e = json.Fault?.Error?.[0];
    throw new QboError(
      [e?.Message, e?.Detail].filter(Boolean).join(": ") ||
        `QuickBooks request failed (${res.status})`,
      res.status,
      e?.code,
    );
  }
  return json;
}

/** Escapes a value for the QuickBooks query language ('…'). */
export const qboQuote = (v: string) => `'${v.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
