// Crystal Delve — an original dig-and-climb arcade game.
// Plain JavaScript + Canvas, no dependencies.
(() => {
"use strict";

// ---------------------------------------------------------------- constants
const W = 28, H = 16, T = 32, HUD = 52;
const CW = W * T, CH = H * T + HUD;
const RUN = 6.2, CLIMB = 5.2, FALL = 9.5;
const HOLE_OPEN = 5.2, HOLE_OPENING = 0.28, HOLE_OPENING_IRON = 0.6, HOLE_CLOSING = 0.9;
const HEAT_PER_DIG_IRON = 55;
const TRAP_TIME = 3.0;
const HEAT_PER_DIG = 32, HEAT_COOL = 26, OVERHEAT = 1.5;
const FLARE_RADIUS = 5.5, FLARE_STUN = 2.8;
const START_LIVES = 5;

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
let DPR = 1;
const dark = document.createElement("canvas");
dark.width = CW; dark.height = H * T;
const dctx = dark.getContext("2d");

// ---------------------------------------------------------------- storage
const store = {
  get(k, d) { try { const v = localStorage.getItem("crystalDelve." + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("crystalDelve." + k, JSON.stringify(v)); } catch (e) {} },
};
// graphics quality: High renders at the screen's pixel density (up to 2x) with bloom + fog
let gfxHigh = store.get("gfx", true), autoLowRes = false, slowFrames = 0;
function applyGfx() {
  DPR = gfxHigh && !autoLowRes ? Math.min(2, Math.max(1, window.devicePixelRatio || 1)) : 1;
  canvas.width = Math.round(CW * DPR); canvas.height = Math.round(CH * DPR);
}
applyGfx();

// ---------------------------------------------------------------- audio
// Everything is synthesized with WebAudio: no audio files. All melodies are original.
const NOTE_IDX = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function nf(n) { // "C#5" -> Hz
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(n); if (!m) return 0;
  const midi = 12 * (+m[3] + 1) + NOTE_IDX[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
  return 440 * Math.pow(2, (midi - 69) / 12);
}
const Sound = (() => {
  let ac = null, master, sfx, mus, verb, verbIn, noiseBuf;
  let muted = store.get("muted", false);
  const VOL = 0.55;
  function ensure() {
    if (ac) return true;
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
      master = ac.createGain(); master.gain.value = muted ? 0 : VOL;
      master.connect(comp); comp.connect(ac.destination);
      sfx = ac.createGain(); sfx.gain.value = 0.9; sfx.connect(master);
      mus = ac.createGain(); mus.gain.value = 0.3; mus.connect(master);
      // cave reverb: generated decaying-noise impulse
      verb = ac.createConvolver();
      const len = ac.sampleRate * 2.4, ir = ac.createBuffer(2, len, ac.sampleRate);
      for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
      verb.buffer = ir;
      verbIn = ac.createGain(); verbIn.gain.value = 0.32; verbIn.connect(verb);
      const vOut = ac.createGain(); vOut.gain.value = 0.55; verb.connect(vOut); vOut.connect(master);
      noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
      const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    } catch (e) { ac = null; }
    return !!ac;
  }
  function outFor(o) {
    const bus = o.bus || sfx;
    if (o.pan == null || !ac.createStereoPanner) return bus;
    const p = ac.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, o.pan)); p.connect(bus); return p;
  }
  // generic voice: oscillator -> filter -> gain envelope -> bus (+ reverb send)
  function tone(f, dur, o = {}) {
    if (!ensure() || !f) return;
    const t0 = (o.at != null ? o.at : ac.currentTime) + (o.delay || 0);
    const osc = ac.createOscillator(), g = ac.createGain();
    osc.type = o.type || "square";
    osc.frequency.setValueAtTime(f, t0);
    if (o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f * o.slide), t0 + (o.slideTime || dur));
    if (o.detune) osc.detune.value = o.detune;
    if (o.vib) { const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = o.vibRate || 5.5; lg.gain.value = f * o.vib; l.connect(lg); lg.connect(osc.frequency); l.start(t0 + 0.12); l.stop(t0 + dur + 0.1); }
    let node = osc;
    if (o.lp || o.hp || o.bp) {
      const fl = ac.createBiquadFilter(); fl.type = o.lp ? "lowpass" : o.hp ? "highpass" : "bandpass";
      fl.frequency.value = o.lp || o.hp || o.bp; if (o.q) fl.Q.value = o.q;
      if (o.lpTo) fl.frequency.exponentialRampToValueAtTime(o.lpTo, t0 + dur);
      osc.connect(fl); node = fl;
    }
    const v = o.vol == null ? 0.2 : o.vol, a = o.attack || 0.005, r = o.release || Math.min(0.25, dur * 0.6);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(v, t0 + a);
    if (o.sustain) g.gain.setValueAtTime(v, Math.max(t0 + a, t0 + dur - r));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    node.connect(g); g.connect(outFor(o));
    if (o.rev) { const s2 = ac.createGain(); s2.gain.value = o.rev; g.connect(s2); s2.connect(verbIn); }
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }
  function noise(dur, o = {}) {
    if (!ensure()) return;
    const t0 = (o.at != null ? o.at : ac.currentTime) + (o.delay || 0);
    const s = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noiseBuf; s.loop = true;
    fl.type = o.type || "highpass"; fl.frequency.setValueAtTime(o.f || 800, t0); if (o.q) fl.Q.value = o.q;
    if (o.fTo) fl.frequency.exponentialRampToValueAtTime(o.fTo, t0 + dur);
    const v = o.vol == null ? 0.2 : o.vol;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(v, t0 + (o.attack || 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(fl); fl.connect(g); g.connect(outFor(o));
    if (o.rev) { const s2 = ac.createGain(); s2.gain.value = o.rev; g.connect(s2); s2.connect(verbIn); }
    s.start(t0, Math.random() * 1.5); s.stop(t0 + dur + 0.05);
  }
  const rv = (a, b) => a + Math.random() * (b - a);
  let stepAlt = 0;
  return {
    ensure, tone, noise, get ac() { return ac; }, get mus() { return mus; },
    unlock() { if (ensure() && ac.state === "suspended") ac.resume(); },
    toggle() { muted = !muted; store.set("muted", muted); if (ensure()) master.gain.setTargetAtTime(muted ? 0 : VOL, ac.currentTime, 0.03); return muted; },
    get muted() { return muted; },
    duck(on) { if (ensure()) mus.gain.setTargetAtTime(on ? 0.1 : 0.3, ac.currentTime, 0.15); },

    // --- per-footstep sounds (left/right alternate, panned to the miner's position)
    foot(surface, pan) {
      stepAlt ^= 1; const L = stepAlt, p = pan + (L ? -0.06 : 0.06), d = rv(0.95, 1.06);
      if (surface === "iron") {
        tone(rv(1650, 1900) * d, 0.09, { type: "triangle", vol: 0.05, pan: p, rev: 0.25 });
        tone(rv(2650, 3000) * d, 0.06, { type: "sine", vol: 0.03, pan: p, rev: 0.25 });
        noise(0.03, { type: "bandpass", f: 4200, q: 2, vol: 0.06, pan: p });
        tone(L ? 120 : 105, 0.05, { type: "sine", vol: 0.1, pan: p });
      } else if (surface === "wood") {
        tone(rv(260, 300) * d, 0.07, { type: "triangle", vol: 0.1, lp: 1400, pan: p });
        noise(0.04, { type: "bandpass", f: 1500, q: 1.5, vol: 0.06, pan: p });
      } else if (surface === "squish") {
        tone(300 * d, 0.1, { type: "sine", vol: 0.08, slide: 0.4, pan: p });
      } else { // rock: heel thud + gravel
        tone((L ? 92 : 80) * d, 0.06, { type: "sine", vol: 0.15, pan: p });
        noise(0.055, { type: "bandpass", f: (L ? 950 : 750) * d, q: 1.1, vol: 0.1, pan: p });
        if (Math.random() < 0.35) noise(0.03, { type: "highpass", f: 5000, vol: 0.025, delay: 0.03, pan: p });
      }
    },
    rung(pan, i) {
      const p = pan + (i % 2 ? -0.08 : 0.08), f = rv(430, 520);
      tone(f, 0.06, { type: "triangle", vol: 0.09, lp: 2200, pan: p, rev: 0.15 });   // hand slaps the rung
      tone(f * 0.5, 0.08, { type: "sine", vol: 0.08, delay: 0.035, pan: -p });        // foot follows
      noise(0.035, { type: "bandpass", f: 2600, q: 3, vol: 0.04, pan: p });
      if (Math.random() < 0.18) tone(rv(180, 240), 0.22, { type: "sawtooth", vol: 0.018, slide: 1.3, lp: 900, pan: p, delay: 0.04 }); // creak
    },
    grab(pan, i) { const p = pan + (i % 2 ? -0.1 : 0.1); noise(0.11, { type: "bandpass", f: rv(2400, 3600), q: 0.9, vol: 0.06, attack: 0.02, pan: p }); tone(rv(700, 900), 0.04, { type: "triangle", vol: 0.03, pan: p, delay: 0.02 }); },
    gloomStep(pan, vol) { if (vol <= 0.02) return; tone(rv(240, 320), 0.11, { type: "sine", vol: 0.09 * vol, slide: 0.45, pan }); noise(0.07, { type: "lowpass", f: 700, vol: 0.06 * vol, pan }); },
    digIron() {
      tone(900, 0.5, { type: "sawtooth", vol: 0.07, slide: 1.8, lp: 4000, rev: 0.3 });              // grinding whine
      noise(0.5, { type: "bandpass", f: 3200, fTo: 1800, q: 1.4, vol: 0.18, rev: 0.4 });           // sparks
      [523, 1404, 2117, 2890].forEach((f, i) => tone(f, 1.0 - i * 0.15, { type: "sine", vol: 0.06 - i * 0.01, delay: 0.42, rev: 0.6 })); // clang ring
      tone(60, 0.3, { type: "sine", vol: 0.3, slide: 0.6, delay: 0.4 });
    },

    // --- movement
    step() { stepAlt ^= 1; noise(0.05, { type: "bandpass", f: stepAlt ? 900 : 700, q: 1.2, vol: 0.09 }); tone(stepAlt ? 95 : 82, 0.05, { type: "sine", vol: 0.12 }); },
    climb() { tone(rv(520, 600), 0.045, { type: "triangle", vol: 0.07, lp: 1800 }); noise(0.03, { type: "bandpass", f: 2400, q: 3, vol: 0.05 }); },
    rustle() { noise(0.12, { type: "bandpass", f: rv(2500, 3500), q: 0.8, vol: 0.07, attack: 0.03 }); },
    fall() { tone(900, 0.45, { type: "sine", vol: 0.05, slide: 0.35 }); },
    land(h) { const k = Math.min(1, 0.4 + h * 0.15); tone(70, 0.16, { type: "sine", vol: 0.28 * k, slide: 0.5 }); noise(0.1, { type: "lowpass", f: 600, vol: 0.14 * k }); },
    crumble() { noise(0.35, { type: "bandpass", f: 500, fTo: 150, q: 0.7, vol: 0.28, rev: 0.4 }); for (let i = 0; i < 4; i++) tone(rv(150, 300), 0.06, { type: "square", vol: 0.05, lp: 900, delay: i * 0.05 }); },

    // --- digging (the core tactic: make it feel good)
    dig() {
      tone(180, 0.22, { type: "sawtooth", vol: 0.12, slide: 3.2, lp: 2500 });       // drill whine up
      noise(0.26, { type: "bandpass", f: 1200, fTo: 300, q: 0.9, vol: 0.3, rev: 0.3 }); // rock spray
      tone(65, 0.25, { type: "sine", vol: 0.32, slide: 0.6, delay: 0.05 });           // thump
      for (let i = 0; i < 3; i++) tone(rv(300, 700), 0.04, { type: "triangle", vol: 0.06, delay: 0.08 + i * 0.05 }); // pebbles
    },
    fizzle() { tone(240, 0.14, { type: "sawtooth", vol: 0.08, slide: 0.5, lp: 1200 }); noise(0.08, { f: 3000, vol: 0.05 }); },
    holeTick(urgency) { tone(1100 + urgency * 500, 0.03, { type: "square", vol: 0.035 + urgency * 0.03, lp: 3000 }); },
    holeClosing() { noise(0.9, { type: "lowpass", f: 200, fTo: 500, vol: 0.12, attack: 0.3 }); },
    holeSeal() { tone(55, 0.22, { type: "sine", vol: 0.25 }); noise(0.15, { type: "lowpass", f: 400, vol: 0.12 }); },
    overheat() { [0, 0.14].forEach((d) => tone(880, 0.1, { type: "square", vol: 0.1, lp: 2500, delay: d })); noise(0.6, { f: 4000, vol: 0.06, delay: 0.05 }); },
    ready() { tone(1320, 0.12, { type: "sine", vol: 0.09, rev: 0.3 }); tone(1760, 0.18, { type: "sine", vol: 0.07, delay: 0.07, rev: 0.3 }); },

    // --- treasure
    gem(c) {
      const base = ["E5", "G5", "A5", "B5", "D6", "E6"][Math.min(c, 6) - 1] || "E5", f = nf(base);
      tone(f, 0.18, { type: "triangle", vol: 0.16, rev: 0.6 }); tone(f * 1.5, 0.28, { type: "sine", vol: 0.11, delay: 0.05, rev: 0.6 });
      tone(f * 2, 0.35, { type: "sine", vol: 0.06, delay: 0.1, rev: 0.7 });
    },
    portal() { ["A4", "C#5", "E5", "A5", "C#6", "E6"].forEach((n, i) => tone(nf(n), 0.9, { type: "triangle", vol: 0.1, delay: i * 0.07, rev: 0.8, vib: 0.01 })); noise(1.2, { type: "bandpass", f: 3000, fTo: 8000, vol: 0.05, attack: 0.4, rev: 0.5 }); },
    warp() { tone(200, 0.7, { type: "sine", vol: 0.18, slide: 8, rev: 0.6 }); noise(0.7, { type: "bandpass", f: 400, fTo: 6000, q: 2, vol: 0.12, rev: 0.6 }); },
    oneUp() { ["C5", "E5", "G5", "C6", "G5", "C6"].forEach((n, i) => tone(nf(n), 0.09, { type: "square", vol: 0.07, lp: 4000, delay: i * 0.07 })); },

    // --- gloomlings
    trap() { tone(420, 0.25, { type: "triangle", vol: 0.15, slide: 0.45, vib: 0.06, vibRate: 14 }); tone(140, 0.12, { type: "sine", vol: 0.2, delay: 0.05 }); },
    escape() { tone(200, 0.16, { type: "triangle", vol: 0.1, slide: 2.2 }); },
    crush() { noise(0.4, { type: "lowpass", f: 900, fTo: 120, vol: 0.4, rev: 0.4 }); tone(80, 0.45, { type: "square", vol: 0.14, slide: 0.4, lp: 600 }); tone(320, 0.3, { type: "sawtooth", vol: 0.06, slide: 0.3, lp: 1200, delay: 0.08 }); },
    respawn() { tone(160, 0.7, { type: "sine", vol: 0.09, slide: 2.5, vib: 0.04, rev: 0.8 }); },
    snatch() { tone(700, 0.12, { type: "square", vol: 0.06, slide: 0.6, lp: 2000 }); },
    clink() { tone(nf("E6"), 0.15, { type: "triangle", vol: 0.07, rev: 0.5 }); },
    stun() { tone(1500, 0.25, { type: "sine", vol: 0.05, vib: 0.08, vibRate: 20 }); },

    // --- big moments
    flare() { noise(0.7, { type: "bandpass", f: 1500, fTo: 6000, vol: 0.25, rev: 0.6 }); tone(1600, 0.6, { type: "sine", vol: 0.12, slide: 0.4, rev: 0.7 }); tone(100, 0.3, { type: "sine", vol: 0.25 }); },
    die() { tone(520, 0.8, { type: "sawtooth", vol: 0.16, slide: 0.2, lp: 2000, lpTo: 300 }); noise(0.5, { type: "lowpass", f: 1500, fTo: 200, vol: 0.18, rev: 0.5 }); },
    blip() { tone(660, 0.05, { type: "square", vol: 0.06, lp: 3000 }); },
    select() { tone(880, 0.08, { type: "triangle", vol: 0.1 }); tone(1320, 0.12, { type: "triangle", vol: 0.08, delay: 0.06, rev: 0.3 }); },
  };
})();

// ---------------------------------------------------------------- music
// Original compositions. Each bar is 16 sixteenth-note steps:
// note name = new note, "-" = hold, "." = rest.
const SONGS = {
  title: {
    bpm: 84, pad: true, drums: null, bass: "x...............", arp: 4,
    chords: [["A3", "C4", "E4"], ["E3", "G3", "B3"], ["F3", "A3", "C4"], ["G3", "B3", "D4"]],
    lead: [
      "A4 - - - - - E5 - - - D5 - C5 - - -",
      "B4 - - - - - - - G4 - - - - - - -",
      "A4 - - - C5 - - - F5 - - - E5 - - -",
      "D5 - - - - - - - . . . . . . . .",
    ],
  },
  delve: {
    bpm: 112, pad: true, drums: "k.h.s.h.k.hks.h.", bass: "x..x..x.x..x.o..", arp: 1,
    chords: [["A3", "C4", "E4"], ["F3", "A3", "C4"], ["C4", "E4", "G4"], ["G3", "B3", "D4"], ["A3", "C4", "E4"], ["F3", "A3", "C4"], ["G3", "B3", "D4"], ["E3", "G#3", "B3"]],
    lead: [
      "A4 - - C5 E5 - - D5 C5 - B4 - A4 - - -",
      "F4 - A4 - C5 - - - D5 - C5 - A4 - - -",
      "G4 - - C5 E5 - G5 - E5 - D5 - C5 - - -",
      "B4 - D5 - G5 - - - F5 - E5 - D5 - - -",
      "E5 - - A5 G5 - E5 - D5 - E5 - C5 - - -",
      "A4 - C5 - F5 - - - E5 - D5 - C5 - - -",
      "D5 - - G5 F5 - D5 - B4 - C5 - D5 - - -",
      "E5 - - - G#5 - - - B5 - - - E5 - - -",
    ],
  },
  undercurrent: {
    bpm: 100, pad: true, drums: "k...s..hk.k.s...", bass: "x.....x.x...x.o.", arp: 2,
    chords: [["D3", "F3", "A3"], ["Bb2", "D3", "F3"], ["F3", "A3", "C4"], ["C3", "E3", "G3"], ["D3", "F3", "A3"], ["G3", "Bb3", "D4"], ["A3", "C#4", "E4"], ["A3", "C#4", "E4"]],
    lead: [
      "D5 - - - F5 - E5 - D5 - A4 - - - - -",
      "Bb4 - D5 - F5 - - - E5 - D5 - C5 - - -",
      "A4 - C5 - F5 - - - G5 - F5 - E5 - - -",
      "E5 - - - G5 - - - C5 - - - . . . .",
      "D5 - F5 - A5 - - - G5 - F5 - E5 - D5 -",
      "Bb4 - D5 - G5 - - - F5 - E5 - D5 - - -",
      "C#5 - E5 - A5 - - - G5 - E5 - C#5 - - -",
      "A4 - - - - - - - . . . . . . . .",
    ],
  },
  glimmer: {
    bpm: 126, pad: false, drums: "k.hhs.hhk.hks.hh", bass: "x.xox.xox.xox.xo", arp: 1,
    chords: [["E3", "G3", "B3"], ["C3", "E3", "G3"], ["D3", "F#3", "A3"], ["B2", "D#3", "F#3"], ["E3", "G3", "B3"], ["C3", "E3", "G3"], ["A2", "C3", "E3"], ["B2", "D#3", "F#3"]],
    lead: [
      "E5 . E5 G5 B5 - A5 G5 F#5 - E5 - D5 - E5 -",
      "C5 - E5 - G5 - - - F#5 - E5 - D5 - C5 -",
      "D5 . D5 F#5 A5 - G5 F#5 E5 - D5 - C5 - D5 -",
      "B4 - D#5 - F#5 - - - B5 - - - A5 - F#5 -",
      "G5 - F#5 - E5 - B4 - E5 - G5 - B5 - - -",
      "C6 - B5 - G5 - E5 - G5 - - - E5 - - -",
      "A5 - G5 - E5 - C5 - D5 - E5 - F#5 - - -",
      "B5 - - - F#5 - - - D#5 - - - B4 - - -",
    ],
  },
};
// one-shot jingles: [note, startStep, lengthSteps]
const JINGLES = {
  intro: { bpm: 140, notes: [["E4", 0, 2], ["A4", 2, 2], ["C5", 4, 2], ["E5", 6, 6], ["A3", 0, 12, "bass"]] },
  clear: { bpm: 150, notes: [["C5", 0, 2], ["E5", 2, 2], ["G5", 4, 2], ["C6", 6, 4], ["B5", 10, 2], ["C6", 12, 8], ["C3", 0, 6, "bass"], ["G3", 6, 6, "bass"], ["C3", 12, 8, "bass"]] },
  death: { bpm: 140, notes: [["E5", 0, 2], ["D#5", 2, 2], ["D5", 4, 2], ["C#5", 6, 6], ["A2", 0, 12, "bass"]] },
  over: { bpm: 90, notes: [["A4", 0, 4], ["G4", 4, 4], ["F4", 8, 4], ["E4", 12, 4], ["A3", 16, 12], ["A2", 0, 16, "bass"], ["E2", 16, 12, "bass"]] },
  win: { bpm: 132, notes: [["C5", 0, 2], ["C5", 2, 1], ["C5", 3, 1], ["E5", 4, 4], ["G5", 8, 2], ["E5", 10, 2], ["G5", 12, 2], ["C6", 14, 10], ["C3", 0, 8, "bass"], ["F3", 8, 6, "bass"], ["G3", 14, 4, "bass"], ["C3", 18, 6, "bass"]] },
};
const LEVEL_SONGS = ["delve", "undercurrent", "glimmer", "delve", "undercurrent", "glimmer", "undercurrent", "glimmer"];

const Music = (() => {
  let enabled = store.get("music", true), song = null, name = "", step = 0, next = 0, timer = null, tempo = 1, escape = false;
  const parsed = {};
  function parse(s) {
    if (parsed[s.name]) return parsed[s.name];
    const lead = s.lead.map((bar) => {
      const t = bar.trim().split(/\s+/), out = [];
      for (let i = 0; i < 16; i++) {
        const tok = t[i] || ".";
        if (tok === "-" || tok === ".") { out.push(null); continue; }
        let len = 1; while (t[i + len] === "-") len++;
        out.push([nf(tok), len]);
      }
      return out;
    });
    return (parsed[s.name] = { lead, chords: s.chords.map((c) => c.map(nf)) });
  }
  function voiceLead(f, t, d) { Sound.tone(f, d, { at: t, type: "square", vol: 0.075, lp: 2600, vib: 0.006, attack: 0.01, sustain: true, release: 0.08, bus: Sound.mus, rev: 0.35 }); Sound.tone(f, d, { at: t, type: "triangle", vol: 0.07, detune: 6, sustain: true, release: 0.08, bus: Sound.mus }); }
  function voiceBass(f, t, d) { Sound.tone(f, d, { at: t, type: "triangle", vol: 0.22, sustain: true, release: 0.05, bus: Sound.mus }); Sound.tone(f, d, { at: t, type: "square", vol: 0.03, lp: 500, sustain: true, bus: Sound.mus }); }
  function voiceArp(f, t, d) { Sound.tone(f, d, { at: t, type: "square", vol: 0.028, lp: 1800, lpTo: 600, bus: Sound.mus, rev: 0.25 }); }
  function voicePad(fs, t, d) { for (const f of fs) { Sound.tone(f, d, { at: t, type: "sawtooth", vol: 0.018, lp: 900, attack: d * 0.3, release: d * 0.4, sustain: true, detune: -7, bus: Sound.mus, rev: 0.6 }); Sound.tone(f, d, { at: t, type: "sawtooth", vol: 0.018, lp: 900, attack: d * 0.3, release: d * 0.4, sustain: true, detune: 7, bus: Sound.mus }); } }
  function drum(ch, t) {
    if (ch === "k") { Sound.tone(150, 0.18, { at: t, type: "sine", vol: 0.32, slide: 0.27, slideTime: 0.12, bus: Sound.mus }); }
    else if (ch === "s") { Sound.noise(0.14, { at: t, type: "bandpass", f: 1800, q: 0.8, vol: 0.13, bus: Sound.mus, rev: 0.3 }); Sound.tone(190, 0.08, { at: t, type: "triangle", vol: 0.08, bus: Sound.mus }); }
    else if (ch === "h") { Sound.noise(0.035, { at: t, f: 7000, vol: 0.045, bus: Sound.mus }); }
    else if (ch === "o") { Sound.noise(0.16, { at: t, f: 6000, vol: 0.04, bus: Sound.mus }); }
  }
  function schedule(st, t) {
    const p = parse(song), bars = song.lead.length, bar = Math.floor(st / 16) % bars, i = st % 16;
    const sixteenth = 60 / (song.bpm * tempo) / 4, chord = p.chords[bar % p.chords.length];
    const ld = p.lead[bar][i];
    if (ld) voiceLead(escape ? ld[0] : ld[0], t, ld[1] * sixteenth * 0.95);
    if (song.bass) { const b = song.bass[i]; if (b === "x") voiceBass(chord[0] / 2, t, sixteenth * 1.8); else if (b === "o") voiceBass(chord[0], t, sixteenth * 1.2); }
    if (song.arp && i % song.arp === 0) voiceArp(chord[(i / song.arp) % chord.length] * 2, t, sixteenth * song.arp * 0.9);
    if (song.pad && i === 0) voicePad(chord, t, sixteenth * 16);
    if (song.drums) drum(song.drums[i], t);
    if (escape) { if (i % 2 === 1) drum("h", t); if (i === 8 && !song.drums) drum("k", t); }
  }
  function tick() {
    const ac = Sound.ac; if (!ac || !song) return;
    if (next < ac.currentTime - 0.25) next = ac.currentTime + 0.05; // tab was asleep: resync
    while (next < ac.currentTime + 0.15) {
      schedule(step, next);
      next += 60 / (song.bpm * tempo) / 4;
      step = (step + 1) % (song.lead.length * 16);
    }
  }
  return {
    get enabled() { return enabled; },
    toggle() { enabled = !enabled; store.set("music", enabled); if (!enabled) this.stop(); return enabled; },
    play(n) {
      if (!enabled || !Sound.ensure()) return;
      if (song && name === n) return;
      this.stop();
      song = SONGS[n]; song.name = n; name = n; step = 0; tempo = 1; escape = false;
      next = Sound.ac.currentTime + 0.1;
      timer = setInterval(tick, 25); tick();
    },
    stop() { if (timer) clearInterval(timer); timer = null; song = null; name = ""; },
    setEscape(on) { escape = on; tempo = on ? 1.14 : 1; },
    jingle(n) {
      if (!enabled || !Sound.ensure()) return;
      this.stop();
      const j = JINGLES[n], s16 = 60 / j.bpm / 4, t0 = Sound.ac.currentTime + 0.05;
      for (const [note, st, len, kind] of j.notes) {
        const f = nf(note), t = t0 + st * s16, d = len * s16 * 0.95;
        if (kind === "bass") voiceBass(f, t, d); else { voiceLead(f, t, d); Sound.tone(f * 2, d, { at: t, type: "sine", vol: 0.03, bus: Sound.mus, rev: 0.5 }); }
      }
    },
    get current() { return name; },
  };
})();

// ---------------------------------------------------------------- input
const keys = { left: false, right: false, up: false, down: false };
const press = { digL: false, digR: false, flare: false };
const KEYMAP = {
  ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
  ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down",
};
function audioKick() { Sound.unlock(); if (state === "title" && !Music.current) Music.play("title"); }
addEventListener("keydown", (e) => {
  audioKick();
  if (KEYMAP[e.code]) { keys[KEYMAP[e.code]] = true; e.preventDefault(); }
  if (e.repeat) return;
  switch (e.code) {
    case "KeyZ": case "KeyQ": press.digL = true; break;
    case "KeyX": case "KeyE": press.digR = true; break;
    case "Space": e.preventDefault(); if (state === "play") press.flare = true; else onConfirm(); break;
    case "Enter": onConfirm(); break;
    case "Escape": case "Backspace": if (state === "title") { menuBack(); break; } togglePause(); break;
    case "KeyP": togglePause(); break;
    case "KeyR": if (state === "play") killPlayer("restart"); break;
    case "KeyM": syncAudioButtons(Sound.toggle()); break;
    case "KeyT": if (state === "title" || state === "paused" || state === "intro") setTheme(themeIndex + 1); break;
    case "KeyN": Music.toggle(); syncAudioButtons(); if (Music.enabled) resumeMusic(); break;
  }
  if (state === "title") {
    if (e.code === "ArrowUp" || e.code === "KeyW") menuMove(-1);
    if (e.code === "ArrowDown" || e.code === "KeyS") menuMove(1);
  }
});
addEventListener("keyup", (e) => { if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = false; });
addEventListener("blur", () => { for (const k in keys) keys[k] = false; if (state === "play") togglePause(); });
function canvasPoint(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * CW / r.width, y: (e.clientY - r.top) * CH / r.height };
}
function hitMenu(p) { return menuHits.find((h) => p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h); }
canvas.addEventListener("pointermove", (e) => {
  if (state !== "title") return;
  const h = hitMenu(canvasPoint(e));
  if (h && h.i !== menu.sel) { menu.sel = h.i; menuHover(); }
  canvas.style.cursor = h ? "pointer" : "default";
});
canvas.addEventListener("pointerdown", (e) => {
  audioKick();
  if (state === "title") { const h = hitMenu(canvasPoint(e)); if (h) { menu.sel = h.i; menuActivate(); } return; }
  if (state !== "play") onConfirm();
});

// touch pad
document.querySelectorAll("[data-key]").forEach((b) => {
  const k = b.dataset.key;
  const on = (e) => {
    e.preventDefault(); audioKick();
    if (k in keys) keys[k] = true;
    if (state === "title") { if (k === "up") menuMove(-1); else if (k === "down") menuMove(1); else if (k === "left") menuBack(); else menuActivate(); }
    else if (state !== "play") onConfirm(); else if (k in press) press[k] = true;
    b.classList.add("on");
  };
  const off = (e) => { e.preventDefault(); if (k in keys) keys[k] = false; b.classList.remove("on"); };
  b.addEventListener("pointerdown", on);
  b.addEventListener("pointerup", off); b.addEventListener("pointercancel", off); b.addEventListener("pointerleave", off);
});
document.getElementById("pauseBtn")?.addEventListener("click", () => togglePause());
document.getElementById("muteBtn")?.addEventListener("click", () => { audioKick(); syncAudioButtons(Sound.toggle()); });
document.getElementById("themeBtn")?.addEventListener("click", () => { audioKick(); if (state === "title") { menu.screen = "themes"; menu.sel = themeIndex; Sound.select(); } else setTheme(themeIndex + 1); });
document.getElementById("musicBtn")?.addEventListener("click", () => { audioKick(); Music.toggle(); syncAudioButtons(); if (Music.enabled) resumeMusic(); });
function syncAudioButtons() {
  const m = document.getElementById("muteBtn"), b = document.getElementById("musicBtn");
  if (m) m.textContent = Sound.muted ? "🔇" : "🔊";
  if (b) { b.textContent = "🎵"; b.style.opacity = Music.enabled ? "1" : "0.35"; }
}
function resumeMusic() {
  if (state === "title") Music.play("title");
  else if (state === "play" || state === "paused") { Music.play(currentSong()); Music.setEscape(exitOpen); }
}
syncAudioButtons();

// ---------------------------------------------------------------- utils
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function mulberry(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const key = (x, y) => x + "," + y;

// level palettes (hue of rock, hue of crystals)
const PALETTES = [
  { rock: 28, sat: 35, gem: 190, bg: 230 },
  { rock: 200, sat: 20, gem: 150, bg: 210 },
  { rock: 15, sat: 40, gem: 280, bg: 260 },
  { rock: 40, sat: 25, gem: 45, bg: 20 },
  { rock: 120, sat: 18, gem: 320, bg: 160 },
  { rock: 260, sat: 18, gem: 170, bg: 250 },
  { rock: 0, sat: 25, gem: 200, bg: 340 },
  { rock: 300, sat: 22, gem: 55, bg: 280 },
];

// visual themes: "caves" keeps a palette per level, the others restyle every level
const THEMES = [
  { id: "caves", name: "Crystal Caves" },
  { id: "forge", name: "Molten Forge", rock: 14, sat: 42, light: -4, gem: 32, bg: 8, mote: "ember", dark: 0.6,
    ladder: ["#4b4d58", "#8d90a0", "#6a6d7c", "#c3c6d4"], vineHue: 18, crack: "#ff7a2a" },
  { id: "jungle", name: "Jungle Ruins", rock: 92, sat: 22, light: 2, gem: 48, bg: 140, mote: "spore", dark: 0.55,
    ladder: ["#5b4a2a", "#8f7a45", "#6f5b33", "#b9a36a"], vineHue: 105, crack: "#9be37a" },
  { id: "neon", name: "Neon Abyss", rock: 262, sat: 30, light: -6, gem: 305, bg: 255, mote: "neon", dark: 0.62,
    ladder: ["#1f6f8a", "#4fe3ff", "#2aa2c4", "#b8f6ff"], vineHue: 190, crack: "#ff4fd8" },
  { id: "frost", name: "Frost Hollow", rock: 205, sat: 26, light: 16, gem: 188, bg: 215, mote: "snow", dark: 0.5,
    ladder: ["#7d8fa3", "#c9d8e6", "#9fb2c4", "#eef6ff"], vineHue: 175, crack: "#bfe8ff" },
];
let themeIndex = clamp(store.get("theme", 0) | 0, 0, THEMES.length - 1);
function paletteFor(i) {
  const th = THEMES[themeIndex];
  if (th.id === "caves") return PALETTES[i % PALETTES.length];
  return Object.assign({}, th, { rock: th.rock + ((i % 3) - 1) * 6, gem: th.gem + ((i % 4) - 1.5) * 8, bg: th.bg + ((i % 3) - 1) * 5 });
}
function setTheme(n) {
  themeIndex = (n + THEMES.length) % THEMES.length; store.set("theme", themeIndex);
  const ai = state === "title" ? 0 : artIndex();
  pal = paletteFor(ai);
  buildBackground(ai); buildTiles();
  if (state !== "title") themeToast = { text: "Theme: " + THEMES[themeIndex].name, t: 2 };
  Sound.select();
}
let themeToast = null;

// ---------------------------------------------------------------- profile: XP, levels, shards, upgrades
const profile = Object.assign({ xp: 0, shards: 0, up: {}, bestDepth: 0 }, store.get("profile", {}));
profile.up = profile.up || {};
function saveProfile() { store.set("profile", profile); }
const MAX_LEVEL = 50;
const xpNeed = (n) => Math.round(60 * Math.pow(n, 1.55));
function levelInfo() {
  let l = 1, x = profile.xp;
  while (l < MAX_LEVEL && x >= xpNeed(l)) { x -= xpNeed(l); l++; }
  return { level: l, into: x, need: xpNeed(l) };
}
let runXP = 0, runShards = 0;
function gainXP(n, fx, fy) {
  const before = levelInfo().level;
  profile.xp += n; runXP += n;
  const after = levelInfo().level;
  if (after > before && state !== "title") {
    floater((fx != null ? fx : player.fx) + 0.5, (fy != null ? fy : player.fy) - 0.6, `LEVEL UP!  Lv ${after}`, "#ffe27a");
    Sound.oneUp(); flash = Math.max(flash, 0.25);
  }
}
function gainShards(n) { profile.shards += n; runShards += n; }
const UPGRADES = [
  { id: "cooler", name: "Cooled Drill", desc: "Each dig heats the drill 15% less", max: 3, cost: [15, 35, 60], req: [1, 4, 8] },
  { id: "boots", name: "Swift Boots", desc: "Run and climb 7% faster", max: 3, cost: [20, 40, 70], req: [2, 6, 12] },
  { id: "lamp", name: "Bright Lamp", desc: "Helmet lamp reaches 20% farther", max: 2, cost: [10, 30], req: [1, 5] },
  { id: "hole", name: "Deep Charges", desc: "Holes stay open 0.8 s longer", max: 3, cost: [20, 45, 80], req: [2, 7, 14] },
  { id: "flare", name: "Flare Pouch", desc: "+1 flare every level", max: 2, cost: [25, 60], req: [3, 10] },
  { id: "combo", name: "Combo Keeper", desc: "Combo window +1.5 s", max: 2, cost: [25, 50], req: [4, 11] },
  { id: "helmet", name: "Spare Helmets", desc: "+1 starting life", max: 2, cost: [30, 80], req: [5, 15] },
  { id: "diamond", name: "Diamond Bit", desc: "Iron digs as fast and cool as rock", max: 1, cost: [60], req: [9] },
  { id: "magnet", name: "Crystal Magnet", desc: "Grab crystals in the tiles beside you", max: 1, cost: [90], req: [12] },
];
const up = (id) => profile.up[id] || 0;
const runSpeed = () => RUN * (1 + 0.07 * up("boots"));
const climbSpeed = () => CLIMB * (1 + 0.07 * up("boots"));
const holeOpen = () => HOLE_OPEN + 0.8 * up("hole");
function buyUpgrade(u) {
  const r = up(u.id);
  if (r >= u.max) return "Already maxed";
  if (levelInfo().level < u.req[r]) return `Needs miner level ${u.req[r]}`;
  if (profile.shards < u.cost[r]) return `Needs ${u.cost[r]} shards`;
  profile.shards -= u.cost[r]; profile.up[u.id] = r + 1; saveProfile();
  return "ok";
}

// ---------------------------------------------------------------- game state
let state = "title";        // title | intro | play | paused | dying | clear | over | win
let mode = "campaign", depth = 1, endlessSeed = 1, endlessLevel = null;
const difficulty = () => mode === "endless" ? Math.min(12, 1 + depth) : levelIndex;
const levelData = () => mode === "endless" ? endlessLevel : LEVELS[levelIndex];
const artIndex = () => mode === "endless" ? depth + 2 : levelIndex;
let stateT = 0;
let levelIndex = 0, titleLevel = 0, unlocked = store.get("unlocked", 0);
let score = 0, lives = START_LIVES, levelStartScore = 0;
let best = store.get("best", 0);
let grid, crystals, holes, enemies, player, exitPos, exitOpen, levelTime, pal;
let particles = [], floaters = [], shake = 0, flash = 0, combo = 0, comboT = 0;
let bgCanvas = null, tileCache = {};
let deathReason = "";

function loadLevel() {
  const lv = levelData(), i = artIndex();
  pal = paletteFor(i);
  grid = []; crystals = new Set(); holes = new Map(); enemies = [];
  exitOpen = false; levelTime = 0; combo = 0; comboT = 0;
  particles = []; floaters = [];
  for (let y = 0; y < H; y++) {
    grid.push([]);
    for (let x = 0; x < W; x++) {
      let c = (lv.map[y] || "")[x] || ".";
      if (c === "$") { crystals.add(key(x, y)); c = "."; }
      else if (c === "P") { player = makePlayer(x, y); c = "."; }
      else if (c === "E") { enemies.push(makeEnemy(x, y)); c = "."; }
      else if (c === "O") { exitPos = { x, y }; c = "."; }
      grid[y].push(c);
    }
  }
  for (const [x, y] of lv.vineGems || []) crystals.add(key(x, y));
  buildBackground(i);
  buildTiles();
}

function makeEntity(x, y) { return { x, y, fx: x, fy: y, moving: false, tx: x, ty: y, mdx: 0, mdy: 0, prog: 0, mspeed: 0, falling: false, dir: 1, anim: 0 }; }
function makePlayer(x, y) { return Object.assign(makeEntity(x, y), { dead: false, digT: 0, heat: 0, overheat: 0, flares: 1 + up("flare"), hang: false, climb: false }); }
function makeEnemy(x, y) {
  return Object.assign(makeEntity(x, y), {
    alive: true, trapped: 0, carry: false, carryT: 0, escape: false, stun: 0, spawnT: 0.6, respawnT: 0, waitT: rnd(0, 0.4),
    speed: Math.min(4.7, 3.3 + difficulty() * 0.16), hue: rnd(255, 300), blink: rnd(1, 4),
  });
}

// ---------------------------------------------------------------- tile queries
function base(x, y) { if (x < 0 || x >= W || y >= H) return "@"; if (y < 0) return "@"; return grid[y][x]; }
function holeAt(x, y) { return holes.get(key(x, y)); }
function isLadder(x, y) { const b = base(x, y); return b === "H" || (b === "S" && exitOpen); }
function isRope(x, y) { return base(x, y) === "-"; }
function isSolid(x, y) {
  const b = base(x, y);
  if (b === "#" || b === "@") { const h = holeAt(x, y); return !h || h.state === "opening"; }
  return false;
}
function enemyAt(x, y, except) {
  for (const e of enemies) if (e !== except && e.alive && e.spawnT <= 0 && ((e.x === x && e.y === y) || (e.moving && e.tx === x && e.ty === y))) return e;
  return null;
}
function staticSupport(x, y) {
  const by = y + 1;
  if (by >= H) return true;
  const b = base(x, by);
  if (b === "#" || b === "@") { const h = holeAt(x, by); return !h || h.state === "opening" || !!h.occ; }
  return isLadder(x, by);
}
function supported(x, y, who) {
  if (staticSupport(x, y)) return true;
  for (const e of enemies) if (e !== who && e.alive && e.spawnT <= 0 && e.x === x && e.y === y + 1 && !e.falling && !e.moving) return true;
  return false;
}
const hasCrystal = (x, y) => crystals.has(key(x, y));
function crystalsLeft() { return crystals.size + enemies.filter((e) => e.alive && e.carry).length; }

// ---------------------------------------------------------------- movement
function startMove(e, dx, dy, speed) {
  e.tx = e.x + dx; e.ty = e.y + dy; e.mdx = dx; e.mdy = dy; e.prog = 0; e.mspeed = speed; e.moving = true;
  if (dx) e.dir = dx;
}
function advance(e, dt) {
  e.prog += e.mspeed * dt;
  e.anim += dt * e.mspeed;
  if (e.prog >= 1) { e.x = e.tx; e.y = e.ty; e.fx = e.x; e.fy = e.y; e.moving = false; return true; }
  e.fx = e.x + e.mdx * e.prog; e.fy = e.y + e.mdy * e.prog;
  return false;
}

// ---------------------------------------------------------------- player
function updatePlayer(dt) {
  const p = player;
  p.heat = Math.max(0, p.heat - HEAT_COOL * dt);
  if (p.overheat > 0) p.overheat -= dt;
  if (p.digT > 0) { p.digT -= dt; return; }
  if (p.moving) {
    const before = p.prog, arrived = advance(p, dt);
    moveSounds(p, before, arrived ? 1 : p.prog);
    if (!arrived) return;
    onPlayerArrive(); if (state !== "play") return;
  }

  const onL = isLadder(p.x, p.y), onR = isRope(p.x, p.y);
  p.hang = onR && !onL; p.climb = onL;
  if (!onL && !onR && !supported(p.x, p.y, p)) {
    if (!p.falling) { p.fallFrom = p.y; Sound.fall(); }
    p.falling = true; startMove(p, 0, 1, FALL); return;
  }
  if (p.falling) { p.falling = false; puff(p.x + 0.5, p.y + 1, 4, "rgba(200,190,170,"); if (!onL && !onR) Sound.land(p.y - p.fallFrom); }
  if (p.overheat <= 0 && p.wasHot) { p.wasHot = false; Sound.ready(); }

  if (press.digL || press.digR) { const d = press.digL ? -1 : 1; press.digL = press.digR = false; if (tryDig(d)) return; }
  if (press.flare) { press.flare = false; useFlare(); }

  if (keys.up && onL && !isSolid(p.x, p.y - 1)) return startMove(p, 0, -1, climbSpeed());
  if (keys.down && !isSolid(p.x, p.y + 1) && (onL || onR || isLadder(p.x, p.y + 1))) return startMove(p, 0, 1, onR && !onL ? FALL : climbSpeed());
  if (keys.left && !isSolid(p.x - 1, p.y)) return startMove(p, -1, 0, runSpeed());
  if (keys.right && !isSolid(p.x + 1, p.y)) return startMove(p, 1, 0, runSpeed());
  // a click of the up key at the top of a ladder with an exit next to it
}

// One sound per footstep / rung / hand-grab, timed inside each tile move.
const panOf = (fx) => clamp((fx + 0.5) / W * 2 - 1, -1, 1) * 0.7;
function surfaceAt(x, y) {
  const b = base(x, y);
  if (b === "@") return "iron";
  if (b === "H" || (b === "S" && exitOpen)) return "wood";
  for (const e of enemies) if (e.alive && e.x === x && e.y === y) return "squish";
  return "rock";
}
function moveSounds(p, a, b) {
  if (p.falling) return;
  const cross = (m) => a < m && b >= m;
  const pan = panOf(p.fx);
  if (p.mdx) {
    const fromRope = isRope(p.x, p.y), toRope = isRope(p.tx, p.ty);
    if (fromRope || toRope) { [0.1, 0.6].forEach((m, i) => { if (cross(m)) Sound.grab(pan, i); }); return; }
    [0.08, 0.58].forEach((m) => {
      if (!cross(m)) return;
      const cx = m < 0.5 ? p.x : p.tx;
      if (isLadder(cx, p.y) && !staticSupport(cx, p.y)) Sound.rung(pan, 0); else Sound.foot(surfaceAt(cx, p.y + 1), pan);
    });
  } else if (p.mdy) {
    const onLadder = isLadder(p.x, p.y) || isLadder(p.tx, p.ty);
    if (!onLadder) return; // dropping from a vine
    [0.02, 0.36, 0.7].forEach((m, i) => { if (cross(m)) Sound.rung(pan, i + (p.ty & 1)); });
  }
}
function onPlayerArrive() {
  const p = player;
  if (p.falling) { if (base(p.x, p.y) === "X") Sound.crumble(); }
  const k = key(p.x, p.y);
  if (crystals.has(k)) collectCrystal(p.x, p.y);
  if (up("magnet")) for (const d of [-1, 1]) if (crystals.has(key(p.x + d, p.y))) collectCrystal(p.x + d, p.y);
  if (exitOpen && p.x === exitPos.x && p.y === exitPos.y) levelClear();
}

function collectCrystal(x, y) {
  crystals.delete(key(x, y));
  combo = comboT > 0 ? Math.min(combo + 1, 5) : 1;
  comboT = 3.0 + 1.5 * up("combo");
  const pts = 200 * combo;
  score += pts;
  floater(x + 0.5, y, combo > 1 ? `+${pts} ×${combo}` : `+${pts}`, `hsl(${pal.gem},90%,75%)`);
  sparkle(x + 0.5, y + 0.5, 22, pal.gem);
  Sound.gem(combo);
  gainXP(10 + 2 * (combo - 1), x, y); gainShards(1);
  checkAllCollected();
}

function checkAllCollected() {
  if (!exitOpen && crystalsLeft() === 0) {
    exitOpen = true; flash = 0.6; Sound.portal(); Music.setEscape(true);
    floater(exitPos.x + 0.5, exitPos.y + 1, "PORTAL OPEN", "#9ff");
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (grid[y][x] === "S") sparkle(x + 0.5, y + 0.5, 4, 185);
  }
}

function tryDig(d) {
  const p = player;
  p.dir = d;
  const tx = p.x + d, ty = p.y + 1;
  const inside = tx >= 0 && tx < W && ty < H;
  const mat = inside ? base(tx, ty) : "";
  const iron = mat === "@", soft = iron && up("diamond") > 0;
  // dig from anywhere: standing, on a ladder or hanging from a vine; rock and iron both give way
  const ok = p.overheat <= 0 && inside && (mat === "#" || iron) && !holeAt(tx, ty) &&
    !isSolid(tx, p.y) && !enemyAt(tx, p.y) && !enemyAt(tx, ty);
  if (!ok) { Sound.fizzle(); p.digT = 0.08; return false; }
  holes.set(key(tx, ty), { x: tx, y: ty, state: "opening", t: 0, occ: null, iron, openT: iron && !soft ? HOLE_OPENING_IRON : HOLE_OPENING });
  p.heat += (iron && !soft ? HEAT_PER_DIG_IRON : HEAT_PER_DIG) * (1 - 0.15 * up("cooler"));
  if (p.heat >= 100) { p.heat = 100; p.overheat = OVERHEAT; p.wasHot = true; floater(p.x + 0.5, p.y - 0.2, "OVERHEAT", "#f86"); Sound.overheat(); }
  p.digT = iron && !soft ? 0.4 : 0.22;
  if (iron) { Sound.digIron(); sparkle(tx + 0.5, ty + 0.2, 18, 40); shake = Math.max(shake, 0.15); }
  else Sound.dig();
  puff(tx + 0.5, ty + 0.3, 12, iron ? "rgba(150,150,170," : `hsla(${pal.rock},${pal.sat}%,55%,`);
  beam = { x: p.x + 0.5 + d * 0.3, y: p.y + 0.55, tx: tx + 0.5, ty: ty + 0.4, t: 0.2 };
  return true;
}
let beam = null;

function useFlare() {
  const p = player;
  if (p.flares <= 0) { Sound.fizzle(); return; }
  p.flares--; flash = 0.5; Sound.flare();
  sparkle(p.fx + 0.5, p.fy + 0.5, 40, 50);
  for (const e of enemies) {
    if (!e.alive) continue;
    if (Math.hypot(e.fx - p.fx, e.fy - p.fy) <= FLARE_RADIUS) { e.stun = FLARE_STUN; Sound.stun(); floater(e.fx + 0.5, e.fy, "STUNNED", "#ffd27a"); }
  }
}

// ---------------------------------------------------------------- holes
function updateHoles(dt) {
  for (const [k, h] of holes) {
    h.t += dt;
    if (h.state === "opening" && h.t >= h.openT) { h.state = "open"; h.t = 0; }
    else if (h.state === "open" && h.t >= holeOpen()) { h.state = "closing"; h.t = 0; Sound.holeClosing(); }
    else if (h.state === "open" && h.t > holeOpen() - 1.6) {
      const u = (h.t - (holeOpen() - 1.6)) / 1.6;
      if (!h.nextTick || h.t >= h.nextTick) { Sound.holeTick(u); h.nextTick = h.t + 0.32 - 0.24 * u; }
    }
    else if (h.state === "closing" && h.t >= HOLE_CLOSING) {
      holes.delete(k);
      Sound.holeSeal();
      const p = player;
      if (Math.round(p.fx) === h.x && Math.round(p.fy) === h.y) killPlayer("crushed");
      for (const e of enemies) {
        if (e.alive && Math.round(e.fx) === h.x && Math.round(e.fy) === h.y) {
          e.alive = false; e.respawnT = 1.8; e.trapped = 0; e.moving = false;
          if (e.carry) { e.carry = false; crystals.add(key(h.x, h.y - 1)); }  // never lose a crystal
          score += 75; floater(h.x + 0.5, h.y, "+75", "#c9a0ff"); gainXP(12, h.x, h.y);
          puff(h.x + 0.5, h.y + 0.5, 16, "rgba(170,120,255,");
          Sound.crush();
        }
      }
    }
  }
}

// ---------------------------------------------------------------- enemies
const NAV_CACHE = { t: -1 };
function navNeighbors(x, y) {
  const out = [];
  const onL = isLadder(x, y), onR = isRope(x, y);
  if (!onL && !onR && !staticSupport(x, y)) { if (!isSolid(x, y + 1)) out.push(x, y + 1); return out; }
  if (!isSolid(x - 1, y)) out.push(x - 1, y);
  if (!isSolid(x + 1, y)) out.push(x + 1, y);
  if (onL && !isSolid(x, y - 1)) out.push(x, y - 1);
  if (!isSolid(x, y + 1) && (onL || onR || isLadder(x, y + 1))) out.push(x, y + 1);
  return out;
}
const prev = new Int16Array(W * H), seenStamp = new Int32Array(W * H);
let stamp = 1;
function nextStep(e) {
  stamp++;
  const start = e.y * W + e.x, goal = player.y * W + player.x;
  const q = [start]; seenStamp[start] = stamp; prev[start] = -1;
  let bestNode = start, bestScore = Infinity;
  for (let qi = 0; qi < q.length; qi++) {
    const n = q[qi];
    if (n === goal) { bestNode = n; bestScore = -1; break; }
    const nx = n % W, ny = (n / W) | 0;
    const sc = Math.abs(nx - player.x) + Math.abs(ny - player.y) * 3;
    if (sc < bestScore) { bestScore = sc; bestNode = n; }
    const nb = navNeighbors(nx, ny);
    for (let i = 0; i < nb.length; i += 2) {
      const m = nb[i + 1] * W + nb[i];
      if (seenStamp[m] !== stamp) { seenStamp[m] = stamp; prev[m] = n; q.push(m); }
    }
  }
  if (bestNode === start) return null;
  let n = bestNode;
  while (prev[n] !== start && prev[n] !== -1) n = prev[n];
  return [n % W - e.x, ((n / W) | 0) - e.y];
}

function spawnPoint() {
  for (let tries = 0; tries < 80; tries++) {
    const x = (Math.random() * W) | 0, y = tries < 50 ? 0 : 1;
    if (!isSolid(x, y) && !isLadder(x, y) && !enemyAt(x, y) && Math.abs(x - player.x) + Math.abs(y - player.y) > 4) return { x, y };
  }
  return { x: (Math.random() * W) | 0, y: 0 };
}

function updateEnemy(e, dt) {
  if (!e.alive) {
    e.respawnT -= dt;
    if (e.respawnT <= 0) {
      const s = spawnPoint();
      Object.assign(e, { x: s.x, y: s.y, fx: s.x, fy: s.y, alive: true, spawnT: 0.8, moving: false, falling: false, trapped: 0, stun: 0, escape: false });
      sparkle(s.x + 0.5, s.y + 0.5, 14, 280); Sound.respawn();
    }
    return;
  }
  if (e.spawnT > 0) { e.spawnT -= dt; return; }
  if (e.stun > 0) { e.stun -= dt; if (!e.falling) return; }
  if (e.moving) {
    const before = e.prog, arrived = advance(e, dt), after = arrived ? 1 : e.prog;
    if (!e.falling && before < 0.5 && after >= 0.5) {
      const dist = Math.hypot(e.fx - player.fx, e.fy - player.fy);
      Sound.gloomStep(panOf(e.fx), clamp(1 - dist / 10, 0, 1));
    }
    if (!arrived) return;
    onEnemyArrive(e);
    if (e.trapped > 0 || !e.alive) return;
  }
  if (e.trapped > 0) {
    e.trapped -= dt;
    if (e.trapped <= 0) {
      if (!isSolid(e.x, e.y - 1) && !enemyAt(e.x, e.y - 1, e)) {
        const h = holeAt(e.x, e.y); if (h) h.occ = null;
        e.escape = true; startMove(e, 0, -1, e.speed * 0.7); Sound.escape();
      } else e.trapped = 0.4;
    }
    return;
  }
  if (e.waitT > 0) { e.waitT -= dt; return; }

  if (e.escape) {
    e.escape = false;
    const pref = Math.sign(player.x - e.x) || (Math.random() < 0.5 ? -1 : 1);
    for (const d of [pref, -pref]) if (!isSolid(e.x + d, e.y) && !enemyAt(e.x + d, e.y, e)) { startMove(e, d, 0, e.speed); return; }
  }
  const onL = isLadder(e.x, e.y), onR = isRope(e.x, e.y);
  if (!onL && !onR && !supported(e.x, e.y, e)) {
    if (!enemyAt(e.x, e.y + 1, e)) { e.falling = true; startMove(e, 0, 1, FALL * 0.85); }
    else e.waitT = 0.1;
    return;
  }
  e.falling = false;

  // drop a carried crystal on solid ground
  if (e.carry) {
    e.carryT -= dt;
    if (e.carryT <= 0 && !onL && !onR && !hasCrystal(e.x, e.y) && base(e.x, e.y) === "." && staticSupport(e.x, e.y) && !holeAt(e.x, e.y)) {
      e.carry = false; crystals.add(key(e.x, e.y)); sparkle(e.x + 0.5, e.y + 0.5, 6, pal.gem); Sound.clink();
    }
  }

  const step = nextStep(e);
  if (!step) { e.waitT = 0.15; return; }
  const [dx, dy] = step;
  if (enemyAt(e.x + dx, e.y + dy, e)) { e.waitT = 0.12 + Math.random() * 0.15; return; }
  startMove(e, dx, dy, dy !== 0 ? e.speed * 0.85 : e.speed);
}

function onEnemyArrive(e) {
  const h = holeAt(e.x, e.y);
  if (h && (h.state === "open" || h.state === "closing") && !h.occ && !e.escape) {
    h.occ = e; e.trapped = TRAP_TIME + rnd(-0.3, 0.3); e.falling = false;
    score += 75; floater(e.x + 0.5, e.y, "+75", "#c9a0ff"); Sound.trap(); gainXP(4, e.x, e.y);
    if (e.carry) {
      e.carry = false;
      const ty = e.y - 1;
      if (!isSolid(e.x, ty) && !hasCrystal(e.x, ty)) crystals.add(key(e.x, ty));
      else crystals.add(key(e.x, ty)); // still place it so the level stays winnable
    }
    return;
  }
  if (!e.carry && hasCrystal(e.x, e.y) && Math.random() < 0.45) {
    crystals.delete(key(e.x, e.y)); e.carry = true; e.carryT = rnd(1.5, 6); Sound.snatch();
  }
}

// ---------------------------------------------------------------- flow
function startGame(fromLevel) {
  mode = "campaign";
  score = 0; lives = START_LIVES + up("helmet"); levelIndex = fromLevel; runXP = 0; runShards = 0;
  beginLevel();
}
function startEndless() {
  mode = "endless"; depth = 1; endlessSeed = (Math.random() * 1e9) | 0;
  score = 0; lives = START_LIVES + up("helmet"); runXP = 0; runShards = 0;
  beginLevel();
}
let levelXP0 = 0, levelShards0 = 0;
function beginLevel() {
  if (mode === "endless" && (!endlessLevel || endlessLevel.depth !== depth || endlessLevel.seed !== endlessSeed)) {
    endlessLevel = Object.assign(Generator.generate(endlessSeed + depth * 31, depth), { depth, seed: endlessSeed });
  }
  levelXP0 = runXP; levelShards0 = runShards;
  loadLevel();
  levelStartScore = score;
  press.digL = press.digR = press.flare = false;
  state = "intro"; stateT = 0;
  Music.jingle("intro");
}
function killPlayer(reason) {
  if (state !== "play") return;
  player.dead = true; deathReason = reason;
  state = "dying"; stateT = 0; shake = 0.5;
  Sound.die(); Music.jingle("death");
  sparkle(player.fx + 0.5, player.fy + 0.5, 40, 15);
}
function afterDeath() {
  lives--;
  if (lives <= 0) { state = "over"; stateT = 0; saveBest(); saveProfile(); Music.jingle("over"); return; }
  score = levelStartScore;
  beginLevel();
}
function levelClear() {
  state = "clear"; stateT = 0;
  const timeBonus = Math.max(0, Math.round((150 - levelTime) * 10));
  clearInfo = { base: 1000, time: timeBonus };
  score += 1000 + timeBonus;
  gainXP(80 + 15 * difficulty()); gainShards(5);
  clearInfo.xp = runXP - levelXP0; clearInfo.shards = runShards - levelShards0;
  const lifeNow = mode === "endless" ? depth % 3 === 0 : levelIndex % 2 === 1;
  if (lifeNow && lives < 9) { lives++; clearInfo.life = true; setTimeout(() => Sound.oneUp(), 1300); }
  if (mode === "campaign") { unlocked = Math.max(unlocked, Math.min(LEVELS.length - 1, levelIndex + 1)); store.set("unlocked", unlocked); }
  else { profile.bestDepth = Math.max(profile.bestDepth || 0, depth); }
  saveProfile();
  Sound.warp(); Music.jingle("clear");
  saveBest();
}
let clearInfo = {};
function saveBest() { if (score > best) { best = score; store.set("best", best); } }
function onConfirm() {
  if (state === "title") { menuActivate(); return; }
  else if (state === "intro" && stateT > 0.3) enterPlay();
  else if (state === "clear" && stateT > 0.8) {
    if (mode === "endless") { depth++; beginLevel(); return; }
    levelIndex++;
    if (levelIndex >= LEVELS.length) { state = "win"; stateT = 0; saveBest(); Music.jingle("win"); }
    else beginLevel();
  }
  else if ((state === "over" || state === "win") && stateT > 1) toTitle();
}
function togglePause() {
  if (state === "play") { state = "paused"; Sound.blip(); Sound.duck(true); }
  else if (state === "paused") { state = "play"; Sound.blip(); Sound.duck(false); }
}
function enterPlay() {
  state = "play";
  Music.play(currentSong());
}
const currentSong = () => mode === "endless" ? ["glimmer", "delve", "undercurrent"][depth % 3] : LEVEL_SONGS[levelIndex % LEVEL_SONGS.length];
function toTitle() {
  state = "title"; menu.screen = "main"; menu.sel = 0; saveProfile();
  pal = paletteFor(0); buildBackground(0); buildTiles();
  Music.play("title");
}

// ---------------------------------------------------------------- update
function update(dt) {
  stateT += dt;
  if (flash > 0) flash -= dt;
  if (shake > 0) shake -= dt;
  updateFx(dt);
  if (state === "intro" && stateT > 2.2) enterPlay();
  if (state === "dying" && stateT > 1.4) afterDeath();
  if (state !== "play") return;

  levelTime += dt;
  if (comboT > 0) comboT -= dt;
  updateHoles(dt);
  if (state !== "play") return;
  updatePlayer(dt);
  if (state !== "play") return;
  for (const e of enemies) updateEnemy(e, dt);
  if (beam) { beam.t -= dt; if (beam.t <= 0) beam = null; }

  // collisions
  const p = player;
  for (const e of enemies) {
    if (!e.alive || e.spawnT > 0 || e.stun > 0) continue;
    if (Math.abs(e.fx - p.fx) < 0.66 && Math.abs(e.fy - p.fy) < 0.66) { killPlayer("caught"); break; }
  }
}

// ---------------------------------------------------------------- effects
function puff(x, y, n, col) {
  for (let i = 0; i < n; i++) particles.push({ x, y, vx: rnd(-2, 2), vy: rnd(-3, -0.5), g: 9, life: rnd(0.3, 0.7), max: 0.7, r: rnd(1.5, 3.5), col, add: false });
}
function sparkle(x, y, n, hue) {
  for (let i = 0; i < n; i++) { const a = rnd(0, Math.PI * 2), s = rnd(1, 5); particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, g: 2, life: rnd(0.4, 0.9), max: 0.9, r: rnd(1, 2.6), col: `hsla(${hue + rnd(-20, 20)},100%,${rnd(65, 85)}%,`, add: true }); }
}
function floater(x, y, text, col) { floaters.push({ x, y, text, col, t: 0 }); }
function updateFx(dt) {
  for (const q of particles) { q.vy += q.g * dt; q.x += (q.vx + (q.sway != null ? Math.sin(time * 1.5 + q.sway) * 0.3 : 0)) * dt; q.y += q.vy * dt; q.life -= dt; }
  particles = particles.filter((q) => q.life > 0);
  for (const f of floaters) { f.t += dt; f.y -= dt * 0.8; }
  floaters = floaters.filter((f) => f.t < 1.2);
  if ((state === "play" || state === "title") && Math.random() < dt * 6) {
    // drifting motes
    if (pal.mote === "ember") particles.push({ x: rnd(0, W), y: H + 0.2, vx: rnd(-0.3, 0.3), vy: rnd(-1.6, -0.7), g: 0, life: rnd(4, 8), max: 8, r: rnd(0.7, 1.6), col: `hsla(${rnd(15, 40)},100%,${rnd(55, 70)}%,`, add: true, mote: true });
    else if (pal.mote === "spore") particles.push({ x: rnd(0, W), y: rnd(0, H), vx: rnd(-0.15, 0.15), vy: rnd(-0.15, 0.1), g: 0, life: rnd(4, 7), max: 7, r: rnd(0.8, 1.8), col: `hsla(${rnd(80, 120)},70%,65%,`, add: true, mote: true, sway: rnd(0, 6) });
    else if (pal.mote === "neon") particles.push({ x: rnd(0, W), y: rnd(0, H), vx: rnd(-0.6, 0.6), vy: rnd(-0.3, 0.3), g: 0, life: rnd(1.5, 3), max: 3, r: rnd(0.6, 1.3), col: `hsla(${Math.random() < 0.5 ? 190 : 310},100%,70%,`, add: true, mote: true });
    else if (pal.mote === "snow") particles.push({ x: rnd(0, W), y: -0.2, vx: rnd(-0.25, 0.25), vy: rnd(0.4, 0.9), g: 0, life: rnd(8, 14), max: 14, r: rnd(0.8, 1.8), col: "hsla(200,40%,95%,", add: false, mote: true, sway: rnd(0, 6) });
    else particles.push({ x: rnd(0, W), y: rnd(0, H), vx: rnd(-0.2, 0.2), vy: rnd(-0.4, -0.1), g: 0, life: rnd(2, 4), max: 4, r: rnd(0.6, 1.4), col: `hsla(${pal.gem},80%,80%,`, add: true, mote: true });
  }
}

