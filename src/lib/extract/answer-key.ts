import { clean, type Line } from "./lines";

export interface KeyEntry {
  num: number;
  raw: string;
  explanation?: string;
}
export interface KeyBlock {
  from: number; // first line of the block
  to: number; // line after the block
  entries: KeyEntry[];
}

const HEADING = /^[\s\-–=*#:]*(?:(?:section|part|set)\s*[-–]?\s*\w{1,3}\s*[-–:]?\s*)?(?:(?:the\s+)?(?:correct\s+)?answers?\s*(?:keys?|sheet|list|s)?|key|ans(?:wer)?\s*keys?|solutions?|answers?\s*(?:and|&|with)\s*(?:explanations?|solutions?)|उत्तर\s*(?:माला|कुंजी|सूची)?|उत्तरमाला|उत्तरकुंजी)[\s\-–=*#:.]*$/i;
const L = "[A-Fa-fकखगघअबसद]";
const SEP = "\\s*[.)\\-–—:=>\\]]*\\s*";
const PAIR = new RegExp(`[(\\[]?(\\d{1,4})${SEP}[(\\[]?(${L}(?:\\s*[,&/]\\s*${L}(?![\\p{L}\\d]))*)[)\\]]?(?![\\p{L}\\p{M}])[.,;|]*\\s*`, "uy");
const PAIR_NUM = /[([]?(\d{1,4})\s*[.)\-–—:=>\]]+\s*[([]?([1-6])[)\]]?(?!\d)[.,;|]*\s*/y;

/** Reads a whole line as "1-B 2-C 3-A". Returns null if anything else is on the line. */
export function readPairs(text: string, allowDigits: boolean): KeyEntry[] | null {
  for (const re of allowDigits ? [PAIR, PAIR_NUM] : [PAIR]) {
    const out: KeyEntry[] = [];
    let p = 0;
    while (p < text.length) {
      re.lastIndex = p;
      const m = re.exec(text);
      if (!m) break;
      out.push({ num: Number(m[1]), raw: m[2] });
      p = re.lastIndex;
    }
    if (p >= text.length && out.length) return out;
  }
  return null;
}

const numbersRow = (t: string) => {
  const parts = t.replace(/^(?:q(?:uestions?)?\.?\s*(?:no\.?)?|प्रश्न)\s*[:.\-]?\s*/i, "").split(/[\s|,]+/).filter(Boolean);
  return parts.length >= 3 && parts.every((x) => /^\d{1,4}[.)]?$/.test(x)) ? parts.map((x) => parseInt(x)) : null;
};
const lettersRow = (t: string) => {
  const parts = t.replace(/^(?:ans(?:wers?)?|key|उत्तर)\.?\s*[:.\-]?\s*/i, "").split(/[\s|,]+/).filter(Boolean);
  return parts.length >= 3 && parts.every((x) => /^[([]?[A-Fa-f1-6][)\]]?$/.test(x)) ? parts.map((x) => x.replace(/[()[\]]/g, "")) : null;
};

/**
 * Finds answer keys: a headed list, or a run of lines that hold nothing but pairs.
 * startsQuestion tells us where a new set of questions begins again.
 */
export function findKeys(lines: Line[], startsQuestion: (i: number) => boolean): KeyBlock[] {
  const blocks: KeyBlock[] = [];
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i].text;
    if (!text) continue;
    const headed = HEADING.test(text);
    const start = i;
    let j = headed ? i + 1 : i;
    const entries: KeyEntry[] = [];
    let lastGood = i;
    for (; j < lines.length; j++) {
      const t = lines[j].text;
      if (!t) continue;
      const nums = numbersRow(t);
      const next = lines.findIndex((l, k) => k > j && l.text !== "");
      const letters = nums && next > 0 ? lettersRow(lines[next].text) : null;
      if (nums && letters && letters.length === nums.length) {
        nums.forEach((num, k) => entries.push({ num, raw: letters[k] }));
        lastGood = j = next;
        continue;
      }
      const pairs = readPairs(t, headed);
      if (pairs && (headed || pairs.length >= 2 || entries.length > 0 || runOfSingles(lines, j))) {
        entries.push(...pairs);
        lastGood = j;
        continue;
      }
      if (!headed) break;
      if (startsQuestion(j)) break;
      // "12. (b) Because the scheme covers …"
      const m = /^(?:q(?:uestion)?\.?\s*)?[([]?(\d{1,4})[)\]]?\s*[.):\-–]*\s*(?:ans(?:wer)?\s*[:.\-–]*\s*)?(?:[([]([A-Fa-f1-6])[)\]]|([A-Fa-f])(?=\s*[.):\-–]|\t))\s*[.):\-–]*\s*(.*)$/i.exec(t);
      if (m) {
        entries.push({ num: Number(m[1]), raw: m[2] ?? m[3], explanation: clean(m[4]) || undefined });
        lastGood = j;
        continue;
      }
      // "12. New Delhi": the answer written out in words
      const words = /^(\d{1,4})\s*[.):\-–]\s*(\S.*)$/.exec(t);
      if (words) {
        entries.push({ num: Number(words[1]), raw: clean(words[2]) });
        lastGood = j;
        continue;
      }
      const last = entries.at(-1);
      if (last) {
        last.explanation = clean(`${last.explanation ?? ""} ${t}`);
        lastGood = j;
      } else if (j > i + 3) break;
    }
    const enough = headed ? entries.length >= 1 : entries.length >= 3 || (entries.length >= 2 && blocks.length === 0 && lastGood > start - 1 && i > 3);
    if (enough) {
      blocks.push({ from: start, to: lastGood + 1, entries });
      i = lastGood;
    }
  }
  return blocks;
}

function runOfSingles(lines: Line[], i: number): boolean {
  let n = 0;
  for (let k = i; k < lines.length && n < 3; k++) {
    if (!lines[k].text) continue;
    if (!readPairs(lines[k].text, false)) return false;
    n++;
  }
  return n >= 3;
}
