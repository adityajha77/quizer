import { expect, test as base, type Page } from "@playwright/test";
import { PDFDocument, StandardFonts } from "pdf-lib";

const SHOTS = process.env.SHOTS;
const test = base.extend<{ shot: (name: string) => Promise<void>; guard: void }>({
  // Every test fails on console errors and on sideways scroll.
  guard: [
    async ({ page }, use, info) => {
      // Dark is only ever picked by hand, so the dark runs pick it.
      if (info.project.use.colorScheme === "dark") await page.addInitScript(() => localStorage.setItem("theme", "dark"));
      // Vercel serves this script on the deployed site only.
      await page.route("**/_vercel/**", (r) => r.fulfill({ contentType: "text/javascript", body: "" }));
      const errors: string[] = [];
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      page.on("pageerror", (e) => errors.push(String(e)));
      await use();
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
  shot: async ({ page }, provide, info) => {
    await provide(async (name) => {
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(over, `sideways scroll on ${name}`).toBeLessThanOrEqual(0);
      if (SHOTS) {
        await page.waitForTimeout(500);
        await page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png` });
      }
    });
  },
});

const QS = [
  { q: "The Ayushman Bharat aims to target about .................... beneficiaries under the scheme?", o: ["100 crore", "10.74 crore", "10.47 crore", "10.65 crore"], a: "B" },
  { q: "Which city is the capital of India?", o: ["Mumbai", "Kolkata", "Chennai", "New Delhi"], a: "D" },
  { q: "Which planet is known as the red planet?", o: ["Venus", "Jupiter", "Mars", "Saturn"], a: "C" },
];
const right = (q: string) => {
  const x = QS.find((y) => q.includes(y.q.slice(0, 25)))!;
  return x.o["ABCD".indexOf(x.a)];
};

async function pdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  let y = 780;
  for (const { q, o, a } of QS) {
    page.drawText(q, { x: 40, y, size: 10, font });
    page.drawText(a, { x: 545, y, size: 10, font });
    o.forEach((t, i) => page.drawText(`${"ABCD"[i]} ${t}`, { x: 40, y: y - 16 * (i + 1), size: 10, font }));
    y -= 100;
  }
  return { name: "Health_schemes.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}
const question = (page: Page) => page.locator("main p.text-lg").last().innerText();
const answer = async (page: Page, correct: boolean) => {
  const want = right(await question(page));
  const all = page.locator("button[data-option]");
  await all.filter(correct ? { hasText: want } : { hasNotText: want }).first().click();
};
/** Waits for the slide to finish, so only one card is on the page. */
const settled = (page: Page) => expect(page.locator("main p.text-lg")).toHaveCount(1);

/** Looks only at "Question 2 of 3", because "2 left" shows the same number too early. */
const onNumber = async (page: Page, n: number) => {
  await expect(page.locator("main p", { hasText: /^Question/ }).locator(".sr-only", { hasText: new RegExp(`^${n}$`) })).toBeAttached();
  await settled(page);
};

test("upload a PDF, take the test, and see a question missed twice", async ({ page, shot }) => {
  await page.goto("/");
  await shot("home");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload a question file" }).click();
  await (await chooser).setFiles(await pdf());
  // The first PDF after a server start also waits for the reader to download.
  await expect(page.getByRole("heading", { name: "3 questions found" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("3 of 3 ready")).toBeVisible();
  await expect(page.getByRole("button", { name: "B: 10.74 crore. Correct answer" })).toBeVisible();
  await shot("review");

  for (let round = 0; round < 2; round++) {
    if (round === 0) await page.getByRole("link", { name: "Set up the test" }).click();
    else {
      await page.goto("/");
      await page.getByRole("link", { name: /Health schemes/ }).first().click();
    }
    await expect(page.getByLabel("Out of 3 in this set")).toHaveValue("3");
    if (round === 0) await shot("setup");
    await page.getByRole("button", { name: "Start 3 questions" }).click();
    for (let i = 0; i < 3; i++) {
      await onNumber(page, i + 1);
      const wrong = (await question(page)).includes("Ayushman");
      await answer(page, !wrong);
      await expect(page.getByText(wrong ? "Incorrect" : "Correct", { exact: true }).first()).toBeVisible();
      if (round === 0) await shot(wrong ? "incorrect" : `correct${i}`);
      await page.getByRole("button", { name: i < 2 ? "Next question" : "Submit test" }).last().click();
    }
    await page.getByRole("dialog").getByRole("button", { name: "Submit test" }).click();
    await expect(page.getByTestId("marks")).toHaveText("2 out of 3");
    await expect(page.getByText("66.7%").first()).toBeAttached();
    if (round === 0) {
      await page.waitForTimeout(900);
      await shot("result");
    }
  }
  await page.goto("/mistakes");
  await expect(page.getByText("Incorrect 2 times")).toHaveCount(1);
  await expect(page.getByText("10.74 crore")).toBeVisible();
  await shot("mistakes");
  await page.getByRole("button", { name: "Practise 1 question" }).click();
  await settled(page);
  await answer(page, true);
  await page.goto("/history");
  await expect(page.getByText("67%")).toHaveCount(2);
  await shot("history");
});

test("exam mode: hidden results, palette, reload, negative marks and time running out", async ({ page, shot }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try a sample" }).click();
  await expect(page.getByText("8 of 8 ready")).toBeVisible();
  await page.getByRole("link", { name: "Set up the test" }).click();
  await page.getByRole("radio", { name: "Exam" }).click();
  await page.getByRole("radio", { name: "Whole test" }).click();
  await page.getByLabel("Time for the test").fill("1");
  await page.getByLabel("Taken off for an incorrect one").fill("0.25");
  await page.getByLabel("Out of 8 in this set").fill("5");
  await page.getByLabel("Out of 8 in this set").blur();
  await shot("setup-exam");
  await page.getByRole("button", { name: "Start 5 questions" }).click();
  await settled(page);
  await page.locator("button[data-option]").first().click();
  await expect(page.locator('button[data-state="chosen"]')).toHaveCount(1);
  await expect(page.getByText("Correct", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Mark", exact: true }).click();
  await page.getByRole("button", { name: "Next question" }).click();
  await onNumber(page, 2);
  const before = await question(page);
  await page.reload();
  await settled(page);
  expect(await question(page)).toBe(before);
  const time = await page.getByRole("timer").innerText();
  expect(time).toMatch(/0:[0-5]\d/);
  const map = page.getByRole("button", { name: "All questions" });
  if (await map.isVisible()) await map.click();
  await expect(page.getByRole("button", { name: "Question 1, answered, marked" })).toBeVisible();
  await shot("palette");
  if (await page.getByRole("dialog").isVisible()) await page.keyboard.press("Escape");

  // Move the end time instead of waiting a minute.
  await page.evaluate(
    () =>
      new Promise<void>((ok) => {
        const r = indexedDB.open("mcq-test-maker");
        r.onsuccess = () => {
          const s = r.result.transaction("tests", "readwrite").objectStore("tests");
          s.getAll().onsuccess = (e) => {
            const t = (e.target as IDBRequest).result[0];
            t.endsAt = Date.now() + 300;
            s.put(t).onsuccess = () => ok();
          };
        };
      }),
  );
  await page.reload();
  await expect(page.getByRole("heading", { name: "Time is up" })).toBeVisible();
  await expect(page.getByTestId("marks")).toHaveText(/^(1|-0\.25) out of 5$/);
});

test("missing answers can be fixed, and the per-question timer moves on", async ({ page, shot }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Paste text" }).click();
  await page.getByLabel(/Any layout works/).fill("1. First question?\nA) one\nB) two\n\n2. Second question?\nA) three\nB) four\nAns: A\n3. Third question?\nA) five\nB) six\nAns: B");
  await shot("paste");
  await page.getByRole("button", { name: "Read questions" }).click();
  await expect(page.getByText("2 of 3 ready")).toBeVisible();
  await expect(page.getByText("No answer found in the file")).toBeVisible();
  await shot("review-check");
  await page.getByRole("button", { name: /^B: two/ }).click();
  await expect(page.getByText("3 of 3 ready")).toBeVisible();
  // A settled question leaves the list, can come back with Undo, and then leaves again.
  await expect(page.getByText("Nothing left to check")).toBeVisible();
  await expect(page.getByRole("button", { name: /^B: two/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("2 of 3 ready")).toBeVisible();
  await page.getByRole("button", { name: /^B: two/ }).click();
  await expect(page.getByText("Nothing left to check")).toBeVisible();
  await shot("review-checked");
  await page.getByRole("button", { name: "See all questions" }).click();
  await page.getByRole("button", { name: "Edit question 1" }).click();
  await shot("edit");
  await page.getByRole("dialog").getByLabel("Option A", { exact: true }).fill("uno");
  await page.getByRole("button", { name: "Save question" }).click();
  await expect(page.getByRole("button", { name: /^A: uno/ })).toBeVisible();
  await page.getByRole("button", { name: "Delete question 1" }).click();
  await expect(page.getByText("2 of 2 ready")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("3 of 3 ready")).toBeVisible();

  await page.getByRole("link", { name: "Set up the test" }).click();
  await page.getByRole("radio", { name: "Exam" }).click();
  await page.getByRole("radio", { name: "Per question" }).click();
  await page.getByLabel("Time per question").fill("5");
  await page.getByRole("button", { name: "Start 3 questions" }).click();
  await settled(page);
  const first = await question(page);
  await expect.poll(() => question(page), { timeout: 9000 }).not.toBe(first);
  await page.getByRole("button", { name: "Leave the test" }).click();
  await page.getByRole("button", { name: "Save and leave" }).click();
  await expect(page.getByRole("link", { name: "Resume" })).toBeVisible();
});

test("keyboard answers and moves", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try a sample" }).click();
  await page.getByRole("link", { name: "Set up the test" }).click();
  await page.getByRole("button", { name: "Start 8 questions" }).click();
  await settled(page);
  await page.keyboard.press("b");
  await expect(page.locator("button[data-option]:disabled")).toHaveCount(4);
  const first = await question(page);
  await page.keyboard.press("ArrowRight");
  await onNumber(page, 2);
  expect(await question(page)).not.toBe(first);
});

test("a repeated question leaves the check list with Looks right", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Paste text" }).click();
  await page.getByLabel(/Any layout works/).fill("1. Same question?\nA) one\nB) two\nAns: A\n2. Same question?\nA) one\nB) two\nAns: A\n3. No answer here?\nA) five\nB) six");
  await page.getByRole("button", { name: "Read questions" }).click();
  await expect(page.getByText("To check (2)")).toBeVisible();
  await page.getByRole("button", { name: "Question 2 looks right" }).click();
  await expect(page.getByText("To check (1)")).toBeVisible();
  await expect(page.getByText("Same question?")).toHaveCount(0);
  await expect(page.getByText("No answer here?")).toBeVisible();
});

test("clear message for a file it cannot use", async ({ page, shot }) => {
  await page.goto("/");
  await page.getByTestId("file").setInputFiles({ name: "old.doc", mimeType: "application/msword", buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0]) });
  await expect(page.getByText("This is an old .doc file")).toBeVisible();
  await shot("error");
  await page.getByTestId("file").setInputFiles({ name: "letter.txt", mimeType: "text/plain", buffer: Buffer.from("Dear team,\nThe meeting moved to Friday.") });
  await expect(page.getByRole("heading", { name: "No questions found" })).toBeVisible();
  await shot("none");
});

test("reads a photo of a question paper", async ({ page, browser }, info) => {
  test.skip(info.project.name !== "laptop-dark", "One OCR run is enough");
  test.setTimeout(90_000);
  const paper = await browser.newPage({ viewport: { width: 1000, height: 520 }, colorScheme: "light" });
  await paper.setContent(
    `<body style="font:24px Arial;background:#fff;color:#000;padding:24px;margin:0">${QS.slice(1)
      .map((x) => `<div style="display:flex;justify-content:space-between"><span>${x.q}</span><span>${x.a}</span></div>${x.o.map((t, i) => `<div>${"ABCD"[i]} ${t}</div>`).join("")}<br>`)
      .join("")}</body>`,
  );
  const buffer = await paper.screenshot();
  await paper.close();
  await page.goto("/");
  await page.getByTestId("file").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer });
  await expect(page.getByText("2 of 2 ready")).toBeVisible({ timeout: 80_000 });
  await expect(page.getByRole("button", { name: "D: New Delhi. Correct answer" })).toBeVisible();
});

test("a long set: quick choices, a random pick, and one progress bar", async ({ page, shot }) => {
  const many = Array.from({ length: 60 }, (_, i) => `Long set question number ${i + 1} asks what?\t${"ABCD"[i % 4]}\nA red ${i}\nB blue ${i}\nC green ${i}\nD black ${i}`).join("\n");
  await page.goto("/");
  await page.getByRole("button", { name: "Paste text" }).click();
  await page.getByLabel(/Any layout works/).fill(many);
  await page.getByRole("button", { name: "Read questions" }).click();
  await expect(page.getByText("60 of 60 ready")).toBeVisible();
  await page.getByRole("link", { name: "Set up the test" }).click();
  await page.getByRole("button", { name: "50", exact: true }).click();
  await shot("setup-long");
  await page.getByRole("button", { name: "Start 50 questions" }).click();
  await settled(page);
  await expect(page.locator("main p", { hasText: /^Question/ })).toContainText("of 50");
  await page.locator("button[data-option]").first().click();
  const map = page.getByRole("button", { name: "All questions" });
  if (await map.isVisible()) await map.click();
  await shot("palette-long");
});

type Swimmer = { x: number; y: number; fear: number; len: number };
const swimmers = (page: Page) => page.getByTestId("pond").evaluate((c) => ((c as unknown as { school: { fish: Swimmer[] } }).school.fish ?? []).map(({ x, y, fear, len }) => ({ x, y, fear, len })));

test("a tapped fish runs away, then comes back, and the pause button holds the pond still", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("pond")).toHaveAttribute("data-level", /\d/);
  const { width, height } = page.viewportSize()!;
  const side = Math.min(width, height);
  // Put one fish on open water, clear of the page, then tap it.
  const spot = { x: (width * 0.5) / side, y: (height * 0.78) / side };
  await page.getByTestId("pond").evaluate((c, s) => {
    const { fish } = (c as unknown as { school: { fish: (Swimmer & { spine: Float32Array; dir: number })[] } }).school;
    const f = fish[fish.length - 1];
    const dx = s.x - f.x, dy = s.y - f.y;
    f.x += dx;
    f.y += dy;
    f.spine.forEach((v, k) => (f.spine[k] = v + (k % 2 ? dy : dx)));
  }, spot);
  const me = async () => (await swimmers(page)).at(-1)!;
  const far = async () => Math.hypot((await me()).x - spot.x, (await me()).y - spot.y);
  await page.mouse.click(spot.x * side, spot.y * side);
  expect((await me()).fear).toBeGreaterThan(0);
  await expect.poll(far, { timeout: 5000, intervals: [80] }).toBeGreaterThan(0.45);
  await expect.poll(far, { timeout: 15000, intervals: [80] }).toBeLessThan(0.2);

  await page.getByRole("button", { name: "Pause the fish" }).click();
  await page.waitForTimeout(150);
  const a = await swimmers(page);
  await page.waitForTimeout(400);
  expect(await swimmers(page)).toEqual(a);
  await page.reload();
  await page.getByRole("button", { name: "Let the fish swim" }).click();
  await expect.poll(async () => JSON.stringify(await swimmers(page)) !== JSON.stringify(a)).toBe(true);
});

test("a tap on a button never scares the fish", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("pond")).toHaveAttribute("data-level", /\d/);
  await page.getByRole("button", { name: "Paste text" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect((await swimmers(page)).every((f) => f.fear <= 0)).toBe(true);
});