// ---------------------------------------------------------------- rendering: prebuilt art
// hi-res offscreen canvas: drawn in game units, stored at DPR resolution
function hiCanvas(w, h) {
  const c = document.createElement("canvas"); c.width = Math.round(w * DPR); c.height = Math.round(h * DPR);
  const g = c.getContext("2d"); g.scale(DPR, DPR); return [c, g];
}
let midCanvas = null, fogSprite = null, vignette = null, shafts = [], camX = 0;
const themeId = () => THEMES[themeIndex].id;
function buildBackground(i) {
  const r = mulberry(1234 + i * 77), PH = H * T, id = themeId();
  let b; [bgCanvas, b] = hiCanvas(CW, PH);
  const g = b.createLinearGradient(0, 0, 0, PH);
  g.addColorStop(0, `hsl(${pal.bg},38%,10%)`); g.addColorStop(0.55, `hsl(${pal.bg + 10},32%,6%)`); g.addColorStop(1, `hsl(${pal.bg + 20},30%,3%)`);
  b.fillStyle = g; b.fillRect(0, 0, CW, PH);
  // far cave wall blobs
  for (let k = 0; k < 80; k++) {
    const x = r() * CW, y = r() * PH, rad = 30 + r() * 130;
    const gg = b.createRadialGradient(x, y, 0, x, y, rad);
    gg.addColorStop(0, `hsla(${pal.bg + r() * 40 - 20},30%,${12 + r() * 9}%,0.5)`); gg.addColorStop(1, "hsla(0,0%,0%,0)");
    b.fillStyle = gg; b.beginPath(); b.arc(x, y, rad, 0, 7); b.fill();
  }
  // rock strata
  for (let k = 0; k < 10; k++) {
    const y0 = r() * PH, amp = 5 + r() * 16, f = 0.004 + r() * 0.01, ph = r() * 6, th = 5 + r() * 20;
    b.fillStyle = `hsla(${pal.bg + r() * 30 - 15},25%,${9 + r() * 7}%,0.35)`;
    b.beginPath();
    for (let x = 0; x <= CW; x += 16) b.lineTo(x, y0 + Math.sin(x * f + ph) * amp);
    for (let x = CW; x >= 0; x -= 16) b.lineTo(x, y0 + th + Math.sin(x * f + ph + 0.7) * amp);
    b.closePath(); b.fill();
  }
  // distant crystals with soft halos
  for (let k = 0; k < 30; k++) {
    const x = r() * CW, y = PH * (0.25 + r() * 0.75), s = 3 + r() * 9, hue = pal.gem + r() * 40 - 20;
    const hg = b.createRadialGradient(x, y, 0, x, y, s * 4);
    hg.addColorStop(0, `hsla(${hue},80%,60%,0.10)`); hg.addColorStop(1, `hsla(${hue},80%,60%,0)`);
    b.fillStyle = hg; b.beginPath(); b.arc(x, y, s * 4, 0, 7); b.fill();
    b.fillStyle = `hsla(${hue},70%,62%,${0.1 + r() * 0.14})`;
    b.beginPath(); b.moveTo(x, y - s * 2); b.lineTo(x + s, y); b.lineTo(x, y + s * 0.6); b.lineTo(x - s, y); b.fill();
  }
  // mid layer (parallax): spires from floor and ceiling, wider than the screen
  let m; [midCanvas, m] = hiCanvas(CW + 90, PH);
  const spire = (x, w, h, up) => {
    const base = up ? PH : 0, sgn = up ? -1 : 1, pts = [];
    const n = 6;
    for (let k = 0; k <= n; k++) { const t = k / n; pts.push([x + w * t * 0.5 + (r() - 0.5) * w * 0.12, base + sgn * h * Math.pow(t, 0.8)]); }
    for (let k = n; k >= 0; k--) { const t = k / n; pts.push([x + w - w * t * 0.5 + (r() - 0.5) * w * 0.12, base + sgn * h * Math.pow(t, 0.8) * (0.9 + r() * 0.1)]); }
    m.beginPath(); m.moveTo(x, base); for (const [px, py] of pts) m.lineTo(px, py); m.lineTo(x + w, base); m.closePath();
    const sg = m.createLinearGradient(x, 0, x + w, 0);
    sg.addColorStop(0, `hsla(${pal.bg},30%,11%,0.95)`); sg.addColorStop(0.35, `hsla(${pal.bg},28%,7%,0.95)`); sg.addColorStop(1, `hsla(${pal.bg},30%,4%,0.95)`);
    m.fillStyle = sg; m.fill();
    m.strokeStyle = `hsla(${pal.gem},60%,65%,0.07)`; m.lineWidth = 1.5; m.stroke();
  };
  for (let x = -10; x < CW + 90; x += 70 + r() * 120) spire(x, 26 + r() * 46, 70 + r() * 190, true);
  for (let x = 20; x < CW + 90; x += 50 + r() * 90) spire(x, 18 + r() * 34, 30 + r() * 110, false);
  // fog sprite (1x is plenty: it is soft)
  fogSprite = document.createElement("canvas"); fogSprite.width = CW; fogSprite.height = 200;
  const f = fogSprite.getContext("2d"), fl = id === "forge" ? "25,80%,45%" : id === "neon" ? "285,70%,45%" : id === "frost" ? "205,40%,80%" : id === "jungle" ? "120,30%,55%" : `${pal.bg},30%,60%`;
  for (let k = 0; k < 40; k++) {
    const x = r() * CW, y = 60 + r() * 90, rx = 60 + r() * 140;
    const fg = f.createRadialGradient(x, y, 0, x, y, rx);
    fg.addColorStop(0, `hsla(${fl},0.22)`); fg.addColorStop(1, `hsla(${fl},0)`);
    f.fillStyle = fg; f.save(); f.translate(x, y); f.scale(1, 0.35); f.translate(-x, -y); f.beginPath(); f.arc(x, y, rx, 0, 7); f.fill(); f.restore();
    // wrap horizontally so it tiles
    if (x + rx > CW) { f.save(); f.translate(-CW, 0); f.translate(x, y); f.scale(1, 0.35); f.translate(-x, -y); f.fillStyle = fg; f.beginPath(); f.arc(x, y, rx, 0, 7); f.fill(); f.restore(); }
  }
  // light shafts from cracks in the ceiling
  const shHue = id === "forge" ? 30 : id === "neon" ? 300 : id === "frost" ? 200 : id === "jungle" ? 60 : pal.gem;
  shafts = [];
  for (let k = 0, n = 3 + Math.floor(r() * 2); k < n; k++) shafts.push({ x: 80 + r() * (CW - 160), w: 30 + r() * 60, skew: (r() - 0.5) * 140, ph: r() * 6, hue: shHue + r() * 20 - 10, len: PH * (0.6 + r() * 0.4) });
  // vignette
  if (!vignette) {
    vignette = document.createElement("canvas"); vignette.width = CW; vignette.height = PH;
    const v = vignette.getContext("2d"), vg = v.createRadialGradient(CW / 2, PH / 2, PH * 0.35, CW / 2, PH / 2, CW * 0.62);
    vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,6,0.55)");
    v.fillStyle = vg; v.fillRect(0, 0, CW, PH);
  }
}
function drawBackdrop(playerX) {
  const PH = H * T;
  ctx.drawImage(bgCanvas, 0, 0, CW, PH);
  const target = -45 - (playerX / (W - 1) - 0.5) * 80;
  camX += (target - camX) * 0.06;
  ctx.drawImage(midCanvas, camX, 0, CW + 90, PH);
  if (!gfxHigh) return;
  // light shafts
  ctx.globalCompositeOperation = "lighter";
  for (const s of shafts) {
    const a = 0.045 + 0.03 * Math.sin(time * 0.6 + s.ph);
    const sg = ctx.createLinearGradient(0, 0, 0, s.len);
    sg.addColorStop(0, `hsla(${s.hue},90%,75%,${a})`); sg.addColorStop(1, `hsla(${s.hue},90%,75%,0)`);
    ctx.fillStyle = sg; ctx.beginPath();
    ctx.moveTo(s.x, 0); ctx.lineTo(s.x + s.w * 0.4, 0); ctx.lineTo(s.x + s.skew + s.w, s.len); ctx.lineTo(s.x + s.skew - s.w * 0.4, s.len); ctx.closePath(); ctx.fill();
  }
  ctx.globalCompositeOperation = "source-over";
  // drifting fog
  const fx = (time * 9) % CW;
  ctx.globalAlpha = 0.55;
  ctx.drawImage(fogSprite, fx - CW, PH - 190, CW, 200); ctx.drawImage(fogSprite, fx, PH - 190, CW, 200);
  ctx.globalAlpha = 0.3;
  const fx2 = CW - (time * 5) % CW;
  ctx.drawImage(fogSprite, fx2 - CW, PH * 0.3, CW, 200); ctx.drawImage(fogSprite, fx2, PH * 0.3, CW, 200);
  ctx.globalAlpha = 1;
}

