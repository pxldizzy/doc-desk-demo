import { sameNumbers } from "./numbers";

const clean = (s: string) => s.normalize("NFKC").replace(/\u00ad/g, "").replace(/[‐‑‒–—−]/g, "-").replace(/[‘’`´]/g, "'").replace(/[“”„]/g, '"').toLowerCase();

/** Text without any spaces, remembering where each letter stood. */
function compact(text: string) {
  let out = "";
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) if (!/\s/.test(text[i]!)) { out += text[i]; at.push(i); }
  return { out, at };
}

/** The found place must not cut a number or a word in half: "807.27" is not a quote from "1,807.27" or "1 807.27". */
function wholeAt(text: string, from: number, to: number): boolean {
  const before = text.slice(Math.max(0, from - 6), from);
  const after = text.slice(to, to + 6);
  const [first, last] = [text[from]!, text[to - 1]!];
  if (/[\p{L}\d]/u.test(first) && /[\p{L}\d]$/u.test(before)) return false;
  if (/[\p{L}\d]/u.test(last) && /^[\p{L}\d]/u.test(after)) return false;
  if (/\d/.test(first)) {
    if (/\d[.,']$/.test(before)) return false;
    if (/(^|[^\d.,\-/])\d{1,3}\s$/.test(before) && /^\d{3}(?!\d)/.test(text.slice(from))) return false;
  }
  if (/\d/.test(last)) {
    if (/^[.,']\d/.test(after)) return false;
    if (/(^|[^\d.,\-/])\d{1,3}$/.test(text.slice(Math.max(0, to - 4), to)) && /^\s\d{3}(?!\d)/.test(after)) return false;
  }
  return true;
}

function place(text: string, quote: string): [from: number, to: number] | null {
  const [t, q] = [compact(text), compact(quote)];
  if (!q.out) return null;
  for (let i = t.out.indexOf(q.out); i >= 0; i = t.out.indexOf(q.out, i + 1)) {
    const [from, to] = [t.at[i]!, t.at[i + q.out.length - 1]! + 1];
    if (wholeAt(text, from, to)) return [from, to];
  }
  return null;
}
const contains = (text: string, quote: string) => place(text, quote) !== null;

/** Which pieces of a page show the quote, and which part of each piece: from 0 to 1. */
export function quotePieces(pieces: string[], quote: string): { piece: number; from: number; to: number }[] {
  const texts = pieces.map(clean);
  const found = place(texts.join(" "), clean(quote));
  if (!found) return [];
  let start = 0;
  return texts.flatMap((text, piece) => {
    const [from, to] = [Math.max(found[0], start) - start, Math.min(found[1], start + text.length) - start];
    start += text.length + 1;
    return to > from ? [{ piece, from: from / text.length, to: to / text.length }] : [];
  });
}

/** Line breaks, extra spaces and the way numbers are written do not matter. Letters and values do. */
export function quoteInText(quote: string, text: string): boolean {
  const [q, t] = [clean(quote), clean(text).replace(/\s+/g, " ")];
  return contains(t, q.replace(/\s+/g, " ")) || contains(sameNumbers(t), sameNumbers(q.replace(/\s+/g, " ")));
}

/** Is this exact word or code a whole part of the quote? FL-2026-25 is not a part of FL-2026-257. */
export function valueInQuote(value: string, quote: string): boolean {
  const q = clean(quote).replace(/\s+/g, " ");
  const v = compact(clean(value)).out;
  const c = compact(q);
  if (!v) return false;
  for (let i = c.out.indexOf(v); i >= 0; i = c.out.indexOf(v, i + 1)) {
    const [from, to] = [c.at[i]!, c.at[i + v.length - 1]! + 1];
    const cutBefore = /^[\p{L}\d]/u.test(v) && /[\p{L}\d]$|[\p{L}\d][-/.]$/u.test(q.slice(0, from));
    const cutAfter = /[\p{L}\d]$/u.test(v) && /^[\p{L}\d]|^[-/.][\p{L}\d]/u.test(q.slice(to));
    if (!cutBefore && !cutAfter) return true;
  }
  return false;
}

export const hasTextLayer = (pages: string[] | null): pages is string[] =>
  pages !== null && pages.join("").replace(/\s/g, "").length >= 20;
