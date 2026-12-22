"use client";
import { ClockCounterClockwise, FishSimple, House, Moon, Pause, Repeat, Sun } from "@phosphor-icons/react";
import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { db } from "@/lib/db";
import { isRepeated } from "@/lib/quiz/engine";
import { cx, IconButton } from "./ui";

const LINKS = [
  { href: "/", label: "Home", Icon: House },
  { href: "/mistakes", label: "Mistakes", Icon: Repeat },
  { href: "/history", label: "History", Icon: ClockCounterClockwise },
];

export function Nav() {
  const path = usePathname();
  const repeats = useLiveQuery(() => db.mistakes.filter(isRepeated).count(), []) ?? 0;
  if (path.startsWith("/test/")) return null;
  const hasAction = path.startsWith("/bank/"); // these pages keep their own button at the bottom
  const items = LINKS.map(({ href, label, Icon }) => {
    const on = href === "/" ? path === "/" || path.startsWith("/bank/") : path.startsWith(href) || (href === "/history" && path.startsWith("/result/"));
    return { href, label, Icon, on, badge: href === "/mistakes" ? repeats : 0 };
  });
  return (
    <>
      <header className="mx-auto max-w-2xl px-4 pt-4 sm:px-6">
        <div className="glass flex h-14 items-center justify-between rounded-2xl pr-1.5 pl-4 shadow-card">
        <Link href="/" className="-mx-2 inline-flex min-h-11 items-center rounded-lg px-2 font-[family-name:var(--font-display)] text-[17px] font-extrabold tracking-tight">
          MCQ Quizer
        </Link>
        <div className="flex items-center gap-1">
          <nav aria-label="Main" className="hidden md:flex">
            {items.map(({ href, label, Icon, on, badge }) => (
              <Link key={href} href={href} aria-current={on ? "page" : undefined} className={cx("press inline-flex min-h-11 items-center gap-2 rounded-[11px] px-3 text-[15px] font-medium hover:bg-well", on ? "text-accent-ink" : "text-ink2")}>
                <Icon size={18} aria-hidden /> {label}
                {badge > 0 && <Count n={badge} />}
              </Link>
            ))}
          </nav>
          <FishButton />
          <ThemeButton />
        </div>
        </div>
      </header>
      {!hasAction && (
        <nav aria-label="Main" className="glass-strong fixed inset-x-4 bottom-[max(16px,env(safe-area-inset-bottom))] z-20 flex rounded-2xl shadow-card md:hidden">
          {items.map(({ href, label, Icon, on, badge }) => (
            <Link key={href} href={href} aria-current={on ? "page" : undefined} className={cx("relative flex min-h-15 flex-1 flex-col items-center justify-center gap-1 text-[13px] font-medium", on ? "text-accent-ink" : "text-ink3")}>
              <span className="relative">
                <Icon size={22} aria-hidden />
                {badge > 0 && (
                  <span className="absolute -top-2 left-4">
                    <Count n={badge} />
                  </span>
                )}
              </span>
              {label}
            </Link>
          ))}
        </nav>
      )}
    </>
  );
}

const Count = ({ n }: { n: number }) => (
  <span className="inline-grid h-[18px] min-w-[18px] place-items-center rounded-full bg-bad-soft px-1 text-[12px] leading-none font-semibold text-bad-ink tabular-nums">
    {n > 99 ? "99+" : n}
    <span className="sr-only"> repeated</span>
  </span>
);

const watch = (cb: () => void) => {
  const o = new MutationObserver(cb);
  o.observe(document.documentElement, { attributeFilter: ["data-theme", "data-fish"] });
  return () => o.disconnect();
};
const remember = (key: "theme" | "fish", value: string) => {
  document.documentElement.dataset[key] = value;
  try {
    localStorage.setItem(key, value);
  } catch {}
};
// Light blue water is the look the owner chose, so dark is only ever picked by hand.
const isDark = () => document.documentElement.dataset.theme === "dark";
const isStill = () => document.documentElement.dataset.fish === "off";

function ThemeButton() {
  const dark = useSyncExternalStore(watch, isDark, () => false);
  return (
    <IconButton
      label={dark ? "Use light colours" : "Use dark colours"}
      onClick={() => remember("theme", dark ? "light" : "dark")}
    >
      {dark ? <Sun size={20} /> : <Moon size={20} />}
    </IconButton>
  );
}

/** Moving backgrounds need an off switch: some people cannot read over one, and it saves battery. */
function FishButton() {
  const still = useSyncExternalStore(watch, isStill, () => false);
  return (
    <IconButton label={still ? "Let the fish swim" : "Pause the fish"} onClick={() => remember("fish", still ? "on" : "off")}>
      {still ? <FishSimple size={20} /> : <Pause size={20} />}
    </IconButton>
  );
}