function makeTile(draw, w = T, h = T) { const [c, g] = hiCanvas(w, h); draw(g); return c; }
function buildTiles() {
  const r = mulberry(99), id = themeId();
  tileCache = { rock: [], crumble: [], cap: [], capGlow: [], under: [], underGlow: [] };
  const base = (l, a = 1) => `hsla(${pal.rock},${pal.sat}%,${l}%,${a})`;
  const layouts = [
    [[1, 1, 18, 13], [20, 1, 11, 13], [1, 16, 10, 15], [12, 16, 19, 15]],
    [[1, 1, 11, 13], [13, 1, 18, 13], [1, 16, 20, 15], [22, 16, 9, 15]],
    [[1, 1, 30, 13], [1, 16, 14, 15], [16, 16, 15, 15]],
    [[1, 1, 14, 13], [16, 1, 15, 13], [1, 16, 8, 15], [10, 16, 21, 15]],
  ];
  const rockTile = (variant, crumble) => makeTile((g) => {
    const L = 30 + variant * 2 + (pal.light || 0);
    g.fillStyle = base(L - 16); g.fillRect(0, 0, T, T); // mortar
    for (const [x, y, w, h] of layouts[variant]) {
      const l = L + (r() * 8 - 4);
      const gr = g.createLinearGradient(x, y, x + w * 0.3, y + h);
      gr.addColorStop(0, base(l + 7)); gr.addColorStop(1, base(l - 7));
      g.fillStyle = gr; g.beginPath(); g.roundRect(x, y, w, h, 3.5); g.fill();
      // pits and speckles
      for (let k = 0; k < w * h / 40; k++) {
        const sx = x + 2 + r() * (w - 4), sy = y + 2 + r() * (h - 4);
        g.fillStyle = r() < 0.6 ? base(l - 14, 0.55) : base(l + 16, 0.5); g.fillRect(sx, sy, r() < 0.3 ? 2 : 1.2, 1.2);
      }
      // lit top-left edge, shadowed bottom-right edge
      g.lineWidth = 1;
      g.strokeStyle = base(Math.min(92, l + 26), 0.5); g.beginPath(); g.moveTo(x + 1.5, y + h - 3); g.lineTo(x + 1.5, y + 3); g.quadraticCurveTo(x + 1.5, y + 1.5, x + 3, y + 1.5); g.lineTo(x + w - 3, y + 1.5); g.stroke();
      g.strokeStyle = "rgba(0,0,0,0.38)"; g.beginPath(); g.moveTo(x + 3, y + h - 0.5); g.lineTo(x + w - 3, y + h - 0.5); g.quadraticCurveTo(x + w - 0.5, y + h - 0.5, x + w - 0.5, y + h - 3); g.lineTo(x + w - 0.5, y + 3); g.stroke();
    }
    const ov = g.createLinearGradient(0, 0, 0, T);
    ov.addColorStop(0, "rgba(255,255,255,0.05)"); ov.addColorStop(1, "rgba(0,0,10,0.2)");
    g.fillStyle = ov; g.fillRect(0, 0, T, T);
    if (variant === 2) { // embedded crystal fleck
      const gg = g.createRadialGradient(23, 8, 0, 23, 8, 6); gg.addColorStop(0, `hsla(${pal.gem},90%,70%,0.5)`); gg.addColorStop(1, `hsla(${pal.gem},90%,70%,0)`);
      g.fillStyle = gg; g.fillRect(16, 1, 14, 14);
      g.fillStyle = `hsl(${pal.gem},90%,78%)`; g.beginPath(); g.moveTo(23, 5); g.lineTo(25, 8); g.lineTo(23, 11); g.lineTo(21, 8); g.fill();
    }
    if (crumble) {
      const cc = pal.crack || "#000000";
      const crack = () => { g.beginPath(); g.moveTo(4, 3); g.lineTo(11, 11); g.lineTo(8, 19); g.lineTo(15, 29); g.moveTo(11, 11); g.lineTo(21, 9); g.lineTo(27, 14); g.moveTo(8, 19); g.lineTo(3, 24); g.stroke(); };
      g.lineWidth = 2.2; g.strokeStyle = "rgba(0,0,0,0.55)"; crack();
      g.lineWidth = 1; g.strokeStyle = pal.crack ? cc + "aa" : base(70, 0.35); g.save(); g.translate(0.6, 0.6); crack(); g.restore();
      g.fillStyle = "rgba(0,0,0,0.15)"; g.fillRect(0, 0, T, T);
    }
  });
  for (let v = 0; v < 4; v++) { tileCache.rock.push(rockTile(v, false)); tileCache.crumble.push(rockTile(v, true)); }

  // iron plate: brushed metal, bevel, rivets with highlights
  tileCache.bed = makeTile((g) => {
    const gr = g.createLinearGradient(0, 0, T, T);
    gr.addColorStop(0, `hsl(${pal.bg},16%,34%)`); gr.addColorStop(0.5, `hsl(${pal.bg},18%,22%)`); gr.addColorStop(1, `hsl(${pal.bg},22%,13%)`);
    g.fillStyle = gr; g.fillRect(0, 0, T, T);
    g.globalAlpha = 0.12;
    for (let y = 2; y < T; y += 2) { g.fillStyle = r() < 0.5 ? "#fff" : "#000"; g.fillRect(1, y, T - 2, 0.6); }
    g.globalAlpha = 1;
    g.fillStyle = "rgba(255,255,255,0.09)"; g.beginPath(); g.moveTo(0, 0); g.lineTo(T * 0.7, 0); g.lineTo(0, T * 0.7); g.fill();
    g.strokeStyle = `hsla(${pal.bg},40%,75%,0.35)`; g.lineWidth = 1; g.beginPath(); g.moveTo(1.5, T - 2); g.lineTo(1.5, 1.5); g.lineTo(T - 2, 1.5); g.stroke();
    g.strokeStyle = "rgba(0,0,0,0.55)"; g.beginPath(); g.moveTo(2, T - 0.5); g.lineTo(T - 0.5, T - 0.5); g.lineTo(T - 0.5, 2); g.stroke();
    [[6, 6], [T - 6, 6], [6, T - 6], [T - 6, T - 6]].forEach(([x, y]) => {
      g.fillStyle = "rgba(0,0,0,0.45)"; g.beginPath(); g.arc(x + 0.8, y + 0.8, 2.3, 0, 7); g.fill();
      const rg = g.createRadialGradient(x - 0.8, y - 0.8, 0.2, x, y, 2.3); rg.addColorStop(0, "#f4f6ff"); rg.addColorStop(0.5, `hsl(${pal.bg},15%,60%)`); rg.addColorStop(1, `hsl(${pal.bg},20%,25%)`);
      g.fillStyle = rg; g.beginPath(); g.arc(x, y, 2.2, 0, 7); g.fill();
    });
  });

  // ladder: shadowed rails, wood/metal grain, nails
  tileCache.ladder = makeTile((g) => {
    const [c1, c2, c3, c4] = pal.ladder || ["#8a5a2b", "#c48a4a", "#a8743c", "#e0a865"];
    g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(7, 0, 4, T); g.fillRect(T - 7, 0, 4, T);
    for (let y = 4; y < T; y += 9) g.fillRect(9, y + 2.5, T - 14, 2.5);
    const rail = (x) => {
      const rg = g.createLinearGradient(x, 0, x + 4, 0); rg.addColorStop(0, c2); rg.addColorStop(0.5, c1); rg.addColorStop(1, c1);
      g.fillStyle = rg; g.fillRect(x, 0, 4, T);
      g.fillStyle = "rgba(0,0,0,0.25)"; for (let y = 3; y < T; y += 7) g.fillRect(x + 2, y, 1, 3);
    };
    rail(5); rail(T - 9);
    for (let y = 4; y < T; y += 9) {
      g.fillStyle = c3; g.fillRect(7, y, T - 14, 3); g.fillStyle = c4; g.fillRect(7, y, T - 14, 1);
      g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(7, y + 2.4, T - 14, 0.6);
      g.fillStyle = c4; g.fillRect(6, y + 1, 1.4, 1.4); g.fillRect(T - 7.4, y + 1, 1.4, 1.4);
    }
  });

  // ambient occlusion under ledges and beside walls
  tileCache.aoTop = makeTile((g) => { const a = g.createLinearGradient(0, 0, 0, 12); a.addColorStop(0, "rgba(0,0,8,0.5)"); a.addColorStop(1, "rgba(0,0,8,0)"); g.fillStyle = a; g.fillRect(0, 0, T, 12); }, T, 12);
  tileCache.aoSide = makeTile((g) => { const a = g.createLinearGradient(0, 0, 8, 0); a.addColorStop(0, "rgba(0,0,8,0.32)"); a.addColorStop(1, "rgba(0,0,8,0)"); g.fillStyle = a; g.fillRect(0, 0, 8, T); }, 8, T);
  tileCache.aoSideR = makeTile((g) => { const a = g.createLinearGradient(8, 0, 0, 0); a.addColorStop(0, "rgba(0,0,8,0.32)"); a.addColorStop(1, "rgba(0,0,8,0)"); g.fillStyle = a; g.fillRect(0, 0, 8, T); }, 8, T);

  // theme decor: caps sit on exposed tops (drawn at y-6, 16 tall), unders hang from exposed bottoms (drawn at y+T-2, 14 tall)
  for (let v = 0; v < 3; v++) {
    tileCache.cap.push(makeTile((g) => {
      if (id === "jungle") {
        g.fillStyle = "hsl(105,38%,26%)"; g.beginPath(); g.moveTo(0, 9);
        for (let x = 0; x <= T; x += 4) g.lineTo(x, 5 + r() * 2.5);
        g.lineTo(T, 11); for (let x = T; x >= 0; x -= 3) g.lineTo(x, 10 + r() * 3); g.closePath(); g.fill();
        g.fillStyle = "hsl(100,45%,38%)"; g.fillRect(0, 6, T, 1.5);
        g.strokeStyle = "hsl(95,55%,45%)"; g.lineWidth = 1.1;
        for (let k = 0; k < 7; k++) { const x = 1 + r() * (T - 2), hh = 2 + r() * 5; g.beginPath(); g.moveTo(x, 7); g.quadraticCurveTo(x + (r() - 0.5) * 3, 7 - hh * 0.6, x + (r() - 0.5) * 4, 7 - hh); g.stroke(); }
        if (r() < 0.6) { g.fillStyle = `hsl(${r() < 0.5 ? 45 : 330},80%,65%)`; const x = 4 + r() * 24; g.beginPath(); g.arc(x, 4, 1.4, 0, 7); g.fill(); }
      } else if (id === "frost") {
        const sg = g.createLinearGradient(0, 2, 0, 11); sg.addColorStop(0, "#ffffff"); sg.addColorStop(1, "#bcd6ee");
        g.fillStyle = sg; g.beginPath(); g.moveTo(0, 10);
        for (let x = 0; x <= T; x += 4) g.lineTo(x, 3 + r() * 2.5);
        g.lineTo(T, 10); for (let x = T; x >= 0; x -= 5) g.lineTo(x, 10 + r() * 2); g.closePath(); g.fill();
        g.fillStyle = "rgba(255,255,255,0.9)"; for (let k = 0; k < 3; k++) g.fillRect(r() * T, 4 + r() * 2, 1.2, 1.2);
      } else if (id === "forge") {
        g.fillStyle = "hsl(15,30%,12%)"; g.fillRect(0, 6, T, 3);
        g.fillStyle = "hsl(25,100%,55%)"; g.fillRect(0, 8.5, T, 1);
      } else if (id === "neon") {
        g.fillStyle = "hsl(265,40%,14%)"; g.fillRect(0, 6, T, 2.5);
      } else {
        g.fillStyle = base(58 + (pal.light || 0), 0.5); g.fillRect(0, 6, T, 1);
        for (let k = 0; k < 3; k++) { g.fillStyle = base(20, 0.8); const x = r() * T; g.beginPath(); g.ellipse(x, 6.2, 1.6 + r(), 1.1, 0, Math.PI, 0); g.fill(); }
        if (v !== 1) {
          const x = 6 + r() * 20, hue = pal.gem + r() * 30 - 15;
          g.fillStyle = `hsl(${hue},85%,70%)`; g.beginPath(); g.moveTo(x - 2, 7); g.lineTo(x - 0.5, 1); g.lineTo(x + 1, 7); g.fill();
          g.fillStyle = `hsl(${hue},80%,55%)`; g.beginPath(); g.moveTo(x + 0.5, 7); g.lineTo(x + 2.5, 3.5); g.lineTo(x + 3, 7); g.fill();
        }
      }
    }, T, 16));
    tileCache.capGlow.push(id === "forge" || id === "neon" || id === "caves" ? makeTile((g) => {
      if (id === "forge") {
        const gg = g.createLinearGradient(0, 2, 0, 16); gg.addColorStop(0, "hsla(25,100%,55%,0)"); gg.addColorStop(0.45, "hsla(28,100%,60%,0.9)"); gg.addColorStop(1, "hsla(15,100%,50%,0)");
        g.fillStyle = gg; g.fillRect(0, 2, T, 14);
        g.fillStyle = "hsl(45,100%,75%)"; for (let k = 0; k < 3; k++) g.fillRect(r() * T, 8.5, 2 + r() * 4, 0.9);
      } else if (id === "neon") {
        const hue = v === 1 ? 190 : 310;
        const gg = g.createLinearGradient(0, 0, 0, 14); gg.addColorStop(0, `hsla(${hue},100%,60%,0)`); gg.addColorStop(0.45, `hsla(${hue},100%,65%,0.75)`); gg.addColorStop(1, `hsla(${hue},100%,60%,0)`);
        g.fillStyle = gg; g.fillRect(0, 0, T, 14); g.fillStyle = `hsl(${hue},100%,85%)`; g.fillRect(0, 6, T, 0.8);
      } else {
        if (v === 1) return;
        const gg = g.createRadialGradient(16, 5, 0, 16, 5, 12); gg.addColorStop(0, `hsla(${pal.gem},100%,70%,0.25)`); gg.addColorStop(1, `hsla(${pal.gem},100%,70%,0)`);
        g.fillStyle = gg; g.fillRect(0, 0, T, 16);
      }
    }, T, 16) : null);
    tileCache.under.push(makeTile((g) => {
      if (id === "frost") {
        for (let k = 0; k < 3; k++) {
          const x = 3 + r() * 26, w = 2 + r() * 2.5, hh = 5 + r() * 8;
          const ig = g.createLinearGradient(x, 0, x + w, 0); ig.addColorStop(0, "#eaf6ff"); ig.addColorStop(1, "#8fb6d6");
          g.fillStyle = ig; g.beginPath(); g.moveTo(x - w / 2, 1); g.lineTo(x + w / 2, 1); g.lineTo(x + 0.3, 1 + hh); g.closePath(); g.fill();
        }
      } else if (id === "jungle") {
        g.strokeStyle = "hsl(30,35%,30%)"; g.lineWidth = 1;
        for (let k = 0; k < 3; k++) { const x = 3 + r() * 26, hh = 4 + r() * 9; g.beginPath(); g.moveTo(x, 1); g.bezierCurveTo(x + 3, hh * 0.4, x - 3, hh * 0.7, x + (r() - 0.5) * 3, hh); g.stroke(); }
        g.fillStyle = "hsl(110,40%,35%)"; for (let k = 0; k < 2; k++) { const x = 4 + r() * 24; g.beginPath(); g.ellipse(x, 3 + r() * 4, 1.4, 2.6, 0.6, 0, 7); g.fill(); }
      } else if (id === "forge") {
        for (let k = 0; k < 2; k++) { const x = 4 + r() * 24, hh = 3 + r() * 5; g.fillStyle = "hsl(15,35%,14%)"; g.beginPath(); g.moveTo(x - 2, 1); g.lineTo(x + 2, 1); g.lineTo(x, 1 + hh); g.fill(); g.fillStyle = "hsl(30,100%,60%)"; g.beginPath(); g.arc(x, 1.5 + hh, 0.9, 0, 7); g.fill(); }
      } else if (id === "neon") {
        g.fillStyle = "hsla(190,100%,70%,0.5)"; g.fillRect(0, 1, T, 0.8);
      } else {
        for (let k = 0; k < 2; k++) {
          const x = 4 + r() * 24, w = 2.5 + r() * 2.5, hh = 4 + r() * 7;
          g.fillStyle = base(24 + (pal.light || 0)); g.beginPath(); g.moveTo(x - w / 2, 1); g.lineTo(x + w / 2, 1); g.lineTo(x, 1 + hh); g.fill();
          g.fillStyle = base(50, 0.4); g.fillRect(x - w / 2 + 0.5, 1, 0.8, hh * 0.6);
        }
      }
    }, T, 14));
  }
  glowSprite = {};
}
let glowSprite = {};
function glow(hue, light = 65) {
  const k = hue + ":" + light;
  if (glowSprite[k]) return glowSprite[k];
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, `hsla(${hue},100%,${light}%,0.55)`); gr.addColorStop(0.4, `hsla(${hue},100%,${light}%,0.18)`); gr.addColorStop(1, `hsla(${hue},100%,${light}%,0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return (glowSprite[k] = c);
}

// ---------------------------------------------------------------- rendering: frame
let time = 0;
function render() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = "#05050c"; ctx.fillRect(0, 0, CW, CH);
  if (state === "title") { drawTitle(); postFx(0, CH); return; }

  const sx = shake > 0 ? rnd(-4, 4) * shake * 2 : 0, sy = shake > 0 ? rnd(-4, 4) * shake * 2 : 0;
  ctx.save(); ctx.translate(sx, HUD + sy);
  drawBackdrop(player ? player.fx : W / 2);
  drawTiles();
  drawCrystals();
  drawPortal();
  for (const e of enemies) drawEnemy(e);
  if (!player.dead || state === "dying" && stateT < 0.1) drawPlayer();
  if (beam) drawBeam();
  drawLighting();
  drawParticles();
  drawFloaters();
  if (flash > 0) { ctx.fillStyle = `rgba(255,255,240,${flash * 0.5})`; ctx.fillRect(0, 0, CW, H * T); }
  ctx.restore();
  postFx(HUD, H * T);
  drawHUD();
  drawOverlay();
  drawToast();
}
// bloom (bright parts bleed light) + vignette, all GPU-friendly canvas ops
let bloomA = null, bloomB = null, bloomC = null;
function postFx(y0, h) {
  if (gfxHigh) {
    const bw = Math.ceil(CW / 4), bh = Math.ceil(CH / 4), sh = Math.ceil(h / 4);
    if (!bloomA) {
      const mk = (w, hh) => { const c = document.createElement("canvas"); c.width = w; c.height = hh; return c; };
      bloomA = mk(bw, bh); bloomB = mk(bw, bh); bloomC = mk(Math.ceil(bw / 3), Math.ceil(bh / 3));
    }
    const a = bloomA.getContext("2d"), b = bloomB.getContext("2d"), c = bloomC.getContext("2d");
    a.imageSmoothingQuality = "high"; c.imageSmoothingQuality = "high";
    a.globalCompositeOperation = "copy"; a.drawImage(canvas, 0, y0 * DPR, CW * DPR, h * DPR, 0, 0, bw, sh);
    // raise to the 4th power: keeps highlights, drops mid tones
    b.globalCompositeOperation = "copy"; b.drawImage(bloomA, 0, 0); b.globalCompositeOperation = "multiply"; b.drawImage(bloomA, 0, 0);
    a.globalCompositeOperation = "copy"; a.drawImage(bloomB, 0, 0); a.globalCompositeOperation = "multiply"; a.drawImage(bloomB, 0, 0);
    const cw = bloomC.width, ch = Math.ceil(sh / 3);
    c.globalCompositeOperation = "copy"; c.drawImage(bloomA, 0, 0, bw, sh, 0, 0, cw, ch);
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.5; ctx.drawImage(bloomA, 0, 0, bw, sh, 0, y0, CW, h);
    ctx.globalAlpha = 0.6; ctx.drawImage(bloomC, 0, 0, cw, ch, 0, y0, CW, h);
    ctx.restore();
  }
  if (vignette) ctx.drawImage(vignette, 0, y0, CW, h);
}
function drawToast() {
  if (!themeToast) return;
  themeToast.t -= 1 / 60; if (themeToast.t <= 0) { themeToast = null; return; }
  ctx.globalAlpha = clamp(themeToast.t, 0, 1);
  ctx.font = "bold 16px 'Trebuchet MS', system-ui, sans-serif"; ctx.textAlign = "center";
  const w = ctx.measureText(themeToast.text).width + 30;
  ctx.fillStyle = "rgba(10,10,28,0.9)"; ctx.beginPath(); ctx.roundRect(CW / 2 - w / 2, HUD + 30, w, 32, 10); ctx.fill();
  ctx.fillStyle = `hsl(${pal.gem},90%,80%)`; ctx.fillText(themeToast.text, CW / 2, HUD + 47);
  ctx.globalAlpha = 1;
}

function solidAt(x, y) {
  if (x < 0 || x >= W || y < 0 || y >= H) return true;
  const c = grid[y][x]; return (c === "#" || c === "X" || c === "@") && !holeAt(x, y);
}
function drawTiles() {
  const tc = tileCache;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = grid[y][x], px = x * T, py = y * T;
    const v = (x * 7 + y * 13) & 3;
    if (c === "#" || c === "@" || c === "X") {
      const h = c === "X" ? null : holeAt(x, y);
      if (!h) ctx.drawImage(c === "#" ? tc.rock[v] : c === "X" ? tc.crumble[v] : tc.bed, px, py, T, T);
      else drawHole(h, px, py, v);
      if (!h) continue;
    }
    // open cell: soft shadows from neighbouring rock
    if (y > 0 && solidAt(x, y - 1)) ctx.drawImage(tc.aoTop, px, py, T, 12);
    if (x > 0 && solidAt(x - 1, y)) ctx.drawImage(tc.aoSide, px, py, 8, T);
    if (x < W - 1 && solidAt(x + 1, y)) ctx.drawImage(tc.aoSideR, px + T - 8, py, 8, T);
    if (c === "H") ctx.drawImage(tc.ladder, px, py, T, T);
    else if (c === "-") drawVine(px, py, x);
    else if (c === "S" && exitOpen) drawCrystalLadder(px, py, y);
  }
  // theme decor on exposed edges
  const glows = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!solidAt(x, y)) continue;
    const hsh = ((x * 73856093) ^ (y * 19349663)) >>> 0, v = hsh % 3, px = x * T, py = y * T;
    if (y > 0 && !solidAt(x, y - 1)) { ctx.drawImage(tc.cap[v], px, py - 6, T, 16); if (tc.capGlow[v]) glows.push(tc.capGlow[v], px, py - 6, x); }
    if (y < H - 1 && !solidAt(x, y + 1) && (hsh >> 4) % 3 !== 0) ctx.drawImage(tc.under[v], px, py + T - 2, T, 14);
  }
  if (glows.length) {
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < glows.length; i += 4) { ctx.globalAlpha = 0.55 + 0.45 * Math.sin(time * 2.2 + glows[i + 3] * 0.8); ctx.drawImage(glows[i], glows[i + 1], glows[i + 2], T, 16); }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
  }
}
function drawHole(h, px, py, v) {
  // dark pit with depth gradient and lit rim
  const hg = ctx.createLinearGradient(0, py, 0, py + T);
  hg.addColorStop(0, "rgba(0,0,0,0.55)"); hg.addColorStop(1, "rgba(0,0,0,0.85)");
  ctx.fillStyle = hg; ctx.fillRect(px, py, T, T);
  ctx.fillStyle = `hsla(${pal.rock},${pal.sat}%,20%,1)`; ctx.fillRect(px, py + T - 4, T, 4);
  ctx.fillStyle = `hsla(${pal.rock},${pal.sat}%,${12 + (pal.light || 0) / 2}%,1)`; ctx.fillRect(px, py, 2, T - 4); ctx.fillRect(px + T - 2, py, 2, T - 4);
  let frac = 0;
  if (h.state === "opening") frac = 1 - h.t / h.openT;
  if (h.state === "closing") frac = h.t / HOLE_CLOSING;
  if (h.state === "open" && h.t > holeOpen() - 1.2) {
    // warning: cracks start to glow
    const w = (h.t - (holeOpen() - 1.2)) / 1.2;
    ctx.fillStyle = `hsla(${pal.rock},70%,60%,${0.25 * w * (0.5 + 0.5 * Math.sin(time * 20))})`;
    ctx.fillRect(px, py + T - 6, T, 2);
  }
  if (frac > 0) {
    const hh = Math.round(T * frac), k = DPR;
    const img = h.iron ? tileCache.bed : tileCache.rock[v];
    if (h.state === "opening") ctx.drawImage(img, 0, 0, T * k, T * k, px + (T - T * frac) / 2, py + (T - hh), T * frac, hh);
    else ctx.drawImage(img, 0, (T - hh) * k, T * k, hh * k, px, py + T - hh, T, hh);
  }
}
function drawVine(px, py, x) {
  const y0 = py + 6;
  const vh = pal.vineHue != null ? pal.vineHue : pal.gem - 60;
  ctx.strokeStyle = `hsl(${vh},55%,45%)`; ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i <= T; i += 4) { const yy = y0 + Math.sin((x * T + i) * 0.25 + time * 1.5) * 1.5; i ? ctx.lineTo(px + i, yy) : ctx.moveTo(px, yy); }
  ctx.stroke();
  ctx.strokeStyle = `hsla(${pal.gem - 40},80%,70%,0.5)`; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = `hsla(${pal.gem - 50},70%,55%,0.9)`;
  for (let i = 6; i < T; i += 13) { ctx.beginPath(); ctx.ellipse(px + i, y0 + 4 + ((x + i) % 3), 2, 3.5, 0.5, 0, 7); ctx.fill(); }
}
function drawCrystalLadder(px, py, y) {
  const a = 0.6 + 0.4 * Math.sin(time * 4 + y);
  ctx.fillStyle = `hsla(185,100%,70%,${0.7 * a})`;
  ctx.fillRect(px + 5, py, 3, T); ctx.fillRect(px + T - 8, py, 3, T);
  for (let yy = 4; yy < T; yy += 9) ctx.fillRect(px + 7, py + yy, T - 14, 2.5);
  ctx.globalCompositeOperation = "lighter";
  ctx.drawImage(glow(185), px - 16, py - 16, T + 32, T + 32);
  ctx.globalCompositeOperation = "source-over";
}
function gemPath(cx, cy, s) {
  ctx.beginPath(); ctx.moveTo(cx, cy - s * 1.3); ctx.lineTo(cx + s * 0.85, cy - s * 0.3); ctx.lineTo(cx + s * 0.55, cy + s * 0.9);
  ctx.lineTo(cx - s * 0.55, cy + s * 0.9); ctx.lineTo(cx - s * 0.85, cy - s * 0.3); ctx.closePath();
}
function drawGem(cx, cy, s, hue, t) {
  ctx.globalCompositeOperation = "lighter";
  ctx.drawImage(glow(hue), cx - s * 4, cy - s * 4, s * 8, s * 8);
  ctx.globalCompositeOperation = "source-over";
  gemPath(cx, cy, s);
  const gr = ctx.createLinearGradient(cx - s, cy - s, cx + s, cy + s);
  gr.addColorStop(0, `hsl(${hue},100%,85%)`); gr.addColorStop(0.5, `hsl(${hue},90%,60%)`); gr.addColorStop(1, `hsl(${hue + 20},80%,35%)`);
  ctx.fillStyle = gr; ctx.fill();
  ctx.strokeStyle = `hsla(${hue},100%,92%,0.9)`; ctx.lineWidth = 1; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx, cy - s * 1.3); ctx.lineTo(cx - s * 0.25, cy + s * 0.9); ctx.moveTo(cx - s * 0.85, cy - s * 0.3); ctx.lineTo(cx + s * 0.85, cy - s * 0.3);
  ctx.strokeStyle = `hsla(${hue},100%,95%,0.45)`; ctx.stroke();
  const tw = (Math.sin(t * 3) + 1) / 2;
  if (tw > 0.85) { ctx.fillStyle = "#fff"; ctx.fillRect(cx + s * 0.3 - 1, cy - s * 0.8 - 4, 2, 8); ctx.fillRect(cx + s * 0.3 - 4, cy - s * 0.8 - 1, 8, 2); }
}
function drawCrystals() {
  for (const k of crystals) {
    const [x, y] = k.split(",").map(Number);
    const bob = Math.sin(time * 2.5 + x) * 2;
    if (y < H - 1 && solidAt(x, y + 1)) { ctx.globalCompositeOperation = "lighter"; ctx.drawImage(glow(pal.gem, 60), x * T - 4, y * T + T - 7, T + 8, 12); ctx.globalCompositeOperation = "source-over"; }
    drawGem(x * T + T / 2, y * T + T / 2 + 3 + bob, 7, pal.gem + Math.sin(time + x) * 15, time + x * 0.7);
  }
}
function drawPortal() {
  const cx = exitPos.x * T + T / 2, cy = exitPos.y * T + T / 2;
  if (!exitOpen) {
    ctx.strokeStyle = "rgba(140,160,200,0.18)"; ctx.lineWidth = 2; ctx.setLineDash([4, 6]);
    ctx.beginPath(); ctx.ellipse(cx, cy, 11, 15, 0, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    return;
  }
  ctx.globalCompositeOperation = "lighter";
  ctx.drawImage(glow(185, 70), cx - 60, cy - 60, 120, 120);
  for (let i = 0; i < 10; i++) {
    const a = time * 0.7 + i * Math.PI / 5, l = 34 + 10 * Math.sin(time * 3 + i);
    ctx.fillStyle = `hsla(${185 + i * 8},100%,75%,0.10)`; ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a - 0.08) * l, cy + Math.sin(a - 0.08) * l); ctx.lineTo(cx + Math.cos(a + 0.08) * l, cy + Math.sin(a + 0.08) * l); ctx.fill();
  }
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = `hsla(${185 + i * 30},100%,70%,${0.8 - i * 0.2})`; ctx.lineWidth = 3 - i;
    ctx.beginPath(); ctx.ellipse(cx, cy, 12 + i * 3, 16 + i * 3, 0, time * (2 + i) + i, time * (2 + i) + i + 4.4); ctx.stroke();
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = "rgba(220,255,255,0.85)"; ctx.beginPath(); ctx.ellipse(cx, cy, 6 + Math.sin(time * 5), 10, 0, 0, 7); ctx.fill();
}

function climbingPose(p) { return p.climb && (p.mdy !== 0 || !p.mdx); }
function drawPlayer() {
  const p = player, cx = p.fx * T + T / 2, top = p.fy * T;
  const d = p.dir, a = p.anim * Math.PI;
  const moving = p.moving && !p.falling;
  if (!p.falling && !p.climb && !p.hang) { ctx.fillStyle = "rgba(0,0,0,0.42)"; ctx.beginPath(); ctx.ellipse(cx, top + T - 0.5, 9, 2.6, 0, 0, 7); ctx.fill(); }
  ctx.save(); ctx.translate(cx, top);
  if (d < 0) ctx.scale(-1, 1);
  if (gfxHigh) { ctx.shadowColor = "rgba(0,0,0,0.65)"; ctx.shadowBlur = 3; }
  // backpack
  if (!climbingPose(p)) { ctx.fillStyle = "#6b4a2a"; ctx.beginPath(); ctx.roundRect(-10, 12, 5, 9, 2); ctx.fill(); ctx.fillStyle = "#8a6238"; ctx.fillRect(-10, 13, 5, 1.5); }
  const legSwing = moving && p.mdx ? Math.sin(a) * 5 : 0;
  const climbing = p.climb && (p.mdy !== 0 || !p.mdx);
  const hanging = p.hang;
  // legs
  ctx.strokeStyle = "#2c3e66"; ctx.lineWidth = 4; ctx.lineCap = "round";
  ctx.beginPath();
  if (climbing) { const c = Math.sin(a) * 4; ctx.moveTo(-3, 21); ctx.lineTo(-4, 28 + c); ctx.moveTo(3, 21); ctx.lineTo(4, 28 - c); }
  else if (p.falling) { ctx.moveTo(-3, 21); ctx.lineTo(-7, 27); ctx.moveTo(3, 21); ctx.lineTo(7, 26); }
  else { ctx.moveTo(-2, 21); ctx.lineTo(-2 + legSwing, 30); ctx.moveTo(2, 21); ctx.lineTo(2 - legSwing, 30); }
  ctx.stroke();
  // boots
  ctx.fillStyle = "#4a2c18";
  if (!climbing && !p.falling) { ctx.fillRect(-4 + legSwing, 29, 6, 3); ctx.fillRect(0 - legSwing, 29, 6, 3); }
  // body (vest) with shading, reflective stripe and belt
  const vg = ctx.createLinearGradient(-6, 0, 6, 0); vg.addColorStop(0, "#f3a145"); vg.addColorStop(1, "#b9661c");
  ctx.fillStyle = vg; ctx.beginPath(); ctx.roundRect(-6, 11, 12, 12, 3); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#f2f2e0"; ctx.fillRect(-6, 15, 12, 2);
  ctx.fillStyle = "#3a2a1c"; ctx.fillRect(-6, 20, 12, 2); ctx.fillStyle = "#e8c050"; ctx.fillRect(-1, 20, 2.5, 2);
  // arms
  ctx.strokeStyle = "#e08a2c"; ctx.lineWidth = 3.5; ctx.beginPath();
  if (hanging || climbing) { const c = climbing ? Math.sin(a) * 3 : 0; ctx.moveTo(-5, 13); ctx.lineTo(-6, 3 + c); ctx.moveTo(5, 13); ctx.lineTo(6, 3 - c); }
  else if (p.digT > 0) { ctx.moveTo(4, 14); ctx.lineTo(13, 19); }
  else { ctx.moveTo(-5, 13); ctx.lineTo(-6 - legSwing * 0.5, 20); ctx.moveTo(5, 13); ctx.lineTo(7 + legSwing * 0.5, 20); }
  ctx.stroke();
  // drill tool when digging
  if (p.digT > 0) { ctx.fillStyle = "#9aa"; ctx.fillRect(11, 17, 7, 4); ctx.fillStyle = "#ffd27a"; ctx.fillRect(17, 18, 3, 2); }
  // head
  ctx.fillStyle = "#f0c49a"; ctx.beginPath(); ctx.arc(0, 7, 5, 0, 7); ctx.fill();
  ctx.fillStyle = "#d9a57c"; ctx.beginPath(); ctx.arc(-1, 8, 4, 0.5, 2.6); ctx.fill();
  ctx.fillStyle = "#222"; ctx.fillRect(2, 6, 1.6, 2);
  ctx.fillStyle = "#e0907a"; ctx.fillRect(3.4, 9, 1.2, 1);
  // helmet + lamp
  const hg = ctx.createLinearGradient(0, -1, 0, 6); hg.addColorStop(0, "#ffe070"); hg.addColorStop(1, "#d9a012");
  ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(0, 5, 6, Math.PI, 0); ctx.fill(); ctx.fillStyle = "#c48d10"; ctx.fillRect(-7, 4, 14, 2);
  ctx.fillStyle = "rgba(255,255,255,0.55)"; ctx.beginPath(); ctx.arc(-1.5, 2, 2.2, Math.PI * 1.1, Math.PI * 1.6); ctx.lineTo(-1.5, 2); ctx.fill();
  ctx.fillStyle = "#fffbe0"; ctx.beginPath(); ctx.arc(4, 2.5, 2, 0, 7); ctx.fill();
  ctx.globalCompositeOperation = "lighter"; ctx.drawImage(glow(48, 70), -4, -5.5, 16, 16); ctx.globalCompositeOperation = "source-over";
  // overheat smoke
  ctx.restore();
  if (p.overheat > 0 && Math.random() < 0.3) puff(p.fx + 0.5 + p.dir * 0.4, p.fy + 0.5, 1, "rgba(180,180,180,");
}

function drawEnemy(e) {
  if (!e.alive) return;
  const cx = e.fx * T + T / 2, cy = e.fy * T + T / 2 + 3;
  let alpha = 1;
  if (e.spawnT > 0) alpha = 1 - e.spawnT / 0.8;
  ctx.save(); ctx.globalAlpha = alpha;
  const sh = e.trapped > 0 ? Math.sin(time * 40) * 1.5 : 0;
  const stunned = e.stun > 0;
  const hue = stunned ? 200 : e.hue;
  // wispy trail
  e.trail = e.trail || [];
  if (!e.trailT || time - e.trailT > 0.05) { e.trailT = time; e.trail.push([cx, cy]); if (e.trail.length > 9) e.trail.shift(); }
  ctx.globalCompositeOperation = "lighter";
  if (gfxHigh) for (let i = 0; i < e.trail.length - 1; i++) { const [tx, ty] = e.trail[i], s = 6 + i * 2.2; ctx.globalAlpha = alpha * (i / e.trail.length) * 0.5; ctx.drawImage(glow(hue, 45), tx - s, ty - s + 4, s * 2, s * 2); }
  ctx.globalAlpha = alpha;
  ctx.drawImage(glow(hue, 40), cx - 30, cy - 30, 60, 60);
  ctx.globalCompositeOperation = "source-over";
  if (e.trapped <= 0 && !e.falling) { ctx.fillStyle = "rgba(0,0,0,0.35)"; ctx.beginPath(); ctx.ellipse(cx, e.fy * T + T - 0.5, 10, 2.4, 0, 0, 7); ctx.fill(); }
  // body: wobbling blob with wispy skirt
  const wob = Math.sin(time * 6 + e.hue) * 1.5;
  ctx.translate(cx + sh, cy);
  const gr = ctx.createRadialGradient(-3, -6, 2, 0, 0, 16);
  gr.addColorStop(0, `hsl(${hue},60%,62%)`); gr.addColorStop(0.6, `hsl(${hue},55%,38%)`); gr.addColorStop(1, `hsl(${hue},60%,22%)`);
  ctx.fillStyle = gr;
  ctx.beginPath();
  ctx.moveTo(-11, 4);
  ctx.bezierCurveTo(-12, -14 - wob, 12, -14 + wob, 11, 4);
  for (let i = 0; i <= 4; i++) { const x = 11 - i * 5.5, y = 12 + ((i + Math.floor(time * 8)) % 2) * 3; ctx.lineTo(x, y); }
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = `hsla(${hue},90%,80%,0.55)`; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.fillStyle = `hsla(${hue},80%,90%,0.35)`; ctx.beginPath(); ctx.ellipse(-4, -8, 3.5, 2, -0.5, 0, 7); ctx.fill();
  // eyes
  const look = clamp(player.fx - e.fx, -1, 1) * 2;
  const blink = (time + e.blink) % 4 < 0.12;
  ctx.fillStyle = stunned ? "#bff" : `hsl(${50},100%,70%)`;
  if (!blink) { ctx.beginPath(); ctx.ellipse(-4 + look, -3, 2.6, 3.4, 0, 0, 7); ctx.ellipse(4 + look, -3, 2.6, 3.4, 0, 0, 7); ctx.fill(); }
  else { ctx.fillRect(-7 + look, -3, 6, 1.5); ctx.fillRect(1 + look, -3, 6, 1.5); }
  if (stunned) {
    ctx.fillStyle = "#ffd27a";
    for (let i = 0; i < 3; i++) { const a = time * 4 + i * 2.1; ctx.fillRect(Math.cos(a) * 10 - 1.5, -16 + Math.sin(a) * 3, 3, 3); }
  }
  ctx.restore();
  if (e.carry) drawGem(cx, cy - 20 + Math.sin(time * 4) * 1.5, 4.5, pal.gem, time);
}

function drawBeam() {
  ctx.globalCompositeOperation = "lighter";
  ctx.strokeStyle = `rgba(255,210,120,${beam.t * 4})`; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(beam.x * T, beam.y * T); ctx.lineTo(beam.tx * T, beam.ty * T); ctx.stroke();
  ctx.globalCompositeOperation = "source-over";
}

function cutLight(x, y, r, strength = 1) {
  const g = dctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(0,0,0,${strength})`); g.addColorStop(0.6, `rgba(0,0,0,${strength * 0.6})`); g.addColorStop(1, "rgba(0,0,0,0)");
  dctx.fillStyle = g; dctx.beginPath(); dctx.arc(x, y, r, 0, 7); dctx.fill();
}
function drawLighting() {
  dctx.globalCompositeOperation = "source-over";
  dctx.clearRect(0, 0, CW, H * T);
  dctx.fillStyle = `rgba(2,2,12,${pal.dark || 0.58})`; dctx.fillRect(0, 0, CW, H * T);
  dctx.globalCompositeOperation = "destination-out";
  const p = player;
  if (!p.dead) {
    const flick = 1 + Math.sin(time * 13) * 0.02 + Math.sin(time * 7.7) * 0.02;
    cutLight(p.fx * T + T / 2, p.fy * T + T / 2, 5.2 * T * flick * (1 + 0.2 * up("lamp")), 0.95);
    coneLight(dctx, p.fx * T + T / 2 + p.dir * 4, p.fy * T + 4, p.dir, 6.5 * T * (1 + 0.15 * up("lamp")), 0.8);
  }
  for (const k of crystals) { const [x, y] = k.split(",").map(Number); cutLight(x * T + T / 2, y * T + T / 2, 1.8 * T, 0.7); }
  if (exitOpen) {
    cutLight(exitPos.x * T + T / 2, exitPos.y * T + T / 2, 3.5 * T, 0.9);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (grid[y][x] === "S") cutLight(x * T + T / 2, y * T + T / 2, 1.4 * T, 0.6);
  }
  for (const e of enemies) if (e.alive) cutLight(e.fx * T + T / 2, e.fy * T + T / 2, 1.3 * T, 0.6);
  if (flash > 0) { dctx.fillStyle = `rgba(0,0,0,${flash})`; dctx.fillRect(0, 0, CW, H * T); }
  dctx.globalCompositeOperation = "source-over";
  ctx.drawImage(dark, 0, 0);
  if (!p.dead && gfxHigh) { ctx.globalCompositeOperation = "lighter"; coneLight(ctx, p.fx * T + T / 2 + p.dir * 4, p.fy * T + 4, p.dir, 5 * T, 0.07, "255,220,150"); ctx.globalCompositeOperation = "source-over"; }
}
function coneLight(g, x, y, dir, len, strength, rgb = "0,0,0") {
  const gr = g.createRadialGradient(x, y, 0, x, y, len);
  gr.addColorStop(0, `rgba(${rgb},${strength})`); gr.addColorStop(0.5, `rgba(${rgb},${strength * 0.5})`); gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.beginPath(); g.moveTo(x, y);
  const a0 = dir > 0 ? 0 : Math.PI;
  g.arc(x, y, len, a0 - 0.42, a0 + 0.42); g.closePath(); g.fill();
}
function drawParticles() {
  for (const q of particles) {
    const a = clamp(q.life / q.max, 0, 1) * (q.mote ? 0.6 : 1);
    if (q.add) ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = q.col + a + ")";
    ctx.beginPath(); ctx.arc(q.x * T, q.y * T, q.r, 0, 7); ctx.fill();
    ctx.globalCompositeOperation = "source-over";
  }
}
function drawFloaters() {
  ctx.textAlign = "center"; ctx.font = "bold 14px 'Trebuchet MS', system-ui, sans-serif";
  for (const f of floaters) {
    ctx.globalAlpha = clamp(1.2 - f.t, 0, 1);
    ctx.fillStyle = "rgba(0,0,0,0.6)"; ctx.fillText(f.text, f.x * T + 1, f.y * T + 1);
    ctx.fillStyle = f.col; ctx.fillText(f.text, f.x * T, f.y * T);
  }
  ctx.globalAlpha = 1;
}

