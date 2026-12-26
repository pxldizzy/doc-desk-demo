// Amounts as they are printed: 1,807.27  1.807,27  1 807,27  1'807.27  1807.27
const SPACE = "[ \\u00a0\\u2007\\u2009\\u202f]";
const GROUPED = `\\d{1,3}(?:${SPACE}\\d{3})+(?:[.,]\\d{1,4})?|\\d{1,3}(?:['’]\\d{3})+(?:[.,]\\d{1,4})?|\\d{1,3}(?:,\\d{3})+\\.\\d{1,4}|\\d{1,3}(?:\\.\\d{3})+,\\d{1,4}|\\d{1,3}(?:,\\d{3}){2,}|\\d{1,3}(?:\\.\\d{3}){2,}`;
const PLAIN = "\\d+(?:[.,]\\d+)?";
export const NUMBER = `(?:${GROUPED}|${PLAIN})`;
const WHOLE = new RegExp(`^${NUMBER}$`);

/** 1,234 and 1.234 can mean two things. Both readings come back, thousands first. */
function readings(text: string): number[] {
  if (!WHOLE.test(text)) return [];
  const plain = text.replace(new RegExp(`${SPACE}|['’]`, "g"), "");
  const marks = plain.replace(/\d/g, "");
  if (marks === "") return [Number(plain)];
  if (new Set(marks).size === 2) {
    const last = marks.at(-1)!;
    return [Number(plain.replaceAll(last === "," ? "." : ",", "").replace(last, "."))];
  }
  if (marks.length > 1) return [Number(plain.replaceAll(marks[0]!, ""))];
  const decimal = Number(plain.replace(",", "."));
  // Another separator already marked the thousands, or this cannot be a thousands group.
  if (plain !== text || !/^[1-9]\d{0,2}[.,]\d{3}$/.test(plain)) return [decimal];
  return [Number(plain.replace(/[.,]/, "")), decimal];
}

const strip = (raw: string) => raw.normalize("NFKC").replace(/\p{L}+\.?|\p{Sc}|%/gu, " ").replace(/[−–]/g, "-").trim().replace(/\s+/g, " ");

/** Every value the printed text can stand for; empty when it is not one number. */
export function amountReadings(raw: string | null | undefined): number[] {
  let text = strip(raw ?? "");
  let sign = 1;
  if (/^\(.*\)$/.test(text)) [text, sign] = [text.slice(1, -1).trim(), -1];
  else if (/^-|-$/.test(text)) [text, sign] = [text.replace(/^-\s*|\s*-$/g, ""), -1];
  return readings(text).map((n) => n * sign);
}
export const parseAmount = (raw: string | null | undefined): number | null => amountReadings(raw)[0] ?? null;

export const cents = (n: number) => Math.round(n * 100 + Math.sign(n) * 1e-7);

/** Rewrites every number in a text the same way, so 1.807,27 and 1,807.27 become equal. */
export const sameNumbers = (text: string) =>
  text.replace(new RegExp(`(?<![\\d])(?<!\\d[.,'’])${NUMBER}(?![\\d])(?![.,'’]\\d)`, "g"), (m) => `⟦${readings(m)[0] ?? m}⟧`);

/** True when the text shows exactly this amount as a number of its own, not as a part of a longer one. */
export function showsAmount(text: string, value: number, { loose = false } = {}): boolean {
  const source = text.normalize("NFKC").replace(/[−–]/g, "-");
  const wanted = Math.abs(value);
  const matches = (re: RegExp) => [...source.matchAll(re)].some((m) => readings(m[0]).some((n) => Math.abs(n - wanted) < 1e-9));
  const edge = (body: string) => new RegExp(`(?<!\\d)(?<!\\d[.,'’])(?:${body})(?!\\d)(?![.,'’]\\d)`, "g");
  if (matches(edge(NUMBER))) return true;
  // In a table row a space also separates columns: "9 145.00" is 9 and 145.00.
  return loose && matches(edge(PLAIN));
}
