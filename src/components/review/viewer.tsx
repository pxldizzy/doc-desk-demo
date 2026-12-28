"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "unpdf/pdfjs";
import { Button } from "@/components/ui/button";
import { quotePieces } from "@/lib/invoice/quotes";

export type Focus = { page: number; quote: string; press: number };
type Box = { left: number; top: number; width: number; height: number };
type File = { kind: "pdf"; pdf: PDFDocumentProxy; pages: number } | { kind: "image"; url: string };
const ZOOMS = [1, 1.25, 1.5, 2, 3];

/** The file is downloaded once. The link to it lives for a minute, so each attempt asks for a new one. */
async function open(id: string, signal: AbortSignal): Promise<File> {
  let response: Response | null = null;
  for (let attempt = 0; attempt < 2 && !response?.ok; attempt++) {
    response = await fetch(`/api/documents/${id}/file`, { signal, cache: "no-store" }).catch((e) => { if (signal.aborted) throw e; return null; });
  }
  if (!response?.ok) throw new Error("no file");
  const blob = await response.blob();
  if (blob.type.startsWith("image/")) return { kind: "image", url: URL.createObjectURL(blob) };
  const { getDocument } = await import("unpdf/pdfjs");
  const pdf = await getDocument({ data: new Uint8Array(await blob.arrayBuffer()), verbosity: 0 }).promise;
  return { kind: "pdf", pdf, pages: pdf.numPages };
}
const close = (file: File) => (file.kind === "image" ? URL.revokeObjectURL(file.url) : void file.pdf.loadingTask.destroy());

