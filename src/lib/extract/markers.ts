/** Finds option labels such as "A)", "(b)", "C ", "1." or "(ख)" inside a line. */

export type StyleKind = "strong" | "bare" | "weak";

export interface Style {
  id: string;
  kind: StyleKind;
  re: RegExp; // sticky, group 1 is the label
  index: (label: string) => number;
}

const latin = (upper: boolean) => (l: string) => "abcdef".indexOf(upper ? l.toLowerCase() : l);
const ROMAN = ["i", "ii", "iii", "iv", "v", "vi"];
const roman = (l: string) => ROMAN.indexOf(l.toLowerCase());
const digit = (l: string) => Number(l) - 1;
const HI_KA = "कखगघङच";
const HI_A = "अबसदइफ";
const from = (set: string) => (l: string) => set.indexOf(l);

const wrap = (c: string) => new RegExp(`[(\\[{]\\s?(${c})\\s?[)\\]}]\\s*[.:\\-]?\\s*`, "y");
const close = (c: string) => new RegExp(`(${c})\\s?[)\\]]\\s*`, "y");
const dot = (c: string) => new RegExp(`(${c})\\s?[.:](?![A-Za-z]\\.)(?!\\.)\\s*`, "y");
const dash = (c: string) => new RegExp(`(${c})\\s?[-–—]\\s+`, "y");

const styles: Style[] = [];
for (const [name, set, idx] of [
  ["up", "[A-F]", latin(true)],
  ["lo", "[a-f]", latin(false)],
  ["ka", `[${HI_KA}]`, from(HI_KA)],
  ["hi", `[${HI_A}]`, from(HI_A)],
] as const) {
  styles.push(
    { id: `${name}-wrap`, kind: "strong", re: wrap(set), index: idx },
    { id: `${name}-close`, kind: "strong", re: close(set), index: idx },
    { id: `${name}-dot`, kind: "strong", re: dot(set), index: idx },
    { id: `${name}-dash`, kind: "strong", re: dash(set), index: idx },
  );
}
styles.push(
  { id: "circle-letter", kind: "strong", re: /([ⒶⒷⒸⒹⒺⒻ])\s*/y, index: from("ⒶⒷⒸⒹⒺⒻ") },
  { id: "circle-digit", kind: "strong", re: /([①②③④⑤⑥])\s*/y, index: from("①②③④⑤⑥") },
  { id: "up-bare", kind: "bare", re: /([A-F])(?:\s+|$)/y, index: latin(true) },
  { id: "lo-bare", kind: "bare", re: /([a-f])(?:\s+|$)/y, index: latin(false) },
);
for (const [name, set, idx] of [
  ["num", "[1-6]", digit],
  ["rom", "iii|ii|iv|vi|v|i|III|II|IV|VI|V|I", roman],
] as const) {
  styles.push(
    { id: `${name}-wrap`, kind: "weak", re: wrap(set), index: idx },
    { id: `${name}-close`, kind: "weak", re: close(set), index: idx },
    { id: `${name}-dot`, kind: "weak", re: new RegExp(`(${set})\\.(?!\\d)\\s*`, "y"), index: idx },
  );
}

export const STYLES = styles;
export const styleById = (id: string) => styles.find((s) => s.id === id)!;

export interface Marker {
  index: number;
  at: number; // where the label starts
  body: number; // where the option text starts
}

export function markerAt(text: string, style: Style, pos: number): Marker | null {
  style.re.lastIndex = pos;
  const m = style.re.exec(text);
  if (!m) return null;
  const index = style.index(m[1]);
  return index < 0 ? null : { index, at: pos, body: pos + m[0].length };
}

/**
 * Reads labels in order from left to right: A, then B, then C.
 * After a wide gap it may skip ahead, for options laid out in columns (A … C on one row).
 */
export function readSequence(text: string, style: Style, first: number, start: number, used: Set<number> = new Set()): Marker[] {
  const found: Marker[] = [];
  const seen = new Set(used);
  let want = first;
  for (let p = start; p < text.length; p++) {
    const prev = p === 0 ? "\t" : text[p - 1];
    const boundary = /\s/.test(prev) || (style.id.endsWith("-wrap") && !/[([{]/.test(prev)) || style.id.startsWith("circle");
    if (!boundary) continue;
    const m = markerAt(text, style, p);
    if (!m || seen.has(m.index)) continue;
    const inOrder = m.index === want;
    const columnJump = found.length > 0 && prev === "\t" && m.index > want && style.kind !== "weak";
    if (!inOrder && !columnJump) continue;
    // A lone letter at the far right is an answer, not an empty option.
    if (style.kind === "bare" && p > 0 && m.body >= text.length) continue;
    found.push(m);
    seen.add(m.index);
    want = m.index + 1;
    p = Math.max(p, m.body - 1);
  }
  if (style.kind !== "bare" || found.length === 0) return found;
  // "A 100 B 200 C 300": trust single-space bare letters only as a run of three or more.
  if (found.length >= 3) return found;
  return found.filter((m) => m.at === 0 || text[m.at - 1] === "\t");
}
