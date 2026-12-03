// Sounds, all made with WebAudio (no recordings): the announcement chime (an original three-note
// bell, rising then falling), the doors' warning beeps, the doors' hiss, a small ding for loot.
// And the announcer's voice: the browser's speechSynthesis, in Italian when it has an Italian
// voice. Both can be switched off; neither ever breaks the game.

let ac = null;
let enabled = true;
const audio = () => {
  if (!enabled) return null;
  try {
    if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    return ac;
  } catch { return null; }
};

export function setSound(on) { enabled = on; }
export const soundOn = () => enabled;

function bell(a, freq, at, dur = 1.6, gain = 0.18) {
  const t0 = a.currentTime + at;
  const out = a.createGain();
  out.gain.setValueAtTime(0.0001, t0);
  out.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  out.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  out.connect(a.destination);
  // A soft bell: the fundamental, a fifth-ish partial and an octave, decaying at their own pace.
  for (const [mul, g] of [[1, 1], [2.01, 0.35], [3.02, 0.12], [4.2, 0.05]]) {
    const o = a.createOscillator(); const og = a.createGain();
    o.type = 'sine'; o.frequency.value = freq * mul;
    og.gain.value = g;
    o.connect(og); og.connect(out);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
}

/** The chime before an announcement: G4, C5, E5, then C5 again, softly. Returns its length in ms. */
export function chime() {
  const a = audio();
  if (!a) return 0;
  bell(a, 392.0, 0.0, 1.4);
  bell(a, 523.25, 0.32, 1.4);
  bell(a, 659.25, 0.64, 1.8);
  bell(a, 523.25, 1.05, 2.2, 0.12);
  return 1700;
}

export function beeps(n = 4) {
  const a = audio();
  if (!a) return;
  for (let i = 0; i < n; i++) {
    const o = a.createOscillator(); const g = a.createGain();
    const t0 = a.currentTime + i * 0.28;
    o.type = 'square'; o.frequency.value = 1180;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.05, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
    o.connect(g); g.connect(a.destination); o.start(t0); o.stop(t0 + 0.2);
  }
}

export function hiss() {
  const a = audio();
  if (!a) return;
  const len = a.sampleRate * 0.7;
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const s = a.createBufferSource(); const f = a.createBiquadFilter(); const g = a.createGain();
  f.type = 'highpass'; f.frequency.value = 1800; g.gain.value = 0.06;
  s.buffer = buf; s.connect(f); f.connect(g); g.connect(a.destination); s.start();
}

export function ding(rarity = 'common') {
  const a = audio();
  if (!a) return;
  const f = { common: 880, magic: 988, rare: 1175, legendary: 1319 }[rarity] || 880;
  bell(a, f, 0, 0.5, 0.08);
  if (rarity === 'legendary') { bell(a, f * 1.5, 0.12, 0.8, 0.07); bell(a, f * 2, 0.24, 1.0, 0.06); }
}

export function bump() {
  const a = audio();
  if (!a) return;
  const o = a.createOscillator(); const g = a.createGain();
  o.type = 'triangle'; o.frequency.setValueAtTime(140, a.currentTime); o.frequency.exponentialRampToValueAtTime(70, a.currentTime + 0.08);
  g.gain.setValueAtTime(0.06, a.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + 0.1);
  o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + 0.12);
}

// ---------------------------------------------------------------------------------------------
// The announcer

let voiceOn = true;
export function setVoice(on) { voiceOn = on; if (!on) try { speechSynthesis.cancel(); } catch { /* none */ } }
export const voiceEnabled = () => voiceOn;

function italianVoice() {
  try {
    const vs = speechSynthesis.getVoices();
    return vs.find((v) => /^it[-_]IT/i.test(v.lang) && /female|alice|elsa|federica|paola/i.test(v.name))
      || vs.find((v) => /^it/i.test(v.lang)) || null;
  } catch { return null; }
}

/** Speaks an Italian announcement (after the chime); "18:42" is read "18 e 42". */
export function announce(text, delayMs = 0) {
  if (!voiceOn || !('speechSynthesis' in window)) return;
  const spoken = text.replace(/(\d{1,2}):(\d{2})/g, (_, h, m) => (m === '00' ? `${h}` : `${h} e ${Number(m)}`));
  setTimeout(() => {
    try {
      const u = new SpeechSynthesisUtterance(spoken);
      u.lang = 'it-IT';
      const v = italianVoice();
      if (v) u.voice = v;
      u.rate = 0.92; u.pitch = 1.0;
      speechSynthesis.speak(u);
    } catch { /* no voice */ }
  }, delayMs);
}
