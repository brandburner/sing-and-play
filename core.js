const Core = (() => {
  const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const QUAL = {
    '': [0, 4, 7], maj: [0, 4, 7], M: [0, 4, 7],
    m: [0, 3, 7], min: [0, 3, 7], '-': [0, 3, 7],
    '7': [0, 4, 7, 10], maj7: [0, 4, 7, 11], M7: [0, 4, 7, 11], 'Δ': [0, 4, 7, 11], 'Δ7': [0, 4, 7, 11],
    m7: [0, 3, 7, 10], min7: [0, 3, 7, 10], '-7': [0, 3, 7, 10], mMaj7: [0, 3, 7, 11], mmaj7: [0, 3, 7, 11],
    dim: [0, 3, 6], o: [0, 3, 6], dim7: [0, 3, 6, 9], o7: [0, 3, 6, 9],
    m7b5: [0, 3, 6, 10], 'ø': [0, 3, 6, 10], 'ø7': [0, 3, 6, 10],
    aug: [0, 4, 8], '+': [0, 4, 8], aug7: [0, 4, 8, 10], '7#5': [0, 4, 8, 10], '+7': [0, 4, 8, 10],
    sus: [0, 5, 7], sus4: [0, 5, 7], sus2: [0, 2, 7], '7sus4': [0, 5, 7, 10], '7sus': [0, 5, 7, 10],
    '6': [0, 4, 7, 9], m6: [0, 3, 7, 9], '69': [0, 4, 7, 9, 2],
    add9: [0, 4, 7, 2], add2: [0, 4, 7, 2], madd9: [0, 3, 7, 2], add4: [0, 4, 5, 7],
    '9': [0, 4, 7, 10, 2], maj9: [0, 4, 7, 11, 2], m9: [0, 3, 7, 10, 2],
    '11': [0, 4, 7, 10, 2, 5], m11: [0, 3, 7, 10, 2, 5], '13': [0, 4, 7, 10, 2, 9],
    '5': [0, 7], '7b9': [0, 4, 7, 10, 1], '7#9': [0, 4, 7, 10, 3],
  };
  const range = n => Array.from({ length: n }, (_, i) => i);
  const pcOf = (l, a) => (LETTER[l] + (a === '#' ? 1 : a === 'b' ? -1 : 0) + 12) % 12;
  const noteName = n => NAMES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);

  function parseChord(sym) {
    const s = String(sym).trim().replace(/♯/g, '#').replace(/♭/g, 'b');
    const m = s.match(/^([A-G])([#b]?)(.*?)(?:\/([A-G])([#b]?))?$/);
    if (!m) return null;
    const ints = QUAL[m[3].replace(/[()]/g, '')];
    if (!ints) return null;
    const root = pcOf(m[1], m[2]);
    const pcs = new Set(ints.map(i => (root + i) % 12));
    const tones = [...pcs];
    let bass = root;
    if (m[4]) { bass = pcOf(m[4], m[5]); pcs.add(bass); }
    return { sym: s, root, bass, pcs: [...pcs], tones, ints };
  }

  // Chart: "|" separates bars, spaces split a bar between chords,
  // "[Name]" starts a section, "%" repeats the bar before, "//" comments.
  function parseChart(text) {
    const sections = [], errors = [];
    let cur = null, prev = null;
    const open = name => { cur = { name, bars: [] }; sections.push(cur); };
    String(text || '').split(/\r?\n/).forEach((raw, li) => {
      let line = raw.trim();
      if (!line || line.startsWith('//')) return;
      const h = line.match(/^\[([^\]]+)\]\s*(.*)$/);
      if (h) { open(h[1].trim()); line = h[2]; }
      if (!line) return;
      if (!cur) open('Song');
      line.split('|').forEach(tok => {
        tok = tok.trim();
        if (!tok) return;
        if (tok === '%') {
          if (prev) cur.bars.push({ text: '%', chords: prev.chords });
          else errors.push(`Line ${li + 1}: % has no bar to repeat`);
          return;
        }
        const chords = [];
        tok.split(/\s+/).forEach(sym => {
          const c = parseChord(sym);
          if (c) chords.push(c); else errors.push(`Line ${li + 1}: can’t read “${sym}”`);
        });
        if (chords.length) { prev = { text: tok, chords }; cur.bars.push(prev); }
      });
    });
    return { sections: sections.filter(s => s.bars.length), errors };
  }

  function spansOf(bars, bpb) {
    const out = [];
    bars.forEach((bar, i) => {
      const n = bar.chords.length;
      bar.chords.forEach((c, j) => out.push({ start: i * bpb + (j * bpb) / n, end: i * bpb + ((j + 1) * bpb) / n, chord: c, bar: i }));
    });
    return out;
  }

  function chordAt(spans, t) {
    if (!spans.length) return null;
    for (const s of spans) if (t >= s.start - 1e-9 && t < s.end - 1e-9) return s.chord;
    return t < 0 ? spans[0].chord : spans[spans.length - 1].chord;
  }

  const PATTERNS = {
    block: { name: 'Block', onsets: () => [] },
    beats: { name: 'Beats', onsets: b => range(b) },
    ballad: { name: 'Ballad', onsets: b => (b === 4 ? [0, 1, 1.5, 2, 3] : range(b)) },
    eighths: { name: 'Eighths', onsets: b => range(b * 2).map(i => i / 2) },
  };

  function buildGrid(spans, nBars, bpb, key) {
    const m = new Map();
    const add = (t, change) => {
      const k = Math.round(t * 1000), cur = m.get(k);
      m.set(k, { t: k / 1000, change: change || (cur ? cur.change : false) });
    };
    spans.forEach(s => add(s.start, true));
    const on = (PATTERNS[key] || PATTERNS.block).onsets(bpb);
    for (let b = 0; b < nBars; b++) on.forEach(o => add(b * bpb + o, false));
    return [...m.values()].sort((a, b) => a.t - b.t);
  }

  // Which loop pass a played note belongs to, and its beat inside that pass.
  function place(beat, len, grid) {
    let L = Math.floor(beat / len), t = beat - L * len;
    if (L < 0) { L = 0; t = beat; }
    let nearest = Infinity;
    for (const g of grid) nearest = Math.min(nearest, Math.abs(t - g.t));
    if (len - t < nearest) { L += 1; t -= len; }
    return { pass: L, t };
  }

  const inGap = (gaps, t) => gaps.some(([s, e]) => t >= s - 0.125 && t < e + 0.125);
  const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const sd = a => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };

  function analysePass(o) {
    const beatMs = 60000 / o.bpm;
    const ev = o.events.slice().sort((a, b) => a.t - b.t);
    const clusters = [];
    const cb = 45 / beatMs;
    for (const e of ev) {
      const last = clusters[clusters.length - 1];
      if (last && e.t - last.t0 <= cb) last.notes.push(e); else clusters.push({ t0: e.t, notes: [e] });
    }
    let minGap = Infinity;
    for (let i = 1; i < o.grid.length; i++) minGap = Math.min(minGap, o.grid[i].t - o.grid[i - 1].t);
    if (!isFinite(minGap)) minGap = o.bpb;
    const tol = Math.min(minGap / 2, 160 / beatMs);
    const devs = [], hit = new Set();
    const perBar = range(o.nBars).map(() => ({ j: 0, ok: 0 }));
    let judged = 0, inChord = 0, bassHit = 0, bassTotal = 0, fills = 0, busy = 0, extra = 0;
    for (const c of clusters) {
      let best = -1, bd = Infinity;
      o.grid.forEach((g, i) => { const d = Math.abs(c.t0 - g.t); if (d < bd) { bd = d; best = i; } });
      const onGrid = best >= 0 && bd <= tol;
      const ref = onGrid ? o.grid[best].t : c.t0;
      if (onGrid) { devs.push((c.t0 - o.grid[best].t) * beatMs); hit.add(best); } else extra++;
      const bar = Math.max(0, Math.min(o.nBars - 1, Math.floor(ref / o.bpb)));
      const chord = chordAt(o.spans, ref);
      const rh = c.notes.filter(n => n.note >= o.split);
      const melodic = o.mode === 'fills' && rh.length === 1;
      const free = melodic && inGap(o.gaps, c.t0);
      if (melodic) { if (free) fills++; else busy++; }
      for (const n of c.notes) {
        if (free && n.note >= o.split) continue;
        judged++; perBar[bar].j++;
        if (chord && chord.pcs.includes(n.note % 12)) { inChord++; perBar[bar].ok++; }
      }
      if (onGrid && o.grid[best].change) {
        const lh = c.notes.filter(n => n.note < o.split);
        if (lh.length) {
          bassTotal++;
          const low = lh.reduce((a, b) => (a.note < b.note ? a : b));
          if (chord && low.note % 12 === chord.bass) bassHit++;
        }
      }
    }
    return {
      clusters: clusters.length, devs, bias: mean(devs), spread: sd(devs),
      acc: judged ? inChord / judged : null, bassHit, bassTotal,
      missed: o.grid.length - hit.size, gridCount: o.grid.length, extra, fills, busy,
      perBar: perBar.map(b => (b.j ? b.ok / b.j : null)),
    };
  }

  function verdict(r) {
    if (!r || !r.devs.length) return { word: 'No notes heard', tone: 'none' };
    if (r.spread >= 45) return { word: 'Wobbly', tone: 'bad' };
    if (r.bias <= -25) return { word: 'Rushing', tone: 'warn' };
    if (r.bias >= 25) return { word: 'Dragging', tone: 'warn' };
    if (r.missed > r.gridCount * 0.25) return { word: 'Dropping beats', tone: 'warn' };
    if (r.acc !== null && r.acc < 0.8) return { word: 'Stray notes', tone: 'warn' };
    return { word: r.spread < 25 ? 'Steady' : 'Mostly steady', tone: 'good' };
  }

  function buildMelody(evts, len, q) {
    const open = new Map(), notes = [];
    const close = (note, t) => {
      const s = open.get(note); open.delete(note);
      notes.push({ note, start: s.t, dur: Math.max(0.05, t - s.t), vel: s.vel });
    };
    evts.slice().sort((a, b) => a.t - b.t).forEach(e => {
      if (e.on) { if (open.has(e.note)) close(e.note, e.t); open.set(e.note, { t: e.t, vel: e.vel }); }
      else if (open.has(e.note)) close(e.note, e.t);
    });
    for (const n of [...open.keys()]) close(n, Math.max(open.get(n).t + 0.25, len));
    return notes
      .filter(n => n.start >= -0.25 && n.start < len)
      .map(n => {
        let start = Math.max(0, n.start), dur = Math.min(n.dur, len - start);
        if (q) { start = Math.round(start / q) * q; dur = Math.max(q, Math.round(dur / q) * q); }
        return { note: n.note, start: Math.min(start, len - 0.01), dur, vel: n.vel };
      })
      .sort((a, b) => a.start - b.start);
  }

  function findGaps(notes, len, minGap) {
    const iv = notes.map(n => [n.start, n.start + n.dur]).sort((a, b) => a[0] - b[0]);
    const gaps = [];
    let cur = 0;
    for (const [s, e] of iv) { if (s - cur >= minGap) gaps.push([cur, s]); cur = Math.max(cur, e); }
    if (len - cur >= minGap) gaps.push([cur, len]);
    return gaps;
  }


  // Suggested hand shapes: right hand in close position near middle C, moving
  // as little as possible from the chord before; left hand on bass (+ fifth).
  const isBlack = n => [1, 3, 6, 8, 10].includes(((n % 12) + 12) % 12);
  function rhTones(ch) {
    let t = ch.tones.slice();
    const fifth = (ch.root + 7) % 12;
    if (t.length > 4 && t.includes(fifth)) t = t.filter(p => p !== fifth);
    if (t.length > 4) t = t.filter(p => p !== ch.root);
    return t.slice(0, 4);
  }
  function closeVoicings(pcs) {
    const out = [], sorted = pcs.slice().sort((a, b) => a - b);
    for (let r = 0; r < sorted.length; r++) {
      const order = sorted.slice(r).concat(sorted.slice(0, r));
      for (const base of [48, 60, 72]) {
        const notes = [base + order[0]];
        for (let i = 1; i < order.length; i++) {
          let n = notes[i - 1] + 1;
          while (n % 12 !== order[i]) n++;
          notes.push(n);
        }
        if (notes[0] >= 52 && notes[notes.length - 1] <= 79) out.push(notes);
      }
    }
    return out;
  }
  function rhFingers(n) {
    if (n.length === 1) return [1];
    if (n.length === 2) { const d = n[1] - n[0]; return [1, d >= 5 ? 5 : d >= 3 ? 3 : 2]; }
    if (n.length === 3) return [1, n[2] - n[1] >= 5 ? 2 : 3, 5];
    const g = [n[1] - n[0], n[2] - n[1], n[3] - n[2]];
    return g[2] <= 2 && g[1] >= 4 ? [1, 2, 4, 5] : [1, 2, 3, 5];
  }
  function voice(ch, prev) {
    const cands = closeVoicings(rhTones(ch));
    const cost = v => {
      const mean = v.reduce((a, b) => a + b, 0) / v.length;
      if (!prev) return Math.abs(mean - 64);
      const pm = prev.reduce((a, b) => a + b, 0) / prev.length;
      return Math.abs(mean - pm) * 2 + Math.abs(v[v.length - 1] - prev[prev.length - 1]) + (v[0] < 53 ? 4 : 0);
    };
    const rh = cands.sort((a, b) => cost(a) - cost(b))[0] || [];
    const bass = 40 + ((ch.bass - 40) % 12 + 12) % 12;
    const lh = [bass];
    if (ch.bass === ch.root) {
      const iv = [7, 6, 8].find(i => ch.ints.includes(i));
      if (iv !== undefined) lh.push(bass + iv);
    }
    return { rh, rf: rhFingers(rh), lh, lf: lh.length > 1 ? [5, 1] : [5] };
  }
  function voiceBars(bars) {
    let prev = null;
    return bars.map(bar => bar.chords.map(ch => { const v = voice(ch, prev); prev = v.rh; return v; }));
  }

  return { voiceBars, isBlack, parseChord, parseChart, spansOf, chordAt, PATTERNS, buildGrid, place, analysePass, verdict, buildMelody, findGaps, inGap, noteName, mean, sd };
})();
if (typeof module !== 'undefined') module.exports = Core;
