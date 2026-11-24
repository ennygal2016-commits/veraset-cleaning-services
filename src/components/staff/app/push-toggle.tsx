"use client";

import * as React from "react";
import { BellRing } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { pushSubscribeAction, pushUnsubscribeAction } from "@/server/actions/staff-app";

const toKey = (b64: string) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

/** Web Push opt-in for schedule changes, open shifts and office messages (needs the installed app on iOS). */
export function PushToggle({ vapidKey }: { vapidKey: string | null }) {
  const [state, setState] = React.useState<"loading" | "unsupported" | "denied" | "off" | "on">(
    "loading",
  );
  React.useEffect(() => {
    if (!vapidKey || !("serviceWorker" in navigator) || !("PushManager" in window))
      return setState("unsupported");
    if (Notification.permission === "denied") return setState("denied");
    void navigator.serviceWorker
      .getRegistration("/staff")
      .then(async (reg) => setState((await reg?.pushManager.getSubscription()) ? "on" : "off"));
  }, [vapidKey]);

  const enable = async () => {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") return setState(perm === "denied" ? "denied" : "off");
    const reg =
      (await navigator.serviceWorker.getRegistration("/staff")) ??
      (await navigator.serviceWorker.register("/sw.js", { scope: "/staff" }));
    await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: toKey(vapidKey!),
    });
    const r = await pushSubscribeAction(sub.toJSON());
    if (!r.ok) return void toast.error(r.error);
    setState("on");
    toast.success("Notifications on");
  };
  const disable = async () => {
    const sub = await (
      await navigator.serviceWorker.getRegistration("/staff")
    )?.pushManager.getSubscription();
    if (sub) {
      await pushUnsubscribeAction(sub.endpoint);
      await sub.unsubscribe();
    }
    setState("off");
  };

  const text = {
    loading: "Checking…",
    unsupported:
      "This browser can't receive notifications. On iPhone, add the app to your Home Screen first.",
    denied: "Notifications are blocked in your browser settings.",
    off: "Get a notification for schedule changes, open shifts and office messages.",
    on: "Notifications are on for this device.",
  }[state];
  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-start gap-2 text-[15px] text-ink-2">
        <BellRing aria-hidden className="mt-0.5 size-5 shrink-0 text-green" /> {text}
      </p>
      {state === "off" && (
        <Button
          onClick={() => void enable().catch(() => toast.error("Couldn't turn on notifications."))}
        >
          Turn on notifications
        </Button>
      )}
      {state === "on" && (
        <Button variant="secondary" onClick={() => void disable()}>
          Turn off
        </Button>
      )}
    </div>
  );
}
