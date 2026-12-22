"use client";
import { CircleNotch, X } from "@phosphor-icons/react";
import { motion } from "motion/react";
import Link from "next/link";
import { Dialog, RadioGroup, Switch as RSwitch } from "radix-ui";
import { useId, useState, type ComponentProps, type ReactNode } from "react";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type Variant = "primary" | "secondary" | "quiet" | "danger";
const look: Record<Variant, string> = {
  primary: "sink bg-accent text-white shadow-control hover:bg-accent-hover",
  secondary: "sink bg-card text-ink shadow-control hover:bg-accent-soft",
  quiet: "press text-ink2 hover:bg-well hover:text-ink",
  danger: "sink bg-bad-soft text-bad-ink shadow-control hover:bg-card",
};
export const buttonClass = (variant: Variant = "secondary", extra = "") =>
  cx("inline-flex min-h-11 items-center justify-center gap-2 rounded-[11px] px-4 text-[15px] font-semibold select-none disabled:bg-well disabled:text-ink3 disabled:shadow-[0_0_0_2px_var(--field)]", look[variant], extra);

export function Button({ variant = "secondary", busy, className, children, ...rest }: ComponentProps<"button"> & { variant?: Variant; busy?: boolean }) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || busy} aria-busy={busy || undefined} className={buttonClass(variant, className)}>
      {busy && <CircleNotch size={18} className="animate-spin" aria-hidden />}
      {children}
    </button>
  );
}
export function LinkButton({ variant = "secondary", className, ...rest }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link {...rest} className={buttonClass(variant, className as string)} />;
}
export function IconButton({ label, className, ...rest }: ComponentProps<"button"> & { label: string }) {
  return <button type="button" aria-label={label} title={label} {...rest} className={cx("press inline-grid size-11 shrink-0 place-items-center rounded-[11px] text-ink2 hover:bg-well hover:text-ink", className)} />;
}

/** Frosted glass with a hard outline. Use strong where people read a lot, so fish behind it never get in the way. */
export const Card = ({ className, strong, ...rest }: ComponentProps<"div"> & { strong?: boolean }) => <div {...rest} className={cx("rounded-2xl shadow-card", strong ? "glass-strong" : "glass", className)} />;

export function Page({ title, aside, children, wide }: { title: ReactNode; aside?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <main className={cx("mx-auto w-full px-4 pt-6 pb-36 sm:px-6 md:pt-10", wide ? "max-w-5xl" : "max-w-2xl")}>
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="on-water min-w-0 text-[32px] break-words sm:text-[44px]">{title}</h1>
        {aside}
      </div>
      {children}
    </main>
  );
}

/** Two to four choices in a recessed well, with a raised knob that slides to the chosen one. */
export function Segmented<T extends string>({ label, value, onChange, options, className }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; className?: string }) {
  const id = useId();
  return (
    <RadioGroup.Root aria-label={label} value={value} onValueChange={(v) => onChange(v as T)} orientation="horizontal" className={cx("flex rounded-xl bg-card p-1 shadow-[0_0_0_2px_var(--edge)]", className)}>
      {options.map((o) => (
        <RadioGroup.Item key={o.value} value={o.value} className={cx("relative min-h-10 flex-1 rounded-lg px-1.5 text-[15px] font-medium transition-colors duration-150", o.value === value ? "text-ink" : "text-ink3 hover:text-ink2")}>
          {o.value === value && <motion.span layoutId={id} className="absolute inset-0 rounded-lg bg-accent-soft shadow-[inset_0_0_0_2px_var(--accent-ink)]" transition={{ type: "spring", stiffness: 400, damping: 40 }} />}
          <span className="relative">{o.label}</span>
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <div className="flex min-h-11 items-center justify-between gap-4">
      <label htmlFor={id} className="flex-1 cursor-pointer py-2">
        {label}
      </label>
      <RSwitch.Root id={id} checked={checked} onCheckedChange={onChange} className="relative h-7 w-12 shrink-0 rounded-full bg-field shadow-[0_0_0_2px_var(--edge)] transition-colors duration-150 before:absolute before:-inset-2 data-[state=checked]:bg-accent">
        <RSwitch.Thumb className="block size-6 translate-x-0.5 rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.3)] transition-transform duration-300 ease-spring data-[state=checked]:translate-x-[22px]" />
      </RSwitch.Root>
    </div>
  );
}

/** A number field that lets you clear it while typing and tidies the value when you leave. */
export function NumberField({ label, value, onChange, min, max, step = 1, unit, className }: { label: string; value: number; onChange: (n: number) => void; min: number; max: number; step?: number; unit?: string; className?: string }) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (s: string) => {
    const n = parseFloat(s.replace(",", "."));
    if (!Number.isFinite(n)) return;
    const snapped = step >= 1 ? Math.round(n) : Math.round(n * 100) / 100;
    onChange(Math.min(max, Math.max(min, snapped)));
  };
  return (
    <div className={cx("flex min-h-11 items-center justify-between gap-4", className)}>
      <label htmlFor={id}>{label}</label>
      <span className="flex items-center gap-2 text-ink3">
        <input
          id={id}
          inputMode={step < 1 ? "decimal" : "numeric"}
          value={draft ?? String(value)}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = parseFloat(e.target.value.replace(",", "."));
            if (n >= min && n <= max) commit(e.target.value);
          }}
          onBlur={(e) => {
            commit(e.target.value);
            setDraft(null);
          }}
          className="h-11 w-20 rounded-[11px] bg-card text-center text-ink tabular-nums shadow-[inset_0_0_0_2px_var(--edge)]"
        />
        {unit}
      </span>
    </div>
  );
}