function drawHUD() {
  const g = ctx.createLinearGradient(0, 0, 0, HUD);
  g.addColorStop(0, "#14142a"); g.addColorStop(1, "#0b0b18");
  ctx.fillStyle = g; ctx.fillRect(0, 0, CW, HUD);
  ctx.fillStyle = `hsla(${pal.gem},80%,60%,0.5)`; ctx.fillRect(0, HUD - 2, CW, 2);
  ctx.textAlign = "left"; ctx.textBaseline = "middle";
  ctx.font = "bold 13px 'Trebuchet MS', system-ui, sans-serif";
  ctx.fillStyle = "#8a8fb8"; ctx.fillText(mode === "endless" ? `ENDLESS · DEPTH ${depth}` : `LEVEL ${levelIndex + 1}`, 16, 16);
  ctx.font = "bold 17px 'Trebuchet MS', system-ui, sans-serif";
  ctx.fillStyle = "#e8e8ff"; ctx.fillText(levelData().name, 16, 35);
  // miner level + xp bar
  const li = levelInfo();
  ctx.font = "bold 11px 'Trebuchet MS', system-ui, sans-serif"; ctx.fillStyle = "#ffe27a"; ctx.fillText(`MINER LV ${li.level}`, 540, 12);
  ctx.fillStyle = "#1e2038"; ctx.fillRect(612, 8, 80, 5);
  ctx.fillStyle = "#ffe27a"; ctx.fillRect(612, 8, 80 * (li.level >= MAX_LEVEL ? 1 : li.into / li.need), 5);

  ctx.textAlign = "center";
  ctx.font = "bold 13px 'Trebuchet MS', system-ui, sans-serif"; ctx.fillStyle = "#8a8fb8"; ctx.fillText("SCORE", 330, 16);
  ctx.font = "bold 20px 'Trebuchet MS', system-ui, sans-serif"; ctx.fillStyle = "#fff"; ctx.fillText(String(score).padStart(6, "0"), 330, 35);

  // crystals left
  const left = crystalsLeft();
  drawGem(440, 27, 6, pal.gem, time);
  ctx.textAlign = "left"; ctx.font = "bold 18px 'Trebuchet MS', system-ui, sans-serif";
  ctx.fillStyle = left ? "#fff" : "#9ff"; ctx.fillText(left ? `× ${left}` : "GO!", 454, 28);

  // lives
  for (let i = 0; i < Math.min(lives, 9); i++) {
    const x = 540 + i * 18, y = 27;
    ctx.fillStyle = "#f2c230"; ctx.beginPath(); ctx.arc(x, y, 6.5, Math.PI, 0); ctx.fill(); ctx.fillRect(x - 8, y - 1, 16, 2.5);
    ctx.fillStyle = "#fffbe0"; ctx.beginPath(); ctx.arc(x + 3, y - 3, 1.8, 0, 7); ctx.fill();
  }
  // flares
  ctx.font = "bold 12px 'Trebuchet MS', system-ui, sans-serif"; ctx.fillStyle = "#8a8fb8"; ctx.textAlign = "left";
  ctx.fillText("FLARE", 712, 16);
  for (let i = 0; i < 1 + up("flare"); i++) { ctx.fillStyle = player.flares > i ? "#ffd27a" : "#333650"; ctx.beginPath(); ctx.arc(724 + i * 14, 34, 6, 0, 7); ctx.fill(); }
  // heat
  ctx.fillStyle = "#8a8fb8"; ctx.fillText("DRILL HEAT", 772, 16);
  ctx.fillStyle = "#1e2038"; ctx.fillRect(772, 28, 108, 10);
  const hcol = player.overheat > 0 ? (Math.sin(time * 20) > 0 ? "#ff5040" : "#a02018") : player.heat > 66 ? "#ff8a30" : "#ffd27a";
  ctx.fillStyle = hcol; ctx.fillRect(772, 28, 108 * clamp(player.heat / 100, 0, 1), 10);
  ctx.strokeStyle = "#3a3d60"; ctx.strokeRect(772.5, 28.5, 108, 10);
  if (comboT > 0 && combo > 1 && state === "play") {
    ctx.textAlign = "center"; ctx.font = "bold 16px 'Trebuchet MS', system-ui, sans-serif";
    ctx.globalAlpha = clamp(comboT, 0, 1);
    ctx.fillStyle = "rgba(0,0,0,0.6)"; ctx.fillText(`COMBO ×${combo}`, CW / 2 + 1, HUD + 17);
    ctx.fillStyle = `hsl(${pal.gem},90%,78%)`; ctx.fillText(`COMBO ×${combo}`, CW / 2, HUD + 16);
    ctx.globalAlpha = 1;
  }
}

