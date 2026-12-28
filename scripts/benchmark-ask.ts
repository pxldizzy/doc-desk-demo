import type { AiResult } from "../src/lib/pipeline/gemini.ts";

type Answer = Extract<AiResult, { outcome: "ok" | "bad_json" }>;
type Steps<T> = {
  read: (item: T) => Promise<AiResult>;
  save: (item: T, answer: Answer) => void;
  /** Keeps the pace below the limit of Google. */
  pause: () => Promise<void>;
  say: (item: T, text: string) => void;
  max: number;
};

/**
 * Asks once for every item, then once more, at the end, for those that got no answer.
 * No answer (503, 429, a timeout, a broken connection) is not a mistake of the model: the item stays waiting until some later start.
 * A bad answer is an answer: it is saved as it is and never asked again.
 */
export async function askAll<T>(items: T[], { read, save, pause, say, max }: Steps<T>): Promise<{ sent: number; waiting: T[] }> {
  let sent = 0;
  let queue = items;
  for (const last of [false, true]) {
    const unanswered: T[] = [];
    for (const [n, item] of queue.entries()) {
      const rest = () => [...unanswered, ...queue.slice(n)];
      if (sent >= max) return { sent, waiting: rest() };
      if (sent) await pause();
      sent++;
      const a = await read(item);
      // A reply that is not even JSON was cut on its way and holds nothing from the model.
      if (a.outcome === "ok" || (a.outcome === "bad_json" && a.response !== null)) {
        save(item, a);
        say(item, a.outcome === "ok" ? "answer saved" : "the answer cannot be used; saved as it is, it will count as a mistake");
        continue;
      }
      const why = a.outcome === "rate_limited" ? "429, the limit of Google" : a.outcome === "timeout" ? "no answer in time" : a.outcome === "bad_json" ? "the reply was cut" : a.status ? `error ${a.status}` : "no connection";
      // Over the limit, or a request that Google refuses: more requests would not help.
      if (a.outcome === "rate_limited" || (a.outcome === "error" && !a.retry)) { say(item, `${why}. Stopped.`); return { sent, waiting: rest() }; }
      say(item, `${why}. ${last ? "Still waiting." : "Going on, this one is tried again at the end."}`);
      unanswered.push(item);
    }
    queue = unanswered;
  }
  return { sent, waiting: queue };
}
