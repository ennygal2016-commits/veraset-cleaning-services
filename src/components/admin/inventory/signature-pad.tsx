"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";

/**
 * Signature capture: draw with a finger, stylus or mouse. Keyboard users (or anyone who can't draw)
 * can sign with their typed name instead — it's rendered into the same image. onChange gets a PNG
 * data URL, or "" when cleared.
 */
export function SignaturePad({
  id,
  name,
  onChange,
}: {
  id: string;
  name: string;
  onChange: (dataUrl: string) => void;
}) {
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const drawing = React.useRef(false);
  const [signed, setSigned] = React.useState(false);
  const ctx = () => {
    const c = canvas.current!.getContext("2d")!;
    c.lineWidth = 2.5;
    c.lineCap = "round";
    c.strokeStyle = getComputedStyle(canvas.current!).color || "black";
    return c;
  };
  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = canvas.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * canvas.current!.width,
      y: ((e.clientY - r.top) / r.height) * canvas.current!.height,
    };
  };
  const done = () => {
    setSigned(true);
    onChange(canvas.current!.toDataURL("image/png"));
  };
  const clear = () => {
    const c = canvas.current!;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    setSigned(false);
    onChange("");
  };
  const typed = () => {
    if (!name.trim()) return;
    const c = canvas.current!;
    const g = ctx();
    g.clearRect(0, 0, c.width, c.height);
    g.font = "italic 34px Georgia, serif";
    g.fillStyle = g.strokeStyle;
    g.fillText(name.trim().slice(0, 40), 16, c.height / 2 + 12);
    done();
  };
  return (
    <div className="flex flex-col gap-2">
      <canvas
        id={id}
        ref={canvas}
        width={560}
        height={160}
        role="img"
        aria-label={
          signed
            ? "Signature captured"
            : "Signature box: draw a signature here, or use the typed-name button"
        }
        className="h-32 w-full touch-none rounded-input border border-line-strong bg-surface text-ink"
        onPointerDown={(e) => {
          drawing.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          const p = point(e);
          const g = ctx();
          g.beginPath();
          g.moveTo(p.x, p.y);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const p = point(e);
          const g = ctx();
          g.lineTo(p.x, p.y);
          g.stroke();
        }}
        onPointerUp={() => {
          if (!drawing.current) return;
          drawing.current = false;
          done();
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={typed} disabled={!name.trim()}>
          Sign with typed name
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={clear}>
          Clear
        </Button>
        <span aria-live="polite" className="self-center text-sm text-ink-2">
          {signed ? "Signed" : "Not signed yet"}
        </span>
      </div>
    </div>
  );
}
