import { clean } from "./lines";

const ANSWER_WORDS =
  "(?:the\\s+)?(?:correct|right)\\s+(?:answers?|ans|options?|choices?)|answers?|ans|सही\\s+(?:उत्तर|विकल्प)|उत्तर|उत्तरः|उ";
const EXPLAIN_WORDS = "explanations?|exp|expl|reason|rationale|solution|sol|hint|व्याख्या|स्पष्टीकरण";

const ANSWER_LINE = new RegExp(`^[(\\[]?\\s*(${ANSWER_WORDS})(?![\\p{L}\\p{M}])(?:\\s+(?:is|option|key))?\\s*(?:[:：.=\\-–—>]+\\s*|\\s+(?=[(\\[]?[A-Fa-f1-6][)\\]]?(?:[\\s.)]|$))|$)(.*)$`, "iu");
const ANSWER_INLINE = new RegExp(`(?:^|[\\s([])(${ANSWER_WORDS})\\s*(?:is\\s*)?[:：=\\-–]+\\s*(.+)$`, "iu");
const EXPLAIN_LINE = new RegExp(`^(${EXPLAIN_WORDS})\\s*[:：.\\-–—]+\\s*(.*)$`, "iu");
const EXPLAIN_INLINE = new RegExp(`(?:^|[\\s,;.(])(${EXPLAIN_WORDS})\\s*[:：]\\s*(.+)$`, "iu");

export interface AnswerText {
  raw: string;
  explanation?: string;
}

function splitExplanation(rest: string): AnswerText {
  const m = EXPLAIN_INLINE.exec(rest);
  if (!m) return { raw: trimAnswer(rest) };
  return { raw: trimAnswer(rest.slice(0, m.index)), explanation: clean(m[2]) };
}

const trimAnswer = (s: string) => {
  let t = clean(s).replace(/^[:\-–.\s]+/, "").replace(/[;,\s]+$/, "");
  if (t.endsWith(")") && !t.includes("(")) t = /^[A-Fa-f1-6]\)$/.test(t) ? t : t.slice(0, -1);
  if (t.endsWith("]") && !t.includes("[")) t = t.slice(0, -1);
  return t;
};

export function answerLine(text: string): AnswerText | null {
  const m = ANSWER_LINE.exec(text);
  return m ? splitExplanation(m[2]) : null;
}

/** "D) 10.65 crore   Ans: B" */
export function answerInline(text: string): (AnswerText & { at: number }) | null {
  const m = ANSWER_INLINE.exec(text);
  if (!m) return null;
  const a = splitExplanation(m[2]);
  // Long text after the word "answer" is a sentence, not an answer.
  return a.raw.length > 0 && a.raw.length <= 60 ? { ...a, at: m.index } : null;
}

export function explanationLine(text: string): string | null {
  const m = EXPLAIN_LINE.exec(text);
  return m ? m[2] : null;
}

const HI = ["कखगघङच", "अबसदइफ"];
const ROMAN = ["i", "ii", "iii", "iv", "v", "vi"];

/** One label ("B", "(b)", "2", "ख", "iv") to a zero-based index, or -1. */
export function labelIndex(label: string): number {
  const l = label.trim().replace(/^[([{]\s*|\s*[)\]}.:]+$/g, "").trim();
  if (/^[a-f]$/i.test(l)) return "abcdef".indexOf(l.toLowerCase());
  if (/^[1-6]$/.test(l)) return Number(l) - 1;
  for (const set of HI) if (l.length === 1 && set.includes(l)) return set.indexOf(l);
  return ROMAN.indexOf(l.toLowerCase());
}

/** Loose comparison: ignores case, spacing and punctuation around the text. */
export const same = (s: string) =>
  s.normalize("NFKC").toLowerCase().replace(/[\s]+/g, " ").replace(/^[\s.,:;"'“”‘’]+|[\s.,:;"'“”‘’]+$/g, "");

const LABEL = "[(\\[]?\\s*(?:[A-Fa-f1-6]|[कखगघअबसद])\\s*[)\\]]?";
const LABEL_LIST = new RegExp(`^${LABEL}(?:\\s*(?:,|&|/|;|\\+|and|और|व)\\s*${LABEL})+\\.?$`, "i");
const JOINED = /^[A-F]{2,5}$/;

export interface Resolved {
  answer: number[];
  explanation?: string;
  /** True when we matched, but not with certainty. */
  guess?: boolean;
}

export function resolveAnswer(raw: string, options: string[]): Resolved {
  const text = clean(raw).replace(/^(?:option|choice|विकल्प)\s*[:\-.]?\s*/i, "");
  if (!text || options.length === 0) return { answer: [] };
  const ok = (i: number) => i >= 0 && i < options.length;

  const target = same(text);
  const exact = options.flatMap((o, i) => (same(o) === target ? [i] : []));
  const single = labelIndex(text);
  if (exact.length === 1) {
    // "Ans: 4" with options 2, 4, 6, 8 could mean the 4th option or the value 4.
    const clash = ok(single) && single !== exact[0];
    return { answer: exact, ...(clash ? { guess: true } : {}) };
  }
  if (ok(single)) return { answer: [single] };

  if (LABEL_LIST.test(text) || (JOINED.test(text) && new Set(text).size === text.length)) {
    const labels = JOINED.test(text) ? text.split("") : text.split(/\s*(?:,|&|\/|;|\+|\band\b|और|व)\s*/i);
    const idx = [...new Set(labels.map(labelIndex))].filter(ok).sort();
    if (idx.length) return { answer: idx };
  }

  // "(b) 10.74 crore" or "b. 10.74 crore because …"
  const lead = /^[([]?\s*([A-Fa-f1-6कखगघअबसद]|i{1,3}|iv|vi?)\s*([)\].:\-–]+|\s)\s*(.+)$/u.exec(text);
  if (lead) {
    const i = labelIndex(lead[1]);
    const rest = same(lead[3]);
    if (ok(i)) {
      const opt = same(options[i]);
      if (rest === opt) return { answer: [i] };
      if (opt && rest.startsWith(opt)) return { answer: [i], explanation: clean(lead[3].slice(options[i].length)).replace(/^[\s.,:;-]+/, "") || undefined };
      if (lead[2].trim()) return { answer: [i], explanation: clean(lead[3]) };
    }
  }

  const partial = options.flatMap((o, i) => {
    const s = same(o);
    return s.length > 2 && target.length > 2 && (s.includes(target) || target.includes(s)) ? [i] : [];
  });
  if (partial.length === 1) return { answer: partial, guess: true };
  return { answer: [] };
}
