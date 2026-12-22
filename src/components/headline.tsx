"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";

const KINDS = ["PDF", "photo", "Excel sheet", "Word file", "question paper"];
const LAST = KINDS.length - 1;

/** Flips through what you can upload, once, then rests. It never loops, so it stops pulling the eye. */
export function Headline() {
  const calm = useReducedMotion();
  // The first render must match the server, so reduced motion jumps to the last word just after it.
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (at === LAST) return;
    const t = setTimeout(() => setAt(calm ? LAST : at + 1), calm ? 0 : at ? 950 : 1500);
    return () => clearTimeout(t);
  }, [at, calm]);
  return (
    <>
      <span className="sr-only">Quiz yourself from any question paper</span>
      <span aria-hidden className="block">
        <span className="block">
          {["Quiz", "yourself", "from", "any"].map((w, i) => (
            <span key={w} className="rise mr-[0.24em] last:mr-0" style={{ animationDelay: `${i * 70}ms` }}>
              {w}
            </span>
          ))}
        </span>
        <span className="rise mt-2" style={{ animationDelay: "300ms" }}>
          <motion.span layout transition={{ type: "spring", stiffness: 380, damping: 39 }} style={{ borderRadius: 12 }} className="flip relative inline-flex overflow-hidden bg-ink px-3 pt-1 pb-1.5 text-card shadow-[5px_5px_0_var(--accent)] [text-shadow:none]">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span key={at} layout="position" initial={{ y: "90%", opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: "-90%", opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 39 }} className="block whitespace-nowrap">
                {KINDS[at]}
              </motion.span>
            </AnimatePresence>
          </motion.span>
        </span>
      </span>
    </>
  );
}
