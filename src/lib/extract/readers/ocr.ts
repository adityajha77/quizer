import type { PDFPageProxy } from "pdfjs-dist";
import type { Bbox, Page, PSM, Worker } from "tesseract.js";
import { ExtractError } from "../errors";

const MAX_SIDE = 2200;

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("canvas"))), "image/jpeg", quality));
}

export async function imageToJpeg(file: Blob, maxSide = MAX_SIDE, quality = 0.85): Promise<Blob> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new ExtractError("unsupported", "This browser cannot open that photo format.", "Take a screenshot of the photo, or save it as JPG, then upload that.");
  }
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return toBlob(canvas, quality);
}

export async function renderPage(page: PDFPageProxy): Promise<Blob> {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(3, MAX_SIDE / Math.max(base.width, base.height)) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, viewport }).promise;
  page.cleanup();
  return toBlob(canvas, 0.85);
}

const WANT = { text: true, blocks: true };

/**
 * Rebuilds each line with a tab where there is a wide gap. A letter standing alone at the
 * right side is the answer in many papers, and OCR often misreads it ("C" as "[03"), so
 * those are read again up close with only A to F allowed.
 */
async function pageText(worker: Worker, img: Blob, data: Page): Promise<string> {
  const lines = (data.blocks ?? []).flatMap((b) => [...b.paragraphs.flatMap((p) => p.lines)]);
  if (!lines.length) return data.text;
  const out: string[] = [];
  let checking = false;
  let prev: Bbox | null = null;
  for (const line of lines) {
    const words = line.words.filter((w) => w.text.trim());
    if (!words.length) continue;
    // Word boxes give a steadier size than the line box, which grows with any speck of dirt.
    const height = words.map((w) => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b)[Math.floor(words.length / 2)];
    if (prev && line.bbox.y0 - prev.y1 > height * 1.6) out.push("");
    prev = line.bbox;
    let text = "";
    for (const [i, w] of words.entries()) {
      const gap = i ? w.bbox.x0 - words[i - 1].bbox.x1 : 0;
      const wide = gap > height * 2;
      let t = w.text;
      if (wide && i === words.length - 1 && i > 0 && t.length <= 4 && !/^[A-F]$/.test(t)) {
        if (!checking) await worker.setParameters({ tessedit_char_whitelist: "ABCDEF", tessedit_pageseg_mode: "10" as PSM });
        checking = true;
        const pad = Math.round(height * 0.5);
        const box = { left: Math.max(0, w.bbox.x0 - pad), top: Math.max(0, w.bbox.y0 - pad), width: w.bbox.x1 - w.bbox.x0 + pad * 2, height: w.bbox.y1 - w.bbox.y0 + pad * 2 };
        const again = (await worker.recognize(img, { rectangle: box })).data.text.trim();
        if (/^[A-F]$/.test(again)) t = again;
      }
      text += (i ? (wide ? "\t" : " ") : "") + t;
    }
    out.push(text);
  }
  if (checking) await worker.setParameters({ tessedit_char_whitelist: "", tessedit_pageseg_mode: "3" as PSM });
  return out.join("\n");
}

/** Reads English first. If the result looks poor, tries Hindi and English together. */
export async function readImages(images: Iterable<Blob> | AsyncIterable<Blob>, onDone: (n: number) => void): Promise<string[]> {
  const { createWorker } = await import("tesseract.js");
  const start = async (langs: string) => {
    const w = await createWorker(langs);
    await w.setParameters({ preserve_interword_spaces: "1" });
    return w;
  };
  let worker: Awaited<ReturnType<typeof start>> | undefined;
  try {
    worker = await start("eng");
    let hindi = false;
    const out: string[] = [];
    for await (const img of images) {
      let { data } = await worker.recognize(img, {}, WANT);
      if (!hindi && data.confidence < 65) {
        const both = await start("hin+eng");
        const second = (await both.recognize(img, {}, WANT)).data;
        if (second.confidence > data.confidence + 5) {
          await worker.terminate();
          worker = both;
          hindi = true;
          data = second;
        } else await both.terminate();
      }
      out.push(await pageText(worker, img, data));
      onDone(out.length);
    }
    return out;
  } catch (e) {
    if (e instanceof ExtractError) throw e;
    throw new ExtractError("ocr_failed", "The text in this picture could not be read.", "Check your internet connection and try again, or upload a sharper photo.");
  } finally {
    await worker?.terminate();
  }
}
