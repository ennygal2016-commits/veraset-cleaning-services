"use client";

import { FormDialog } from "@/components/admin/support/ticket-actions";
import { issueGiftCardAction } from "@/server/actions/marketing-growth";

import { inputClass, labelClass, primaryBtn, textareaClass } from "./ui";

/** Office-issued gift card (goodwill, giveaways): emailed to the recipient straight away. */
export function IssueGiftCardDialog() {
  return (
    <FormDialog
      trigger={
        <button type="button" className={`${primaryBtn} self-start`}>
          Issue a gift card
        </button>
      }
      title="Issue a gift card"
      description="No payment is taken. The card is emailed to the recipient and logged with your reason."
      submitLabel="Issue and email"
      submit={async (fd) => {
        const r = await issueGiftCardAction({
          amount: Number(fd.get("amount")),
          recipientName: String(fd.get("recipientName") ?? ""),
          recipientEmail: String(fd.get("recipientEmail") ?? ""),
          message: String(fd.get("message") ?? ""),
          reason: String(fd.get("reason") ?? ""),
        });
        return r.ok ? { ok: true, message: "Gift card emailed" } : r;
      }}
    >
      <label className={labelClass}>
        Amount ($)
        <input name="amount" inputMode="decimal" className={inputClass} required />
      </label>
      <label className={labelClass}>
        Recipient name
        <input name="recipientName" className={inputClass} required />
      </label>
      <label className={labelClass}>
        Recipient email
        <input name="recipientEmail" type="email" className={inputClass} required />
      </label>
      <label className={labelClass}>
        Message (optional)
        <textarea name="message" className={textareaClass} rows={2} maxLength={300} />
      </label>
      <label className={labelClass}>
        Reason (internal)
        <input name="reason" className={inputClass} required />
      </label>
    </FormDialog>
  );
}
