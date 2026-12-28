"use client";

import { useEffect, useId, useRef } from "react";

/** The browser's own dialog: it keeps the focus inside, closes with Esc and gives the focus back. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const el = ref.current!;
    if (!el.open) el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }}
      className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-xl bg-background p-5 text-foreground backdrop:bg-[#161a2b]/50">
      <h2 id={id} className="text-xl font-semibold">{title}</h2>
      {children}
    </dialog>
  );
}
