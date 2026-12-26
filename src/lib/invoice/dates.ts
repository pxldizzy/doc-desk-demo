export type ParsedDate = { iso: string } | { problem: "ambiguous" | "unreadable" };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const month = (word: string) => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;

function build(y: number, m: number, d: number): ParsedDate {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return { problem: "unreadable" };
  return { iso: date.toISOString().slice(0, 10) };
}

/** Understands 2026-12-19, 19 Dec 2026, December 19, 2026, 19.12.2026 and 19/12/2026. 03/04/2026 stays ambiguous. */
export function parseDate(raw: string): ParsedDate {
  const text = raw.normalize("NFKC").trim().replace(/\s+/g, " ");
  let m = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return build(+m[1]!, +m[2]!, +m[3]!);
  m = text.match(/^(?:\p{L}+,? )?(\d{1,2})(?:st|nd|rd|th)?[ -](\p{L}{3,9})\.?,?[ -](\d{4})$/u);
  if (m && month(m[2]!)) return build(+m[3]!, month(m[2]!), +m[1]!);
  m = text.match(/^(?:\p{L}+, )?(\p{L}{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})$/u);
  if (m && month(m[1]!)) return build(+m[3]!, month(m[1]!), +m[2]!);
  m = text.match(/^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})$/); // dots are used only for day.month.year
  if (m) return build(+m[3]!, +m[2]!, +m[1]!);
  m = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) {
    const [a, b, y] = [+m[1]!, +m[2]!, +m[3]!];
    if (a > 12) return build(y, b, a);
    if (b > 12) return build(y, a, b);
    return a === b ? build(y, a, b) : { problem: "ambiguous" };
  }
  return { problem: "unreadable" };
}

const CURRENCY: Record<string, string> = { "€": "EUR", "£": "GBP", "$": "USD", "US$": "USD" };
export function parseCurrency(raw: string | null): string | null {
  const text = (raw ?? "").trim().toUpperCase();
  return CURRENCY[text] ?? (/^[A-Z]{3}$/.test(text) ? text : null);
}
