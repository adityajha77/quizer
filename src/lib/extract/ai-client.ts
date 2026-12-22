import type { Flag, ParsedQuestion } from "../types";
import { AiResult, MAX_IMAGES, MAX_TEXT } from "./ai-schema";
import { labelIndex, same } from "./answers";

/** Splits long text where a question ends, so no question is cut in half. */
export function chunkText(text: string, max = MAX_TEXT): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const part = rest.slice(0, max);
    const from = Math.floor(max * 0.6);
    const tail = part.slice(from);
    const cuts = [...tail.matchAll(/\n(?=\s*(?:\*\*)?(?:Q\w*\.?\s*)?\d{1,4}\s*[.)]\s)/gi)];
    const blank = tail.lastIndexOf("\n\n");
    const line = tail.lastIndexOf("\n");
    const at = cuts.length ? from + cuts.at(-1)!.index : blank >= 0 ? from + blank : line >= 0 ? from + line : max;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
}

const squash = (s: string) => same(s).replace(/[\s*]+/g, "");

/** Joins the parts, applies answer keys, and checks the wording against the document. */
export function mergeAi(parts: AiResult[], source: string | null): ParsedQuestion[] {
  const key = new Map<number, string>();
  for (const p of parts) for (const k of p.answerKey) if (!key.has(k.number)) key.set(k.number, k.answer);
  const count = new Map<number, number>();
  for (const p of parts) for (const q of p.questions) if (q.number !== null) count.set(q.number, (count.get(q.number) ?? 0) + 1);
  const text = source ? squash(source) : null;
  const seen = new Set<string>();
  const out: ParsedQuestion[] = [];
  for (const p of parts)
    for (const q of p.questions) {
      const options = q.options.map((o) => o.trim()).filter(Boolean);
      const id = `${same(q.question)}|${options.map(same).join("|")}`;
      if (!q.question.trim() || seen.has(id)) continue;
      seen.add(id);
      const index = (list: string[]) => [...new Set(list.map((a) => (labelIndex(a) >= 0 ? labelIndex(a) : options.findIndex((o) => same(o) === same(a)))))].filter((i) => i >= 0 && i < options.length).sort();
      let answer = index(q.answers);
      // Only trust the key when this number appears once in the document.
      if (!answer.length && q.number !== null && count.get(q.number) === 1 && key.has(q.number)) answer = index(key.get(q.number)!.split(/\s*[,&/]\s*/));
      const flags: Flag[] = [];
      if (!answer.length) flags.push("no-answer");
      if (options.length < 2) flags.push("few-options");
      if (text && ![q.question, ...options].every((s) => text.includes(squash(s)))) flags.push("reworded");
      out.push({ ...(q.number !== null ? { num: q.number } : {}), text: q.question.trim(), options, answer, ...(q.explanation ? { explanation: q.explanation } : {}), flags });
    }
  return out;
}

async function toBase64(blob: Blob): Promise<string> {
  const { imageToJpeg } = await import("./readers/ocr");
  const small = await imageToJpeg(blob, 1700, 0.75);
  return new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1]);
    r.onerror = () => no(r.error);
    r.readAsDataURL(small);
  });
}

export class AiError extends Error {
  constructor(
    message: string,
    public fix: string,
  ) {
    super(message);
  }
}

export const aiEnabled = async () => {
  try {
    return !!(await (await fetch("/api/extract")).json()).enabled;
  } catch {
    return false;
  }
};

export async function readWithAi(source: { text: string; images: Blob[] }, onProgress: (done: number, of: number) => void, signal: AbortSignal): Promise<ParsedQuestion[]> {
  const jobs: (() => Promise<object>)[] = [];
  if (source.images.length)
    for (let i = 0; i < source.images.length; i += MAX_IMAGES) jobs.push(async () => ({ images: await Promise.all(source.images.slice(i, i + MAX_IMAGES).map(toBase64)) }));
  else for (const text of chunkText(source.text)) jobs.push(async () => ({ text }));
  if (!jobs.length) throw new AiError("There is no text to read in this file.", "Upload a clearer file.");

  const parts: AiResult[] = new Array(jobs.length);
  let next = 0;
  let done = 0;
  onProgress(0, jobs.length);
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++;
      const res = await fetch("/api/extract", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(await jobs[i]()), signal });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new AiError(data?.error?.message ?? "The AI reader could not be reached.", data?.error?.fix ?? "Check your connection and try again.");
      parts[i] = AiResult.parse(data);
      onProgress(++done, jobs.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return mergeAi(parts, source.images.length ? null : source.text);
}
