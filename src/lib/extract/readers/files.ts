import { ExtractError } from "../errors";
import { linesFromText, toLine, type Line, type Segment } from "../lines";
import type { Block } from "../pipeline";
import { readHtml } from "./html";

export type Kind = "pdf" | "docx" | "pptx" | "odt" | "sheet" | "csv" | "rtf" | "html" | "json" | "text" | "image";

/** Trusts what is inside the file over its name, because names are often wrong. */
export function sniff(bytes: Uint8Array, name: string): Kind | "zip" {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  // Not TextDecoder: browsers treat "latin1" as windows-1252, which changes bytes such as 0x89.
  const head = String.fromCharCode(...bytes.slice(0, 1024));
  if (head.slice(0, 1024).includes("%PDF-")) return "pdf";
  if (head.startsWith("PK\x03\x04")) return "zip";
  if (head.startsWith("\xD0\xCF\x11\xE0")) {
    if (/^(?:xls|xlt|et)$/.test(ext)) return "sheet";
    if (/^(?:doc|dot|ppt|pps)$/.test(ext)) {
      const to = ext.startsWith("d") ? ".docx" : ".pptx";
      throw new ExtractError("old_office", `This is an old .${ext} file, which browsers cannot read.`, `Open it, choose Save as, pick ${to} or PDF, then upload that copy.`);
    }
    throw new ExtractError("password", "This file is locked with a password.", "Open it, remove the password, save it, then upload it again.");
  }
  if (head.startsWith("{\\rtf")) return "rtf";
  if (/^(?:\x89PNG|\xFF\xD8\xFF|GIF8|BM|RIFF....WEBP)/.test(head) || /ftyp(?:heic|heix|mif1|avif)/.test(head.slice(0, 32))) return "image";
  if (/^\s*(?:<!doctype html|<html|<table|<head|<body)/i.test(head)) return "html";
  if (/^(?:csv|tsv)$/.test(ext)) return "csv";
  if (ext === "json") return "json";
  if (/^(?:html?|xhtml)$/.test(ext)) return "html";
  const odd = [...bytes.slice(0, 1024)].filter((b) => b < 9).length;
  if (odd > 20 && !hasBom16(bytes)) throw new ExtractError("unsupported", `The app cannot read .${ext} files.`, "Save it as PDF, Word, Excel or plain text, or copy the questions and paste them.");
  return "text";
}

const hasBom16 = (b: Uint8Array) => (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff);

export function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Every format except PDF and images. */
export async function readFileBytes(bytes: Uint8Array, name: string, kind: Kind | "zip"): Promise<{ blocks: Block[]; images: number }> {
  if (kind === "zip") return readZip(bytes);
  if (kind === "sheet") return { blocks: await readSheet(bytes), images: 0 };
  const text = decode(bytes);
  if (kind === "csv") return { blocks: await readCsv(text), images: 0 };
  if (kind === "rtf") return { blocks: [{ type: "lines", lines: readRtf(text) }], images: 0 };
  if (kind === "html") return { blocks: readHtml(new DOMParser().parseFromString(text, "text/html").body), images: 0 };
  if (kind === "json") return { blocks: readJson(text), images: 0 };
  return { blocks: await readPlain(text), images: 0 };
}

async function readZip(bytes: Uint8Array): Promise<{ blocks: Block[]; images: number }> {
  const { default: JSZip } = await import("jszip");
  let zip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new ExtractError("damaged", "This file is damaged and could not be opened.", "Download or export it again, then upload the new copy.");
  }
  const names = Object.keys(zip.files);
  if (names.some((n) => n.startsWith("xl/")) || (zip.files["content.xml"] && /spreadsheet/.test((await zip.file("mimetype")?.async("string")) ?? ""))) return { blocks: await readSheet(bytes), images: 0 };
  if (names.includes("word/document.xml")) return { blocks: await readDocx(await showColours(zip, bytes)), images: names.filter((n) => n.startsWith("word/media/")).length };
  if (names.some((n) => n.startsWith("ppt/slides/"))) {
    const slides = names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
    const lines: Line[] = [];
    for (const s of slides) lines.push(...paragraphs(await zip.file(s)!.async("string"), "a:p", "a:r", "a:t"), toLine(""));
    return { blocks: [{ type: "lines", lines }], images: names.filter((n) => n.startsWith("ppt/media/")).length };
  }
  if (zip.files["content.xml"]) {
    const doc = new DOMParser().parseFromString(await zip.file("content.xml")!.async("string"), "text/xml");
    const lines = [...doc.getElementsByTagName("text:p")].map((p) => toLine(p.textContent ?? ""));
    return { blocks: [{ type: "lines", lines }], images: 0 };
  }
  throw new ExtractError("unsupported", "This is a zip archive, not a question file.", "Unzip it first, then upload the document inside.");
}

