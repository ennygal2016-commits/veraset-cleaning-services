"use server";

import { cookies } from "next/headers";

import { ATTRIBUTION_COOKIE } from "@/lib/leads";
import type { ApplicationInput, QuoteInput } from "@/lib/validation/public-forms";
import { requestContext } from "@/server/auth/request-context";
import { submitApplication, type ApplicationResult } from "@/server/services/careers";
import { submitQuoteRequest, type FileInput, type QuoteResult } from "@/server/services/leads";

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v : undefined;
};

async function files(fd: FormData, key: string): Promise<FileInput[]> {
  const list = fd
    .getAll(key)
    .filter(
      (v): v is File => typeof v === "object" && v !== null && "arrayBuffer" in v && v.size > 0,
    );
  return Promise.all(
    list.map(async (f) => ({
      name: f.name,
      size: f.size,
      bytes: new Uint8Array(await f.arrayBuffer()),
    })),
  );
}

/** Quote / contact form (multipart because of optional photos). */
export async function quoteAction(fd: FormData): Promise<QuoteResult> {
  const input: QuoteInput = {
    name: str(fd, "name") ?? "",
    email: str(fd, "email") ?? "",
    phone: str(fd, "phone") ?? "",
    propertyType: str(fd, "propertyType") ?? "",
    serviceSlug: str(fd, "serviceSlug") ?? "",
    frequency: str(fd, "frequency") ?? "",
    postalCode: str(fd, "postalCode") ?? "",
    sqft: str(fd, "sqft"),
    bedrooms: str(fd, "bedrooms"),
    bathrooms: str(fd, "bathrooms"),
    preferredDate: str(fd, "preferredDate") || undefined,
    message: str(fd, "message"),
    consent: (str(fd, "consent") === "true") as true,
    joinWaitlist: str(fd, "joinWaitlist") === "true",
    website: str(fd, "website") ?? "",
    turnstileToken: str(fd, "cf-turnstile-response") ?? str(fd, "turnstileToken"),
  };
  const ctx = await requestContext();
  const attributionCookie = (await cookies()).get(ATTRIBUTION_COOKIE)?.value;
  try {
    return await submitQuoteRequest(input, await files(fd, "photos"), {
      ...ctx,
      attributionCookie,
    });
  } catch (err) {
    console.error("[quote] submission failed:", err);
    return { ok: false, error: "Something went wrong on our side. Please call us or try again." };
  }
}

export async function applyAction(fd: FormData): Promise<ApplicationResult> {
  const input: ApplicationInput = {
    firstName: str(fd, "firstName") ?? "",
    lastName: str(fd, "lastName") ?? "",
    email: str(fd, "email") ?? "",
    phone: str(fd, "phone") ?? "",
    role: str(fd, "role") ?? "",
    city: str(fd, "city") ?? "",
    availability: fd.getAll("availability").filter((v): v is string => typeof v === "string"),
    experience: str(fd, "experience"),
    languages: str(fd, "languages"),
    hasVehicle: str(fd, "hasVehicle") === "true",
    eligibleToWork: (str(fd, "eligibleToWork") === "true") as true,
    consent: (str(fd, "consent") === "true") as true,
    website: str(fd, "website") ?? "",
    turnstileToken: str(fd, "cf-turnstile-response") ?? str(fd, "turnstileToken"),
  };
  const [resume] = await files(fd, "resume");
  try {
    const attributionCookie = (await cookies()).get(ATTRIBUTION_COOKIE)?.value;
    return await submitApplication(input, resume ?? null, {
      ...(await requestContext()),
      attributionCookie,
    });
  } catch (err) {
    console.error("[careers] submission failed:", err);
    return {
      ok: false,
      error: "Something went wrong on our side. Please email us your résumé instead.",
    };
  }
}
