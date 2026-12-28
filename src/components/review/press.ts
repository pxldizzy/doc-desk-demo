"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import type { Reply } from "@/app/(app)/documents/[id]/actions";

export type Failure = Extract<Reply, { error: string }>;
/**
 * Sends one press of a button. If the answer got lost, pressing again sends the same number,
 * so the server knows it is the same decision and does not make it twice.
 */
export function usePress() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [failure, setFailure] = useState<Failure | null>(null);
  const sent = useRef<{ key: string; request: string } | null>(null);
  const press = (key: string, send: (request: string) => Promise<Reply>, done?: () => void) => start(async () => {
    setFailure(null);
    if (sent.current?.key !== key) sent.current = { key, request: crypto.randomUUID() };
    let reply: Reply;
    try { reply = await send(sent.current.request); } catch {
      start(() => setFailure({ error: "No answer from the site. Press again: it will not be done twice." }));
      return;
    }
    sent.current = null;
    start(() => {
      if ("error" in reply) {
        setFailure(reply);
        if (reply.reload) router.refresh();
        return;
      }
      done?.();
      if (reply.go) router.push(reply.go); else router.refresh();
    });
  });
  return { pending, start, failure, setFailure, press };
}
