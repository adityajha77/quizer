import { questionKey } from "../extract/pipeline";
import type { Question } from "../types";

export type Mode = "practice" | "exam";
export type Timer = { kind: "off" } | { kind: "total"; seconds: number } | { kind: "each"; seconds: number };

export interface TestConfig {
  count: number;
  mode: Mode;
  timer: Timer;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  marks: number;
  /** Marks taken away for an incorrect answer, as a positive number. */
  negative: number;
}

export interface TestItem {
  questionId: string;
  bankId: string;
  key: string;
  text: string;
  options: string[];
  answer: number[];
  explanation?: string;
  given: number[];
  /** Practice mode: the answer was checked and is now locked. */
  checked: boolean;
  marked: boolean;
  seen: boolean;
}

export interface Test {
  id: string;
  title: string;
  bankId: string | null;
  config: TestConfig;
  items: TestItem[];
  current: number;
  status: "running" | "done";
  startedAt: number;
  finishedAt?: number;
  /** When the whole-test timer runs out. */
  endsAt?: number;
  /** When the current question runs out, with a timer per question. */
  itemEndsAt?: number;
  timedOut?: boolean;
}

export type Rand = () => number;

export function shuffled<T>(list: readonly T[], rand: Rand = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const FIXED_ORDER = /\b(?:all|none|both|neither|any|either)\b.*\b(?:above|these|those|below|options?)\b|\b(?:above|below)\b|^\s*(?:all|none|both|neither)\b|[([]?\b[A-Fa-f][)\]]?\s*(?:and|&|or|,)\s*[([]?[A-Fa-f]\b[)\]]?|उपरोक्त|उपर्युक्त|इनमें से|दोनों/i;

/** "All of the above" and "Both A and B" stop being true once the options move. */
export const canShuffleOptions = (options: string[]) =>
  !options.some((o) => FIXED_ORDER.test(o)) && !(options.length === 2 && /^true$/i.test(options[0]) && /^false$/i.test(options[1]));

/** A question can be used once we know its answer. */
export const isUsable = (q: Pick<Question, "options" | "answer" | "text">) => q.options.length >= 2 && q.answer.length > 0 && q.text.length > 0;

export function buildItems(pool: Question[], config: Pick<TestConfig, "count" | "shuffleQuestions" | "shuffleOptions">, rand: Rand = Math.random): TestItem[] {
  const usable = pool.filter(isUsable);
  const count = Math.min(config.count, usable.length);
  // Always a random pick. Without shuffling, the picked questions keep their order in the file.
  let picked = shuffled(usable, rand).slice(0, count);
  if (!config.shuffleQuestions) picked = picked.sort((a, b) => a.order - b.order);
  return picked.map((q) => {
    const order = q.options.map((_, i) => i);
    const use = config.shuffleOptions && canShuffleOptions(q.options) ? shuffled(order, rand) : order;
    return {
      questionId: q.id,
      bankId: q.bankId,
      key: questionKey(q),
      text: q.text,
      options: use.map((i) => q.options[i]),
      answer: q.answer.map((a) => use.indexOf(a)).sort(),
      ...(q.explanation ? { explanation: q.explanation } : {}),
      given: [],
      checked: false,
      marked: false,
      seen: false,
    };
  });
}

export type Outcome = "correct" | "incorrect" | "skipped";

export function outcome(item: Pick<TestItem, "given" | "answer">): Outcome {
  if (!item.given.length) return "skipped";
  return item.given.length === item.answer.length && item.given.every((g) => item.answer.includes(g)) ? "correct" : "incorrect";
}

export interface Score {
  correct: number;
  incorrect: number;
  skipped: number;
  marks: number;
  total: number;
  percent: number;
}

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function score(test: Pick<Test, "items" | "config">): Score {
  const n = { correct: 0, incorrect: 0, skipped: 0 };
  for (const i of test.items) n[outcome(i)]++;
  const marks = round(n.correct * test.config.marks - n.incorrect * test.config.negative);
  const total = round(test.items.length * test.config.marks);
  return { ...n, marks, total, percent: total ? Math.max(0, Math.round((marks / total) * 1000) / 10) : 0 };
}

// ---- timer -----------------------------------------------------------------

/** Milliseconds left, or null when there is no timer. Works from an end time, so a locked phone or a reload cannot stop the clock. */
export function timeLeft(test: Pick<Test, "endsAt" | "itemEndsAt">, now: number): number | null {
  const end = test.itemEndsAt ?? test.endsAt;
  return end === undefined ? null : Math.max(0, end - now);
}

export function startTimer(config: TestConfig, now: number): Pick<Test, "endsAt" | "itemEndsAt"> {
  if (config.timer.kind === "total") return { endsAt: now + config.timer.seconds * 1000 };
  if (config.timer.kind === "each") return { itemEndsAt: now + config.timer.seconds * 1000 };
  return {};
}

// ---- repeated mistakes -----------------------------------------------------

export interface Mistake {
  key: string;
  questionId: string;
  bankId: string;
  text: string;
  options: string[];
  answer: number[];
  explanation?: string;
  wrong: number;
  /** Correct answers in a row since the last mistake. */
  streak: number;
  lastWrongAt: number;
}

export const REPEAT_AT = 2; // shown on the Mistakes page from this many
export const CLEARED_AFTER = 2; // correct answers in a row that clear a question

export const isRepeated = (m: Pick<Mistake, "wrong" | "streak">) => m.wrong >= REPEAT_AT && m.streak < CLEARED_AFTER;

/** The new record after one answer, or null when nothing needs saving. */
export function recordAnswer(prev: Mistake | undefined, item: TestItem, now: number): Mistake | null {
  const result = outcome(item);
  if (result === "skipped" || (result === "correct" && !prev)) return null;
  const base = { key: item.key, questionId: item.questionId, bankId: item.bankId, text: item.text, options: item.options, answer: item.answer, explanation: item.explanation };
  if (result === "correct") return { ...prev!, streak: prev!.streak + 1 };
  // A cleared question that goes wrong again starts a new count.
  const cleared = prev && prev.streak >= CLEARED_AFTER;
  return { ...base, wrong: (cleared ? 0 : (prev?.wrong ?? 0)) + 1, streak: 0, lastWrongAt: now };
}
