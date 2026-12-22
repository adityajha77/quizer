import { COMMON, FISH_FRAG, FISH_VERT, LEAF_FRAG, LEAF_VERT, QUAD_VERT, SHOW_FRAG, WATER_FRAG } from "./shaders";
import { MAX_RINGS, type School } from "./school";

type RGB = [number, number, number];
const hex = (n: number): RGB => [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
// w1, w2: the water. lit: sunlight lines. deep: what far-down fish fade into. dark: fish shadows.
const LIGHT = { w1: hex(0x74c6ef), w2: hex(0xa3defa), lit: hex(0xffffff), deep: [0.06, 0.32, 0.52] as RGB, dark: hex(0x0f5480) };
const DARK = { w1: hex(0x0c2c48), w2: hex(0x15466a), lit: hex(0x5fb4e0), deep: [0.01, 0.05, 0.1] as RGB, dark: hex(0x020d18) };

/** Water needs little detail, so it is drawn this many pixels across the short side and stretched. */
const WATER = 300;

export function painter(canvas: HTMLCanvasElement, school: School) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: true, depth: false, stencil: false, powerPreference: "low-power" });
  if (!gl) return null;

  const program = (vs: string, fs: string) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, COMMON + src);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Pond shader: ${gl.getProgramInfoLog(p) || gl.getAttachedShaders(p)?.map((s) => gl.getShaderInfoLog(s)).join(" ")}`);
    const at = new Map<string, WebGLUniformLocation | null>();
    return {
      p,
      u: (n: string) => {
        if (!at.has(n)) at.set(n, gl.getUniformLocation(p, n));
        return at.get(n)!;
      },
    };
  };
  const water = program(QUAD_VERT, WATER_FRAG), show = program(QUAD_VERT, SHOW_FRAG), koi = program(FISH_VERT, FISH_FRAG), leaf = program(LEAF_VERT, LEAF_FRAG);

  // one mesh: a square first, then a koi built of nine grids, fins before body so the body covers their roots
  const mesh = [-1, -1, 0, 1, -1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1, 1, 0];
  const grid = (part: number, nu: number, nv: number) => {
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < nv; j++)
        for (const [a, b] of [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]]) {
          const u = (i + a) / nu;
          mesh.push(part === 0 ? u * u * 0.55 + u * 0.45 : u, ((j + b) / nv) * 2 - 1, part); // finer toward the nose
        }
  };
  grid(2, 5, 6); grid(3, 5, 6); grid(4, 3, 4); grid(5, 3, 4); grid(1, 9, 10); grid(7, 3, 1); grid(8, 3, 1); grid(0, 36, 8); grid(6, 10, 2);
  const KOI = mesh.length / 3 - 6;
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  const tex = gl.createTexture(), fbo = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  let tw = 1, th = 1;

  const rings = new Float32Array(MAX_RINGS * 3);
  const begin = (s: typeof koi) => {
    gl.useProgram(s.p);
    gl.uniform2f(s.u("u_res"), school.w, school.h);
    gl.uniform1f(s.u("u_t"), school.t);
    gl.uniform3fv(s.u("u_rip"), rings);
  };

  /** They ride the water: a slow sway and turn, and a nudge from every ring. */
  const leaves = (shadow: number, dark: RGB) => {
    begin(leaf);
    gl.uniform1f(leaf.u("u_shadow"), shadow);
    gl.uniform3fv(leaf.u("u_dark"), dark);
    school.leaves.forEach((l, i) => {
      gl.uniform2f(leaf.u("u_pos"), l.x + 0.01 * Math.sin(school.t * 0.5 + i * 2), l.y + 0.008 * Math.sin(school.t * 0.37 + i * 3));
      gl.uniform1f(leaf.u("u_size"), l.size);
      gl.uniform1f(leaf.u("u_rot"), l.rot + 0.07 * Math.sin(school.t * 0.23 + i));
      gl.uniform1f(leaf.u("u_seed"), i * 0.37 + 0.2);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    });
  };

  return {
    resize(pw: number, ph: number) {
      canvas.width = pw;
      canvas.height = ph;
      tw = Math.round(school.w * WATER);
      th = Math.round(school.h * WATER);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, tw, th, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    },
    draw(dark: boolean) {
      const c = dark ? DARK : LIGHT;
      for (let i = 0; i < MAX_RINGS; i++) rings.set(school.rings[i] ?? [0, 0, -1], i * 3);

      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, tw, th);
      begin(water);
      gl.uniform3fv(water.u("u_w1"), c.w1);
      gl.uniform3fv(water.u("u_w2"), c.w2);
      gl.uniform3fv(water.u("u_lit"), c.lit);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      begin(show);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      gl.enable(gl.BLEND);
      leaves(1, c.dark);
      begin(koi);
      gl.uniform3fv(koi.u("u_deep"), c.deep);
      gl.uniform3fv(koi.u("u_dark"), c.dark);
      for (const shadow of [1, 0]) {
        gl.uniform1f(koi.u("u_shadow"), shadow);
        for (const f of school.fish) {
          const r = f.len * 1.3;
          if (f.x < -r || f.y < -r || f.x > school.w + r || f.y > school.h + r) continue; // off the screen
          const k = f.kind;
          gl.uniform2fv(koi.u("u_sp"), f.spine);
          gl.uniform1f(koi.u("u_len"), f.len);
          gl.uniform1f(koi.u("u_ph"), f.ph);
          gl.uniform1f(koi.u("u_amp"), f.amp);
          gl.uniform1f(koi.u("u_depth"), f.depth);
          gl.uniform1f(koi.u("u_seed"), f.seed);
          gl.uniform3fv(koi.u("u_base"), k.base);
          gl.uniform3fv(koi.u("u_c1"), k.c1);
          gl.uniform3fv(koi.u("u_c2"), k.c2);
          gl.uniform2fv(koi.u("u_th"), k.th);
          gl.uniform1f(koi.u("u_crown"), k.crown);
          gl.uniform1f(koi.u("u_metal"), k.metal);
          gl.drawArrays(gl.TRIANGLES, 6, KOI);
        }
      }
      leaves(0, c.dark); // on top: fish glide under them
    },
  };
}