function panel(title, lines, sub) {
  ctx.fillStyle = "rgba(4,4,14,0.72)"; ctx.fillRect(0, HUD, CW, H * T);
  const w = 520, h = 110 + lines.length * 26, x = (CW - w) / 2, y = HUD + (H * T - h) / 2;
  ctx.fillStyle = "rgba(18,18,40,0.95)"; ctx.strokeStyle = `hsla(${pal ? pal.gem : 190},80%,60%,0.7)`; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 14); ctx.fill(); ctx.stroke();
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = "bold 30px 'Trebuchet MS', system-ui, sans-serif"; ctx.fillStyle = "#fff"; ctx.fillText(title, CW / 2, y + 42);
  ctx.font = "16px 'Trebuchet MS', system-ui, sans-serif"; ctx.fillStyle = "#c8cbe8";
  lines.forEach((l, i) => ctx.fillText(l, CW / 2, y + 82 + i * 26));
  if (sub) { ctx.font = "bold 14px 'Trebuchet MS', system-ui, sans-serif"; ctx.fillStyle = `rgba(255,210,122,${0.6 + 0.4 * Math.sin(time * 4)})`; ctx.fillText(sub, CW / 2, y + h - 22); }
}
const isTouch = matchMedia("(pointer: coarse)").matches;
const GO = isTouch ? "Tap to continue" : "Press Enter";
function drawOverlay() {
  if (state === "intro") panel(levelData().name, [mode === "endless" ? `Endless Delve · depth ${depth}  (best ${profile.bestDepth || 0})` : `Level ${levelIndex + 1} of ${LEVELS.length}`, `Collect ${crystalsLeft()} crystals, then reach the portal.`], isTouch ? "Tap to start" : "Press Enter to start");
  else if (state === "paused") panel("Paused", ["P / Esc to resume", "R restarts the level (costs a life)", "M sound on/off   ·   N music on/off", "T theme: " + THEMES[themeIndex].name]);
  else if (state === "dying" && stateT > 0.5) panel(deathReason === "crushed" ? "Sealed in rock!" : deathReason === "restart" ? "Restarting…" : "Caught by a gloomling!", [lives - 1 > 0 ? `${lives - 1} ${lives - 1 === 1 ? "life" : "lives"} left` : "No lives left"]);
  else if (state === "clear") panel(mode === "endless" ? `Depth ${depth} cleared!` : "Level clear!", [`Clear bonus +${clearInfo.base}   ·   Time bonus +${clearInfo.time}`, `+${clearInfo.xp} XP   ·   +${clearInfo.shards} ◆ shards   ·   Miner Lv ${levelInfo().level}`, clearInfo.life ? "Extra life!" : `Score ${score}`], mode === "endless" ? (isTouch ? "Tap to dig deeper" : "Press Enter to dig deeper") : GO);
  else if (state === "over") panel("Game over", [mode === "endless" ? `Reached depth ${depth}   ·   best ${profile.bestDepth || 0}` : `Score ${score}   ·   best ${best}`, `This run: +${runXP} XP   ·   +${runShards} ◆ shards`, "Spend shards on upgrades in the main menu"], GO);
  else if (state === "win") panel("You reached the Heart!", ["Every vault is cleared.", `Final score ${score}`, `Best ${best}`], GO);
}

