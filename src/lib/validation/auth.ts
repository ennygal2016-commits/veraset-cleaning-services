import { z } from "zod";

/** Shared between client forms (react-hook-form) and server actions. */

export const emailField = z
  .string()
  .trim()
  .min(1, "Enter your email")
  .email("Enter a valid email address")
  .max(254);

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1, "Enter your password").max(200),
  callbackUrl: z.string().max(2000).optional(),
});

export const magicLinkSchema = z.object({
  email: emailField,
  callbackUrl: z.string().max(2000).optional(),
});

export const forgotPasswordSchema = z.object({ email: emailField });

export const newPasswordSchema = z
  .object({
    token: z.string().min(20).max(200),
    password: z
      .string()
      .min(10, "Use at least 10 characters")
      .max(200)
      .refine(
        (p) => /[a-zA-Z]/.test(p) && /[^a-zA-Z]/.test(p),
        "Mix letters with numbers or symbols",
      ),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords don't match" });

export const mfaCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(6, "Enter the 6-digit code")
    .max(20)
    .regex(/^[\da-zA-Z\s-]+$/, "Codes contain only letters and numbers"),
  callbackUrl: z.string().max(2000).optional(),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type MagicLinkInput = z.infer<typeof magicLinkSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type NewPasswordInput = z.infer<typeof newPasswordSchema>;
export type MfaCodeInput = z.infer<typeof mfaCodeSchema>;