/** A bottom sheet on phones, a centred dialog on larger screens. */
export function Sheet({ open, onOpenChange, title, children, footer }: { open: boolean; onOpenChange: (v: boolean) => void; title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay fixed inset-0 z-40 bg-[rgb(0_0_0/0.45)]" />
        <div className="pointer-events-none fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
          <Dialog.Content aria-describedby={undefined} className="sheet pointer-events-auto flex max-h-[90dvh] w-full flex-col rounded-t-[20px] bg-card shadow-pop outline-none sm:max-w-lg sm:rounded-[20px]">
            <div className="flex items-center justify-between gap-2 pt-3 pr-3 pb-1 pl-5">
              <Dialog.Title className="text-xl">{title}</Dialog.Title>
              <Dialog.Close asChild>
                <IconButton label="Close">
                  <X size={20} />
                </IconButton>
              </Dialog.Close>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-1 pb-5">{children}</div>
            {footer && <div className="flex gap-2 px-5 pt-3 pb-[max(20px,env(safe-area-inset-bottom))] shadow-[0_-1px_0_var(--hair)] [&>*]:flex-1">{footer}</div>}
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The main action, held within thumb reach at the bottom of the screen. */
export const BottomBar = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 px-4 pb-[max(16px,env(safe-area-inset-bottom))] sm:px-6">
    <div className={cx("glass-strong pointer-events-auto mx-auto flex max-w-[624px] items-center gap-2 rounded-2xl p-2.5 pr-3 pb-3 shadow-card", className)}>{children}</div>
  </div>
);

export function Notice({ title, children, tone = "bad", actions }: { title: string; children?: ReactNode; tone?: "bad" | "warn"; actions?: ReactNode }) {
  return (
    <div role={tone === "bad" ? "alert" : undefined} className={cx("settle rounded-2xl p-4 shadow-card", tone === "bad" ? "bg-bad-soft text-bad-ink" : "bg-warn-soft text-warn-ink")}>
      <p className="font-semibold">{title}</p>
      {children && <div className="mt-1 text-[15px]">{children}</div>}
      {actions && <div className="mt-3 flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const LETTERS = "ABCDEF";

export function Skeleton() {
  return (
    <main aria-busy="true" aria-label="Loading" className="mx-auto w-full max-w-2xl space-y-4 px-4 pt-10 sm:px-6">
      <div className="glass h-10 w-1/2 rounded-lg" />
      <div className="glass h-32 rounded-2xl shadow-card" />
      <div className="glass h-32 rounded-2xl shadow-card" />
    </main>
  );
}

export function Missing({ what }: { what: string }) {
  return (
    <Page title={`This ${what} is not on this device`}>
      <p className="mb-6 text-ink2">It may have been deleted, or saved in another browser.</p>
      <LinkButton href="/" variant="primary">
        Open your question sets
      </LinkButton>
    </Page>
  );
}