function drawTitle() {
  if (!bgCanvas) { pal = paletteFor(0); buildBackground(0); buildTiles(); }
  ctx.drawImage(bgCanvas, 0, HUD / 2, CW, H * T); ctx.drawImage(midCanvas, -45 + Math.sin(time * 0.2) * 30, HUD / 2, CW + 90, H * T);
  ctx.fillStyle = "rgba(3,3,12,0.5)"; ctx.fillRect(0, 0, CW, CH);
  for (const q of particles) if (q.mote) { ctx.globalCompositeOperation = q.add ? "lighter" : "source-over"; ctx.fillStyle = q.col + clamp(q.life / q.max, 0, 1) * 0.6 + ")"; ctx.beginPath(); ctx.arc(q.x * T, q.y * T, q.r, 0, 7); ctx.fill(); }
  ctx.globalCompositeOperation = "source-over";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const small = menu.screen !== "main";
  for (let i = 0; i < 7; i++) drawGem(CW / 2 - 300 + i * 100, (small ? 36 : 56) + Math.sin(time * 1.3 + i) * 8, 6 + (i % 3) * 2, pal.gem - 60 + i * 25, time + i);
  ctx.font = `900 ${small ? 40 : 60}px 'Trebuchet MS', system-ui, sans-serif`;
  const ty = small ? 80 : 112;
  const g = ctx.createLinearGradient(0, ty - 30, 0, ty + 30);
  g.addColorStop(0, `hsl(${pal.gem},90%,90%)`); g.addColorStop(1, `hsl(${pal.gem},70%,58%)`);
  ctx.fillStyle = "rgba(0,0,0,0.5)"; ctx.fillText("CRYSTAL DELVE", CW / 2 + 3, ty + 3);
  ctx.fillStyle = g; ctx.fillText("CRYSTAL DELVE", CW / 2, ty);

  // profile strip
  const li = levelInfo(), py = small ? 118 : 160;
  ctx.font = "bold 14px 'Trebuchet MS', system-ui, sans-serif";
  ctx.fillStyle = "#ffe27a"; ctx.fillText(`Miner Lv ${li.level}`, CW / 2 - 150, py);
  ctx.fillStyle = "#1e2038"; ctx.fillRect(CW / 2 - 90, py - 4, 160, 8);
  ctx.fillStyle = "#ffe27a"; ctx.fillRect(CW / 2 - 90, py - 4, 160 * (li.level >= MAX_LEVEL ? 1 : li.into / li.need), 8);
  ctx.fillStyle = `hsl(${pal.gem},90%,78%)`; ctx.fillText(`◆ ${profile.shards}`, CW / 2 + 120, py);

  menuHits = [];
  const items = menuItems();
  if (menu.screen === "upgrades") drawUpgrades(items, py + 26);
  else {
    const rowH = menu.screen === "main" ? 46 : 38, w = 420, x0 = CW / 2 - w / 2;
    let y = (menu.screen === "main" ? 192 : py + 24);
    if (menu.screen !== "main") { ctx.font = "bold 18px 'Trebuchet MS', system-ui, sans-serif"; ctx.fillStyle = "#dfe2ff"; ctx.fillText({ levels: "Choose a level", themes: "Choose a theme" }[menu.screen], CW / 2, y + 4); y += 24; }
    items.forEach((it, i) => {
      const sel = i === menu.sel, h = rowH - 8;
      ctx.fillStyle = sel ? `hsla(${pal.gem},70%,45%,0.35)` : "rgba(14,14,34,0.78)";
      ctx.strokeStyle = sel ? `hsla(${pal.gem},90%,70%,0.9)` : "rgba(90,95,150,0.35)"; ctx.lineWidth = sel ? 2 : 1;
      ctx.beginPath(); ctx.roundRect(x0, y, w, h, 10); ctx.fill(); ctx.stroke();
      menuHits.push({ x: x0, y, w, h, i });
      ctx.textAlign = "left"; ctx.font = `bold ${menu.screen === "main" ? 17 : 15}px 'Trebuchet MS', system-ui, sans-serif`;
      ctx.fillStyle = it.locked ? "#5c6088" : sel ? "#ffffff" : "#c9cdef";
      ctx.fillText((it.locked ? "🔒 " : "") + it.label, x0 + 18, y + h / 2 + 1);
      if (it.sub) { ctx.textAlign = "right"; ctx.font = "13px 'Trebuchet MS', system-ui, sans-serif"; ctx.fillStyle = sel ? "#e8e8ff" : "#8f94c0"; ctx.fillText(it.sub, x0 + w - 16, y + h / 2 + 1); }
      if (it.theme != null) { // swatches
        const th = THEMES[it.theme], p = paletteFor.call(null, 0), pp = th.id === "caves" ? PALETTES[0] : th;
        [[pp.rock, pp.sat, 38], [pp.bg, 30, 18], [pp.gem, 90, 62]].forEach(([hh, ss, ll], k) => { ctx.fillStyle = `hsl(${hh},${ss}%,${ll}%)`; ctx.fillRect(x0 + w - 90 + k * 24, y + 8, 18, h - 16); });
        if (it.theme === (store.get("theme", 0) | 0)) { ctx.textAlign = "right"; ctx.fillStyle = "#9ff"; ctx.font = "12px 'Trebuchet MS', system-ui, sans-serif"; ctx.fillText("current", x0 + w - 100, y + h / 2 + 1); }
      }
      y += rowH;
    });
    ctx.textAlign = "center";
  }
  // footer
  ctx.font = "13px 'Trebuchet MS', system-ui, sans-serif"; ctx.fillStyle = "#8f94c0";
  const hint = isTouch ? "▲ ▼ choose · any action button selects · ◀ back"
    : menu.screen === "main" ? "↑ ↓ choose · Enter select · in game: arrows move, Z / X dig, Space flare, P pause"
    : "↑ ↓ choose · Enter select · Esc back";
  ctx.fillText(hint, CW / 2, CH - 40);
  if (best && menu.screen === "main") { ctx.fillStyle = "#6f74a0"; ctx.fillText(`Best score ${best}`, CW / 2, CH - 62); }
  ctx.font = "12px 'Trebuchet MS', system-ui, sans-serif"; ctx.fillStyle = "#555a80";
  ctx.fillText("An original game · MIT licensed", CW / 2, CH - 16);
  if (menu.msgT > 0) {
    menu.msgT -= 1 / 60;
    ctx.globalAlpha = clamp(menu.msgT, 0, 1);
    ctx.font = "bold 15px 'Trebuchet MS', system-ui, sans-serif";
    const w = ctx.measureText(menu.msg).width + 30;
    ctx.fillStyle = "rgba(10,10,28,0.95)"; ctx.strokeStyle = "#ffe27a"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(CW / 2 - w / 2, 8, w, 30, 9); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#ffe27a"; ctx.fillText(menu.msg, CW / 2, 24); ctx.globalAlpha = 1;
  }
  drawToast();
}
function drawUpgrades(items, y0) {
  const w = 640, x0 = CW / 2 - w / 2, rowH = 36, li = levelInfo();
  let y = y0;
  ctx.font = "bold 16px 'Trebuchet MS', system-ui, sans-serif"; ctx.fillStyle = "#dfe2ff"; ctx.fillText("Upgrades — spend ◆ shards, unlock tiers by leveling up", CW / 2, y + 2); y += 18;
  items.forEach((it, i) => {
    const sel = i === menu.sel, h = rowH - 6;
    ctx.fillStyle = sel ? `hsla(${pal.gem},70%,45%,0.35)` : "rgba(14,14,34,0.8)";
    ctx.strokeStyle = sel ? `hsla(${pal.gem},90%,70%,0.9)` : "rgba(90,95,150,0.35)"; ctx.lineWidth = sel ? 2 : 1;
    const ww = it.up ? w : 200, xx = it.up ? x0 : CW / 2 - 100;
    ctx.beginPath(); ctx.roundRect(xx, y, ww, h, 8); ctx.fill(); ctx.stroke();
    menuHits.push({ x: xx, y, w: ww, h, i });
    ctx.textBaseline = "middle";
    if (!it.up) { ctx.textAlign = "center"; ctx.font = "bold 15px 'Trebuchet MS', system-ui, sans-serif"; ctx.fillStyle = sel ? "#fff" : "#c9cdef"; ctx.fillText(it.label, CW / 2, y + h / 2 + 1); y += rowH; return; }
    const u = it.up, r = up(u.id), maxed = r >= u.max, lockLv = !maxed && li.level < u.req[r];
    ctx.textAlign = "left"; ctx.font = "bold 15px 'Trebuchet MS', system-ui, sans-serif"; ctx.fillStyle = sel ? "#fff" : "#d6d9f5";
    ctx.fillText(u.name, xx + 14, y + h / 2 + 1);
    for (let k = 0; k < u.max; k++) { ctx.fillStyle = k < r ? "#ffe27a" : "#33365a"; ctx.beginPath(); ctx.arc(xx + 160 + k * 13, y + h / 2, 4.5, 0, 7); ctx.fill(); }
    ctx.font = "13px 'Trebuchet MS', system-ui, sans-serif"; ctx.fillStyle = "#9aa0cc"; ctx.fillText(u.desc, xx + 210, y + h / 2 + 1);
    ctx.textAlign = "right";
    if (maxed) { ctx.fillStyle = "#7fe0a0"; ctx.fillText("MAX", xx + ww - 14, y + h / 2 + 1); }
    else if (lockLv) { ctx.fillStyle = "#e07f7f"; ctx.fillText(`🔒 Lv ${u.req[r]}`, xx + ww - 14, y + h / 2 + 1); }
    else { ctx.fillStyle = profile.shards >= u.cost[r] ? `hsl(${pal.gem},90%,78%)` : "#8a7f9a"; ctx.fillText(`◆ ${u.cost[r]}`, xx + ww - 14, y + h / 2 + 1); }
    y += rowH;
  });
  ctx.textAlign = "center";
}

