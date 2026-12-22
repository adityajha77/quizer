"use client";
import { ArrowLeft, ArrowRight, BookmarkSimple, SignOut, SquaresFour, Timer as TimerIcon } from "@phosphor-icons/react";
import { useLiveQuery } from "dexie-react-hooks";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useParams, useRouter } from "next/navigation";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Flow } from "@/components/flow";
import { OptionFace, type OptionState } from "@/components/option-row";
import { Button, Card, cx, IconButton, Missing, plural, Sheet, Skeleton } from "@/components/ui";
import { db, finishTest } from "@/lib/db";
import { outcome, timeLeft, type Test, type TestItem } from "@/lib/quiz/engine";
import { clock } from "@/lib/start";

export default function TestPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  // Read the test once. After that the screen leads and the saved copy follows, so a tap never waits for storage.
  const [test, setTest] = useState<Test | null>();
  useEffect(() => {
    let gone = false;
    void db.tests.get(id).then((t) => !gone && setTest(t ?? null));
    return () => {
      gone = true;
    };
  }, [id]);
  // Only looks at the list of finished tests, so saving an answer does not wake it.
  const done = useLiveQuery(async () => (await db.tests.where("status").equals("done").primaryKeys()).includes(id), [id]);
  useEffect(() => {
    if (done) router.replace(`/result/${id}`);
  }, [done, id, router]);
  if (test === null) return <Missing what="test" />;
  if (!test || done) return <Skeleton />;
  return <Runner key={id} saved={test} />;
}

const WIDE = "(min-width: 1024px)";
const useWide = () =>
  useSyncExternalStore(
    (on) => {
      const m = matchMedia(WIDE);
      m.addEventListener("change", on);
      return () => m.removeEventListener("change", on);
    },
    () => matchMedia(WIDE).matches,
    () => false,
  );

