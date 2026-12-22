import type { Extraction } from "../types";
import { ExtractError } from "./errors";
import { linesFromText } from "./lines";
import { blocksToText, extractFromBlocks, type Block } from "./pipeline";
import { readFileBytes, readPlain, sniff } from "./readers/files";

export { ExtractError };

export interface Progress {
  step: "open" | "read" | "ocr" | "sort";
  done?: number;
  of?: number;
}

export interface FileResult extends Extraction {
  /** The raw text, kept so the optional AI reader can try again. */
  text: string;
  /** Page pictures, only for scans and photos. */
  images: Blob[];
  usedOcr: boolean;
}

const MAX_BYTES = 60 * 1024 * 1024;
const MAX_AI_IMAGES = 20;

export async function extractPasted(text: string): Promise<FileResult> {
  return finish(await readPlain(text), [], false);
}

interface Raw {
  blocks: Block[];
  images: Blob[];
  usedOcr: boolean;
}

/** Several files are read as one document, so photos of page 1, 2 and 3 stay together. */
export async function extractFiles(files: File[], onProgress: (p: Progress, file: number) => void): Promise<FileResult> {
  const all: Raw = { blocks: [], images: [], usedOcr: false };
  for (const [i, f] of files.entries()) {
    const r = await readOne(f, (p) => onProgress(p, i));
    all.blocks.push(...r.blocks);
    all.images.push(...r.images);
    all.usedOcr ||= r.usedOcr;
  }
  onProgress({ step: "sort" }, files.length - 1);
  return finish(all.blocks, all.images.slice(0, MAX_AI_IMAGES), all.usedOcr);
}

const PDF_WORKER = "/vendor/pdf.worker.min.mjs";
let workerAsked = false;

/** The PDF reader is large, so its parts download side by side instead of one after another. */
function loadPdf() {
  if (!workerAsked) {
    workerAsked = true;
    // Puts the worker in the browser cache. pdf.js asks for it again itself, so a failure here is harmless.
    fetch(PDF_WORKER).catch(() => {});
  }
  return Promise.all([import("pdfjs-dist"), import("./readers/pdf")]);
}

/** Call when someone starts choosing a file, so the reader is ready by the time they pick one. */
export function warmUp() {
  loadPdf().catch(() => {}); // A real upload tries again and reports the problem.
}

async function readOne(file: File, onProgress: (p: Progress) => void): Promise<Raw> {
  if (file.size > MAX_BYTES) throw new ExtractError("too_large", "This file is over 60 MB.", "Split it into smaller files and upload them one at a time.");
  if (file.size === 0) throw new ExtractError("empty", "This file is empty.", "Check the file and upload it again.");
  onProgress({ step: "open" });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniff(bytes, file.name);

  if (kind === "image") {
    const { imageToJpeg, readImages } = await import("./readers/ocr");
    const jpeg = await imageToJpeg(file);
    const [text] = await readImages([jpeg], (done) => onProgress({ step: "ocr", done, of: 1 }));
    return { blocks: [{ type: "lines", lines: linesFromText(text) }], images: [jpeg], usedOcr: true };
  }

  if (kind === "pdf") {
    const [pdfjs, { readPdfDocument }] = await loadPdf();
    pdfjs.GlobalWorkerOptions.workerSrc = PDF_WORKER;
    let doc;
    try {
      doc = await pdfjs.getDocument({ data: bytes, fontExtraProperties: true, cMapUrl: "/vendor/cmaps/", cMapPacked: true, standardFontDataUrl: "/vendor/standard_fonts/", wasmUrl: "/vendor/wasm/" }).promise;
    } catch (e) {
      if ((e as Error)?.name === "PasswordException") throw new ExtractError("password", "This PDF is locked with a password.", "Open it, print it to a new PDF without the password, then upload that copy.");
      throw new ExtractError("damaged", "This PDF is damaged and could not be opened.", "Download or export it again, then upload the new copy.");
    }
    try {
      const { blocks, scannedPages } = await readPdfDocument(doc, pdfjs.OPS as unknown as Record<string, number>, (done, of) => onProgress({ step: "read", done, of }));
      // A mostly digital PDF with a blank page or a cover picture does not need OCR.
      if (scannedPages.length < doc.numPages * 0.5) return { blocks, images: [], usedOcr: false };
      const { readImages, renderPage } = await import("./readers/ocr");
      const images: Blob[] = [];
      const lines: Block[] = [...blocks];
      onProgress({ step: "ocr", done: 0, of: scannedPages.length });
      const pages = (async function* () {
        for (const n of scannedPages) {
          const img = await renderPage(await doc.getPage(n));
          if (images.length < MAX_AI_IMAGES) images.push(img);
          yield img;
        }
      })();
      const texts = await readImages(pages, (done) => onProgress({ step: "ocr", done, of: scannedPages.length }));
      for (const t of texts) lines.push({ type: "lines", lines: linesFromText(t) });
      return { blocks: lines, images, usedOcr: true };
    } finally {
      void doc.loadingTask.destroy();
    }
  }

  onProgress({ step: "read" });
  const { blocks } = await readFileBytes(bytes, file.name, kind);
  return { blocks, images: [], usedOcr: false };
}

function finish(blocks: Block[], images: Blob[], usedOcr: boolean): FileResult {
  return { ...extractFromBlocks(blocks), text: blocksToText(blocks), images, usedOcr };
}
