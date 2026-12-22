"use client";
import { CaretRight, Play, Trash } from "@phosphor-icons/react";
import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import { useState } from "react";
import { Button, buttonClass, Card, IconButton, Page, plural, Sheet } from "@/components/ui";
import { Headline } from "@/components/headline";
import { Upload } from "@/components/upload";
import { db, deleteBank, type Bank } from "@/lib/db";
import { isUsable, score, timeLeft, type Test } from "@/lib/quiz/engine";
import { clock } from "@/lib/start";

export default function Home() {
  const banks = useLiveQuery(async () => {
    const list = await db.banks.orderBy("createdAt").reverse().toArray();
    return Promise.all(
      list.map(async (b) => {
        const tests = (await db.tests.where("bankId").equals(b.id).toArray()).filter((t) => t.status === "done");
        return { ...b, ready: await db.questions.where("bankId").equals(b.id).filter(isUsable).count(), best: tests.length ? Math.max(...tests.map((t) => score(t).percent)) : null };
      }),
    );
  }, []);
  const running = useLiveQuery(() => db.tests.where("status").equals("running").reverse().sortBy("startedAt"), []);
  const [removing, setRemoving] = useState<Bank | null>(null);

  return (
    <Page title={<Headline />}>
      <Upload />
      {!!running?.length && (
        <section className="mt-8" aria-labelledby="running">
          <h2 id="running" className="on-water mb-3 text-lg">
            Unfinished
          </h2>
          <div className="space-y-5">
            {running.map((t) => (
              <Running key={t.id} test={t} />
            ))}
          </div>
        </section>
      )}
      {!!banks?.length && (
        <section className="mt-8" aria-labelledby="sets">
          <h2 id="sets" className="on-water mb-3 text-lg">
            Your question sets
          </h2>
          <ul className="space-y-5">
            {banks.map((b) => (
              <li key={b.id}>
                <Card className="flex items-center gap-1 py-2 pr-2 pl-5">
                  <Link href={`/bank/${b.id}/${b.ready ? "setup" : "review"}`} className="group min-w-0 flex-1 rounded-lg py-2">
                    <span className="block truncate font-semibold">{b.name}</span>
                    <span className="block text-[15px] text-ink3 tabular-nums">
                      {plural(b.count, "question")}
                      {b.ready < b.count && <span className="text-warn-ink">, {b.count - b.ready} to check</span>}
                      {b.best !== null && `, best score ${b.best}%`}
                    </span>
                  </Link>
                  <IconButton label={`Delete ${b.name}`} onClick={() => setRemoving(b)}>
                    <Trash size={18} />
                  </IconButton>
                  <Link href={`/bank/${b.id}/${b.ready ? "setup" : "review"}`} tabIndex={-1} aria-hidden className="grid size-11 place-items-center text-ink3">
                    <CaretRight size={18} />
                  </Link>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Sheet
        open={!!removing}
        onOpenChange={(v) => !v && setRemoving(null)}
        title={`Delete ${removing?.name ?? ""}?`}
        footer={
          <>
            <Button onClick={() => setRemoving(null)}>Keep it</Button>
            <Button
              variant="danger"
              onClick={async () => {
                await deleteBank(removing!.id);
                setRemoving(null);
              }}
            >
              Delete set
            </Button>
          </>
        }
      >
        <p className="text-ink2">{`This removes its ${plural(removing?.count ?? 0, "question")} and repeated mistakes from this device. Past scores stay in History. It cannot be undone.`}</p>
      </Sheet>
    </Page>
  );
}

function Running({ test }: { test: Test }) {
  const [now] = useState(() => Date.now());
  const left = test.endsAt ? timeLeft(test, now) : null;
  const done = test.items.filter((i) => i.given.length).length;
  return (
    <Card className="flex items-center gap-4 py-3 pr-3 pl-5">
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{test.title}</p>
        <p className="text-[15px] text-ink3 tabular-nums">
          {done} of {test.items.length} answered
          {left !== null && (left > 0 ? `, ${clock(left / 1000)} left` : ", time is up")}
        </p>
      </div>
      <Link href={`/test/${test.id}`} className={buttonClass("secondary")}>
        <Play size={16} weight="fill" className="text-accent-ink" aria-hidden /> Resume
      </Link>
    </Card>
  );
}