function paragraphs(xml: string, p: string, r: string, t: string): Line[] {
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  return [...doc.getElementsByTagName(p)].map((para) => {
    const segs: Segment[] = [...para.getElementsByTagName(r)].map((run) => ({
      text: [...run.getElementsByTagName(t)].map((x) => x.textContent ?? "").join(""),
      em: run.getElementsByTagName("a:rPr")[0]?.getAttribute("b") === "1",
    }));
    return toLine(segs);
  });
}

/** Word can colour or shade text without its highlighter. mammoth only passes on highlights, so turn those into one. */
async function showColours(zip: import("jszip"), bytes: Uint8Array): Promise<Uint8Array> {
  const path = "word/document.xml";
  const xml = await zip.file(path)!.async("string");
  const vivid = (hex: string | undefined) => {
    if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return false;
    const c = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return Math.max(...c) - Math.min(...c) > 60; // not black, grey or white
  };
  const next = xml.replace(/<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*<\/w:rPr>/g, (pr) => {
    if (pr.includes("<w:highlight")) return pr;
    const colour = /<w:color [^>]*?w:val="([^"]*)"/.exec(pr)?.[1];
    const shade = /<w:shd [^>]*?w:fill="([^"]*)"/.exec(pr)?.[1];
    return vivid(colour) || vivid(shade) ? pr.replace("</w:rPr>", '<w:highlight w:val="yellow"/></w:rPr>') : pr;
  });
  if (next === xml) return bytes;
  zip.file(path, next);
  return zip.generateAsync({ type: "uint8array" });
}

async function readDocx(bytes: Uint8Array): Promise<Block[]> {
  const mod = await import("mammoth");
  const mammoth = (mod as unknown as { default?: typeof mod }).default ?? mod;
  const arrayBuffer = bytes.slice().buffer as ArrayBuffer;
  // Browsers take arrayBuffer, Node takes buffer (tests).
  const input = { arrayBuffer, ...(typeof process !== "undefined" && process.versions?.node ? { buffer: Buffer.from(bytes) } : {}) };
  const { value } = await mammoth.convertToHtml(input as { arrayBuffer: ArrayBuffer }, {
    styleMap: ["highlight => mark", "u => u", "br[type='page'] => br"],
    convertImage: mammoth.images.imgElement(async () => ({ src: "" })),
  });
  return readHtml(new DOMParser().parseFromString(`<!doctype html><html><body>${value}</body></html>`, "text/html").body);
}

async function readSheet(bytes: Uint8Array): Promise<Block[]> {
  const XLSX = await import("xlsx");
  let book;
  try {
    book = XLSX.read(bytes, { type: "array", cellStyles: true });
  } catch (e) {
    if (/password|encrypt/i.test(String(e))) throw new ExtractError("password", "This Excel file is locked with a password.", "Open it, remove the password, save it, then upload it again.");
    throw new ExtractError("damaged", "This Excel file could not be opened.", "Save it again as .xlsx or .csv, then upload the new copy.");
  }
  return book.SheetNames.map((n) => {
    const sheet = book.Sheets[n];
    const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, defval: "", blankrows: true }).map((r) => r.map(String));
    const start = sheet["!ref"] ? XLSX.utils.decode_range(sheet["!ref"]).s : { r: 0, c: 0 };
    // A cell filled with a colour counts as marked, like highlighted text in Word.
    const filled = (r: number, c: number) => {
      const s = sheet[XLSX.utils.encode_cell({ r: start.r + r, c: start.c + c })]?.s as { patternType?: string; fgColor?: { rgb?: string } } | undefined;
      return s?.patternType === "solid" && !/^(?:FF)?FFFFFF$/i.test(s.fgColor?.rgb ?? "");
    };
    const styled = rows.map((row, r) => row.map((cell, c) => cell.split(/\r?\n/).map((text) => toLine([{ text, em: filled(r, c) }]))));
    return { type: "table" as const, rows, styled };
  }).filter((b) => b.rows.length);
}

async function readCsv(text: string): Promise<Block[]> {
  const XLSX = await import("xlsx");
  const book = XLSX.read(text, { type: "string", raw: true });
  return [{ type: "table", rows: XLSX.utils.sheet_to_json<string[]>(book.Sheets[book.SheetNames[0]], { header: 1, raw: false, defval: "" }).map((r) => r.map(String)) }];
}

