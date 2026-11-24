"use client";

import * as React from "react";
import { Send, X } from "lucide-react";

type Msg = { id: string; from: "you" | "team"; body: string; at: string };
const KEY = "bn_chat";
const field =
  "min-h-11 w-full rounded-input border border-line-strong bg-surface px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-green";

function stored(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Website chat: start a conversation (goes to the support inbox), then post and see the team's replies (polled every 10 s). */
export function ChatPanel({ onClose }: { onClose: () => void }) {
  const [token, setToken] = React.useState<string | null>(() => stored());
  const [messages, setMessages] = React.useState<Msg[]>([]);
  const [text, setText] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const first = React.useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  const list = React.useRef<HTMLOListElement>(null);

  React.useEffect(() => first.current?.focus(), [token]);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const poll = React.useCallback(async () => {
    if (!token) return;
    const res = await fetch("/api/support/chat", {
      headers: { "x-chat-token": token },
      cache: "no-store",
    }).catch(() => null);
    if (res?.status === 404) {
      try {
        window.localStorage.removeItem(KEY);
      } catch {
        /* ignore */
      }
      setToken(null);
      return;
    }
    if (res?.ok) setMessages(((await res.json()) as { messages: Msg[] }).messages);
  }, [token]);
  React.useEffect(() => {
    if (!token) return;
    void poll();
    const id = window.setInterval(
      () => document.visibilityState === "visible" && void poll(),
      10_000,
    );
    return () => window.clearInterval(id);
  }, [token, poll]);
  React.useEffect(
    () => list.current?.lastElementChild?.scrollIntoView({ block: "end" }),
    [messages],
  );

  const post = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/support/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { "x-chat-token": token } : {}) },
      body: JSON.stringify(body),
    }).catch(() => null);
    setBusy(false);
    const json = (await res?.json().catch(() => ({}))) as
      { error?: string; token?: string } | undefined;
    if (!res?.ok) {
      setError(json?.error ?? "Couldn't send. Please try again or call us.");
      return null;
    }
    return json ?? {};
  };

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby="chat-h"
      className="fixed inset-x-4 bottom-[92px] z-50 flex max-h-[70dvh] flex-col rounded-card border border-line bg-surface shadow-raised md:inset-x-auto md:right-6 md:bottom-6 md:w-[380px]"
    >
      <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <h2 id="chat-h" className="font-display text-lg font-bold text-ink">
          Chat with us
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chat"
          className="grid size-11 place-items-center rounded-pill text-ink-2 hover:bg-neutral-tint focus-visible:outline-2 focus-visible:outline-green"
        >
          <X aria-hidden className="size-5" />
        </button>
      </header>
      {!token ? (
        <form
          className="flex flex-col gap-3 overflow-y-auto p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const r = await post({
              action: "start",
              name: fd.get("name"),
              email: fd.get("email"),
              message: fd.get("message"),
              company: fd.get("company"),
            });
            if (r?.token) {
              try {
                window.localStorage.setItem(KEY, r.token);
              } catch {
                /* the chat still works for this visit */
              }
              setToken(r.token);
            }
          }}
        >
          <p className="text-[15px] text-ink-2">
            Questions about a booking or a quote? Our office team replies during business hours.
          </p>
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Your name
            <input
              ref={first as React.RefObject<HTMLInputElement>}
              name="name"
              required
              maxLength={80}
              autoComplete="name"
              className={field}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Email (optional, so we can follow up)
            <input
              name="email"
              type="email"
              maxLength={200}
              autoComplete="email"
              className={field}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Message
            <textarea
              name="message"
              required
              minLength={2}
              maxLength={2000}
              rows={3}
              className={`${field} py-2`}
            />
          </label>
          <label className="sr-only" aria-hidden>
            Company
            <input name="company" tabIndex={-1} autoComplete="off" />
          </label>
          {error && (
            <p role="alert" className="font-medium text-coral">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-pill bg-green px-5 font-semibold text-white hover:bg-green-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green disabled:opacity-60"
          >
            <Send aria-hidden className="size-4" /> {busy ? "Sending…" : "Start chat"}
          </button>
        </form>
      ) : (
        <>
          <ol
            ref={list}
            aria-live="polite"
            aria-label="Messages"
            className="flex min-h-40 flex-1 flex-col gap-2 overflow-y-auto p-4"
          >
            {messages.map((m) => (
              <li
                key={m.id}
                className={
                  m.from === "you"
                    ? "max-w-[85%] self-end rounded-2xl bg-green-tint px-3 py-2 text-[15px] text-ink"
                    : "max-w-[85%] self-start rounded-2xl bg-neutral-tint px-3 py-2 text-[15px] text-ink"
                }
              >
                <span className="sr-only">{m.from === "you" ? "You" : "Brightnest"}: </span>
                {m.body}
              </li>
            ))}
            {messages.length > 0 && messages.at(-1)!.from === "you" && (
              <li className="self-center text-xs text-ink-muted">
                We&apos;ll reply here. You can close this and come back.
              </li>
            )}
          </ol>
          <form
            className="flex items-end gap-2 border-t border-line p-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!text.trim()) return;
              if (await post({ action: "post", message: text })) {
                setText("");
                void poll();
              }
            }}
          >
            <label htmlFor="chat-msg" className="sr-only">
              Message
            </label>
            <textarea
              id="chat-msg"
              ref={first as React.RefObject<HTMLTextAreaElement>}
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={2}
              maxLength={2000}
              className={`${field} py-2`}
            />
            <button
              type="submit"
              disabled={busy || !text.trim()}
              aria-label="Send message"
              className="grid size-12 shrink-0 place-items-center rounded-pill bg-green text-white hover:bg-green-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green disabled:opacity-60"
            >
              <Send aria-hidden className="size-5" />
            </button>
          </form>
          {error && (
            <p role="alert" className="px-4 pb-3 font-medium text-coral">
              {error}
            </p>
          )}
        </>
      )}
    </div>
  );
}
