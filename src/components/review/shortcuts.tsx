"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "./dialog";

const NAME = "docdesk-shortcuts";
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => { listeners.add(f); window.addEventListener("storage", f); return () => { listeners.delete(f); window.removeEventListener("storage", f); }; };
const read = () => { try { return localStorage.getItem(NAME) !== "off"; } catch { return true; } };
function save(on: boolean) {
  try { localStorage.setItem(NAME, on ? "on" : "off"); } catch { /* a private window: the choice lasts until it is closed */ }
  listeners.forEach((f) => f());
}
export const useShortcutsOn = () => useSyncExternalStore(subscribe, read, () => false);

export type Keys = Partial<Record<"KeyA" | "KeyR" | "KeyJ" | "KeyK", () => void>>;
/** Keys are taken by their place on the keyboard, so A, R, J and K work in the Russian layout too. */
export function useKeys(keys: Keys, active: boolean) {
  const on = useShortcutsOn();
  const latest = useRef(keys);
  useEffect(() => { latest.current = keys; });
  useEffect(() => {
    if (!on || !active) return;
    const press = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.isComposing || e.defaultPrevented) return;
      if ((e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable], dialog") || document.querySelector("dialog[open]")) return;
      const run = latest.current[e.code as keyof Keys];
      if (!run) return;
      e.preventDefault();
      run();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [on, active]);
}

const LIST = [["A", "Approve, after a confirmation"], ["R", "Reject"], ["J", "Next document"], ["K", "Previous document"]] as const;
export function ShortcutsButton() {
  const [open, setOpen] = useState(false);
  const on = useShortcutsOn();
  return (
    <>
      <Button variant="ghost" className="hidden h-11 px-3 text-[15px] font-normal text-primary lg:inline-flex" onClick={() => setOpen(true)}>Keyboard shortcuts</Button>
      {open && (
        <Dialog title="Keyboard shortcuts" onClose={() => setOpen(false)}>
          <dl className="mt-3 space-y-2">
            {LIST.map(([key, what]) => <div key={key} className="flex items-center gap-3"><dt><kbd className="inline-flex size-8 items-center justify-center rounded-md border border-input font-sans font-semibold">{key}</kbd></dt><dd>{what}</dd></div>)}
          </dl>
          <p className="mt-3 text-muted-foreground">They rest while you type in a field.</p>
          <label className="mt-2 flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5 accent-primary" checked={on} onChange={(e) => save(e.target.checked)} />Use keyboard shortcuts in this browser</label>
          <Button className="mt-3 h-11 px-5 text-base font-semibold" onClick={() => setOpen(false)}>Done</Button>
        </Dialog>
      )}
    </>
  );
}
