import { AutoRefresh } from "@/components/auto-refresh";
import type { Status } from "@/lib/format";
import { TryAgain } from "./try-again";

type Props = { id: string; status: Status; waitReason: string | null; nextTry: string | null; failure: string | null; canRetry: boolean };

/** What is happening with a document that has no result yet. */
export function ReadingState({ id, status, waitReason, nextTry, failure, canRetry }: Props) {
  const waiting = status === "received" && waitReason;
  const [title, text] = status === "failed" ? ["This document could not be read", failure ?? "Reading stopped without a result"]
    : waiting ? ["Waiting for AI", `${waitReason}. ${nextTry ? `Next try after ${nextTry}.` : "The next try is about to start."}`]
    : ["Reading the document", "This usually takes less than a minute."];
  return (
    <div className="rounded-xl bg-accent p-4 md:w-fit md:max-w-full md:min-w-110 md:p-5">
      <div role="status">
        <p className="text-lg leading-6 font-semibold">{title}</p>
        <p className="mt-1 text-pretty">{text}</p>
      </div>
      {status === "failed" ? canRetry && <TryAgain id={id} /> : (
        <>
          <p className="mt-1 text-soft-foreground">You can close this page. Reading goes on without it.</p>
          <AutoRefresh key={waiting ? "slow" : "fast"} seconds={waiting ? 20 : 3} />
        </>
      )}
    </div>
  );
}
