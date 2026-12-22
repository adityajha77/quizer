import { painter } from "./draw";
import { School } from "./school";

/** Each step down costs less: fewer pixels, then half the frames, then cards without blur. */
const LEVELS = [
  { dpr: 1.5, skip: 1, blur: true },
  { dpr: 1, skip: 1, blur: true },
  { dpr: 1, skip: 2, blur: true },
  { dpr: 0.75, skip: 2, blur: false },
];
const SLOW = 21; // ms between frames. 60 a second is 16.7
const CONTROL = "a,button,input,textarea,select,label,summary,[role=dialog],[role=radio],[role=switch]";

export const fishPaused = () => document.documentElement.dataset.fish === "off";

/** Starts the pond on a canvas that fills the screen. Returns a function that stops it. */
export function runPond(canvas: HTMLCanvasElement): () => void {
  const root = document.documentElement;
  const school = new School();
  let paint: ReturnType<typeof painter>;
  try {
    paint = painter(canvas, school);
  } catch (e) {
    console.warn(e);
    return () => {};
  }
  if (!paint) return () => {}; // no WebGL2: the plain light blue page stays

  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let level = 0, calls = 0, raf = 0, last = 0, side = 1, lost = false;
  let gaps: number[] = [];
  const dark = () => root.dataset.theme === "dark";
  const still = () => calm.matches || fishPaused();

  const fit = () => {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1, dpr = Math.min(devicePixelRatio || 1, LEVELS[level].dpr);
    side = Math.min(w, h);
    school.layout(w / side, h / side, side > 600);
    paint?.resize(Math.round(w * dpr), Math.round(h * dpr));
    paint?.draw(dark());
  };
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const gap = now - last;
    calls++;
    // At most 60 pictures a second, even on a faster screen, and 30 while a test runs or the device is slow.
    if (gap < (LEVELS[level].skip > 1 || root.dataset.calm ? 30 : 15)) return;
    const each = gap / calls;
    calls = 0;
    last = now;
    school.step(Math.min(gap / 1000, 0.05));
    paint?.draw(dark());

    // Watch the real frame time. If the middle one is slow, step down and never go back up.
    if (gap < 250) gaps.push(each);
    if (gaps.length < 60) return;
    const middle = gaps.sort((a, b) => a - b)[30];
    gaps = [];
    if (middle > SLOW && level < LEVELS.length - 1) {
      level++;
      if (!LEVELS[level].blur) root.dataset.glass = "solid";
      canvas.dataset.level = String(level);
      fit();
    }
  };
  const go = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    if (lost) return;
    if (still()) return paint?.draw(dark());
    last = performance.now();
    gaps = [];
    calls = 0;
    raf = requestAnimationFrame(loop);
  };

  // Taps are read from the page, because the pond sits behind it. A tap on a button never counts.
  let down: { x: number; y: number; t: number } | null = null;
  const free = (e: Event) => !(e.target as Element | null)?.closest?.(CONTROL);
  const onDown = (e: PointerEvent) => {
    down = e.button === 0 && free(e) ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null;
  };
  const onUp = (e: PointerEvent) => {
    if (down && !still() && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 12 && e.timeStamp - down.t < 500) school.tap(e.clientX / side, e.clientY / side, e.pointerType === "mouse" ? 0.005 : 16 / side);
    down = null;
  };
  let over = false;
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    const now = !still() && free(e) && !!school.at(e.clientX / side, e.clientY / side, 0.005);
    if (now !== over) root.style.cursor = (over = now) ? "pointer" : "";
  };
  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    cancelAnimationFrame(raf);
  };
  const onBack = () => {
    paint = painter(canvas, school);
    lost = !paint;
    if (paint) {
      fit();
      go();
    }
  };

  fit();
  for (let i = 0; i < 240; i++) school.step(1 / 60); // let the school settle before the first frame
  go();
  const size = new ResizeObserver(fit), look = new MutationObserver(go);
  size.observe(canvas);
  look.observe(root, { attributeFilter: ["data-theme", "data-fish"] });
  calm.addEventListener("change", go);
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onBack);
  addEventListener("pointerdown", onDown, { passive: true });
  addEventListener("pointerup", onUp, { passive: true });
  addEventListener("pointermove", onMove, { passive: true });
  Object.assign(canvas, { school }); // read by the browser tests
  canvas.dataset.level = "0";
  canvas.style.opacity = "1";
  return () => {
    cancelAnimationFrame(raf);
    size.disconnect();
    look.disconnect();
    calm.removeEventListener("change", go);
    canvas.removeEventListener("webglcontextlost", onLost);
    canvas.removeEventListener("webglcontextrestored", onBack);
    removeEventListener("pointerdown", onDown);
    removeEventListener("pointerup", onUp);
    removeEventListener("pointermove", onMove);
    root.style.cursor = "";
  };
}
