/**
 * A line of text ready for the parser. Wide gaps become a tab, because a wide gap
 * often means something (an answer on the right side, or options in two columns).
 */
export interface Line {
  text: string;
  /** For each character of text: was it bold, highlighted or coloured? */
  em: boolean[];
}

export interface Segment {
  text: string;
  em?: boolean;
}

const INVISIBLE = /[\u200B-\u200F\u2060\uFEFF\u00AD\u202A-\u202E]/;

export function toLine(input: string | Segment[]): Line {
  const segments = typeof input === "string" ? splitMarkdownBold(input) : input;
  const chars: string[] = [];
  const em: boolean[] = [];
  for (const s of segments)
    for (const ch of s.text.replace(/[\uFB00-\uFB06]/g, (c) => c.normalize("NFKC"))) {
      if (INVISIBLE.test(ch)) continue;
      // Keep one array slot per UTF-16 unit so indexes match string indexes.
      for (let u = 0; u < ch.length; u++) {
        chars.push(ch[u]);
        em.push(!!s.em);
      }
    }

  const outText: string[] = [];
  const outEm: boolean[] = [];
  for (let i = 0; i < chars.length; ) {
    if (!/\s/.test(chars[i])) {
      outText.push(chars[i]);
      outEm.push(em[i]);
      i++;
      continue;
    }
    let j = i;
    let tab = false;
    while (j < chars.length && /\s/.test(chars[j])) {
      if (chars[j] === "\t") tab = true;
      j++;
    }
    const inside = outText.length > 0 && j < chars.length;
    if (inside) {
      outText.push(tab || j - i >= 3 ? "\t" : " ");
      outEm.push(em[i]);
    }
    i = j;
  }
  const line = { text: outText.join(""), em: outEm };
  return typeof input === "string" ? line : literalBold(line);
}

/** Word files sometimes hold copied Markdown, with the ** marks left in as plain text. */
function literalBold(line: Line): Line {
  if (!line.text.includes("**")) return line;
  const em = [...line.em];
  const cuts: [number, number][] = [];
  for (const m of line.text.matchAll(/\*\*(?=[^\s*])([^*]+)\*\*/g)) {
    em.fill(true, m.index, m.index + m[0].length);
    cuts.push([m.index, m.index + 2], [m.index + m[0].length - 2, m.index + m[0].length]);
  }
  return cut({ text: line.text, em }, cuts);
}

/** Removes pieces of a line and keeps the marks of the rest in step. */
export function cut(line: Line, cuts: [number, number][]): Line {
  if (!cuts.length) return line;
  const keep = (_: unknown, i: number) => !cuts.some(([a, b]) => i >= a && i < b);
  return { text: line.text.split("").filter(keep).join(""), em: line.em.filter(keep) };
}

function splitMarkdownBold(text: string): Segment[] {
  if (!text.includes("**") && !text.includes("__")) return [{ text }];
  const out: Segment[] = [];
  const re = /(\*\*|__)(?=[^\s_*])(.+?)\1/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[1] === "__" && !/\p{L}/u.test(m[2])) continue; // "____" is a blank to fill, not bold
    out.push({ text: text.slice(last, m.index) }, { text: m[2], em: true });
    last = m.index + m[0].length;
  }
  out.push({ text: text.slice(last) });
  return out;
}

/** True when most letters between two positions are emphasised. */
export function isEmphasised(line: Line, from: number, to: number): boolean {
  let all = 0;
  let on = 0;
  for (let i = from; i < to; i++) {
    if (/\s/.test(line.text[i] ?? " ")) continue;
    all++;
    if (line.em[i]) on++;
  }
  return all > 0 && on / all > 0.7;
}

export function linesFromText(text: string): Line[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => toLine(l));
}

export const clean = (s: string) => s.replace(/\s+/g, " ").trim();