// ---------------------------------------------------------------- main menu
const menu = { screen: "main", sel: 0, msg: "", msgT: 0 };
let menuHits = [];
function menuItems() {
  if (menu.screen === "main") {
    return [
      { label: unlocked > 0 ? `Continue Campaign  ·  Level ${unlocked + 1}` : "Play Campaign", act: () => startGame(unlocked) },
      { label: "Endless Delve", sub: profile.bestDepth ? `best depth ${profile.bestDepth}` : "new caves every time", act: () => startEndless() },
      { label: "Levels", sub: `${unlocked + 1} / ${LEVELS.length} unlocked`, act: () => { menu.screen = "levels"; menu.sel = 0; } },
      { label: "Themes", sub: THEMES[themeIndex].name, act: () => { menu.screen = "themes"; menu.sel = themeIndex; } },
      { label: "Upgrades", sub: `◆ ${profile.shards} shards`, act: () => { menu.screen = "upgrades"; menu.sel = 0; } },
      { label: `Sound: ${Sound.muted ? "Off" : "On"}   ·   Music: ${Music.enabled ? "On" : "Off"}`, act: () => cycleAudio() },
      { label: `Graphics: ${gfxHigh ? "High" : "Low"}`, sub: gfxHigh ? "sharp + glow + fog" : "faster", act: () => toggleGfx() },
    ];
  }
  if (menu.screen === "levels") {
    return LEVELS.map((lv, i) => ({ label: `${i + 1}.  ${lv.name}`, locked: i > unlocked, act: () => { if (i <= unlocked) startGame(i); else flashMsg("Clear the previous level first"); } }))
      .concat([{ label: "← Back", act: menuBack }]);
  }
  if (menu.screen === "themes") {
    return THEMES.map((th, i) => ({ label: th.name, theme: i, act: () => { setTheme(i); menuBack(); } })).concat([{ label: "← Back", act: menuBack }]);
  }
  if (menu.screen === "upgrades") {
    return UPGRADES.map((u) => ({ up: u, act: () => { const r = buyUpgrade(u); if (r === "ok") { Sound.oneUp(); flashMsg(`${u.name} → rank ${up(u.id)}`); } else { Sound.fizzle(); flashMsg(r); } } }))
      .concat([{ label: "← Back", act: menuBack }]);
  }
  return [];
}
function cycleAudio() {
  // On/On -> On/Off -> Off/Off -> On/On
  if (!Sound.muted && Music.enabled) { Music.toggle(); }
  else if (!Sound.muted && !Music.enabled) { Sound.toggle(); }
  else { Sound.toggle(); if (!Music.enabled) Music.toggle(); Music.play("title"); }
  syncAudioButtons();
}
function toggleGfx() {
  gfxHigh = !gfxHigh; store.set("gfx", gfxHigh); applyGfx();
  const ai = state === "title" ? 0 : artIndex();
  buildBackground(ai); buildTiles();
}
function flashMsg(t) { menu.msg = t; menu.msgT = 2.2; }
function menuMove(d) {
  const n = menuItems().length;
  menu.sel = (menu.sel + d + n) % n; menuHover();
}
function menuHover() {
  Sound.blip();
  const it = menuItems()[menu.sel];
  if (menu.screen === "themes" && it && it.theme != null && it.theme !== themeIndex) { themeIndex = it.theme; pal = paletteFor(0); buildBackground(0); buildTiles(); }
}
function menuActivate() {
  const it = menuItems()[menu.sel]; if (!it) return;
  Sound.select(); it.act();
}
function menuBack() {
  if (menu.screen === "main") return;
  if (menu.screen === "themes") { themeIndex = clamp(store.get("theme", 0) | 0, 0, THEMES.length - 1); pal = paletteFor(0); buildBackground(0); buildTiles(); }
  const from = menu.screen; menu.screen = "main";
  menu.sel = { levels: 2, themes: 3, upgrades: 4 }[from] || 0; Sound.blip();
}

