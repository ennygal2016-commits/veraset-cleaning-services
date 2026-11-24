"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { MessageCircle } from "lucide-react";

const ChatPanel = dynamic(() => import("./chat-panel").then((m) => m.ChatPanel), {
  ssr: false,
  loading: () => null,
});

/** Website chat button. The panel (and its polling) loads only after the first click. */
export function ChatLauncher() {
  const [open, setOpen] = React.useState(false);
  const button = React.useRef<HTMLButtonElement>(null);
  return (
    <>
      {open && (
        <ChatPanel
          onClose={() => {
            setOpen(false);
            button.current?.focus();
          }}
        />
      )}
      {!open && (
        <button
          ref={button}
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          className="fixed right-4 bottom-[92px] z-40 inline-flex min-h-12 items-center gap-2 rounded-pill bg-ink px-5 font-semibold text-on-ink shadow-raised hover:bg-ink-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green md:bottom-6"
        >
          <MessageCircle aria-hidden className="size-5" /> Chat with us
        </button>
      )}
    </>
  );
}
