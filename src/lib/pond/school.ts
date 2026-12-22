// How the koi swim. From the owner's wallpaper project, plus running away from a tap and coming back.
// Space: the short side of the screen is 1 unit, y grows downward.
export const JOINTS = 14;
export const MAX_RINGS = 6;

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

type RGB = [number, number, number];
const WHITE: RGB = [0.95, 0.92, 0.87];
const RED: RGB = [0.88, 0.22, 0.08];
const INK: RGB = [0.075, 0.08, 0.1];
export interface Kind {
  base: RGB;
  c1: RGB;
  c2: RGB;
  /** How much of each marking: lower means a bigger patch. */
  th: [number, number];
  crown: number;
  metal: number;
}
const kind = (base: RGB, c1: RGB, c2: RGB, t1: number, t2: number, crown: number, metal: number): Kind => ({ base, c1, c2, th: [t1, t2], crown, metal });
const KINDS = [
  kind(WHITE, RED, INK, 0.47, 2, 0, 0.15), // kohaku
  kind([0.93, 0.58, 0.13], [0.99, 0.77, 0.34], INK, 0.5, 2, 0, 1), // ogon
  kind(WHITE, RED, INK, 0.5, 0.6, 0, 0.15), // sanke
  kind(WHITE, RED, INK, 2, 2, 1, 0.45), // tancho
  kind(INK, RED, WHITE, 0.5, 0.55, 0, 0.25), // showa
  kind([0.36, 0.48, 0.58], [0.86, 0.42, 0.18], INK, 0.6, 2, 0, 0.35), // asagi
];

export interface Fish {
  x: number;
  y: number;
  dir: number;
  turn: number;
  speed: number;
  len: number;
  ph: number;
  amp: number;
  depth: number;
  seed: number;
  kind: Kind;
  spine: Float32Array;
  /** Seconds of fright left, and the heading it runs on. */
  fear: number;
  away: number;
  /** Where it was tapped. It swims back here once calm. */
  home: { x: number; y: number; left: number } | null;
}

export class School {
  w = 1;
  h = 2;
  t = 0;
  fish: Fish[] = [];
  leaves: { x: number; y: number; size: number; rot: number }[] = [];
  rings: [number, number, number][] = [];
  constructor(private seed = 11) {}

