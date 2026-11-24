import { NextResponse } from "next/server";

import { getCurrentUser } from "@/server/auth/current-user";
import { unauthorized } from "next/navigation";

export const dynamic = "force-dynamic";

/** Current user summary for client code. 401 when signed out (or 2FA still pending). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) unauthorized();
  return NextResponse.json(
    {
      id: user.id,
      email: user.email,
      name: user.name,
      roles: user.roles,
      permissions: [...user.permissions].sort(),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
