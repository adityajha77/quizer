"use client";
import { CheckCircle, PencilSimple, Plus, Trash, Warning, X } from "@phosphor-icons/react";
import { useLiveQuery } from "dexie-react-hooks";
import { AnimatePresence, motion } from "motion/react";
import { useParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useToast } from "@/components/toast";
import { BottomBar, Button, Card, cx, IconButton, LETTERS, LinkButton, Missing, Notice, Page, plural, Segmented, Sheet, Skeleton } from "@/components/ui";
import { bankQuestions, db, deleteQuestions, replaceQuestions, restoreQuestions, saveQuestion } from "@/lib/db";
import { AiError, aiEnabled, readWithAi } from "@/lib/extract/ai-client";
import { looksWeak } from "@/lib/extract/pipeline";
import { newId } from "@/lib/id";
import { isUsable } from "@/lib/quiz/engine";
import type { Flag, Question } from "@/lib/types";

const FLAG_TEXT: Record<Flag, string> = {
  "no-answer": "No answer found in the file. Tap the correct option.",
  "few-options": "Fewer than two options were found.",
  "answer-guess": "The answer was hard to read. Check it.",
  "missing-option": "An option seems to be missing.",
  "no-text": "The question text is missing.",
  duplicate: "This question appears more than once.",
  reworded: "The wording may differ from the file.",
  image: "This question may need a picture from the file.",
};
const PAGE = 30;
/** How long a settled card stays, so the green answer is seen before the card leaves. */
const LINGER = 700;

