"use client";
import { useLiveQuery } from "dexie-react-hooks";
import { useReducedMotion } from "motion/react";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AnswerCard } from "@/components/answers";
import { Flow } from "@/components/flow";
import { Button, Card, cx, LinkButton, Missing, Page, plural, Segmented, Skeleton } from "@/components/ui";
import { asQuestions, db } from "@/lib/db";
import { outcome, score, type Outcome, type Test } from "@/lib/quiz/engine";
import { clock, startPractice } from "@/lib/start";

export default function ResultPage() {
  const { id } = useParams<{ id: string }>();
  const test = useLiveQuery(async () => (await db.tests.get(id)) ?? null, [id]);
  if (test === undefined) return <Skeleton />;
  if (test === null || test.status !== "done") return <Missing what="result" />;
  return <Result key={id} test={test} />;
}

type Filter = "all" | Outcome;
const PAGE = 25;

function Result({ test }: { test: Test }) {
  const router = useRouter();
  const s = score(test);
  const [filter, setFilter] = useState<Filter>(s.incorrect ? "incorrect" : "all");
  const [show, setShow] = useState(PAGE);
  // The celebration belongs to finishing, not to opening an old score.
  const [justDone] = useState(() => Date.now() - (test.finishedAt ?? 0) < 15_000);
  const list = test.items.map((item, i) => ({ item, n: i + 1 })).filter((x) => filter === "all" || outcome(x.item) === filter);
  const wrong = test.items.filter((i) => outcome(i) === "incorrect");
  const seconds = ((test.finishedAt ?? test.startedAt) - test.startedAt) / 1000;
  const bankLeft = useLiveQuery(async () => !!test.bankId && !!(await db.banks.get(test.bankId)), [test.bankId]);

  return (
    <Page title={test.timedOut ? "Time is up" : "Your score"}>
      {justDone && s.percent >= 80 && <Confetti />}
      <Card className="p-5 sm:p-6">
        <div className="flex items-center gap-5 sm:gap-8">
          <Ring percent={s.percent} animate={justDone} />
          <div className="min-w-0">
            <p className="truncate text-[15px] text-ink2">{test.title}</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums" data-testid="marks">
              {s.marks} out of {s.total}
            </p>
            <p className="mt-1 text-[15px] text-ink2 tabular-nums">
              Took {clock(seconds)}
              {s.incorrect > 0 && test.config.negative > 0 && `, ${Math.round(s.incorrect * test.config.negative * 100) / 100} marks taken off`}
            </p>
          </div>
        </div>
        <dl className="mt-6 flex text-center">
          {(
            [
              ["Correct", s.correct, "text-good-ink"],
              ["Incorrect", s.incorrect, "text-bad-ink"],
              ["Skipped", s.skipped, "text-ink2"],
            ] as const
          ).map(([label, n, tone], i) => (
            <div key={label} className={cx("flex flex-1 flex-col-reverse", i > 0 && "shadow-[-1px_0_0_var(--hair)]")}>
              <dt className="text-[13px] text-ink3">{label}</dt>
              <dd className={cx("text-2xl font-semibold tabular-nums", tone)}>{n}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <div className="mt-6 flex flex-wrap gap-4 [&>*]:flex-1 [&>*]:whitespace-nowrap">
        {wrong.length > 0 && (
          <Button variant="primary" className="min-h-12" onClick={async () => router.push(`/test/${await startPractice(`${test.title}, retry`, test.bankId, asQuestions(wrong), test.config)}`)}>
            Retry {plural(wrong.length, "incorrect question")}
          </Button>
        )}
        {bankLeft && (
          <LinkButton href={`/bank/${test.bankId}/setup`} variant={wrong.length ? "secondary" : "primary"} className="min-h-12">
            Take a new test
          </LinkButton>
        )}
      </div>

      <h2 className="on-water mt-10 mb-3 text-xl">Answers</h2>
      <Segmented<Filter>
        label="Which answers to show"
        className="mb-4"
        value={filter}
        onChange={(v) => {
          setFilter(v);
          setShow(PAGE);
        }}
        options={(["all", "incorrect", "correct", "skipped"] as Filter[]).filter((f) => f === "all" || s[f as Outcome] > 0).map((f) => ({ value: f, label: f[0].toUpperCase() + f.slice(1) }))}
      />
      <ol className="space-y-5">
        {list.slice(0, show).map(({ item, n }) => (
          <li key={n}>
            <AnswerCard item={item} n={n} />
          </li>
        ))}
      </ol>
      {list.length > show && (
        <Button className="mt-4 w-full" onClick={() => setShow(show + PAGE)}>
          Show {Math.min(PAGE, list.length - show)} more
        </Button>
      )}
    </Page>
  );
}

function Ring({ percent, animate }: { percent: number; animate: boolean }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(animate && !reduce ? 0 : percent);
  useEffect(() => {
    const t = setTimeout(() => setShown(percent), 120);
    return () => clearTimeout(t);
  }, [percent]);
  const tone = percent >= 60 ? "text-good" : percent >= 35 ? "text-warn" : "text-bad";
  return (
    <div className="relative grid size-28 shrink-0 place-items-center sm:size-32">
      <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" fill="none" strokeWidth="9" aria-hidden>
        <circle cx="50" cy="50" r="45" className="stroke-well" />
        {percent > 0 && <circle cx="50" cy="50" r="45" pathLength={100} strokeLinecap="round" stroke="currentColor" className={cx(tone, "transition-[stroke-dasharray] duration-1000 ease-spring")} strokeDasharray={`${shown} 100`} style={{ opacity: shown ? 1 : 0 }} />}
      </svg>
      <Flow value={shown} format={(v) => `${v}%`} className="text-2xl font-semibold tracking-tight sm:text-[28px]" />
    </div>
  );
}

const COLOURS = ["var(--accent)", "var(--good)", "var(--warn)", "var(--bad)"];
function Confetti() {
  const reduce = useReducedMotion();
  const [bits] = useState(() => Array.from({ length: 36 }, (_, i) => ({ left: Math.random() * 100, dx: (Math.random() - 0.5) * 160, spin: Math.random() * 900 - 450, delay: Math.random() * 500, time: 1700 + Math.random() * 1100, colour: COLOURS[i % 4] })));
  if (reduce) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-30 overflow-hidden" aria-hidden>
      {bits.map((b, i) => (
        <span key={i} className="absolute top-0 h-3 w-1.5 rounded-[2px]" style={{ left: `${b.left}%`, background: b.colour, "--dx": `${b.dx}px`, "--spin": `${b.spin}deg`, animation: `confetti ${b.time}ms cubic-bezier(.2,.5,.6,1) ${b.delay}ms both` } as React.CSSProperties} />
      ))}
    </div>
  );
}