// ---------------------------------------------------------------- main loop
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  time += dt;
  if (state !== "paused") update(dt);
  render();
  // safety net: if the sharp 2x canvas is too slow on this device, drop to 1x (effects stay on)
  if (DPR > 1 && document.visibilityState === "visible") {
    slowFrames = dt > 1 / 40 ? slowFrames + 1 : Math.max(0, slowFrames - 2);
    if (slowFrames > 45) { autoLowRes = true; applyGfx(); buildBackground(state === "title" ? 0 : artIndex()); buildTiles(); }
  }
  requestAnimationFrame(frame);
}

// debug / testing hooks: ?level=N starts straight into a level
const params = new URLSearchParams(location.search);
if (params.has("endless")) { startEndless(); if (params.has("play")) state = "play"; }
else if (params.has("level")) { const n = clamp((+params.get("level") || 1) - 1, 0, LEVELS.length - 1); unlocked = Math.max(unlocked, n); startGame(n); if (params.has("play")) state = "play"; }
window.__delve = {
  get state() { return state; }, get player() { return player; }, get enemies() { return enemies; }, get score() { return score; },
  get crystals() { return [...crystals]; }, get exit() { return exitPos; }, get exitOpen() { return exitOpen; }, get deathReason() { return deathReason; },
  clearEnemies() { enemies.length = 0; },
  // BFS over the player's own moves (no digging) -> first step [dx,dy] toward (tx,ty), or null
  route(tx, ty) {
    const sx = player.moving ? player.tx : player.x, sy = player.moving ? player.ty : player.y, seen = new Map([[sy * W + sx, -1]]), q = [sy * W + sx];
    for (let i = 0; i < q.length; i++) {
      const n = q[i]; if (n === ty * W + tx) { let m = n; while (seen.get(m) !== sy * W + sx && seen.get(m) !== -1) m = seen.get(m); return m === sy * W + sx ? null : [m % W - sx, ((m / W) | 0) - sy]; }
      const nb = navNeighbors(n % W, (n / W) | 0);
      for (let j = 0; j < nb.length; j += 2) { const m = nb[j + 1] * W + nb[j]; if (!seen.has(m)) { seen.set(m, n); q.push(m); } }
    }
    return null;
  },
  startEndless, get depth() { return depth; }, get mode() { return mode; }, profile, levelInfo, menu, menuItems,
  q: { base, isSolid, isLadder, isRope, staticSupport, holeAt, navNeighbors, hasCrystal, W, H },
  keys, press, step: (dt) => update(dt), render, Music, Sound,
};
requestAnimationFrame(frame);
})();