function Runner({ saved }: { saved: Test }) {
  const [test, setTest] = useState(saved);
  const latest = useRef(saved);
  const wide = useWide();
  // The pond slows down and the cards stop blurring it while a test runs.
  useEffect(() => {
    document.documentElement.dataset.calm = "on";
    return () => void delete document.documentElement.dataset.calm;
  }, []);

  const router = useRouter();
  const reduce = useReducedMotion();
  const { items, current, config } = test;
  const item = items[current];
  const each = config.timer.kind === "each";
  const practice = config.mode === "practice";
  const last = current === items.length - 1;
  const [dir, setDir] = useState(1);
  const [sheet, setSheet] = useState<"none" | "map" | "submit" | "leave">("none");
  const answered = items.filter((i) => i.given.length).length;

  /** Shows the change at once, then saves the same change. fn runs twice, so it must not read the clock. */
  const patch = useCallback((fn: (t: Test) => void) => {
    const next = { ...latest.current, items: latest.current.items.map((i) => ({ ...i })) };
    fn(next);
    latest.current = next;
    setTest(next);
    void db.tests.where("id").equals(next.id).modify((t) => void (t.status === "running" && fn(t)));
  }, []);
  const patchItem = (fn: (i: TestItem) => void) => patch((t) => fn(t.items[current]));

  const go = useCallback(
    (to: number) => {
      const { current: from, items: all } = latest.current;
      if (to < 0 || to >= all.length || to === from) return;
      const now = Date.now();
      setDir(to > from ? 1 : -1);
      window.scrollTo({ top: 0 });
      patch((t) => {
        t.current = to;
        t.items[to].seen = true;
        if (t.config.timer.kind === "each") t.itemEndsAt = now + t.config.timer.seconds * 1000;
      });
    },
    [patch],
  );
  const submit = useCallback((timedOut = false) => finishTest(test.id, Date.now(), timedOut), [test.id]);

  const choose = (i: number) => {
    if (item.checked) return;
    patch((t) => {
      const x = t.items[current];
      if (x.checked) return;
      if (x.answer.length > 1) x.given = x.given.includes(i) ? x.given.filter((g) => g !== i) : [...x.given, i];
      else if (practice) {
        x.given = [i];
        x.checked = true;
        delete t.itemEndsAt;
      } else x.given = x.given[0] === i ? [] : [i]; // tap again to clear
    });
  };
  const check = () =>
    patch((t) => {
      t.items[current].checked = true;
      delete t.itemEndsAt;
    });

  const onTime = useCallback(() => {
    if (!each) return void submit(true);
    if (practice)
      return patch((t) => {
        t.items[t.current].checked = true;
        delete t.itemEndsAt;
      });
    if (last) void submit(true);
    else go(current + 1);
  }, [each, practice, last, current, go, submit, patch]);

  const needsCheck = practice && item.answer.length > 1 && !item.checked;
  const next = () => (last ? setSheet("submit") : go(current + 1));

  // Keyboard: letters or numbers answer, arrows move, M marks.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useLayoutEffect(() => {
    keys.current = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || sheet !== "none") return;
      const k = e.key.toLowerCase();
      const i = /^[1-6]$/.test(k) ? Number(k) - 1 : /^[a-f]$/.test(k) ? k.charCodeAt(0) - 97 : -1;
      if (i >= 0 && i < item.options.length) choose(i);
      else if (k === "arrowright") next();
      else if (k === "arrowleft" && !each) go(current - 1);
      else if (k === "m") patchItem((x) => void (x.marked = !x.marked));
      else return;
      e.preventDefault();
    };
  });
  useLayoutEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const jump = useCallback(
    (i: number) => {
      setSheet("none");
      go(i);
    },
    [go],
  );
  const map = <Palette test={test} onPick={jump} />;
  const slide = reduce ? 0 : 56;

  return (
    <div className="mx-auto max-w-5xl lg:grid lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-8 lg:px-6">
      <main className="min-w-0 px-4 pt-3 pb-36 sm:px-6 lg:px-0">
        <h1 className="sr-only">{test.title}</h1>
        <Card className="px-4 pt-1.5 pb-3">
        <div className="flex items-center gap-1">
          <IconButton label="Leave the test" className="-ml-3" onClick={() => setSheet("leave")}>
            <SignOut size={20} className="-scale-x-100" />
          </IconButton>
          <p className="flex-1 text-[15px] text-ink2 tabular-nums">
            Question <Flow value={current + 1} className="font-semibold text-ink" /> of {items.length}
          </p>
          <Countdown test={test} onEnd={onTime} />
          <IconButton label="All questions" className="-mr-3 lg:hidden" onClick={() => setSheet("map")}>
            <SquaresFour size={20} />
          </IconButton>
        </div>
        <Progress test={test} />
        </Card>

        <div className="relative mt-5">
          <AnimatePresence mode="popLayout" initial={false} custom={dir}>
            <motion.div
              key={current}
              custom={dir}
              variants={{ enter: (d: number) => ({ x: d * slide, opacity: 0 }), rest: { x: 0, opacity: 1 }, leave: (d: number) => ({ x: -d * slide, opacity: 0 }) }}
              initial="enter"
              animate="rest"
              exit="leave"
              transition={{ type: "spring", stiffness: 320, damping: 36 }}
              className="w-full"
            >
              <Question item={item} practice={practice} onChoose={choose} />
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      <aside className="hidden pt-5 lg:block">
        <Card className="sticky top-5 p-5">
          <h2 className="mb-4 text-lg">All questions</h2>
          {wide && map}
          <Button className="mt-5 w-full" onClick={() => setSheet("submit")}>
            Submit test
          </Button>
        </Card>
      </aside>

      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 px-4 pb-[max(16px,env(safe-area-inset-bottom))] sm:px-6 lg:px-0">
        <div className="mx-auto max-w-5xl lg:grid lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-8 lg:px-6">
          <div className="glass-strong pointer-events-auto flex items-center gap-2 rounded-2xl p-2.5 pr-3 pb-3 shadow-card">
            {!each && (
              <IconButton label="Previous question" disabled={current === 0} className="size-12 disabled:opacity-40" onClick={() => go(current - 1)}>
                <ArrowLeft size={20} />
              </IconButton>
            )}
            <Button variant="quiet" aria-pressed={item.marked} className={cx("min-h-12", item.marked && "bg-warn-soft text-warn-ink")} onClick={() => patchItem((x) => void (x.marked = !x.marked))}>
              <BookmarkSimple size={20} weight={item.marked ? "fill" : "regular"} aria-hidden /> {item.marked ? "Marked" : "Mark"}
            </Button>
            {needsCheck ? (
              <Button variant="primary" className="min-h-12 flex-1" disabled={!item.given.length} onClick={check}>
                Check answer
              </Button>
            ) : (
              <Button variant="primary" className="min-h-12 flex-1" onClick={next}>
                {last ? "Submit test" : item.given.length || item.checked ? "Next question" : "Skip question"}
                {!last && <ArrowRight size={18} aria-hidden />}
              </Button>
            )}
          </div>
        </div>
      </div>

      <Sheet open={sheet === "map"} onOpenChange={(v) => setSheet(v ? "map" : "none")} title="All questions" footer={<Button variant="primary" onClick={() => setSheet("submit")}>Submit test</Button>}>
        {map}
      </Sheet>
      <Sheet
        open={sheet === "submit"}
        onOpenChange={(v) => setSheet(v ? "submit" : "none")}
        title="Submit this test?"
        footer={
          <>
            <Button onClick={() => setSheet("none")}>Keep going</Button>
            <Button variant="primary" onClick={() => void submit()}>
              Submit test
            </Button>
          </>
        }
      >
        <p className="text-ink2">
          {answered === items.length ? `All ${items.length} questions are answered.` : `${plural(items.length - answered, "question is", "questions are")} not answered.`}
          {items.some((i) => i.marked) && ` ${plural(items.filter((i) => i.marked).length, "question is", "questions are")} marked for review.`}
        </p>
      </Sheet>
      <Sheet
        open={sheet === "leave"}
        onOpenChange={(v) => setSheet(v ? "leave" : "none")}
        title="Leave this test?"
        footer={
          <>
            <Button
              variant="danger"
              onClick={async () => {
                router.push("/");
                await db.tests.delete(test.id);
              }}
            >
              Discard test
            </Button>
            <Button variant="primary" onClick={() => router.push("/")}>
              Save and leave
            </Button>
          </>
        }
      >
        <p className="text-ink2">Your answers are saved, and you can resume from Home.{config.timer.kind !== "off" && " The timer keeps running."}</p>
      </Sheet>
    </div>
  );
}

