import { Bell, KeyRound, ShieldCheck, UserRound } from "lucide-react";

import { PortalCard } from "@/components/portal/portal-ui";
import {
  ContactForm,
  NotificationForm,
  PasswordForm,
  PrivacyRequests,
} from "@/components/portal/profile-forms";
import { PageHeader } from "@/components/ui/page-header";
import { getProfile, NOTIFICATION_MATRIX } from "@/server/services/portal/profile";
import { requirePortal } from "@/server/services/portal/scope";

export const metadata = { title: "Profile" };

export default async function ProfilePage() {
  const scope = await requirePortal();
  const p = await getProfile(scope);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Profile" description="Your contact details, notifications and privacy." />
      <div className="grid max-w-4xl gap-6">
        <PortalCard title="Contact details" icon={UserRound}>
          <ContactForm
            email={p.email}
            initial={{
              firstName: p.contact.firstName,
              lastName: p.contact.lastName ?? "",
              phone: p.contact.phone ?? "",
            }}
          />
        </PortalCard>
        <PortalCard title="Notifications" icon={Bell}>
          <NotificationForm matrix={NOTIFICATION_MATRIX} initial={p.prefs} />
        </PortalCard>
        <PortalCard title="Password" icon={KeyRound}>
          <PasswordForm hasPassword={p.hasPassword} />
        </PortalCard>
        <PortalCard title="Your data" icon={ShieldCheck}>
          <PrivacyRequests
            open={p.requests.map((r) => ({ type: r.type, number: r.number, status: r.status }))}
          />
        </PortalCard>
      </div>
    </div>
  );
}
