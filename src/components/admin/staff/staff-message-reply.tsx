"use client";

import { MessageComposer } from "@/components/staff/app/message-composer";
import { replyToStaffAction } from "@/server/actions/staff-app";

export function StaffMessageReply({ staffId }: { staffId: string }) {
  return <MessageComposer label="Reply" send={(body) => replyToStaffAction(staffId, body)} />;
}