export function Viewer({ id, fileName, focus, onSettled }: { id: string; fileName: string; focus: Focus | null; onSettled: () => void }) {
  const [file, setFile] = useState<File | "loading" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(0);
  const [marks, setMarks] = useState<{ page: number; boxes: Box[] }>({ page: 0, boxes: [] });
  const [drawn, setDrawn] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stop = new AbortController();
    let opened: File | null = null;
    open(id, stop.signal).then((f) => {
      if (stop.signal.aborted) return close(f);
      opened = f;
      setFile(f);
      if (f.kind === "image") onSettled();
    }).catch(() => { if (!stop.signal.aborted) { setFile("error"); onSettled(); } });
    return () => { stop.abort(); if (opened) close(opened); };
  }, [id, attempt, onSettled]);

  const pdf = typeof file === "object" && file.kind === "pdf" ? file : null;
  // A press on a quote turns to its page.
  const [seen, setSeen] = useState(focus);
  if (focus !== seen) {
    setSeen(focus);
    if (focus && pdf && focus.page >= 1 && focus.page <= pdf.pages) setPage(focus.page);
  }

  useEffect(() => {
    if (!pdf) return;
    let gone = false;
    const scale = ZOOMS[zoom]!;
    (async () => {
    const p = await pdf.pdf.getPage(page);
    const base = p.getViewport({ scale: 1 });
    const viewport = p.getViewport({ scale: Math.min((760 * scale * Math.min(window.devicePixelRatio || 1, 2)) / base.width, 3600 / Math.max(base.width, base.height)) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    canvas.className = "block h-auto w-full";
    await p.render({ canvas, viewport }).promise;
    if (gone) return;
    host.current?.replaceChildren(canvas);
    setDrawn(page);
    onSettled();
    })().catch(() => { if (!gone) { setFile("error"); onSettled(); } });
    return () => { gone = true; };
  }, [pdf, page, zoom, onSettled]);

  // Where the quote stands on the page.
  useEffect(() => {
    if (!pdf || !focus) return;
    let gone = false;
    (async () => {
      const p = await pdf.pdf.getPage(focus.page);
      const view = p.getViewport({ scale: 1 });
      const items = (await p.getTextContent()).items.flatMap((i) => ("str" in i && i.str ? [i] : []));
      const boxes = quotePieces(items.map((i) => i.str), focus.quote).filter(({ piece }) => items[piece]!.str.trim()).map(({ piece, from, to }) => {
        const i = items[piece]!;
        const [x, y] = [i.transform[4] as number, i.transform[5] as number];
        const [x1, y1] = view.convertToViewportPoint(x + i.width * from, y - i.height * 0.25) as [number, number];
        const [x2, y2] = view.convertToViewportPoint(x + i.width * to, y + i.height) as [number, number];
        return { left: Math.min(x1, x2) / view.width, top: Math.min(y1, y2) / view.height, width: Math.abs(x2 - x1) / view.width, height: Math.abs(y2 - y1) / view.height };
      });
      if (!gone) setMarks({ page: focus.page, boxes });
    })().catch(() => {});
    return () => { gone = true; };
  }, [pdf, focus]);

  const boxes = marks.page === page && drawn === page ? marks.boxes : [];
  useEffect(() => {
    const [box] = boxes;
    const el = frame.current;
    if (!box || !el || !host.current) return;
    el.scrollTo({ top: box.top * host.current.offsetHeight - el.clientHeight / 3, left: box.left * host.current.offsetWidth - 40 });
  }, [marks, drawn, zoom]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = typeof file === "object";
  const tool = "h-11 min-w-11 px-3 text-base lg:h-10 lg:min-w-10";
  return (
    <section aria-label="Original document" className="flex min-w-0 flex-col lg:h-full">
      <div className="flex min-h-12 flex-wrap items-center gap-2 pb-2">
        {pdf && <p className="mr-auto tabular-nums" aria-live="polite">Page {page} of {pdf.pages}</p>}
        {!pdf && <p className="mr-auto min-w-0 truncate">{fileName}</p>}
        {pdf && pdf.pages > 1 && <>
          <Button variant="outline" className={tool} disabled={page === 1} onClick={() => setPage(page - 1)}>Previous page</Button>
          <Button variant="outline" className={tool} disabled={page === pdf.pages} onClick={() => setPage(page + 1)}>Next page</Button>
        </>}
        {ready && <>
          <Button variant="outline" aria-label="Zoom out" className={tool} disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}>−</Button>
          <Button variant="outline" aria-label="Zoom in" className={tool} disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(zoom + 1)}>+</Button>
        </>}
      </div>
      <div ref={frame} tabIndex={0} role="group" aria-label="Document page, scrolls when enlarged"
        className="relative min-h-90 flex-1 overflow-auto rounded-xl border border-line bg-muted outline-none focus-visible:outline-2 focus-visible:outline-ring lg:min-h-0">
        {file === "loading" && <p role="status" aria-label="Loading the document" className="p-4 text-muted-foreground">Loading the document…</p>}
        {file === "error" && (
          <div role="alert" className="space-y-3 p-4">
            <p>The document could not be opened. The fields and the decision still work.</p>
            <Button variant="outline" className="h-11 bg-background px-4" onClick={() => { setFile("loading"); setAttempt(attempt + 1); }}>Load again</Button>
          </div>
        )}
        {ready && (
          <div data-testid="page" className="relative" style={{ width: `${ZOOMS[zoom]! * 100}%` }}>
            {file.kind === "image"
              // eslint-disable-next-line @next/next/no-img-element -- a private file that lives only in this tab
              ? <img src={file.url} alt={`Scan or photo: ${fileName}`} className="block h-auto w-full" />
              : <div ref={host} role="img" aria-label={`Page ${page} of ${fileName}`} />}
            {boxes.map((b, i) => (
              <span key={i} data-testid="mark" aria-hidden className="pointer-events-none absolute rounded-[3px] bg-[#ffd84d]/45 outline-1 outline-offset-1 outline-[#b27a00]"
                style={{ left: `${b.left * 100}%`, top: `${b.top * 100}%`, width: `${b.width * 100}%`, height: `${b.height * 100}%` }} />
            ))}
          </div>
        )}
      </div>
      <a href={`/api/documents/${id}/file`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center self-start text-primary underline underline-offset-2">Open the original file<span className="sr-only"> in a new tab</span></a>
    </section>
  );
}
