import type { RequestHandler } from "msw";

/**
 * Default mock handlers for external APIs. Add one per integration as it is built
 * (Stripe, Twilio, Postmark/Resend, Google Maps). Override per test with server.use(...).
 */
export const handlers: RequestHandler[] = [];
