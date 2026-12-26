"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { TryAgain } from "./try-again";

const MAX = 10 * 1024 * 1024;
const TYPES = ["application/pdf", "image/jpeg", "image/png"];
type State = { step: "idle" } | { step: "sending" | "checking"; name: string } | { step: "error"; text: string } | { step: "failed-before"; id: string };

class Refused extends Error {}
/** The session may have ended: then the answer is the sign-in page, not data. */
async function ask(url: string, body?: unknown) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = (await r.json().catch(() => null)) as Record<string, string> | null;
  if (r.redirected || !data) throw new Refused("Your session has ended. Sign in again and repeat the upload.");
  if (!r.ok) throw new Refused(data.error ?? "The upload did not work. Try again.");
  return data;
}

export function UploadForm() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<State>({ step: "idle" });
  const [over, setOver] = useState(false);
  const busy = state.step === "sending" || state.step === "checking";

  async function send(file: File | undefined) {
    if (!file || busy) return;
    if (!TYPES.includes(file.type)) return setState({ step: "error", text: `${file.name} is not a PDF, JPG or PNG file.` });
    if (file.size === 0) return setState({ step: "error", text: `${file.name} is empty.` });
    if (file.size > MAX) return setState({ step: "error", text: `${file.name} is larger than 10 MB.` });
    try {
      setState({ step: "sending", name: file.name });
      const ticket = await ask("/api/uploads", { name: file.name.slice(-200), type: file.type, size: file.size });
      // Straight to the closed storage, past the site itself.
      const put = await fetch(ticket.url!, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
      if (!put.ok) throw new Refused("The file did not reach the storage. Try again.");
      setState({ step: "checking", name: file.name });
      const done = await ask(`/api/uploads/${ticket.id}/complete`);
      if (done.failedDocumentId) return setState({ step: "failed-before", id: done.failedDocumentId });
      router.push(`/documents/${done.documentId}`);
      router.refresh();
    } catch (error) {
      setState({ step: "error", text: error instanceof Refused ? error.message : "No connection. Check the internet and try again." });
    } finally {
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="space-y-4">
      <div data-testid="drop" onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void send(e.dataTransfer.files[0]); }}
        className={cn("flex min-h-52 flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-[#aab0c6] px-4 py-8 text-center", over && "border-primary bg-accent")}>
        {busy ? (
          <div role="status">
            <p className="text-lg font-semibold break-words">{state.step === "sending" ? "Uploading" : "Checking"} {state.name}…</p>
            <p className="mt-1 text-muted-foreground">Keep this page open for a moment. The next page can be closed.</p>
          </div>
        ) : (
          <>
            <input ref={input} id="file" type="file" accept=".pdf,.jpg,.jpeg,.png" aria-label="Invoice file" aria-describedby="file-rules" className="sr-only" tabIndex={-1} onChange={(e) => void send(e.target.files?.[0])} />
            <Button className="h-12 px-6 text-base font-semibold" onClick={() => input.current?.click()}>Choose a file</Button>
            <p className="hidden text-muted-foreground md:block">or drop it here</p>
            <p id="file-rules" className="text-balance text-muted-foreground">PDF, JPG or PNG, up to 10 MB and 20 pages</p>
          </>
        )}
      </div>
      {state.step === "error" && <p role="alert" className="font-medium break-words text-bad">{state.text}</p>}
      {state.step === "failed-before" && (
        <div role="alert" className="rounded-xl bg-accent p-4">
          <p className="font-semibold">This file is already here, but it could not be read last time</p>
          <p className="mt-1">No copy was added. You can read the earlier document again or <Link href={`/documents/${state.id}`} className="text-primary underline underline-offset-2">open it</Link>.</p>
          <TryAgain id={state.id} />
        </div>
      )}
    </div>
  );
}