function Question({ item, practice, onChoose }: { item: TestItem; practice: boolean; onChoose: (i: number) => void }) {
  const many = item.answer.length > 1;
  // Only animate a check that happens now, not one from an earlier visit.
  const [before] = useState(item.checked);
  const fresh = item.checked && !before;
  const result = outcome(item);
  const state = (i: number): OptionState => {
    const on = item.given.includes(i);
    if (!item.checked) return on ? "chosen" : "idle";
    if (item.answer.includes(i)) return on ? "correct" : "missed";
    return on ? "incorrect" : "dim";
  };
  return (
    <Card strong className="p-4 sm:p-6">
      <p className="mb-5 text-lg leading-[1.45] font-medium break-words whitespace-pre-line">{item.text}</p>
      {many && <p className="-mt-3 mb-4 text-[15px] text-ink2">Choose {item.answer.length} options.</p>}
      <div className="space-y-2.5">
        {item.options.map((o, i) => (
          <button key={i} type="button" data-option data-state={state(i)} aria-pressed={item.given.includes(i)} disabled={item.checked} onClick={() => onChoose(i)} className="press block w-full rounded-xl font-medium">
            <OptionFace index={i} text={o} state={state(i)} animate={fresh} />
          </button>
        ))}
      </div>
      <div aria-live="polite">
        {practice && item.checked && (
          <div className={cx((many || !item.given.length || item.explanation) && "mt-4", fresh && "settle")}>
            <p className={cx("font-semibold", !many && item.given.length > 0 && "sr-only", result === "correct" ? "text-good-ink" : result === "incorrect" ? "text-bad-ink" : "text-warn-ink")}>{result === "correct" ? "Correct" : result === "incorrect" ? "Incorrect" : "Time is up for this one"}</p>
            {item.explanation && <p className="mt-1 text-[15px] break-words text-ink2">{item.explanation}</p>}
          </div>
        )}
      </div>
    </Card>
  );
}

type Dot = "correct" | "incorrect" | "answered" | "seen" | "new";
const dotOf = (i: TestItem): Dot => (i.checked && i.given.length ? (outcome(i) === "correct" ? "correct" : "incorrect") : i.given.length ? "answered" : i.seen ? "seen" : "new");
const DOT: Record<Dot, string> = {
  correct: "bg-good text-card",
  incorrect: "bg-bad text-card",
  answered: "bg-accent text-white",
  seen: "bg-well text-ink2 shadow-[inset_0_0_0_1px_var(--field)]",
  new: "bg-well text-ink3",
};
const DOT_NAME: Record<Dot, string> = { correct: "Correct", incorrect: "Incorrect", answered: "Answered", seen: "Skipped", new: "Not seen" };

