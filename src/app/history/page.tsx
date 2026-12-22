"use client";
import { DownloadSimple, UploadSimple } from "@phosphor-icons/react";
import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import { useRef, useState } from "react";
import { useToast } from "@/components/toast";
import { Button, Card, cx, LinkButton, Notice, Page, plural, Skeleton } from "@/components/ui";
import { db, exportBackup, importBackup } from "@/lib/db";
import { score } from "@/lib/quiz/engine";
import { when } from "@/lib/start";

export default function History() {
  const tests = useLiveQuery(async () => (await db.tests.where("status").equals("done").toArray()).sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0)), []);
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const toast = useToast();
  if (!tests) return <Skeleton />;

  const save = async () => {
    const url = URL.createObjectURL(await exportBackup());
    const a = document.createElement("a");
    a.href = url;
    a.download = `mcq-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const load = async (f?: File) => {
    if (!f) return;
    setError("");
    try {
      toast(`${plural(await importBackup(f), "question set")} restored`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The backup could not be read.");
    }
  };

  return (
    <Page title={tests.length ? "Past scores" : "No finished tests yet"}>
      {tests.length ? (
        <ul className="space-y-5">
          {tests.map((t) => {
            const s = score(t);
            return (
              <li key={t.id}>
                <Link href={`/result/${t.id}`} className="block rounded-2xl">
                  <Card className="flex items-center gap-4 p-4 transition-colors duration-150 hover:bg-card">
                    <span className={cx("w-16 shrink-0 text-xl font-semibold tracking-tight tabular-nums", s.percent >= 60 ? "text-good-ink" : s.percent >= 35 ? "text-warn-ink" : "text-bad-ink")}>{Math.round(s.percent)}%</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{t.title}</span>
                      <span className="block text-[15px] text-ink3 tabular-nums">
                        {s.marks} out of {s.total}, {when(t.finishedAt ?? t.startedAt)}
                      </span>
                    </span>
                  </Card>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <LinkButton href="/" variant="primary">
          Choose a question set
        </LinkButton>
      )}

      <Card className="mt-10 p-5">
      <h2 className="mb-2 text-lg">Backup</h2>
      <p className="mb-4 text-ink2">Everything is saved in this browser only. Clearing browser data deletes it. A backup file also moves it to another device.</p>
      <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => { void load(e.target.files?.[0]); e.target.value = ""; }} />
      <div className="flex flex-wrap gap-2">
        <Button onClick={save}>
          <DownloadSimple size={18} aria-hidden /> Save a backup
        </Button>
        <Button variant="quiet" onClick={() => input.current?.click()}>
          <UploadSimple size={18} aria-hidden /> Restore a backup
        </Button>
      </div>
      </Card>
      {error && (
        <div className="mt-4">
          <Notice title="Nothing was restored">{error}</Notice>
        </div>
      )}
    </Page>
  );
}
