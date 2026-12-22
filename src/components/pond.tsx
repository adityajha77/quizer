"use client";
import { useEffect, useRef } from "react";

/** The koi pond behind every page. It loads after the page itself, so it never delays reading or tapping. */
export function Pond() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let stop = () => {};
    let gone = false;
    void import("@/lib/pond/run").then(({ runPond }) => {
      if (!gone && canvas.current) stop = runPond(canvas.current);
    });
    return () => {
      gone = true;
      stop();
    };
  }, []);
  return <canvas ref={canvas} aria-hidden data-testid="pond" className="pointer-events-none fixed inset-x-0 top-0 -z-10 h-lvh w-full opacity-0 transition-opacity duration-500" />;
}
