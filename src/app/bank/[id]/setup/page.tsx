"use client";
import { useLiveQuery } from "dexie-react-hooks";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { BottomBar, Button, Card, cx, LinkButton, Missing, Notice, NumberField, Page, plural, Segmented, Skeleton, Toggle } from "@/components/ui";
import { bankQuestions, createTest, db } from "@/lib/db";
import { isUsable, type TestConfig, type Timer } from "@/lib/quiz/engine";
import { DEFAULT_CONFIG, loadConfig, rememberConfig } from "@/lib/start";
import type { Question } from "@/lib/types";

export default function Setup() {
  const { id } = useParams<{ id: string }>();
  const data = useLiveQuery(async () => ({ bank: await db.banks.get(id), questions: await bankQuestions(id) }), [id]);
  if (!data) return <Skeleton />;
  if (!data.bank) return <Missing what="question set" />;
  const pool = data.questions.filter(isUsable);
  if (!pool.length)
    return (
      <Page title={data.bank.name}>
        <Notice tone="warn" title="No question has an answer yet" actions={<LinkButton href={`/bank/${id}/review`}>Check the questions</LinkButton>}>
          Tap the correct option on at least one question, then come back.
        </Notice>
      </Page>
    );
  return <Form id={id} name={data.bank.name} pool={pool} waiting={data.questions.length - pool.length} />;
}

const chip = (on: boolean) => cx("press min-h-11 min-w-14 flex-1 rounded-[11px] px-3 font-medium tabular-nums", on ? "bg-accent-soft text-accent-ink shadow-[inset_0_0_0_2px_var(--accent-ink)]" : "bg-card text-ink2 shadow-[inset_0_0_0_2px_var(--edge)] hover:text-ink");

function Form({ id, name, pool, waiting }: { id: string; name: string; pool: Question[]; waiting: number }) {
  const router = useRouter();
  const max = pool.length;
  const [c, setC] = useState<TestConfig>(() => ({ ...DEFAULT_CONFIG, ...loadConfig() }));
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<TestConfig>) => setC({ ...c, ...patch });
  const count = Math.min(c.count, max);
  const setTimer = (kind: Timer["kind"]) => set({ timer: kind === "off" ? { kind } : kind === "total" ? { kind, seconds: Math.max(60, Math.ceil(count * 0.75) * 60) } : { kind, seconds: 45 } });

  const start = async () => {
    setBusy(true);
    rememberConfig(c);
    router.push(`/test/${await createTest(name, id, pool, { ...c, count })}`);
  };

  return (
    <Page title={name}>
      <div className="space-y-5">
        <Card className="p-5">
          <h2 className="mb-3 text-lg">How many questions</h2>
          {max > 10 && <div className="flex flex-wrap gap-2">
            {[10, 20, 50].filter((n) => n < max).map((n) => (
              <button key={n} type="button" aria-pressed={count === n} className={chip(count === n)} onClick={() => set({ count: n })}>
                {n}
              </button>
            ))}
            <button type="button" aria-pressed={count === max} className={chip(count === max)} onClick={() => set({ count: max })}>
              All {max}
            </button>
          </div>}
          <NumberField className={max > 10 ? "mt-3" : ""} label={max > 10 ? "Or choose a number" : `Out of ${max} in this set`} value={count} min={1} max={max} onChange={(n) => set({ count: n })} />
          {waiting > 0 && (
            <p className="mt-2 flex flex-wrap items-center justify-between gap-x-4 text-[15px] text-warn-ink">
              {plural(waiting, "question")} left out: no answer yet.
              <LinkButton href={`/bank/${id}/review`} variant="quiet" className="-mx-4">
                Check them
              </LinkButton>
            </p>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 text-lg">When to see the answers</h2>
          <Segmented label="When to see the answers" value={c.mode} onChange={(mode) => set({ mode })} options={[{ value: "practice", label: "Practice" }, { value: "exam", label: "Exam" }]} />
          <p key={c.mode} className="settle mt-3 text-[15px] text-ink2">
            {c.mode === "practice" ? "See correct or incorrect after every question." : "Results stay hidden until you submit."}
          </p>
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 text-lg">Timer</h2>
          <Segmented label="Timer" value={c.timer.kind} onChange={setTimer} options={[{ value: "off", label: "Off" }, { value: "total", label: "Whole test" }, { value: "each", label: "Per question" }]} />
          {c.timer.kind === "total" && <NumberField className="settle mt-3" label="Time for the test" unit="min" value={Math.round(c.timer.seconds / 60)} min={1} max={600} onChange={(n) => set({ timer: { kind: "total", seconds: n * 60 } })} />}
          {c.timer.kind === "each" && (
            <>
              <NumberField className="settle mt-3" label="Time per question" unit="sec" value={c.timer.seconds} min={5} max={900} onChange={(n) => set({ timer: { kind: "each", seconds: n } })} />
              <p className="mt-2 text-[15px] text-ink2">You cannot go back to an earlier question.</p>
            </>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="mb-1 text-lg">Marks</h2>
          <NumberField label="For a correct answer" value={c.marks} min={0.25} max={100} step={0.01} onChange={(marks) => set({ marks })} />
          <NumberField className="mt-2" label="Taken off for an incorrect one" value={c.negative} min={0} max={100} step={0.01} onChange={(negative) => set({ negative })} />
        </Card>

        <Card className="px-5 py-3">
          <h2 className="sr-only">Order</h2>
          <Toggle label="Shuffle questions" checked={c.shuffleQuestions} onChange={(v) => set({ shuffleQuestions: v })} />
          <Toggle label="Shuffle options" checked={c.shuffleOptions} onChange={(v) => set({ shuffleOptions: v })} />
        </Card>
      </div>
      <BottomBar>
        <LinkButton href={`/bank/${id}/review`} variant="quiet">
          Questions
        </LinkButton>
        <Button variant="primary" busy={busy} className="min-h-12 flex-1" onClick={start}>
          Start {plural(count, "question")}
        </Button>
      </BottomBar>
    </Page>
  );
}