/** One segment per question, coloured by its state. Long tests use one bar. */
function Progress({ test }: { test: Test }) {
  const { items, current } = test;
  const done = items.filter((i) => i.given.length || i.checked).length;
  const colour: Record<Dot, string> = { correct: "bg-good", incorrect: "bg-bad", answered: "bg-accent", seen: "bg-field", new: "bg-hair" };
  return (
    <div className="mt-2">
      <div className="flex h-2 gap-[3px]" role="progressbar" aria-label="Questions answered" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={done}>
        {items.length <= 40 ? (
          items.map((i, n) => <span key={n} className={cx("h-full min-w-0 flex-1 rounded-full transition-colors duration-300", n === current && dotOf(i) === "seen" ? "bg-accent-ink opacity-45" : colour[dotOf(i)])} />)
        ) : (
          <span className="h-full flex-1 overflow-hidden rounded-full bg-hair">
            <span className="block h-full rounded-full bg-accent transition-[width] duration-500 ease-spring" style={{ width: `${(done / items.length) * 100}%` }} />
          </span>
        )}
      </div>
      <p className="mt-2 text-[13px] text-ink3 tabular-nums">
        <Flow value={items.length - done} /> left
      </p>
    </div>
  );
}

/** Memoised: an answer changes one cell, not all of them. */
const Cell = memo(function Cell({ i, dot, marked, here, locked, onPick }: { i: number; dot: Dot; marked: boolean; here: boolean; locked: boolean; onPick: (i: number) => void }) {
  return (
    <button type="button" disabled={locked} onClick={() => onPick(i)} aria-current={here ? "step" : undefined} aria-label={`Question ${i + 1}, ${DOT_NAME[dot].toLowerCase()}${marked ? ", marked" : ""}`} className={cx("press relative grid h-11 place-items-center rounded-[10px] text-[15px] font-medium tabular-nums", DOT[dot], here && "outline-2 outline-offset-1 outline-ink")}>
      {i + 1}
      {marked && <BookmarkSimple size={14} weight="fill" className="absolute -top-1 right-0.5 text-warn" aria-hidden />}
    </button>
  );
});

function Palette({ test, onPick }: { test: Test; onPick: (i: number) => void }) {
  const locked = test.config.timer.kind === "each";
  const used = new Set(test.items.map(dotOf));
  return (
    <>
      <div className="grid max-h-[46dvh] grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-2 overflow-y-auto p-1">
        {test.items.map((it, i) => (
          <Cell key={i} i={i} dot={dotOf(it)} marked={!!it.marked} here={i === test.current} locked={locked} onPick={onPick} />
        ))}
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-ink2">
        {(["correct", "incorrect", "answered", "seen", "new"] as Dot[]).filter((d) => used.has(d)).map((d) => (
          <li key={d} className="flex items-center gap-1.5">
            <span className={cx("size-3 rounded-[4px]", DOT[d])} /> {DOT_NAME[d]}
          </li>
        ))}
        {test.items.some((i) => i.marked) && (
          <li className="flex items-center gap-1.5">
            <BookmarkSimple size={14} weight="fill" className="text-warn" aria-hidden /> Marked
          </li>
        )}
      </ul>
    </>
  );
}

function Countdown({ test, onEnd }: { test: Test; onEnd: () => void }) {
  const end = test.itemEndsAt ?? test.endsAt;
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef<number | null>(null);
  useEffect(() => {
    if (end === undefined) return;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      if (t >= end && fired.current !== end) {
        fired.current = end;
        onEnd();
      }
    };
    tick();
    const timer = setInterval(tick, 250);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [end, onEnd]);
  const left = timeLeft(test, now);
  const cfg = test.config.timer;
  if (left === null || cfg.kind === "off") return null;
  const seconds = Math.min(cfg.seconds, Math.ceil(left / 1000));
  const share = seconds / cfg.seconds;
  const tone = share <= 0.1 || seconds <= 5 ? "bg-bad-soft text-bad-ink" : share <= 0.25 ? "bg-warn-soft text-warn-ink" : "bg-well text-ink2";
  return (
    <span role="timer" aria-label="Time left" className={cx("inline-flex h-9 items-center gap-1.5 rounded-[10px] px-2.5 font-semibold transition-colors duration-300", tone)}>
      <TimerIcon size={18} aria-hidden />
      <Flow value={seconds} format={clock} />
    </span>
  );
}
