import { afterAll, afterEach, beforeAll } from "vitest";

import { server } from "./msw/server";

// MSW intercepts outbound HTTP (Stripe, Twilio, Postmark…) in unit tests.
// Unhandled requests fail the test so nothing ever hits a real external API.
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