/** Pasted text may come straight from a spreadsheet, with tabs between cells. */
export async function readPlain(text: string): Promise<Block[]> {
  const t = text.trim();
  if (/^[[{]/.test(t)) {
    try {
      JSON.parse(t);
      return readJson(t);
    } catch {}
  }
  const rows = text.split(/\r?\n/).filter((l) => l.trim());
  if (rows.length > 1 && rows.filter((r) => r.split("\t").length >= 4).length > rows.length * 0.6) return [{ type: "table", rows: rows.map((r) => r.split("\t")) }];
  return [{ type: "lines", lines: linesFromText(text) }];
}

type Json = unknown;
export function readJson(text: string): Block[] {
  let data: Json;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ExtractError("damaged", "This JSON file has a syntax error.", "Check it in a JSON validator, or paste the questions as plain text.");
  }
  const lists: Record<string, Json>[][] = [];
  const visit = (v: Json) => {
    if (Array.isArray(v)) {
      const objects = v.filter((x): x is Record<string, Json> => !!x && typeof x === "object" && !Array.isArray(x));
      if (objects.length && objects.some((o) => Object.keys(o).some((k) => /question|prompt|^q$|text/i.test(k)))) lists.push(objects);
      else v.forEach(visit);
    } else if (v && typeof v === "object") Object.values(v).forEach(visit);
  };
  visit(data);
  const str = (v: Json): string => (v && typeof v === "object" ? String((v as Record<string, Json>).text ?? (v as Record<string, Json>).option ?? (v as Record<string, Json>).value ?? "") : v === null || v === undefined ? "" : String(v));
  return lists.map((list) => {
    const rows = list.map((o) => {
      const key = (re: RegExp) => Object.keys(o).find((k) => re.test(k));
      const q = key(/^(?:question|q|prompt|question_?text|text|title)$/i) ?? key(/question/i);
      const optKey = key(/^(?:options|choices|answers|alternatives|incorrect_answers)$/i);
      let opts: string[] = [];
      let correct = "";
      const source = optKey ? o[optKey] : undefined;
      if (Array.isArray(source)) {
        opts = source.map(str);
        const flagged = source.flatMap((x, i) => (x && typeof x === "object" && Object.entries(x).some(([k, v]) => /correct|right/i.test(k) && v === true) ? [i] : []));
        if (flagged.length) correct = flagged.map((i) => "ABCDEF"[i]).join(", ");
      } else if (source && typeof source === "object") opts = Object.values(source).map(str);
      else opts = Object.keys(o).filter((k) => /^(?:option|opt|choice)?[\s_-]*[a-f1-6]$/i.test(k)).sort().map((k) => str(o[k]));
      const a = key(/^(?:correct|answer|ans|right|solution)/i);
      if (!correct && a) {
        const v = o[a];
        const zeroBased = /index|idx/i.test(a) || (typeof v === "number" && list.some((x) => x[a] === 0));
        const one = (x: Json) => (typeof x === "number" && zeroBased && !opts.includes(String(x)) ? "ABCDEF"[x] : str(x));
        correct = Array.isArray(v) ? v.map(one).join(", ") : one(v);
      }
      if (optKey && /incorrect/i.test(optKey) && correct) opts = [...opts, correct];
      return [q ? str(o[q]) : "", ...Array.from({ length: 6 }, (_, i) => opts[i] ?? ""), correct, str(o[key(/explanation|reason|rationale/i) ?? ""])];
    });
    return { type: "table" as const, rows: [["Question", "A", "B", "C", "D", "E", "F", "Answer", "Explanation"], ...rows] };
  });
}

/** Enough RTF for question papers: text, line breaks, tabs, bold and Unicode. */
export function readRtf(rtf: string): Line[] {
  const lines: Line[] = [];
  let segs: Segment[] = [];
  let bold = false;
  let skip = 0;
  let depth = 0;
  const stack: boolean[] = [];
  const push = (t: string) => {
    if (!skip) segs.push({ text: t, em: bold });
  };
  const re = /\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|([^\\{}\r\n]+)/gi;
  let eat = 0;
  for (let m = re.exec(rtf); m; m = re.exec(rtf)) {
    const [, word, num, hex, sym, brace, text] = m;
    if (brace === "{") {
      depth++;
      stack.push(bold);
    } else if (brace === "}") {
      if (skip === depth) skip = 0;
      depth--;
      bold = stack.pop() ?? false;
    } else if (word) {
      if (/^(?:fonttbl|colortbl|stylesheet|info|pict|header|footer|generator|listtable|listoverridetable|themedata|xmlnstbl)$/.test(word)) skip ||= depth;
      else if (word === "par" || word === "line" || word === "row") {
        if (!skip) lines.push(toLine(segs));
        segs = [];
      } else if (word === "tab" || word === "cell") push("\t");
      else if (word === "b") bold = num !== "0";
      else if (word === "u" && num) {
        push(String.fromCharCode((Number(num) + 65536) % 65536));
        eat = 1;
      }
    } else if (hex) {
      if (eat) eat--;
      else push(new TextDecoder("windows-1252").decode(new Uint8Array([parseInt(hex, 16)])));
    } else if (sym) {
      if (sym === "*") skip ||= depth;
      else if (sym === "~") push(" ");
      else if (/[\\{}]/.test(sym)) push(sym);
    } else if (text) {
      push(eat ? text.slice(1) : text);
      eat = 0;
    }
  }
  lines.push(toLine(segs));
  return lines;
}
