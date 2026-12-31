/* Runs the sound engine away from the screen, so the app never freezes while a sound is being made.
   Normally a Web Worker; if the browser refuses one, index.html loads this file as a plain script and calls handle(). */
(function (G) {
const isW = typeof importScripts == 'function'; if (isW) importScripts('dsp.js', 'games.js');
const D = G.DSP, { GAMES } = G.PLAY, qs = new Map(); let qn = 0, tracks = [];
const mid = a => a[Math.floor(Math.random() * a.length)], songOf = () => D.song(Math.floor(Math.random() * 3));
/* names: built-in parts this game may use. mono: the game needs a single centred sound */
const source = mode => (names, mono) => tracks.length && !mono && (mode == 'mine' || mode == 'both' && Math.random() < .5) ? mid(tracks) : songOf()[mid(names)];
/* Functions cannot cross to the page, so labels are written out here */
function plain(c) { const o = { ...c }; if (c.params) o.params = c.params.map(p => ({ id: p.id, label: p.label, opts: p.opts, txt: p.opts.map(p.fmt) })); if (c.lab) { o.lab = {}; for (let v = c.lo; v <= c.hi; v++) o.lab[v] = c.lab(v); } return o; }
const bufs = bs => [...new Set(bs.flatMap(b => [b.l.buffer, b.r.buffer]))];
const level = (a, b) => 20 * Math.log10(D.rms(a) / D.rms(b));
const ops = {
  tracks: m => { tracks = m.list.map(t => ({ l: t.l, r: t.r, n: t.l.length })); return [true]; },
  make: m => { const t = Date.now(), q = GAMES.find(g => g.id == m.g).make(m.L, source(m.src), songOf, m.spk), id = ++qn; qs.set(id, q); if (qs.size > 6) qs.delete(qs.keys().next().value);
    return [{ id, L: m.L, vars: q.vars, start: q.start, secs: q.secs, init: q.init, ctl: plain(q.ctl), mine: !!q.yours, ms: Date.now() - t }, bufs(q.vars.map(v => v.buf))]; },
  yours: m => { const b = qs.get(m.id).yours(m.v); return [b, bufs([b])]; },
  judge: m => [qs.get(m.id).judge(m.v)],
  warm: () => { for (let k = 0; k < 3; k++) D.song(k); return [true]; },
  /* Measures the real output of the engine on this phone against the theory */
  test: () => { const n = D.SR * 2, sine = f => D.mk(Float32Array.from({ length: n }, (_, i) => .3 * Math.sin(2 * Math.PI * f * i / D.SR))), s = sine(1000), T = [], put = (name, got, want, tol, unit) => T.push([name, got, want, Math.abs(got - want) <= tol, unit]);
    put('EQ boost', level(D.eq(s, [{ t: 'bell', f: 1000, g: 9, q: 1.4 }]), s), 9, .1, 'dB'); put('EQ cut', level(D.eq(s, [{ t: 'bell', f: 1000, g: -12, q: 1 }]), s), -12, .1, 'dB'); put('Low cut', level(D.eq(sine(100), [{ t: 'lowcut', f: 300, q: .75 }]), sine(100)), D.curve([{ t: 'lowcut', f: 300, q: .75 }], 100), .2, 'dB');
    put('Compressor', level(D.comp(s, { th: -30, ratio: 4, att: 1, rel: 300 }), s), -14.6, .5, 'dB'); const p = D.pan(s, .5); put('Panning', 20 * Math.log10(D.rms(D.mk(p.r)) / D.rms(D.mk(p.l))), 7.66, .1, 'dB');
    const im = D.mk(new Float32Array(D.SR * 4)); im.l[100] = 1; const w = D.wet(im, { t60: 1.5, damp: 0 }), e = a => { let q = 0; for (let i = a * D.SR | 0; i < (a + .1) * D.SR; i++) q += w.l[i] ** 2; return 10 * Math.log10(q); }; put('Reverb length', 54 / (e(.1) - e(1)), 1.5, .08, 's');
    const x = new Float32Array(D.SR); x[0] = 1; const y = D.echo(D.mk(x), 250, 0, .6); let at = 0; for (let i = 100; i < x.length; i++) if (Math.abs(y.l[i]) > .3) { at = i / D.SR * 1000; break; } put('Delay', at, 250, .1, 'ms');
    const t = Date.now(); D.reverb(D.song(0).hits, { t60: 1.4, mix: -5 }); return [{ list: T, ms: Date.now() - t }]; }
};
const handle = m => ops[m.op](m);
if (isW) G.onmessage = e => { const m = e.data; try { const [r, t] = handle(m); G.postMessage({ n: m.n, r }, t || []); } catch (x) { G.postMessage({ n: m.n, x: String(x && x.message || x) }); } };
else G.HANDLE = handle;
})(self);
