/**
 * Auth.js v5 configuration: Prisma adapter + database sessions + email magic link.
 *
 * Email/password sign-in is a server action (src/server/auth/actions.ts) that runs our own
 * rate limiting, argon2 check and audit, then writes a session row into the same Session table
 * with the same cookie — Auth.js's Credentials provider can't issue database sessions.
 */
import { PrismaAdapter } from "@auth/prisma-adapter";
import NextAuth from "next-auth";
import Nodemailer from "next-auth/providers/nodemailer";

import { env } from "@/env";
import { db } from "@/server/db";
import { magicLinkEmail, sendEmail } from "@/server/integrations/email";
import { logAudit } from "@/server/services/audit";

import { DEFAULT_SESSION_MAX_AGE_S } from "./session-policy";

export const MAGIC_LINK_MAX_AGE_S = 15 * 60;

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(db),
  secret: env.AUTH_SECRET,
  trustHost: true,
  session: { strategy: "database", maxAge: DEFAULT_SESSION_MAX_AGE_S, updateAge: 24 * 60 * 60 },
  pages: { signIn: "/login", verifyRequest: "/login/check-email", error: "/login" },
  providers: [
    Nodemailer({
      server: { host: env.SMTP_HOST, port: env.SMTP_PORT },
      from: env.EMAIL_FROM,
      maxAge: MAGIC_LINK_MAX_AGE_S,
      sendVerificationRequest: async ({ identifier, url }) => {
        await sendEmail(magicLinkEmail(identifier, url));
      },
    }),
  ],
  callbacks: {
    /** Magic links only sign in existing, active accounts — they never create users. */
    async signIn({ user, account }) {
      if (account?.provider !== "nodemailer") return false;
      if (!user.email) return false;
      const existing = await db.user.findUnique({ where: { email: user.email.toLowerCase() } });
      return !!existing && existing.status === "ACTIVE" && !existing.deletedAt;
    },
  },
  events: {
    async signIn({ user, account }) {
      if (account?.provider !== "nodemailer" || !user.id) return;
      await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
      await logAudit({
        actor: { id: user.id },
        action: "LOGIN",
        entity: "User",
        entityId: user.id,
        reason: "magic-link",
      });
    },
  },
});
