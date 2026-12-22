"use client";
import { CheckCircle, CircleNotch, ClipboardText, FileArrowUp } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { saveBank } from "@/lib/db";
import { ExtractError, extractFiles, extractPasted, warmUp, type FileResult, type Progress } from "@/lib/extract";
import { when } from "@/lib/start";
import { SAMPLE } from "@/lib/sample";
import { Button, Card, cx, Notice, plural, Sheet } from "./ui";

interface Busy {
  names: string[];
  file: number;
  progress: Progress;
}
interface Problem {
  title: string;
  fix: string;
}

export function Upload() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");
  const [over, setOver] = useState(false);
  const working = useRef(false);

  async function save(name: string, r: FileResult) {
    if (!r.questions.length && !r.text.trim() && !r.images.length) throw new ExtractError("empty", "No text was found in this file.", "Upload a clearer copy, or copy the questions and paste them.");
    router.push(`/bank/${await saveBank(name, r)}/review`);
  }
  async function run(job: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setProblem(null);
    try {
      await job();
    } catch (e) {
      setBusy(null);
      if (e instanceof ExtractError) setProblem({ title: e.message, fix: e.fix });
      else {
        console.error(e);
        const full = (e as Error)?.name === "QuotaExceededError" || (e as { inner?: Error })?.inner?.name === "QuotaExceededError";
        setProblem(full ? { title: "This device is out of storage space.", fix: "Delete an old question set, then try again." } : { title: "Something went wrong while reading this file.", fix: "Try again. If it keeps failing, copy the questions and paste them." });
      }
    } finally {
      working.current = false;
    }
  }
  const open = (files: File[]) => {
    if (!files.length) return;
    void run(async () => {
      const names = files.map((f) => f.name);
      setBusy({ names, file: 0, progress: { step: "open" } });
      const r = await extractFiles(files, (progress, file) => setBusy({ names, file, progress }));
      const name = names[0].replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim() || "Questions";
      await save(files.length > 1 ? `${name} and ${files.length - 1} more` : name, r);
    });
  };

  // Drop a file anywhere on the page.
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });
  useEffect(() => {
    const isFile = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const drag = (e: DragEvent) => {
      if (!isFile(e)) return;
      e.preventDefault();
      setOver(true);
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setOver(false);
    };
    const drop = (e: DragEvent) => {
      if (!isFile(e)) return;
      e.preventDefault();
      setOver(false);
      openRef.current([...(e.dataTransfer?.files ?? [])]);
    };
    window.addEventListener("dragover", drag);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", drag);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);

  if (busy) return <Working {...busy} />;

  return (
    <div className="space-y-3">
      <Card className="p-3">
        <div className={cx("rounded-[10px] border-2 border-dashed px-4 py-6 text-center transition-colors duration-150 sm:py-8", over ? "border-accent-ink bg-accent-soft" : "border-edge")}>
        <p className="mb-4 font-medium">{over ? "Drop it to read the questions" : <><span className="[@media(hover:hover)]:hidden">Choose your question paper</span><span className="hidden [@media(hover:hover)]:inline">Drop your question paper here</span></>}</p>
        <input ref={input} type="file" multiple hidden data-testid="file" onChange={(e) => { open([...(e.target.files ?? [])]); e.target.value = ""; }} />
        <Button variant="primary" className="min-h-13 w-full text-base sm:w-auto sm:px-8" onClick={() => { warmUp(); input.current?.click(); }}>
          <FileArrowUp size={20} aria-hidden /> Upload a question file
        </Button>
        <p className="mt-4 font-mono text-[13px] text-ink2">PDF · Word · Excel · PPT · photos</p>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-2">
          <Button variant="quiet" className="flex-1" onClick={() => setPasting(true)}>
            <ClipboardText size={18} aria-hidden /> Paste text
          </Button>
          <Button variant="quiet" className="flex-1" onClick={() => void run(async () => save("Sample questions", await extractPasted(SAMPLE)))}>
            Try a sample
          </Button>
        </div>
      </Card>
      {problem && <Notice title={problem.title}>{problem.fix}</Notice>}
      <Sheet
        open={pasting}
        onOpenChange={setPasting}
        title="Paste questions"
        footer={
          <Button
            variant="primary"
            disabled={!text.trim()}
            onClick={() =>
              void run(async () => {
                setPasting(false);
                await save(`Pasted questions, ${when(Date.now())}`, await extractPasted(text));
              })
            }
          >
            Read questions
          </Button>
        }
      >
        <label htmlFor="paste" className="mb-2 block text-ink2">
          Any layout works, with the answers beside the questions or listed at the end.
        </label>
        <textarea
          id="paste"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={10}
          placeholder={"Which planet is known as the red planet?     C\nA Venus\nB Jupiter\nC Mars\nD Saturn"}
          className="w-full rounded-[11px] bg-card p-3 text-ink shadow-[inset_0_0_0_2px_var(--edge)] placeholder:text-ink3"
        />
      </Sheet>
    </div>
  );
}

function Working({ names, file, progress }: Busy) {
  const steps = [
    { id: "open", label: "Opening the file" },
    { id: "read", label: progress.of && progress.step === "read" ? `Reading page ${progress.done} of ${progress.of}` : "Reading the text" },
    ...(progress.step === "ocr" ? [{ id: "ocr", label: progress.of && progress.of > 1 ? `Reading the pictures, ${progress.done} of ${progress.of} pages` : "Reading the picture. This can take a minute" }] : []),
    { id: "sort", label: "Finding questions, options and answers" },
  ];
  const at = steps.findIndex((s) => s.id === progress.step);
  return (
    <Card className="p-5">
      <p className="mb-4 truncate font-semibold">{names.length > 1 ? `${names[file]} (${file + 1} of ${names.length})` : names[0]}</p>
      <ol className="space-y-3" aria-live="polite">
        {steps.map((s, i) => (
          <li key={s.id} className={cx("flex items-center gap-3", i > at && "text-ink3")}>
            {i < at ? <CheckCircle size={20} weight="fill" className="shrink-0 text-good" aria-label="Done" /> : i === at ? <CircleNotch size={20} className="shrink-0 animate-spin text-accent-ink" aria-hidden /> : <span className="size-5 shrink-0 rounded-full shadow-[inset_0_0_0_2px_var(--hair)]" />}
            <span className="tabular-nums">{s.label}</span>
          </li>
        ))}
      </ol>
      {!!progress.of && progress.of > 1 && (
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-well" aria-hidden>
          <div className="h-full rounded-full bg-accent transition-[width] duration-300 ease-spring" style={{ width: `${((progress.done ?? 0) / progress.of) * 100}%` }} />
        </div>
      )}
      <span className="sr-only">{plural(names.length, "file")}</span>
    </Card>
  );
}
