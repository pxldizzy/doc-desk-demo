import { extractText, getDocumentProxy } from "unpdf";

export const MAX_BYTES = 10 * 1024 * 1024;
export const MAX_PAGES = 20;
export const TYPES = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" } as const;
export type FileType = keyof typeof TYPES;

/** Looks at the first bytes: the name and the type sent by a browser prove nothing. */
export function realType(bytes: Uint8Array): FileType | null {
  const starts = (...b: number[]) => b.every((v, i) => bytes[i] === v);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  return null;
}

/** Text of every page. Throws when the PDF is broken or locked with a password. */
export async function pdfPages(bytes: Uint8Array): Promise<string[]> {
  // The reader takes over the memory it is given, so it gets a copy.
  const pdf = await getDocumentProxy(bytes.slice(), { verbosity: 0 });
  try {
    if (pdf.numPages > MAX_PAGES) throw new TooManyPages(pdf.numPages);
    return (await extractText(pdf)).text;
  } finally {
    await pdf.loadingTask.destroy();
  }
}
export class TooManyPages extends Error {
  readonly pages: number;
  constructor(pages: number) { super("Too many pages"); this.pages = pages; }
}
