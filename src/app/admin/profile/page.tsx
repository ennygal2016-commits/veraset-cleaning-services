import { ShieldCheck } from "lucide-react";

import { RegenerateBackupCodesForm } from "@/components/auth/mfa-forms";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { formatToronto } from "@/lib/dates";
import { requireUser } from "@/server/auth/current-user";
import { backupCodesRemaining } from "@/server/services/auth";

export const metadata = { title: "Profile & security" };

export default async function ProfilePage() {
  const user = await requireUser();
  const mfa = await backupCodesRemaining(user.id);
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader
        title="Profile & security"
        description={user.email}
        breadcrumbs={[{ label: "Admin", href: "/admin" }, { label: "Profile" }]}
      />
      <Card variant="admin">
        <CardHeader>
          <div className="flex flex-wrap items-center gap-3">
            <ShieldCheck aria-hidden className="size-5 text-green" />
            <CardTitle className="text-lg">Two-step verification</CardTitle>
            {mfa.enabledAt ? (
              <StatusChip kind="ticket" status="resolved" label="On" />
            ) : (
              <StatusChip kind="invoice" status="overdue" label="Off" />
            )}
          </div>
          <CardDescription>
            {mfa.enabledAt
              ? `Turned on ${formatToronto(mfa.enabledAt, "MMM d, yyyy")}. ${mfa.remaining} of 10 backup codes left.`
              : "Not set up. Office roles are asked to set it up at their next sign-in."}
          </CardDescription>
        </CardHeader>
        {mfa.enabledAt && (
          <div className="max-w-md">
            <RegenerateBackupCodesForm />
          </div>
        )}
      </Card>
    </div>
  );
}
