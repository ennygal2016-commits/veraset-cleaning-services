/** Typed views of marketing-related Setting rows (validated, with safe fallbacks). */
import { z } from "zod";

/** Shown wherever a real number or quote doesn't exist yet — never invented values. */
export const placeholdersSchema = z.object({
  price: z.string().default("[$—]"),
  rating: z.string().default("[Your average rating]"),
  reviewCount: z.string().default("[N]"),
  reviewAuthor: z.string().default("[Client name]"),
  reviewText: z
    .string()
    .default("[Sample review] Real reviews appear here after your first verified bookings."),
  hstNumber: z.string().default("[—]"),
});
export type Placeholders = z.infer<typeof placeholdersSchema>;
export const PLACEHOLDER_DEFAULTS: Placeholders = placeholdersSchema.parse({});

/** Prices go live only after the owner signs them off (PRD §12 open question). */
export const pricingPublishedSchema = z.object({ published: z.boolean().default(false) });

export const openRolesSchema = z.array(
  z.object({ title: z.string(), type: z.string(), location: z.string(), summary: z.string() }),
);
export type OpenRole = z.infer<typeof openRolesSchema>[number];

export const comparisonSchema = z.object({
  rows: z.array(z.object({ task: z.string(), regular: z.boolean(), deep: z.boolean() })),
});
export type Comparison = z.infer<typeof comparisonSchema>;
