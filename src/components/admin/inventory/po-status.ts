/** Purchase-order status chips (label + token classes). */
export const PO_STATUS: Record<string, { label: string; cls: string }> = {
  DRAFT: { label: "Draft", cls: "bg-sun-tint text-sun-ink" },
  SENT: { label: "Sent", cls: "bg-blue-tint text-blue" },
  PARTIALLY_RECEIVED: { label: "Partly received", cls: "bg-sun-tint text-sun-ink" },
  RECEIVED: { label: "Received", cls: "bg-green-tint text-green-dark" },
  CANCELLED: { label: "Cancelled", cls: "bg-neutral-tint text-ink-2" },
};
