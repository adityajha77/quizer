import { createTest } from "./db";
import type { TestConfig } from "./quiz/engine";
import type { Question } from "./types";

export const DEFAULT_CONFIG: TestConfig = { count: 20, mode: "practice", timer: { kind: "off" }, shuffleQuestions: true, shuffleOptions: true, marks: 1, negative: 0 };

const KEY = "last-config";
export function loadConfig(): TestConfig {
  try {
    return { ...DEFAULT_CONFIG, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULT_CONFIG;
  }
}
export function rememberConfig(c: TestConfig) {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {}
}

/** One-tap practice on a fixed list, such as repeated mistakes. */
export const startPractice = (title: string, bankId: string | null, list: Question[], from: TestConfig = DEFAULT_CONFIG) =>
  createTest(title, bankId, list, { ...from, count: list.length, mode: "practice", timer: { kind: "off" }, shuffleQuestions: true, shuffleOptions: true });

export const clock = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, "0");
  return `${h ? `${h}:` : ""}${mm}:${String(s % 60).padStart(2, "0")}`;
};
export const when = (t: number) => new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(t);
