import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createTest, db, exportBackup, finishTest, importBackup, saveBank, saveQuestion } from "@/lib/db";
import { buildItems, canShuffleOptions, isRepeated, outcome, score, timeLeft, type TestConfig } from "@/lib/quiz/engine";
import type { Question } from "@/lib/types";

const q = (n: number, extra: Partial<Question> = {}): Question => ({ id: `q${n}`, bankId: "b", order: n, text: `Question ${n}?`, options: [`right ${n}`, `x${n}`, `y${n}`, `z${n}`], answer: [0], flags: [], ...extra });
const config: TestConfig = { count: 5, mode: "exam", timer: { kind: "off" }, shuffleQuestions: true, shuffleOptions: true, marks: 1, negative: 0 };
const pool = Array.from({ length: 30 }, (_, i) => q(i));

describe("building a test", () => {
  it("picks the asked number without repeats, and follows the correct answer when options move", () => {
    let moved = 0;
    const firsts = new Set<string>();
    for (let r = 0; r < 50; r++) {
      const items = buildItems(pool, config);
      expect(items).toHaveLength(5);
      expect(new Set(items.map((i) => i.questionId)).size).toBe(5);
      firsts.add(items[0].questionId);
      for (const i of items) {
        expect(i.options[i.answer[0]]).toMatch(/^right/);
        expect([...i.options].sort()).toEqual([...pool[Number(i.questionId.slice(1))].options].sort());
        if (i.answer[0] !== 0) moved++;
      }
    }
    expect(moved).toBeGreaterThan(100);
    expect(firsts.size).toBeGreaterThan(10);
  });
  it("skips questions without a known answer, and never asks for more than exist", () => {
    expect(buildItems([q(1), q(2, { answer: [] }), q(3, { options: ["a"] })], config).map((i) => i.questionId)).toEqual(["q1"]);
  });
  it("keeps file order when not shuffling", () => {
    const order = buildItems(pool, { ...config, shuffleQuestions: false }).map((i) => Number(i.questionId.slice(1)));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
  it("does not move options that refer to each other", () => {
    for (const o of [["a", "b", "All of the above"], ["1", "2", "Both A and B"], ["x", "y", "Both (a) and (b)"], ["x", "None of these"], ["True", "False"], ["क", "उपरोक्त सभी"]]) expect(canShuffleOptions(o), o.join()).toBe(false);
    expect(canShuffleOptions(["100 crore", "Vitamin A", "New Delhi", "1 and 2 only"])).toBe(true);
  });
});

describe("scoring", () => {
  const items = buildItems(pool, { ...config, count: 4, shuffleOptions: false });
  items[0].given = [0];
  items[1].given = [0];
  items[2].given = [1];
  it("marks, negative marks and percentage", () => {
    expect(score({ items, config: { ...config, marks: 2, negative: 0.66 } })).toEqual({ correct: 2, incorrect: 1, skipped: 1, marks: 3.34, total: 8, percent: 41.8 });
    expect(score({ items: [items[2]], config: { ...config, negative: 1 } })).toMatchObject({ marks: -1, percent: 0 });
  });
  it("several correct answers need the exact set", () => {
    expect(outcome({ answer: [0, 2], given: [2, 0] })).toBe("correct");
    expect(outcome({ answer: [0, 2], given: [0] })).toBe("incorrect");
  });
});

describe("saved data", () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
  });
  const run = async (given: number[]) => {
    const id = await createTest("t", "b", [q(1)], { ...config, shuffleOptions: false });
    const t = (await db.tests.get(id))!;
    t.items[0].given = given;
    await db.tests.put(t);
    await finishTest(id);
    await finishTest(id); // the timer and the button at once
    return (await db.mistakes.toArray())[0];
  };
  it("lists a question after two mistakes and clears it after two correct answers in a row", async () => {
    expect(isRepeated(await run([1]))).toBe(false);
    const twice = await run([1]);
    expect(twice.wrong).toBe(2);
    expect(isRepeated(twice)).toBe(true);
    expect(isRepeated(await run([]))).toBe(true);
    expect(isRepeated(await run([0]))).toBe(true);
    expect(isRepeated(await run([0]))).toBe(false);
    expect((await run([1])).wrong).toBe(1);
  });
  it("keeps the clock honest after a reload", async () => {
    const id = await createTest("t", "b", [q(1)], { ...config, timer: { kind: "total", seconds: 60 } });
    const t = (await db.tests.get(id))!;
    expect(timeLeft(t, t.startedAt + 45_000)).toBe(15_000);
    expect(timeLeft(t, t.startedAt + 90_000)).toBe(0);
    await finishTest(id, t.startedAt + 90_000, true);
    expect((await db.tests.get(id))!.finishedAt).toBe(t.startedAt + 60_000);
  });
  it("saves, edits, backs up and restores", async () => {
    const id = await saveBank("Bank", { questions: [{ text: "Q?", options: ["a", "b"], answer: [], flags: ["no-answer"] }], leftover: [], text: "", images: [], usedOcr: false });
    const [one] = await db.questions.toArray();
    await saveQuestion({ ...one, answer: [1] });
    expect((await db.questions.get(one.id))!.flags).toEqual([]);
    const file = await exportBackup();
    await Promise.all(db.tables.map((t) => t.clear()));
    expect(await importBackup(file)).toBe(1);
    expect((await db.banks.get(id))!.name).toBe("Bank");
    await expect(importBackup(new Blob(["{}"]))).rejects.toThrow(/not a backup/);
  });
});
