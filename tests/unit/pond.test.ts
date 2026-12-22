import { describe, expect, it } from "vitest";
import { School } from "@/lib/pond/school";

const pond = (w: number, h: number, big = false) => {
  const s = new School();
  s.layout(w, h, big);
  for (let i = 0; i < 240; i++) s.step(1 / 60);
  return s;
};

describe.each([["phone", 1, 2.16, false], ["laptop", 1.6, 1, true]] as const)("koi on a %s", (_, w, h, big) => {
  it("every tapped fish bolts away from the tap and comes back to where it was", () => {
    for (let n = 0; n < pond(w, h, big).fish.length; n++) {
      const s = pond(w, h, big);
      const f = s.fish[n];
      const at = { x: f.x, y: f.y };
      s.tap(f.spine[6], f.spine[7]);
      const me = f.fear > 0.9 ? f : s.fish.find((g) => g.fear > 0.9)!; // another may lie on top
      const from = me === f ? at : { x: me.x, y: me.y };
      const gap = () => Math.hypot(me.x - from.x, me.y - from.y);
      let most = 0, back = -1;
      for (let i = 0; i < 60 * 14 && back < 0; i++) {
        s.step(1 / 60);
        most = Math.max(most, gap());
        if (most > 0.45 && gap() < 0.25) back = i / 60;
      }
      expect(most).toBeGreaterThan(0.45);
      expect(back).toBeGreaterThan(1);
    }
  });

  it("no fish is lost or broken after many taps and a long swim", () => {
    const s = pond(w, h, big);
    for (let i = 0; i < 60 * 60; i++) {
      if (i < 1800 && i % 40 === 0) s.tap(((i * 7) % 100) / 100 * w, ((i * 13) % 100) / 100 * h, 0.04);
      s.step(1 / 60);
    }
    for (const f of s.fish) {
      expect(f.spine.every(Number.isFinite)).toBe(true);
      expect(f.x > -0.1 && f.x < w + 0.1 && f.y > -0.1 && f.y < h + 0.1).toBe(true);
    }
    expect(s.rings).toHaveLength(0);
  });
});
