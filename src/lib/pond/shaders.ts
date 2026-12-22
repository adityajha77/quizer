// The koi shaders come from the owner's own wallpaper project.
// The water is new and much lighter: one small picture per frame instead of a full wave simulation.

export const COMMON = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform vec2 u_res;      // pond size in units: the short side is 1
uniform float u_t;
uniform vec3 u_rip[6];   // x, y, age. age < 0 means unused
// Whole-number arithmetic on purpose: every graphics chip gets the same answer, so no seams show.
float hash(vec2 p){ uvec2 q = uvec2(ivec2(floor(p)))*uvec2(1597334673u, 3812015801u); uint n = (q.x ^ q.y)*1597334673u; n ^= n >> 15u; return float((n*2246822519u) >> 8u)/16777216.0; }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
// Rings spreading from a tap. xy: which way the water bends what is under it. z: height of the wave.
vec3 ripple(vec2 p){
  vec3 o = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    float age = u_rip[i].z;
    if (age < 0.0) continue;
    vec2 d = p - u_rip[i].xy;
    float r = length(d) + 1e-4, x = (r - age*0.30)/(0.022 + age*0.02);
    float h = exp(-x*x*0.35)*cos(x*2.2)*exp(-age*1.3)*smoothstep(0.0, 0.12, age);
    o += vec3(d/r*h, h);
  }
  return o;
}
vec4 toClip(vec2 p){ return vec4(p.x/u_res.x*2.0 - 1.0, 1.0 - p.y/u_res.y*2.0, 0.0, 1.0); }
vec2 uvOf(vec2 p){ return vec2(p.x/u_res.x, 1.0 - p.y/u_res.y); }
const vec3 AMBIENT = vec3(0.30, 0.34, 0.36);
const vec3 SUN = vec3(1.05, 0.98, 0.82);
vec3 finish(vec3 c){ return pow(1.0 - exp(-c*1.55), vec3(1.0/2.2)); }
`;

export const QUAD_VERT = `layout(location = 0) in vec3 a_v;
out vec2 v_p;
void main(){ v_p = (a_v.xy*0.5 + 0.5)*u_res; gl_Position = toClip(v_p); }
`;

export const WATER_FRAG = `in vec2 v_p;
uniform vec3 u_w1, u_w2, u_lit;
out vec4 o;
// Sunlight focused by the surface: thin bright lines wherever two drifting noise fields happen to be equal.
float web(vec2 p, float k){
  vec2 w = vec2(noise(p*0.6 + u_t*0.13), noise(p*0.6 - u_t*0.11 + 9.0));
  float a = noise(p + w*1.9 + vec2(u_t*0.21, u_t*0.09));
  float b = noise(p - w*1.6 + vec2(-u_t*0.14, u_t*0.18) + 21.0);
  return pow(1.0 - min(abs(a - b)*k, 1.0), 6.0);   // thin lines. A lower power lets them clump into white blotches
}
void main(){
  vec3 r = ripple(v_p);
  vec2 p = v_p + r.xy*0.022;
  float patchy = smoothstep(0.25, 0.75, noise(p*2.1 + vec2(u_t*0.05, -u_t*0.04) + 60.0));
  float c = (web(p*6.5, 2.6)*0.65 + web(p*11.0 + 5.0, 2.2)*0.35)*mix(0.25, 1.0, patchy);
  vec3 col = mix(u_w1, u_w2, noise(p*1.5 + 3.0)*0.65 + noise(p*3.7)*0.35);
  col = mix(col, u_lit, clamp(min(c, 0.75)*0.60 + max(r.z, 0.0)*0.45, 0.0, 1.0));
  o = vec4(col, c);
}
`;

export const SHOW_FRAG = `in vec2 v_p;
uniform sampler2D u_water;
out vec4 o;
void main(){ o = vec4(texture(u_water, uvOf(v_p)).rgb, 1.0); }
`;

export const FISH_VERT = `layout(location = 0) in vec3 a_v;   // along 0..1, across -1..1, part: 0 body, 1 tail, 2/3 front fins, 4/5 rear fins, 6 back fin, 7/8 whiskers
uniform vec2 u_sp[14];              // spine, nose to tail tip
uniform float u_len, u_ph, u_amp, u_depth, u_shadow;
out vec2 v_uv; out vec2 v_n; out vec2 v_p; out vec2 v_dir; out float v_part;
vec2 raw(float s){
  float x = clamp(s, 0.0, 1.0)*13.0; int i = int(min(floor(x), 12.0)); float f = x - float(i);
  vec2 a = u_sp[max(i - 1, 0)], b = u_sp[i], c = u_sp[i + 1], d = u_sp[min(i + 2, 13)];
  return 0.5*(2.0*b + (c - a)*f + (2.0*a - 5.0*b + 4.0*c - d)*f*f + (3.0*b - a - 3.0*c + d)*f*f*f);
}
// the swimming wave: it runs from nose to tail and grows on the way
vec2 spine(float s){
  vec2 t = normalize(raw(s + 0.03) - raw(s - 0.03) + 1e-6);
  return raw(s) + vec2(-t.y, t.x)*u_len*u_amp*sin(u_ph - s*5.6)*(0.14 - 0.25*s + 1.11*s*s);
}
float halfWidth(float u){ return 0.098*(2.3*pow(u, 0.45)*pow(1.0 - u, 0.85) + 0.17*smoothstep(0.45, 1.0, u)); }
void main(){
  float s = a_v.x, v = a_v.y; int part = int(a_v.z + 0.5);
  float side = (part & 1) == 0 ? -1.0 : 1.0;
  float at = part == 0 ? s*0.80 : part == 1 ? 0.74 + s*0.26 : part < 4 ? 0.19 : part < 6 ? 0.45 : part == 6 ? 0.27 + s*0.26 : 0.022;
  vec2 c = spine(at), T = normalize(spine(at + 0.02) - spine(at - 0.02) + 1e-6), N = vec2(-T.y, T.x), pos;
  if (part == 0) pos = c + N*v*halfWidth(s)*u_len;
  else if (part == 1) {
    float ripple = 0.020*sin(u_ph*1.5 - s*4.0 + v*2.2)*s;   // the tail ripples like cloth
    pos = c + N*(v*mix(0.022, 0.118, pow(s, 1.05)) + ripple)*u_len;
  } else if (part < 6) {
    bool front = part < 4;
    float open = front ? 0.84 + 0.24*sin(u_ph*0.5 + side*0.5) : 0.55 + 0.08*sin(u_ph*0.5);
    float a = open + v*(front ? 0.50 : 0.36) + 0.16*s*s*(front ? 1.0 : 0.5);
    float reach = (front ? 0.175 : 0.098)*(1.0 - 0.28*v*v)*(1.0 - 0.10*v);
    pos = c + N*side*halfWidth(at/0.80)*0.80*u_len + (T*cos(a) + N*side*sin(a))*s*reach*u_len;
  } else if (part == 6) {
    float lean = sin(u_t*0.5 + u_len*40.0)*0.7 + 0.3*sin(u_ph*0.5);   // the back fin lies over to one side, then slowly to the other
    pos = c + (N*lean*0.050 + T*0.045)*(v*0.5 + 0.5)*sin(3.14159*min(s*0.80 + 0.14, 1.0))*u_len;
  } else {
    vec2 d = normalize(T*0.55 + N*side);
    pos = c + N*side*0.028*u_len + d*s*0.042*u_len + vec2(-d.y, d.x)*v*0.0026*u_len*(1.0 - 0.6*s);
  }
  v_uv = vec2(s, v); v_n = N*v; v_dir = T; v_part = float(part);
  pos += u_shadow*vec2(0.034, 0.052)*(1.45 - u_depth);
  pos += ripple(pos).xy*0.010;
  v_p = pos; gl_Position = toClip(pos);
}
`;

export const FISH_FRAG = `in vec2 v_uv; in vec2 v_n; in vec2 v_p; in vec2 v_dir; in float v_part;
uniform float u_depth, u_shadow, u_seed, u_crown, u_metal;
uniform vec3 u_base, u_c1, u_c2;
uniform vec2 u_th;       // how much of each marking: a lower threshold means a bigger patch
uniform sampler2D u_water;   // alpha holds how bright the sunlight is
uniform vec3 u_deep, u_dark;
out vec4 o;
// overlapping scales, laid like roof tiles with the head end on top. xy: where in the scale, z: its own random number, w: distance from its middle
vec4 scaleAt(vec2 q){
  vec4 best = vec4(0.0, 0.0, 0.5, 1.0); float front = 1e9;
  vec2 b = floor(q);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 k = b + vec2(x, y), c = k + vec2(0.5 + 0.5*mod(k.y, 2.0), 0.5), d = q - c;
    float r = length(d*vec2(1.0, 1.06))/0.80;
    if (r < 1.0 && c.x < front) { front = c.x; best = vec4(d, hash(k + 300.0), r); }
  }
  return best;
}
void main(){
  float s = v_uv.x, v = v_uv.y, av = abs(v); int part = int(v_part + 0.5);
  float rim = smoothstep(1.0, 1.0 - clamp(fwidth(v)*1.6, 0.02, 0.5), av);
  float alpha, body = part == 0 ? 1.0 : 0.0; vec3 col, shine = vec3(0.0);
  // sunlight on the fish: the same bent light that falls on the floor, softer because the fish is nearer the surface
  float L = 1.0 + 1.5*texture(u_water, uvOf(v_p)).a;
  vec3 sun = SUN*(0.20 + 0.34*min(L, 2.4));
  vec3 H = normalize(normalize(vec3(-0.50, -0.62, 0.80)) + vec3(0, 0, 1));
  if (part == 0) {
    vec2 q = vec2(s*3.4 + u_seed*17.0, v*0.85 + u_seed*5.0);
    vec4 sc = scaleAt(vec2(s*0.80, asin(clamp(v, -1.0, 1.0))*0.062)/0.0165);
    float scaled = smoothstep(0.25, 0.34, s)*smoothstep(1.0, 0.94, s);
    float belly = 0.14*smoothstep(0.55, 1.0, av) + 0.16*smoothstep(0.86, 1.0, s) + 0.14*smoothstep(0.10, 0.0, s);
    float ragged = (sc.z - 0.5)*0.05*scaled;   // markings break along the scales, as they do on a real koi
    float n1 = noise(q)*0.72 + noise(q*2.7 + 4.0)*0.28 - belly + ragged;
    float n2 = noise(q*1.5 + 31.0)*0.72 + noise(q*3.9 + 13.0)*0.28 - belly*0.5 + ragged;
    col = mix(u_base, u_c1, smoothstep(u_th.x - 0.012, u_th.x + 0.012, n1));
    col = mix(col, u_c2, smoothstep(u_th.y - 0.012, u_th.y + 0.012, n2));
    col = mix(col, u_c1, u_crown*smoothstep(0.048, 0.044, length(vec2((s - 0.17)*0.80, v*0.088))));
    col = pow(col, vec3(2.2));
    col *= 0.90 + 0.16*noise(vec2(s*70.0, v*16.0) + u_seed*50.0);
    // each scale is darker where it tucks under the next and has a pale free edge
    float tuck = smoothstep(0.0, -0.75, sc.x)*scaled, lip = smoothstep(0.66, 0.92, sc.w)*smoothstep(0.0, 0.4, sc.x)*scaled;
    col *= 1.0 - 0.30*tuck*(1.0 - 0.6*av);
    col *= 1.0 + 0.26*lip;
    // a rounded body
    float up = sqrt(max(0.0, 1.0 - v*v));
    vec3 n = normalize(vec3(v_n*0.95 - v_dir*0.65*smoothstep(0.16, 0.0, s), up + 0.14));
    float lam = max(dot(n, normalize(vec3(-0.50, -0.62, 0.80))), 0.0);
    vec3 base = col;
    col *= AMBIENT*1.1 + sun*(0.08 + 1.12*lam*lam);
    col *= mix(0.42, 1.0, smoothstep(0.0, 0.75, up));
    shine += mix(base, vec3(1.0, 0.95, 0.85), 0.35)*sun*pow(max(dot(n, H), 0.0), 9.0)*(0.14 + 0.42*u_metal);
    shine += vec3(0.9, 0.95, 0.9)*pow(max(dot(n, H), 0.0), 70.0)*0.22*smoothstep(0.40, 0.10, s);          // wet forehead
    // every scale is a tiny tilted mirror, so glints come and go as the fish turns
    vec3 m = normalize(n + vec3((-v_dir*(0.2 + 0.5*fract(sc.z*7.0)) + vec2(-v_dir.y, v_dir.x)*(sc.z - 0.5)*1.2)*0.5, 0.0));
    shine += mix(base, vec3(1.0, 0.96, 0.86), 0.55)*sun*pow(max(dot(m, H), 0.0), 36.0)*scaled*(0.35 + 0.9*lip)*(0.34 + 0.8*u_metal);
    // gill cover, nostrils, lips, eyes
    col *= 1.0 - 0.34*smoothstep(0.014, 0.0, abs(s - 0.250 + 0.06*v*v))*smoothstep(0.25, 0.7, av);
    col *= 1.0 - 0.60*smoothstep(0.0062, 0.0035, length(vec2((s - 0.050)*0.80, (av - 0.42)*0.050)));
    col = mix(col, vec3(0.72, 0.56, 0.46)*(AMBIENT*2.0 + sun*0.7), 0.40*smoothstep(0.022, 0.004, s));
    float eye = length(vec2((s - 0.098)*0.80, (av - 0.83)*0.066));
    col = mix(col, vec3(0.62, 0.50, 0.30)*(AMBIENT*2.0 + sun*0.5), smoothstep(0.0130, 0.0115, eye));
    col = mix(col, vec3(0.008), smoothstep(0.0098, 0.0082, eye));
    shine += vec3(0.8)*smoothstep(0.0032, 0.0016, length(vec2((s - 0.094)*0.80, (av - 0.79)*0.066)));
    alpha = rim;
  } else if (part >= 7) {
    col = pow(mix(u_base, vec3(0.9, 0.8, 0.7), 0.5), vec3(2.2))*(AMBIENT*2.0 + sun*0.8); alpha = 0.75*rim*smoothstep(1.0, 0.7, s);
  } else {
    // fins are veils: coloured at the root, clear at the edge, held open by thin rays that fray at the tips
    bool tail = part == 1; float across = part == 6 ? s : v, out_ = part == 6 ? v*0.5 + 0.5 : s;
    float count = tail ? 15.0 : part == 6 ? 12.0 : part < 4 ? 8.0 : 6.0;
    float rayAt = fract(across*count*0.5 + 0.25), ray = smoothstep(0.30, 0.05, abs(rayAt - 0.5));
    float end = (tail ? 0.62 + 0.36*pow(av, 1.35) : 0.96) - 0.07*(1.0 - ray) - 0.05*hash(vec2(floor(across*count*0.5 + 0.25) + 40.0, float(part)));
    vec3 fin = pow(mix(u_base, u_c1, u_crown > 0.5 ? 0.0 : 0.30), vec3(2.2));
    col = mix(fin, vec3(0.86, 0.80, 0.72), 0.45*out_)*(AMBIENT*1.3 + sun*0.85)*(0.86 + 0.28*ray);
    float sides = part == 6 ? smoothstep(0.0, 0.06, s)*smoothstep(1.0, 0.94, s) : smoothstep(1.0, 0.90, av);
    alpha = mix(0.80, 0.26, smoothstep(0.0, 1.0, out_))*(0.66 + 0.42*ray)*sides*smoothstep(end, end - 0.09, out_)*(part == 6 ? 0.75 : 1.0);
  }
  if (u_shadow > 0.5) { o = vec4(u_dark, 0.34*(body > 0.5 ? smoothstep(1.0, 0.55, av) : alpha*0.55)*(1.0 - 0.30*u_depth)); return; }
  col += shine;
  col = mix(col*mix(vec3(1.0), vec3(0.62, 0.86, 0.95), u_depth), u_deep, 0.24*u_depth);   // deeper fish take on the water
  o = vec4(finish(col), alpha);
}
`;

// Floating lily leaves, also from the wallpaper.
export const LEAF_VERT = `layout(location = 0) in vec3 a_v;
uniform vec2 u_pos; uniform float u_size, u_rot, u_shadow;
out vec2 v_uv; out vec2 v_p; out vec2 v_lit;
void main(){
  v_uv = a_v.xy;
  float c = cos(u_rot), s = sin(u_rot); mat2 m = mat2(c, s, -s, c);
  v_p = u_pos + m*a_v.xy*u_size + u_shadow*vec2(0.050, 0.076);
  v_p += ripple(u_pos).xy*0.014;   // they ride the waves
  v_lit = transpose(m)*vec2(-0.62, -0.78);
  gl_Position = toClip(v_p);
}
`;

export const LEAF_FRAG = `in vec2 v_uv; in vec2 v_p; in vec2 v_lit;
uniform float u_shadow, u_seed, u_size;
uniform vec3 u_dark;
out vec4 o;
void main(){
  float r = length(v_uv), a = atan(v_uv.y, v_uv.x), aa = fwidth(r)*1.4 + 0.002, cover; vec3 col;
    float edge = 0.93 + 0.025*sin(a*5.0 + u_seed*9.0) + 0.012*sin(a*11.0 + u_seed*4.0);
    float notch = smoothstep(0.0, 0.03 + aa, abs(a) - 0.16*smoothstep(0.02, 0.6, r) - 0.02);
    cover = smoothstep(edge, edge - aa, r)*notch;
    if (u_shadow > 0.5) { o = vec4(u_dark, 0.36*cover); return; }
    float vein = abs(fract(a*2.387 + 0.5) - 0.5);
    col = mix(vec3(0.060, 0.185, 0.070), vec3(0.170, 0.330, 0.105), noise(v_uv*2.2 + u_seed*8.0));
    col += vec3(0.085, 0.125, 0.050)*smoothstep(0.050, 0.0, vein*r)*smoothstep(1.0, 0.2, r);
    col *= 0.86 + 0.22*noise(v_uv*22.0);
    float fold = cos(a*2.387*6.28318)*0.10*r;                                     // the leaf puckers between its veins
    col *= 1.0 + 0.30*dot(v_uv, v_lit) + fold;
    float lip = smoothstep(edge - 0.075, edge - 0.02, r);                         // and turns up at the rim
    col = mix(col, vec3(0.36, 0.42, 0.17)*(1.0 - 0.45*dot(normalize(v_uv + 1e-5), v_lit)), lip*0.75);
    vec2 d = v_uv - vec2(-0.34, 0.30); float drop = length(d);                     // one bead of water
    if (u_size > 0.18 && drop < 0.075) { float k = drop/0.075; col = col*(0.72 + 0.6*max(0.0, -dot(d/0.075, v_lit))) + smoothstep(0.30, 0.10, length(d/0.075 - v_lit*0.45)) + 0.10*smoothstep(0.7, 1.0, k); }
    col = pow(max(col, 0.0), vec3(1.75))*0.95;
  o = vec4(finish(col), cover);
}
`;
