import { createRateLimiter } from "@/server/auth/rate-limit";
import { sharedRateLimitStore } from "@/server/auth/limits";

/** Public forms (quote, careers): 5 submissions per hour per IP. */
export const publicFormLimiter = () =>
  createRateLimiter({
    prefix: "form",
    limit: 5,
    windowMs: 60 * 60 * 1000,
    store: sharedRateLimitStore(),
  });

/** Booking wizard live price / slot lookups: generous, but bounded per IP. */
export const bookingLookupLimiter = () =>
  createRateLimiter({
    prefix: "book-lookup",
    limit: 600,
    windowMs: 10 * 60 * 1000,
    store: sharedRateLimitStore(),
  });

/** Booking submissions (reserve): 10 per hour per IP. */
export const bookingSubmitLimiter = () =>
  createRateLimiter({
    prefix: "book-submit",
    limit: 10,
    windowMs: 60 * 60 * 1000,
    store: sharedRateLimitStore(),
  });

/** Website chat: new conversations per IP per hour, and messages per conversation per 10 minutes. */
export const chatStartLimiter = () =>
  createRateLimiter({
    prefix: "chat-start",
    limit: 5,
    windowMs: 60 * 60 * 1000,
    store: sharedRateLimitStore(),
  });
export const chatMessageLimiter = () =>
  createRateLimiter({
    prefix: "chat-msg",
    limit: 30,
    windowMs: 10 * 60 * 1000,
    store: sharedRateLimitStore(),
  });

/** Guessable secrets (gift card codes): 20 checks per hour per IP. */
export const codeLookupLimiter = () =>
  createRateLimiter({
    prefix: "code-lookup",
    limit: 20,
    windowMs: 60 * 60 * 1000,
    store: sharedRateLimitStore(),
  });
