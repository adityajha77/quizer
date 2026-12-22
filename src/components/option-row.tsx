"use client";
import { Check, X } from "@phosphor-icons/react";
import { cx, LETTERS } from "./ui";

export type OptionState = "idle" | "chosen" | "correct" | "incorrect" | "missed" | "dim";

const box: Record<OptionState, string> = {
  idle: "bg-card shadow-[inset_0_0_0_2px_var(--edge)] hover:bg-accent-soft",
  chosen: "bg-accent-soft text-accent-ink shadow-[inset_0_0_0_2px_var(--accent-ink)]",
  correct: "bg-good-soft text-good-ink shadow-[inset_0_0_0_2px_var(--good)]",
  missed: "bg-good-soft text-good-ink shadow-[inset_0_0_0_2px_var(--good)]",
  incorrect: "bg-bad-soft text-bad-ink shadow-[inset_0_0_0_2px_var(--bad)]",
  dim: "bg-card text-ink3 shadow-[inset_0_0_0_2px_var(--hair)]",
};
const badge: Record<OptionState, string> = {
  idle: "bg-well text-ink2",
  dim: "bg-well text-ink3",
  chosen: "bg-accent text-white",
  correct: "bg-good text-card",
  missed: "bg-good text-card",
  incorrect: "bg-bad text-card",
};
const SAY: Partial<Record<OptionState, string>> = { correct: "Correct", missed: "Correct answer", incorrect: "Incorrect" };

/** The answer state is shown by colour, an icon and a word, so colour is never the only sign. */
export function OptionFace({ index, text, state, note, animate }: { index: number; text: string; state: OptionState; note?: string; animate?: boolean }) {
  const say = SAY[state];
  return (
    <span className={cx("flex min-h-14 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-[background-color,box-shadow,color] duration-200", box[state], animate && state === "incorrect" && "shake")}>
      <span className={cx("grid size-8 shrink-0 place-items-center rounded-lg text-[15px] font-semibold transition-colors duration-200", badge[state])}>
        {state === "correct" || state === "missed" ? <Tick animate={animate} /> : state === "incorrect" ? <X size={18} weight="bold" aria-hidden /> : LETTERS[index]}
      </span>
      <span className="min-w-0 flex-1 break-words">{text}</span>
      {say && <span className="shrink-0 text-[13px] font-semibold">{note ?? say}</span>}
    </span>
  );
}

function Tick({ animate }: { animate?: boolean }) {
  if (!animate) return <Check size={18} weight="bold" aria-hidden />;
  return (
    <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path className="draw" pathLength={1} d="M4.5 10.5l3.7 3.7 7.3-8" />
    </svg>
  );
}
