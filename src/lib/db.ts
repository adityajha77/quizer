import Dexie, { type Table } from "dexie";
import { questionKey } from "./extract/pipeline";
import type { FileResult } from "./extract";
import { newId } from "./id";
import { buildItems, recordAnswer, startTimer, type Mistake, type Test, type TestConfig } from "./quiz/engine";
import type { Flag, ParsedQuestion, Question } from "./types";

export interface Bank {
  id: string;
  name: string;
  createdAt: number;
  count: number;
  leftover: string[];
  usedOcr: boolean;
}

/** What the reader saw. Kept so the optional AI reader can try again. */
export interface Source {
  bankId: string;
  text: string;
  images: Blob[];
}

class AppDb extends Dexie {
  banks!: Table<Bank, string>;
  questions!: Table<Question, string>;
  sources!: Table<Source, string>;
  tests!: Table<Test, string>;
  mistakes!: Table<Mistake, string>;
  constructor() {
    // The first name of the app. Changing it would hide everything people have saved.
    super("mcq-test-maker");
    this.version(1).stores({
      banks: "id, createdAt",
      questions: "id, bankId, [bankId+order]",
      sources: "bankId",
      tests: "id, status, startedAt, bankId",
      mistakes: "key, bankId, lastWrongAt",
    });
  }
}

export const db = new AppDb();

const toQuestions = (bankId: string, list: ParsedQuestion[]): Question[] => list.map((q, order) => ({ ...q, id: newId(), bankId, order }));

export async function saveBank(name: string, r: FileResult): Promise<string> {
  const id = newId();
  await db.transaction("rw", db.banks, db.questions, db.sources, async () => {
    await db.banks.add({ id, name, createdAt: Date.now(), count: r.questions.length, leftover: r.leftover.slice(0, 200), usedOcr: r.usedOcr });
    await db.questions.bulkAdd(toQuestions(id, r.questions));
    await db.sources.add({ bankId: id, text: r.text, images: r.images });
  });
  return id;
}

export async function replaceQuestions(bankId: string, list: ParsedQuestion[]) {
  await db.transaction("rw", db.banks, db.questions, async () => {
    await db.questions.where("bankId").equals(bankId).delete();
    await db.questions.bulkAdd(toQuestions(bankId, list));
    await db.banks.update(bankId, { count: list.length, leftover: [] });
  });
}

export const bankQuestions = (bankId: string) => db.questions.where("bankId").equals(bankId).sortBy("order");

/** Saves an edit and re-checks the flags that the edit may have fixed. */
/** Saves an edit and clears the doubts it settles. `keep` holds on to doubts that are not settled yet. */
export async function saveQuestion(q: Question, keep: Flag[] = []) {
  const flags: Flag[] = q.flags.filter((f) => f === "duplicate" || f === "image" || keep.includes(f));
  if (!q.answer.length && !flags.includes("no-answer")) flags.push("no-answer");
  if (q.options.length < 2 && !flags.includes("few-options")) flags.push("few-options");
  if (!q.text && !flags.includes("no-text")) flags.push("no-text");
  await db.transaction("rw", db.questions, db.banks, db.mistakes, async () => {
    const old = await db.questions.get(q.id);
    await db.questions.put({ ...q, flags });
    if (old) {
      const from = questionKey(old);
      const to = questionKey(q);
      const m = await db.mistakes.get(from);
      if (m) {
        await db.mistakes.delete(from);
        await db.mistakes.put({ ...m, key: to, text: q.text, options: q.options, answer: q.answer, explanation: q.explanation });
      }
    } else await countAgain(q.bankId);
  });
}

export async function deleteQuestions(bankId: string, ids: string[]) {
  await db.transaction("rw", db.questions, db.banks, async () => {
    await db.questions.bulkDelete(ids);
    await countAgain(bankId);
  });
}

/** Undo for a delete. */
export async function restoreQuestions(bankId: string, list: Question[]) {
  await db.transaction("rw", db.questions, db.banks, async () => {
    await db.questions.bulkPut(list);
    await countAgain(bankId);
  });
}

async function countAgain(bankId: string) {
  await db.banks.update(bankId, { count: await db.questions.where("bankId").equals(bankId).count() });
}

export async function deleteBank(id: string) {
  await db.transaction("rw", [db.banks, db.questions, db.sources, db.mistakes, db.tests], async () => {
    await db.banks.delete(id);
    await db.sources.delete(id);
    await db.questions.where("bankId").equals(id).delete();
    await db.mistakes.where("bankId").equals(id).delete();
    await db.tests.where("bankId").equals(id).filter((t) => t.status === "running").delete();
  });
}

export async function createTest(title: string, bankId: string | null, pool: Question[], config: TestConfig): Promise<string> {
  const now = Date.now();
  const items = buildItems(pool, config);
  if (!items.length) throw new Error("No question in this set has an answer yet.");
  items[0].seen = true;
  const id = newId();
  await db.tests.add({ id, title, bankId, config: { ...config, count: items.length }, items, current: 0, status: "running", startedAt: now, ...startTimer(config, now) });
  return id;
}

/** Ends the test once, even if the timer and the button fire together. */
export async function finishTest(id: string, at = Date.now(), timedOut = false) {
  await db.transaction("rw", db.tests, db.mistakes, async () => {
    const t = await db.tests.get(id);
    if (!t || t.status === "done") return;
    await db.tests.put({ ...t, status: "done", finishedAt: Math.min(at, t.endsAt ?? at), timedOut });
    for (const item of t.items) {
      const next = recordAnswer(await db.mistakes.get(item.key), item, at);
      if (next) await db.mistakes.put(next);
    }
  });
}

/** Turns finished items or saved mistakes back into questions for a new test. */
export const asQuestions = (list: { questionId: string; bankId: string; text: string; options: string[]; answer: number[]; explanation?: string }[]): Question[] =>
  list.map((m, order) => ({ id: m.questionId, bankId: m.bankId, order, text: m.text, options: m.options, answer: m.answer, explanation: m.explanation, flags: [] }));

// ---- backup ----------------------------------------------------------------

export async function exportBackup(): Promise<Blob> {
  const data = { app: "mcq-test-maker", version: 1, banks: await db.banks.toArray(), questions: await db.questions.toArray(), tests: await db.tests.toArray(), mistakes: await db.mistakes.toArray() };
  return new Blob([JSON.stringify(data)], { type: "application/json" });
}

export async function importBackup(file: Blob): Promise<number> {
  const bad = new Error("This is not a backup from this app. Choose the .json file you saved from History.");
  let d;
  try {
    d = JSON.parse(await file.text());
  } catch {
    throw bad;
  }
  if (d?.app !== "mcq-test-maker" || ![d.banks, d.questions, d.tests, d.mistakes].every(Array.isArray)) throw bad;
  await db.transaction("rw", db.banks, db.questions, db.tests, db.mistakes, async () => {
    await db.banks.bulkPut(d.banks);
    await db.questions.bulkPut(d.questions);
    await db.tests.bulkPut(d.tests);
    await db.mistakes.bulkPut(d.mistakes);
  });
  return d.banks.length;
}
