/**
 * Pushes a campaign's consented audience to Mailchimp or Brevo, and every unsubscribe to whichever
 * providers are configured (so an opt-out here is an opt-out there). Inbound provider unsubscribes
 * arrive at /api/webhooks/marketing/[provider] and go through setMarketingEmailConsent.
 */
import "server-only";

import {
  brevoSync,
  brevoUnsubscribe,
  mailchimpSync,
  mailchimpUnsubscribe,
  providerConfigured,
  type AudienceMember,
  type MarketingProvider,
} from "@/server/integrations/email-marketing";

export async function syncAudience(
  provider: MarketingProvider,
  members: AudienceMember[],
  tag: string,
): Promise<number> {
  if (!providerConfigured(provider))
    throw new Error(
      `${provider === "MAILCHIMP" ? "Mailchimp" : "Brevo"} isn't connected. Add its API key and list id.`,
    );
  return provider === "MAILCHIMP" ? mailchimpSync(members, tag) : brevoSync(members);
}

export async function pushUnsubscribe(email: string) {
  const jobs: Promise<unknown>[] = [];
  if (providerConfigured("MAILCHIMP")) jobs.push(mailchimpUnsubscribe(email));
  if (providerConfigured("BREVO")) jobs.push(brevoUnsubscribe(email));
  const results = await Promise.allSettled(jobs);
  const failed = results.find((r) => r.status === "rejected");
  if (failed) throw (failed as PromiseRejectedResult).reason;
}
