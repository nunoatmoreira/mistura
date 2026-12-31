/* Sound engine: every loop and every effect is plain arithmetic on arrays, so what you hear is exactly what is scored.
   A buffer is {l, r, n}. A mono buffer has l === r. Loops wrap, so tails carry over the seam. */
(function (G) {
const SR = 44100, TAU = 2 * Math.PI, dB = x => 10 ** (x / 20), clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const mk = (l, r = l) => ({ l, r, n: l.length });
const each = (b, f) => { const l = f(b.l); return mk(l, b.l === b.r ? l : f(b.r)); };
const gain = (b, g) => each(b, x => x.map(v => v * g));
function add(bs) { const n = bs[0].n, mono = bs.every(b => b.l === b.r), l = new Float32Array(n), r = mono ? l : new Float32Array(n);
  for (const b of bs) for (let i = 0; i < n; i++) { l[i] += b.l[i]; if (!mono) r[i] += b.r[i]; } return mk(l, r); }
const rms = b => { let s = 0; for (let i = 0; i < b.n; i++) s += b.l[i] ** 2 + b.r[i] ** 2; return Math.sqrt(s / 2 / b.n); };
const peak = b => { let p = 0; for (let i = 0; i < b.n; i++) p = Math.max(p, Math.abs(b.l[i]), Math.abs(b.r[i])); return p; };

/* ---------- filters (RBJ cookbook) ---------- */
function coef({ t, f, g = 0, q = 1 }) {
  const w = TAU * f / SR, c = Math.cos(w), A = 10 ** (g / 40), a = Math.sin(w) / (2 * q), S = 2 * Math.sqrt(A) * a; let b0, b1, b2, a0, a1, a2;
  if (t == 'bell') [b0, b1, b2, a0, a1, a2] = [1 + a * A, -2 * c, 1 - a * A, 1 + a / A, -2 * c, 1 - a / A];
  else if (t == 'lowcut') [b0, b1, b2, a0, a1, a2] = [(1 + c) / 2, -1 - c, (1 + c) / 2, 1 + a, -2 * c, 1 - a];
  else if (t == 'highcut') [b0, b1, b2, a0, a1, a2] = [(1 - c) / 2, 1 - c, (1 - c) / 2, 1 + a, -2 * c, 1 - a];
  else if (t == 'lowshelf') [b0, b1, b2, a0, a1, a2] = [A * (A + 1 - (A - 1) * c + S), 2 * A * (A - 1 - (A + 1) * c), A * (A + 1 - (A - 1) * c - S), A + 1 + (A - 1) * c + S, -2 * (A - 1 + (A + 1) * c), A + 1 + (A - 1) * c - S];
  else [b0, b1, b2, a0, a1, a2] = [A * (A + 1 + (A - 1) * c + S), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - S), A + 1 - (A - 1) * c + S, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - S];
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}
function biquad(x, [b0, b1, b2, a1, a2]) { const n = x.length, y = new Float32Array(n); let z1 = 0, z2 = 0;
  for (let i = Math.max(0, n - 22050); i < n; i++) { const v = x[i], o = b0 * v + z1; z1 = b1 * v - a1 * o + z2; z2 = b2 * v - a2 * o; }
  for (let i = 0; i < n; i++) { const v = x[i], o = b0 * v + z1; z1 = b1 * v - a1 * o + z2; z2 = b2 * v - a2 * o; y[i] = o; } return y; }
const eq = (b, bands) => bands.reduce((s, d) => { const c = coef(d); return each(s, x => biquad(x, c)); }, b);
function curve(bands, f) { let s = 0; const w = TAU * f / SR, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  for (const d of bands) { const [b0, b1, b2, a1, a2] = coef(d);
    s += 10 * Math.log10(((b0 + b1 * c1 + b2 * c2) ** 2 + (b1 * s1 + b2 * s2) ** 2) / ((1 + a1 * c1 + a2 * c2) ** 2 + (a1 * s1 + a2 * s2) ** 2)); } return s; }

/* ---------- loudness: ear-weighted level, used so that "louder" never gives an answer away ---------- */
const loud = b => rms(eq(b, [{ t: 'highshelf', f: 1700, g: 4, q: .7 }, { t: 'lowcut', f: 60, q: .5 }]));
const match = (b, ref) => gain(b, (typeof ref == 'number' ? ref : loud(ref)) / Math.max(1e-6, loud(b)));

/* ---------- dynamics, dirt, space ---------- */
function comp(b, { th, ratio, att, rel, look = 0 }) { const n = b.n, g = new Float32Array(n), A = Math.exp(-1 / (att / 1000 * SR)), R = Math.exp(-1 / (rel / 1000 * SR)), k = 1 - 1 / ratio, T = dB(th); let e = 0;
  for (let p = 0; p < 2; p++) for (let i = 0; i < n; i++) { const v = Math.max(Math.abs(b.l[i]), Math.abs(b.r[i])), t = v > T ? 20 * Math.log10(v / T) * k : 0; e = t > e ? t + A * (e - t) : t + R * (e - t); if (p) g[i] = e; }
  const D = Math.round(look / 1000 * SR); for (let i = 0; i < n; i++) g[i] = 10 ** (-g[i] / 20);
  return each(b, x => x.map((v, i) => v * g[(i + D) % n])); }
function dirt(b, kind, amt) { const p = peak(b) || 1, d = dB(amt);
  return each(b, x => x.map(v => { const u = v / p * d; return p * (kind == 'clip' ? clamp(u, -1, 1) : kind == 'crush' ? Math.round(v / p * 2 ** (9 - amt / 4)) / 2 ** (9 - amt / 4) : Math.tanh(u)) / (kind == 'crush' ? 1 : Math.min(d, 4)); })); }
function wet(b, { t60, pre = 0, damp = .35 }) { const n = b.n, out = [], D = Math.round(pre / 1000 * SR);
  for (const sp of [0, 23]) { const x = new Float32Array(n), y = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = (b.l[i] + b.r[i]) * .5;
    for (const d0 of [1557, 1617, 1491, 1422, 1277, 1356, 1188, 1116]) { const d = d0 + sp, z = new Float32Array(d), g = 10 ** (-3 * d / (t60 * SR)); let k = 0, lp = 0;
      for (let p = 0; p < 2; p++) for (let i = 0; i < n; i++) { const o = z[k]; lp = o + damp * (lp - o); z[k] = x[(i - D + n) % n] + lp * g; if (++k == d) k = 0; if (p) y[i] += o; } }
    let s = y; for (const d0 of [556, 441, 341, 225]) { const d = d0 + sp, z = new Float32Array(d), o = new Float32Array(n); let k = 0;
      for (let p = 0; p < 2; p++) for (let i = 0; i < n; i++) { const v = z[k], q = s[i] + v * .5; z[k] = q; if (++k == d) k = 0; if (p) o[i] = v - q * .5; } s = o; }
    out.push(s); }
  return mk(out[0].map(v => v * .09), out[1].map(v => v * .09)); }
const reverb = (b, o) => { const w = wet(b, o); return add([b, gain(match(w, b), dB(o.mix))]); };
function echo(b, ms, fb, mix) { const d = Math.round(ms / 1000 * SR); return each(b, x => { const y = Float32Array.from(x), n = x.length; let g = mix; for (let k = 1; g > .02 && k < 12; k++, g *= fb) for (let i = 0; i < n; i++) y[i] += g * x[(((i - k * d) % n) + n) % n]; return y; }); }
/* Catches peaks past full scale smoothly; leaves everything else untouched */
const limit = b => { if (peak(b) <= .98) return b; const y = comp(b, { th: -.6, ratio: 1000, att: .3, rel: 60, look: 1.5 }); return each(y, x => x.map(v => clamp(v, -.98, .98))); };
const pan = (b, p) => { const a = (clamp(p, -1, 1) + 1) * Math.PI / 4, L = Math.cos(a) * Math.SQRT2, R = Math.sin(a) * Math.SQRT2; return mk(b.l.map(v => v * L), b.r.map(v => v * R)); };
/* Farther away: quieter direct sound, less treble, more room, shorter gap before the room */
const turn = (b, d) => each(b, x => { const n = x.length, y = new Float32Array(n), k = ((d % n) + n) % n; y.set(x.subarray(0, n - k), k); y.set(x.subarray(n - k), 0); return y; });
/* room: the sound's reverb with no gap, made once with farRoom() so that dragging stays quick */
const farRoom = b => match(wet(b, { t60: 1.5, damp: .4 }), b);
function far(b, d, room = farRoom(b)) { const dry = gain(eq(b, [{ t: 'highcut', f: 18000 * (1 - .86 * d), q: .6 }]), dB(-16 * d)); return add([dry, gain(turn(room, Math.round(.038 * (1 - d) * SR)), dB(-32 + 28 * d ** .7))]); }
/* What is left through a phone's own speaker, which has almost nothing under 350 Hz */
const phone = b => eq(b, [{ t: 'lowcut', f: 350, q: .54 }, { t: 'lowcut', f: 350, q: 1.3 }]);

/* ---------- built-in loops ---------- */
const rand = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const hz = m => 440 * 2 ** ((m - 69) / 12);
const SONGS = [
  { bpm: 88, chords: [[45, 60, 64, 67, 71], [41, 57, 60, 64, 67]], kick: [0, 2.5, 4, 6.5, 7.25], snare: [1, 3, 5, 7], hat: .5, bass: [[0, 0], [.75, 0], [1.5, 7], [2.5, 0], [4, 0], [4.75, 0], [6, 12], [7, 7]], lead: [[.5, 76], [1.25, 74], [2, 71], [3.5, 67], [4.5, 72], [5.5, 71], [6.75, 64]], keys: 'ep' },
  { bpm: 104, chords: [[38, 57, 62, 65, 69], [46, 58, 62, 65, 70]], kick: [0, 1, 2, 3, 4, 5, 6, 7], snare: [1, 3, 5, 7], hat: .25, bass: [[.5, 0], [1.5, 0], [2.5, 0], [3.5, 12], [4.5, 0], [5.5, 0], [6.5, 7], [7.5, 12]], lead: [[0, 77], [.75, 76], [1.5, 74], [2.25, 69], [4, 77], [4.75, 74], [5.5, 70]], keys: 'saw' },
  { bpm: 76, chords: [[40, 55, 59, 62, 66], [36, 55, 60, 64, 67]], kick: [0, .75, 3.5, 4, 4.75], snare: [2, 6], hat: 1 / 3, bass: [[0, 0], [1.66, 0], [3.5, 7], [4, 0], [5.66, 12], [7, 7]], lead: [[1, 71], [1.66, 74], [2.33, 78], [3, 76], [5, 72], [6, 71], [7, 67]], keys: 'ep' }];
const cache = {};
function song(k) { if (cache[k]) return cache[k]; const s = SONGS[k], beat = 60 / s.bpm * SR, n = Math.round(8 * beat), rn = rand(k + 7), S = {};
  const put = (y, at, len, f) => { const o = Math.round(at * beat); for (let i = 0; i < len; i++) y[(o + i) % n] += f(i / SR, i); }, noise = () => rn() * 2 - 1;
  const d = new Float32Array(n);
  for (const t of s.kick) { let ph = 0; put(d, t, .4 * SR, (u, i) => { ph += TAU * (46 + 120 * Math.exp(-u * 38)) / SR; return .95 * Math.sin(ph) * Math.exp(-u * 8) * Math.min(1, i / 30) + (u < .006 ? noise() * .3 : 0); }); }
  for (const t of s.snare) { let hp = 0, pr = 0, ph = 0; put(d, t, .3 * SR, u => { const x = noise(); hp = .82 * (hp + x - pr); pr = x; ph += TAU * (185 + 60 * Math.exp(-u * 60)) / SR; return .42 * hp * Math.exp(-u * 17) + .38 * Math.sin(ph) * Math.exp(-u * 24); }); }
  for (let t = 0, j = 0; t < 7.99; t += s.hat, j++) { let hp = 0, pr = 0, h2 = 0, p2 = 0; const op = j % 8 == 7, v = (j % 2 ? .13 : .2) * (.85 + rn() * .3); put(d, t, (op ? .25 : .08) * SR, u => { const x = noise(); hp = .45 * (hp + x - pr); pr = x; h2 = .5 * (h2 + hp - p2); p2 = hp; return 2.6 * v * h2 * Math.exp(-u * (op ? 14 : 60)); }); }
  S.drums = d;
  const saw = (f, det) => { let p = rn(); const dt = f * det / SR; return () => { p += dt; if (p >= 1) p--; let v = 2 * p - 1; if (p < dt) { const t = p / dt; v -= t + t - t * t - 1; } else if (p > 1 - dt) { const t = (p - 1) / dt; v -= t * t + t + t + 1; } return v; }; };
  const b = new Float32Array(n);
  for (const [t, iv] of s.bass) { const f = hz(s.chords[t < 4 ? 0 : 1][0] - 0 + iv - (iv == 12 ? 0 : 0)) / (s.chords[0][0] > 43 ? 1 : 1), o = saw(f, 1); let l1 = 0, l2 = 0, ph = 0; const len = .62 * beat; put(b, t, len, (u, i) => { ph += TAU * f / 2 / SR; const c = clamp(.03 + .16 * Math.exp(-u * 9), 0, 1); l1 += c * (o() - l1); l2 += c * (l1 - l2); return (.55 * l2 + .5 * Math.sin(ph * 2) + .18 * Math.sin(ph)) * Math.min(1, i / 150, (len - i) / 900); }); }
  S.bass = b;
  const c = new Float32Array(n);
  s.chords.forEach((ch, j) => ch.slice(1).forEach((m, v) => { const f = hz(m), len = 4 * beat;
    if (s.keys == 'ep') for (const [at, vel] of [[0, 1], [2.5, .7]]) { let ph = 0; put(c, j * 4 + at + v * .02, 2.4 * beat, (u, i) => { ph += TAU * f / SR; const e = Math.exp(-u * 1.9); return .15 * vel * (Math.sin(ph + 1.6 * vel * Math.exp(-u * 3) * Math.sin(ph)) * e + .16 * Math.sin(ph * 14 + .4) * Math.exp(-u * 22)) * Math.min(1, i / 90, (2.4 * beat - i) / 2500); }); }
    else { const a = saw(f, 1.003), z = saw(f, .997); let l1 = 0, l2 = 0; put(c, j * 4, len, (u, i) => { const g = .12 + .22 * Math.abs(Math.sin(Math.PI * (i / beat))); l1 += g * ((a() + z()) * .5 - l1); l2 += g * (l1 - l2); return .16 * l2 * Math.min(1, i / 700, (len - i) / 1500); }); } }));
  S.keys = c;
  const e = new Float32Array(n);
  for (const [t, m] of s.lead) { const f = hz(m), o = saw(f, 1), q = saw(f, 1.006); let l1 = 0, l2 = 0; put(e, t, .7 * SR, (u, i) => { const g = .06 + .5 * Math.exp(-u * 13); l1 += g * ((o() + q()) * .5 - l1); l2 += g * (l1 - l2); return .5 * l2 * Math.exp(-u * 5) * Math.min(1, i / 60, (.7 * SR - i) / 1500); }); }
  S.lead = e;
  const h = new Float32Array(n); for (const t of [0, 4]) { let hp = 0, pr = 0, ph = 0; put(h, t, .16 * SR, u => { const x = noise(); hp = .7 * (hp + x - pr); pr = x; ph += TAU * 330 / SR; return (.6 * hp + .5 * Math.sin(ph)) * Math.exp(-u * 45); }); }
  S.hits = h;
  const pk = new Float32Array(n); { const p = [0, 0, 0, 0, 0, 0, 0]; for (let i = 0; i < n; i++) { const w = noise(); p[0] = .99886 * p[0] + w * .0555179; p[1] = .99332 * p[1] + w * .0750759; p[2] = .969 * p[2] + w * .153852; p[3] = .8665 * p[3] + w * .3104856; p[4] = .55 * p[4] + w * .5329522; p[5] = -.7616 * p[5] - w * .016898; pk[i] = (p[0] + p[1] + p[2] + p[3] + p[4] + p[5] + p[6] + w * .5362) * .11; p[6] = w * .115926; } }
  S.noise = pk;
  const o = {}, lv = { drums: .1, bass: .085, keys: .07, lead: .05, hits: .05, noise: .1 }; for (const z in S) o[z] = match(mk(S[z]), lv[z]);
  o.mix = match(add([o.drums, o.bass, o.keys, o.lead]), .1); return cache[k] = o; }

const api = { SR, dB, clamp, mk, gain, add, rms, peak, eq, curve, loud, match, comp, dirt, wet, reverb, echo, limit, pan, far, farRoom, phone, song, SONGS };
if (typeof module != 'undefined') module.exports = api; else G.DSP = api;
})(this);