  private rnd() {
    return (this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  }

  /** big: a laptop-sized pond, where the same fish would look too large. */
  layout(w: number, h: number, big = false) {
    this.w = w;
    this.h = h;
    const size = big ? 0.72 : 1;
    // Two lily leaves at opposite sides, where the cards leave the water open.
    this.leaves = big
      ? [{ x: 0.17, y: h - 0.2, size: 0.15, rot: -0.6 }, { x: w - 0.13, y: 0.2, size: 0.105, rot: 2.5 }]
      : [{ x: 0.13, y: h - 0.5, size: 0.17, rot: -0.6 }, { x: w - 0.1, y: h - 0.78, size: 0.12, rot: 2.5 }];
    const n = clamp(Math.round(w * h * (big ? 5.5 : 3.6)), 6, 10);
    this.fish.length = Math.min(this.fish.length, n);
    while (this.fish.length < n) {
      const len = (0.25 + 0.2 * this.rnd()) * size;
      const f: Fish = {
        x: (0.15 + 0.7 * this.rnd()) * w, y: (0.1 + 0.8 * this.rnd()) * h, dir: this.rnd() * 6.283, turn: 0, speed: 0.05, len,
        ph: this.rnd() * 6.283, amp: 0.04, depth: this.rnd(), seed: this.rnd(), kind: KINDS[this.fish.length % KINDS.length],
        spine: new Float32Array(JOINTS * 2), fear: 0, away: 0, home: null,
      };
      for (let k = 0; k < JOINTS; k++) {
        f.spine[k * 2] = f.x - (Math.cos(f.dir) * len * k) / (JOINTS - 1);
        f.spine[k * 2 + 1] = f.y - (Math.sin(f.dir) * len * k) / (JOINTS - 1);
      }
      this.fish.push(f);
    }
    this.fish.sort((a, b) => b.depth - a.depth); // deepest first
  }

  /** The top fish under a point, if any. slack widens the target for fingers. */
  at(x: number, y: number, slack = 0): Fish | null {
    for (let i = this.fish.length - 1; i >= 0; i--) {
      const f = this.fish[i];
      for (let k = 0; k < JOINTS; k++) if (Math.hypot(f.spine[k * 2] - x, f.spine[k * 2 + 1] - y) < f.len * 0.12 + slack) return f;
    }
    return null;
  }

  /** A tap: rings on the water, the fish under it bolts, and close neighbours start. */
  tap(x: number, y: number, slack = 0): boolean {
    this.rings.push([x, y, 0]);
    if (this.rings.length > MAX_RINGS) this.rings.shift();
    const hit = this.at(x, y, slack);
    for (const f of this.fish) {
      const dx = f.x - x, dy = f.y - y, d = Math.hypot(dx, dy);
      if (f !== hit && d > 0.22) continue;
      f.home ??= { x: clamp(f.x, 0.15, this.w - 0.15), y: clamp(f.y, 0.15, this.h - 0.15), left: 0 };
      f.home.left = 9;
      f.fear = f === hit ? 0.95 : 0.4;
      f.away = d > 0.02 ? Math.atan2(dy, dx) : f.dir;
    }
    return !!hit;
  }

  step(dt: number) {
    const { w, h, fish } = this;
    const t = (this.t += dt);
    for (const r of this.rings) r[2] += dt;
    while (this.rings.length && this.rings[0][2] > 4) this.rings.shift();

    for (const f of fish) {
      // wander: two slow sines, different for every fish
      let turn = 0.34 * Math.sin(t * 0.31 + f.seed * 40) + 0.22 * Math.sin(t * 0.73 + f.seed * 90);
      let want = 0.062 + 0.03 * Math.sin(t * 0.47 + f.seed * 60);
      let quick = 3;
      let slow = 0.8;

      if (f.fear > 0) {
        // bolt, straight off the screen if need be
        f.fear -= dt;
        turn = clamp(wrap(f.away - f.dir) * 6, -5, 5);
        want = 1.05;
        quick = 10;
      } else {
        // keep clear of fish swimming at about the same depth
        for (const g of fish) {
          if (g === f || Math.abs(g.depth - f.depth) > 0.35) continue;
          const dx = g.spine[8] - f.x, dy = g.spine[9] - f.y, d = Math.hypot(dx, dy), reach = 0.24;
          if (d < reach) turn -= Math.sign(wrap(Math.atan2(dy, dx) - f.dir)) * (1 - d / reach) * 1.1;
        }
        if (f.home) {
          // calm again: come back to where it was
          f.home.left -= dt;
          const dx = f.home.x - f.x, dy = f.home.y - f.y, a = wrap(Math.atan2(dy, dx) - f.dir);
          turn = turn * 0.3 + clamp(a * 3, -2.4, 2.4);
          want = 0.3 * (1 - 0.55 * Math.min(Math.abs(a) / 2, 1));
          slow = 2.2;
          if (Math.hypot(dx, dy) < 0.12 || f.home.left < 0) f.home = null;
        } else {
          // turn back before the edge
          const m = 0.14, out = Math.max(m - f.x, f.x - (w - m), m - f.y, f.y - (h - m), 0) / m;
          if (out > 0) turn += clamp(wrap(Math.atan2(h / 2 - f.y, w / 2 - f.x) - f.dir), -1, 1) * 1.5 * Math.min(out, 1.5);
        }
      }

      f.turn += (turn - f.turn) * Math.min(1, dt * quick);
      f.dir += f.turn * dt;
      f.speed += (want - f.speed) * Math.min(1, dt * (want > f.speed ? (f.fear > 0 ? 9 : 2.5) : slow)); // quick to start, slow to coast down
      f.ph += dt * (1.6 + (Math.min(f.speed, 0.7) / f.len) * 11);
      f.amp = 0.03 + 0.06 * Math.min(f.speed / 0.24, 1);
      f.x += Math.cos(f.dir) * f.speed * dt;
      f.y += Math.sin(f.dir) * f.speed * dt;

      // the body follows the nose like a chain, and no joint bends further than a real spine would
      const s = f.spine, gap = f.len / (JOINTS - 1);
      let back = f.dir + Math.PI;
      s[0] = f.x;
      s[1] = f.y;
      for (let k = 1; k < JOINTS; k++) {
        const a = Math.atan2(s[k * 2 + 1] - s[k * 2 - 1], s[k * 2] - s[k * 2 - 2]);
        back += clamp(wrap(a - back), -0.15, 0.15);
        s[k * 2] = s[k * 2 - 2] + Math.cos(back) * gap;
        s[k * 2 + 1] = s[k * 2 - 1] + Math.sin(back) * gap;
      }
    }
  }
}