export default function Review() {
  const { id } = useParams<{ id: string }>();
  const bank = useLiveQuery(async () => (await db.banks.get(id)) ?? null, [id]);
  const questions = useLiveQuery(() => bankQuestions(id), [id]);
  const toast = useToast();
  // Did this set have anything to check when the page opened? Decides whether the tabs show at all.
  const [hadDoubts, setHadDoubts] = useState<boolean | null>(null);
  const [lingering, setLingering] = useState<Set<string>>(new Set());
  const timers = useRef(new Map<string, { before: Question; timer: number }>());
  const rows = useRef<HTMLOListElement>(null);
  const [view, setView] = useState<"check" | "all">("check");
  const [show, setShow] = useState(PAGE);
  const [editing, setEditing] = useState<Question | null>(null);

  useEffect(() => {
    const all = timers.current;
    return () => all.forEach((t) => clearTimeout(t.timer));
  }, []);

  if (questions && hadDoubts === null) {
    const some = questions.some((q) => q.flags.length);
    setHadDoubts(some);
    if (!some) setView("all");
  }

  if (bank === undefined || !questions || hadDoubts === null) return <Skeleton />;
  if (bank === null) return <Missing what="question set" />;

  const ready = questions.filter(isUsable).length;
  const list = view === "check" ? questions.filter((q) => q.flags.length || lingering.has(q.id)) : questions;
  const left = questions.filter((q) => q.flags.length).length;

  const remove = async (list: Question[]) => {
    await deleteQuestions(id, list.map((q) => q.id));
    toast(`${plural(list.length, "question")} deleted`, { label: "Undo", run: () => void restoreQuestions(id, list) });
  };
  /** Saves a settled question, shows the result for a moment, then lets the card leave the "To check" list. */
  const settle = async (q: Question, next: Question, save: (q: Question) => Promise<void>) => {
    if (view === "all") return save(next);
    const pending = timers.current.get(q.id);
    clearTimeout(pending?.timer);
    const before = pending?.before ?? q;
    const timer = window.setTimeout(() => {
      timers.current.delete(q.id);
      const row = rows.current?.querySelector<HTMLElement>(`[data-q="${q.id}"]`);
      // Keyboard users keep their place in the list.
      if (row?.contains(document.activeElement)) ((row.nextElementSibling ?? row.previousElementSibling) as HTMLElement | null)?.focus({ preventScroll: true });
      setLingering((s) => new Set([...s].filter((x) => x !== q.id)));
    }, LINGER);
    timers.current.set(q.id, { before, timer });
    setLingering((s) => new Set(s).add(q.id));
    await save(next);
    toast(`Question ${questions.findIndex((x) => x.id === q.id) + 1} checked`, { label: "Undo", run: () => void restoreQuestions(id, [before]) });
  };
  const pick = (q: Question, i: number) => {
    // Several correct answers: each tap changes one, and "Looks right" finishes.
    if (q.answer.length > 1) return void saveQuestion({ ...q, answer: q.answer.includes(i) ? q.answer.filter((a) => a !== i) : [...q.answer, i].sort() }, q.flags);
    const next = { ...q, answer: [i] };
    // A repeated question or one that needs a picture still has a doubt that an answer does not settle.
    if (q.flags.some((f) => f === "duplicate" || f === "image") || q.options.length < 2 || !q.text) return void saveQuestion(next);
    void settle(q, next, saveQuestion);
  };
  const confirm = (q: Question) => void settle(q, { ...q, flags: [] }, (x) => restoreQuestions(id, [x]));
  const add = () => setEditing({ id: newId(), bankId: id, order: (questions.at(-1)?.order ?? -1) + 1, text: "", options: ["", "", "", ""], answer: [], flags: [] });

  return (
    <Page title={questions.length ? `${plural(questions.length, "question")} found` : "No questions found"}>
      <p className="glass-strong w-fit max-w-full rounded-lg px-3 py-1.5 shadow-[0_0_0_2px_var(--edge)] -mt-2 mb-6 truncate text-[15px] text-ink">{bank.name}</p>
      {bank.usedOcr && questions.length > 0 && (
        <div className="mb-4">
          <Notice tone="warn" title="Read from a picture">
            Letters can be misread. Compare the answers with your paper before you start.
          </Notice>
        </div>
      )}
      <AiReader bankId={id} weak={looksWeak(questions)} onDone={() => setHadDoubts(null)} />

      {questions.length === 0 ? (
        <Notice tone="warn" title="The layout of this file could not be read" actions={<Button onClick={add}>Add a question by hand</Button>}>
          Copy the questions from the file and paste them on the home page, or upload a clearer copy.
        </Notice>
      ) : (
        <>
          {hadDoubts && (
            <Segmented
              label="Which questions to show"
              className="mb-4"
              value={view}
              onChange={(v) => {
                setView(v);
                setShow(PAGE);
              }}
              options={[
                { value: "check", label: `To check (${left})` },
                { value: "all", label: `All (${questions.length})` },
              ]}
            />
          )}
          <ol key={view} ref={rows}>
            <AnimatePresence initial={false}>
              {list.slice(0, show).map((q) => (
                <motion.li key={q.id} data-q={q.id} tabIndex={-1} className="pb-5 outline-none" exit={{ opacity: 0, height: 0, paddingBottom: 0, transition: { duration: 0.25, ease: [0.3, 0, 0.1, 1] } }}>
                  <Item q={q} n={questions.indexOf(q) + 1} onPick={(i) => pick(q, i)} onConfirm={() => confirm(q)} onEdit={() => setEditing(q)} onDelete={() => void remove([q])} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ol>
          {view === "check" && list.length === 0 && (
            <Card strong className="settle mb-5 p-4">
              <p className="flex items-center gap-2 font-semibold">
                <CheckCircle size={20} weight="fill" className="shrink-0 text-good-ink" aria-hidden /> Nothing left to check
              </p>
              <Button className="mt-3" onClick={() => setView("all")}>
                See all questions
              </Button>
            </Card>
          )}
          {list.length > show && (
            <Button className="mb-4 w-full" onClick={() => setShow(show + PAGE)}>
              Show {Math.min(PAGE, list.length - show)} more
            </Button>
          )}
          <Button className="w-full" onClick={add}>
            <Plus size={18} aria-hidden /> Add a question
          </Button>
          {bank.leftover.length > 0 && (
            <details className="glass mt-4 rounded-2xl px-4 py-1 text-[15px] text-ink2 shadow-card">
              <summary className="min-h-11 cursor-pointer rounded-lg py-2.5 text-ink3">{plural(bank.leftover.length, "line")} not used in any question</summary>
              <ul className="space-y-1 pb-4">
                {bank.leftover.map((l, i) => (
                  <li key={i} className="break-words">
                    {l}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}

      {ready > 0 ? (
        <BottomBar>
          <p className="flex-1 text-[15px] text-ink2 tabular-nums">
            {ready} of {questions.length} ready
          </p>
          <LinkButton href={`/bank/${id}/setup`} variant="primary" className="min-h-12 px-6">
            Set up the test
          </LinkButton>
        </BottomBar>
      ) : (
        <BottomBar>
          <LinkButton href="/" className="flex-1">
            Upload another file
          </LinkButton>
        </BottomBar>
      )}
      {editing && <Editor key={editing.id} q={editing} onClose={() => setEditing(null)} />}
    </Page>
  );
}

function Item({ q, n, onPick, onConfirm, onEdit, onDelete }: { q: Question; n: number; onPick: (i: number) => void; onConfirm: () => void; onEdit: () => void; onDelete: () => void }) {
  return (
    <Card strong className="p-4 [content-visibility:auto] [contain-intrinsic-size:auto_280px]">
      <div className="flex items-start gap-1">
        <p className="min-w-0 flex-1 py-2 font-medium break-words whitespace-pre-line">
          <span className="mr-2 text-ink3 tabular-nums">{n}.</span>
          {q.text || <span className="text-ink3">No question text</span>}
        </p>
        <IconButton label={`Edit question ${n}`} onClick={onEdit}>
          <PencilSimple size={18} />
        </IconButton>
        <IconButton label={`Delete question ${n}`} onClick={onDelete}>
          <Trash size={18} />
        </IconButton>
      </div>
      {q.flags.map((f) => (
        <p key={f} className="mb-1 flex items-start gap-2 text-[15px] text-warn-ink">
          <Warning size={18} className="mt-0.5 shrink-0" aria-hidden /> {FLAG_TEXT[f]}
        </p>
      ))}
      <div className="mt-2 space-y-1">
        {q.options.map((o, i) => {
          const on = q.answer.includes(i);
          return (
            <button key={i} type="button" aria-pressed={on} aria-label={`${LETTERS[i]}: ${o}. ${on ? "Correct answer" : "Set as the correct answer"}`} onClick={() => onPick(i)} className={cx("press flex min-h-11 w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left text-[15px]", on ? "bg-good-soft text-good-ink" : "text-ink2 hover:bg-well")}>
              <span className="w-4 shrink-0 font-semibold">{LETTERS[i]}</span>
              <span className="min-w-0 flex-1 break-words">{o}</span>
              {on && <CheckCircle size={20} weight="fill" className="shrink-0" aria-hidden />}
            </button>
          );
        })}
      </div>
      {q.flags.length > 0 && isUsable(q) && (
        <Button className="mt-3" onClick={onConfirm} aria-label={`Question ${n} looks right`}>
          Looks right
        </Button>
      )}
      {q.explanation && <p className="mt-2 px-3 text-[15px] break-words text-ink3">{q.explanation}</p>}
    </Card>
  );
}

const area = "w-full rounded-[11px] bg-card p-3 text-ink shadow-[inset_0_0_0_2px_var(--edge)]";

function Editor({ q, onClose }: { q: Question; onClose: () => void }) {
  const [text, setText] = useState(q.text);
  const [rows, setRows] = useState(() => (q.options.length ? q.options : ["", ""]).map((t, i) => ({ id: newId(), t, on: q.answer.includes(i) })));
  const [why, setWhy] = useState(q.explanation ?? "");
  const ids = useId();
  const filled = rows.filter((r) => r.t.trim());
  const missing = !text.trim() ? "Write the question." : filled.length < 2 ? "Write at least two options." : !filled.some((r) => r.on) ? "Tick the correct option." : null;
  const save = async () => {
    await saveQuestion({ ...q, text: text.trim(), options: filled.map((r) => r.t.trim()), answer: filled.flatMap((r, i) => (r.on ? [i] : [])), explanation: why.trim() || undefined });
    onClose();
  };
  return (
    <Sheet
      open
      onOpenChange={(v) => !v && onClose()}
      title={q.text ? "Edit question" : "Add a question"}
      footer={
        <Button variant="primary" onClick={save} disabled={!!missing}>
          {missing ?? "Save question"}
        </Button>
      }
    >
      <label htmlFor={`${ids}q`} className="mb-1 block text-[15px] text-ink2">
        Question
      </label>
      <textarea id={`${ids}q`} value={text} onChange={(e) => setText(e.target.value)} rows={3} className={area} />
      <fieldset className="mt-4">
        <legend className="mb-1 text-[15px] text-ink2">Options. Tick every correct one.</legend>
        <div className="space-y-2">
          {rows.map((r, i) => {
            const set = (patch: Partial<typeof r>) => setRows(rows.map((x) => (x.id === r.id ? { ...x, ...patch } : x)));
            return (
              <div key={r.id} className="flex items-center gap-1">
                <label className="grid size-11 shrink-0 place-items-center">
                  <input type="checkbox" checked={r.on} onChange={(e) => set({ on: e.target.checked })} aria-label={`Option ${LETTERS[i]} is correct`} className="size-5 accent-[var(--good)]" />
                </label>
                <input value={r.t} onChange={(e) => set({ t: e.target.value })} aria-label={`Option ${LETTERS[i]}`} className={cx(area, "h-11 min-w-0 flex-1 py-0")} />
                <IconButton label={`Remove option ${LETTERS[i]}`} disabled={rows.length <= 2} className="disabled:opacity-40" onClick={() => setRows(rows.filter((x) => x.id !== r.id))}>
                  <X size={18} />
                </IconButton>
              </div>
            );
          })}
        </div>
        {rows.length < 6 && (
          <Button variant="quiet" className="mt-1" onClick={() => setRows([...rows, { id: newId(), t: "", on: false }])}>
            <Plus size={18} aria-hidden /> Add option
          </Button>
        )}
      </fieldset>
      <label htmlFor={`${ids}e`} className="mt-4 mb-1 block text-[15px] text-ink2">
        Explanation (optional)
      </label>
      <textarea id={`${ids}e`} value={why} onChange={(e) => setWhy(e.target.value)} rows={2} className={area} />
    </Sheet>
  );
}

function AiReader({ bankId, weak, onDone }: { bankId: string; weak: boolean; onDone: () => void }) {
  const [enabled, setEnabled] = useState(false);
  const [work, setWork] = useState<{ done: number; of: number } | null>(null);
  const [problem, setProblem] = useState<{ title: string; fix: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const stop = useRef<AbortController | null>(null);
  const toast = useToast();
  useEffect(() => {
    if (weak) void aiEnabled().then(setEnabled);
  }, [weak]);
  useEffect(() => () => stop.current?.abort(), []);
  if (!enabled || (!weak && !work && !problem)) return null;

  const run = async () => {
    setAsking(false);
    setProblem(null);
    setWork({ done: 0, of: 1 });
    stop.current = new AbortController();
    try {
      const source = await db.sources.get(bankId);
      const list = await readWithAi(source ?? { bankId, text: "", images: [] }, (done, of) => setWork({ done, of }), stop.current.signal);
      if (!list.length) throw new AiError("The AI reader found no questions either.", "Upload a clearer copy, or add the questions by hand.");
      const old = await bankQuestions(bankId);
      await replaceQuestions(bankId, list);
      onDone();
      toast(`${plural(list.length, "question")} read`, { label: "Undo", run: () => void replaceQuestions(bankId, old).then(onDone) });
    } catch (e) {
      if (!stop.current.signal.aborted) setProblem(e instanceof AiError ? { title: e.message, fix: e.fix } : { title: "The AI reader could not be reached.", fix: "Check your connection and try again." });
    } finally {
      setWork(null);
    }
  };

  return (
    <div className="mb-4">
      {work ? (
        <Card className="p-4" aria-live="polite">
          <div className="flex items-center justify-between gap-4">
            <p className="tabular-nums">{work.of > 1 ? `Reading part ${Math.min(work.done + 1, work.of)} of ${work.of}` : "Reading the file"}</p>
            <Button variant="quiet" onClick={() => stop.current?.abort()}>
              Stop
            </Button>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-well" aria-hidden>
            <div className="h-full rounded-full bg-accent transition-[width] duration-500 ease-spring" style={{ width: `${Math.max(6, (work.done / work.of) * 100)}%` }} />
          </div>
        </Card>
      ) : (
        <Notice tone={problem ? "bad" : "warn"} title={problem?.title ?? "This file has an unusual layout"} actions={<Button onClick={() => setAsking(true)}>{problem ? "Try again" : "Read with AI"}</Button>}>
          {problem?.fix ?? "The AI reader can go through it again and may find more."}
        </Notice>
      )}
      <Sheet
        open={asking}
        onOpenChange={setAsking}
        title="Send this file to the AI reader?"
        footer={
          <>
            <Button onClick={() => setAsking(false)}>Keep it here</Button>
            <Button variant="primary" onClick={run}>
              Send and read
            </Button>
          </>
        }
      >
        <p className="text-ink2">The content of the file leaves this device and goes to Anthropic, the company behind the AI. The new questions replace the list on this page.</p>
      </Sheet>
    </div>
  );
}
