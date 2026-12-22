"use client";
import { useLiveQuery } from "dexie-react-hooks";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { OptionFace } from "@/components/option-row";
import { BottomBar, Button, Card, cx, LinkButton, Page, plural, Segmented, Skeleton } from "@/components/ui";
import { asQuestions, db } from "@/lib/db";
import { CLEARED_AFTER, isRepeated } from "@/lib/quiz/engine";
import { startPractice } from "@/lib/start";

export default function Mistakes() {
  const router = useRouter();
  const data = useLiveQuery(async () => ({ all: await db.mistakes.toArray(), banks: new Map((await db.banks.toArray()).map((b) => [b.id, b.name])) }), []);
  const [level, setLevel] = useState<"2" | "3">("2");
  const [bank, setBank] = useState("");
  const [busy, setBusy] = useState(false);
  if (!data) return <Skeleton />;

  const repeated = data.all.filter(isRepeated).sort((a, b) => b.wrong - a.wrong || b.lastWrongAt - a.lastWrongAt);
  const once = data.all.filter((m) => m.wrong === 1 && m.streak === 0).length;
  const banks = [...new Set(repeated.map((m) => m.bankId))];
  const inBank = repeated.filter((m) => !bank || m.bankId === bank);
  const list = inBank.filter((m) => m.wrong >= Number(level));

  if (!repeated.length)
    return (
      <Page title="No repeated mistakes">
        <p className="mb-6 text-ink2">
          A question appears here after you get it wrong twice.
          {once > 0 && ` ${plural(once, "question has", "questions have")} one mistake so far.`}
        </p>
        <LinkButton href="/" variant="primary">
          Choose a question set
        </LinkButton>
      </Page>
    );

  return (
    <Page title="Repeated mistakes">
      <p className="glass-strong w-fit max-w-full rounded-lg px-3 py-1.5 shadow-[0_0_0_2px_var(--edge)] mb-5 text-[15px] text-ink">Get a question right {CLEARED_AFTER} times in a row to clear it.</p>
      <Segmented label="How many mistakes" className="mb-3" value={level} onChange={setLevel} options={[{ value: "2", label: `2 or more (${inBank.length})` }, { value: "3", label: `3 or more (${inBank.filter((m) => m.wrong >= 3).length})` }]} />
      {banks.length > 1 && (
        <select aria-label="Question set" value={bank} onChange={(e) => setBank(e.target.value)} className="mb-3 h-11 w-full rounded-[11px] bg-card px-3 text-ink shadow-[0_0_0_2px_var(--edge)]">
          <option value="">All question sets</option>
          {banks.map((b) => (
            <option key={b} value={b}>
              {data.banks.get(b) ?? "Deleted set"}
            </option>
          ))}
        </select>
      )}
      {list.length === 0 && <p className="glass-strong w-fit max-w-full rounded-lg px-3 py-1.5 shadow-[0_0_0_2px_var(--edge)] my-6 text-[15px] text-ink">No question here has 3 mistakes yet.</p>}
      <ul className="space-y-5 pb-24">
        {list.map((m) => (
          <li key={m.key}>
            <Card strong className="p-4 sm:p-5">
              <div className="mb-3 flex items-start gap-3">
                <p className="min-w-0 flex-1 font-medium break-words whitespace-pre-line">{m.text}</p>
                <span className={cx("shrink-0 rounded-lg px-2 py-0.5 text-[13px] font-semibold tabular-nums", m.wrong >= 3 ? "bg-bad-soft text-bad-ink" : "bg-warn-soft text-warn-ink")}>Incorrect {m.wrong} times</span>
              </div>
              <div className="space-y-2">
                {m.answer.map((a) => (
                  <OptionFace key={a} index={a} text={m.options[a]} state="correct" note="Correct answer" />
                ))}
              </div>
              {m.explanation && <p className="mt-3 text-[15px] break-words text-ink2">{m.explanation}</p>}
              {m.streak > 0 && <p className="mt-3 text-[15px] text-good-ink">Right last time. One more clears it.</p>}
            </Card>
          </li>
        ))}
      </ul>
      {list.length > 0 && (
        <div className="max-md:[&>div]:bottom-[calc(72px+env(safe-area-inset-bottom))]">
          <BottomBar>
            <Button
              variant="primary"
              busy={busy}
              className="min-h-12 flex-1"
              onClick={async () => {
                setBusy(true);
                router.push(`/test/${await startPractice("Repeated mistakes", null, asQuestions(list))}`);
              }}
            >
              Practise {plural(list.length, "question")}
            </Button>
          </BottomBar>
        </div>
      )}
    </Page>
  );
}
