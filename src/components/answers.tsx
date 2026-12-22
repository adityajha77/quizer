"use client";
import { outcome, type TestItem } from "@/lib/quiz/engine";
import { OptionFace } from "./option-row";
import { Card } from "./ui";

const TONE = { correct: "bg-good-soft text-good-ink", incorrect: "bg-bad-soft text-bad-ink", skipped: "bg-well text-ink2" };
const NAME = { correct: "Correct", incorrect: "Incorrect", skipped: "Skipped" };

/** One finished question with the given and the correct answer. */
export function AnswerCard({ item, n }: { item: Pick<TestItem, "text" | "options" | "answer" | "given" | "explanation">; n: number }) {
  const r = outcome(item);
  return (
    <Card strong className="p-4 [contain-intrinsic-size:auto_320px] [content-visibility:auto] sm:p-5">
      <div className="mb-3 flex items-start gap-3">
        <p className="min-w-0 flex-1 font-medium break-words whitespace-pre-line">
          <span className="mr-2 text-ink3 tabular-nums">{n}.</span>
          {item.text}
        </p>
        <span className={`shrink-0 rounded-lg px-2 py-0.5 text-[13px] font-semibold ${TONE[r]}`}>{NAME[r]}</span>
      </div>
      <ul className="space-y-2">
        {item.options.map((o, i) => {
          const right = item.answer.includes(i);
          const mine = item.given.includes(i);
          return (
            <li key={i}>
              <OptionFace index={i} text={o} state={right ? (mine ? "correct" : "missed") : mine ? "incorrect" : "dim"} note={mine ? "Your answer" : "Correct answer"} />
            </li>
          );
        })}
      </ul>
      {item.explanation && <p className="mt-3 text-[15px] break-words text-ink2">{item.explanation}</p>}
    </Card>
  );
}
