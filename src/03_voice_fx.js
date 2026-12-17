(function () {
  "use strict";

  const NS = (window.Kimerra = window.TeleCord = window.YanTrixcord = window.Kimerra || window.TeleCord || {});

  const EFFECTS = [
    { id: "none",       name: "Без эффекта",        pitchSt: 0 },
    { id: "echo",       name: "Эхо",                 pitchSt: 0,    delayMs: 240, feedback: 0.48, wet: 0.65, slapMs: 110 },
    { id: "muffled",    name: "Глухой (Из-за стены)", pitchSt: 0,   lp: 380, lpQ: 1.3, lowBoostDb: 7, wallResHz: 120 },
    { id: "robot",      name: "Роботизированный",    pitchSt: 0,    ringHz: 74, ringWet: 0.92, combMs: 11, combFb: 0.62, bits: 6, crushHold: 3 },
    { id: "demon",      name: "Демонический",        pitchSt: -5.2, formantSt: -4.2, formantBaseHz: 115, subPitchSt: -10.5, subMix: 0.55, lp: 1550, lowBoostDb: 9, drive: 0.36, reverbSec: 1.4, reverbDecay: 2.8, reverbWet: 0.38 },
    { id: "female",     name: "Женский",             pitchSt: 4.5,  formantSt: 3.2,  formantBaseHz: 190, hp: 150, peakHz: 2950, peakDb: 6.0 },
    { id: "child",      name: "Детский",             pitchSt: 7.2,  formantSt: 5.5,  formantBaseHz: 240, hp: 210, peakHz: 3450, peakDb: 6.5 },
    { id: "helium",     name: "Гелий",               pitchSt: 11.0, formantSt: 7.5,  formantBaseHz: 280, hp: 260, peakHz: 3750, peakDb: 5.5 },
    { id: "giant",      name: "Гигант",              pitchSt: -8.0, formantSt: -6.5, formantBaseHz: 95,  lp: 980, lowBoostDb: 11, drive: 0.16, delayMs: 170, feedback: 0.28, wet: 0.28, reverbSec: 1.6, reverbDecay: 2.5, reverbWet: 0.34 },
    { id: "phone",      name: "Телефон",             pitchSt: 0,    hp: 420, lp: 2400, peakHz: 1450, peakDb: 8, drive: 0.28, bits: 7, crushHold: 4 },
    { id: "walkie",     name: "Рация",               pitchSt: 0,    hp: 650, lp: 2250, peakHz: 1600, peakDb: 9, drive: 0.52, bits: 6, crushHold: 5, noiseLevel: 0.012 },
    { id: "megaphone",  name: "Мегафон",             pitchSt: 0,    hp: 520, lp: 3150, peakHz: 1750, peakDb: 12, drive: 0.60, reverbSec: 0.7, reverbDecay: 3.6, reverbWet: 0.25 },
    { id: "cave",       name: "Пещера",              pitchSt: 0,    lp: 2100, delayMs: 290, feedback: 0.54, wet: 0.52, slapMs: 95, reverbSec: 2.6, reverbDecay: 2.1, reverbWet: 0.72 },
    { id: "space",      name: "Космос",              pitchSt: 0.5,  subPitchSt: 12.0, subMix: 0.32, delayMs: 280, feedback: 0.56, wet: 0.55, lfoHz: 0.38, lfoDepth: 650, lp: 2900, reverbSec: 3.1, reverbDecay: 1.9, reverbWet: 0.68 },
    { id: "stadium",    name: "Стадион",             pitchSt: 0,    hp: 210, lp: 3100, delayMs: 410, feedback: 0.48, wet: 0.58, slapMs: 135, reverbSec: 2.3, reverbDecay: 2.2, reverbWet: 0.62 },
    { id: "bassboost",  name: "Бас-буст",            pitchSt: 0,    lowBoostDb: 18, drive: 0.32 },
    { id: "underwater", name: "Под водой",           pitchSt: -1.8, formantSt: -1.5, lp: 360, lpQ: 4.2, lfoHz: 2.1, lfoDepth: 230, combMs: 22, combFb: 0.45 },
    { id: "radio1940",  name: "Радио 1940-х",        pitchSt: 0,    hp: 560, lp: 1850, peakHz: 1180, peakDb: 8.5, drive: 0.42, bits: 6, crushHold: 6, noiseLevel: 0.016 },
    { id: "cyborg",     name: "Киборг",              pitchSt: -2.5, formantSt: -2.0, ringHz: 92, ringWet: 0.88, combMs: 16, combFb: 0.68, drive: 0.32 },
    { id: "alien",      name: "Пришелец",            pitchSt: 3.8,  formantSt: 4.5,  tremHz: 16, combMs: 24, combFb: 0.56, ringHz: 46, ringWet: 0.72, reverbSec: 1.2, reverbDecay: 2.8, reverbWet: 0.32 },
    { id: "ghost",      name: "Призрак / Хоррор",    pitchSt: -3.5, formantSt: -2.5, subPitchSt: 3.0, subMix: 0.42, hp: 170, lp: 2200, delayMs: 340, feedback: 0.56, wet: 0.52, tremHz: 6.5, reverbSec: 2.8, reverbDecay: 1.9, reverbWet: 0.65 }
  ];

  const BUILTIN_SOUNDPADS = [
    { id: "airhorn",      icon: "📯", name: "Горн",            builtin: true, durMs: 1100 },
    { id: "badumtss",     icon: "🥁", name: "Ба-дум-тсс",      builtin: true, durMs: 1150 },
    { id: "sad_trombone", icon: "🎺", name: "Тромбон",         builtin: true, durMs: 1850 },
    { id: "bruh",         icon: "🗿", name: "Брух",            builtin: true, durMs: 700 },
    { id: "coin",         icon: "💰", name: "Монетка",         builtin: true, durMs: 550 },
    { id: "applause",     icon: "👏", name: "Аплодисменты",    builtin: true, durMs: 1900 },
    { id: "alert",        icon: "🚨", name: "Тревога",         builtin: true, durMs: 1200 },
    { id: "win_error",    icon: "💻", name: "Ошибка Win",      builtin: true, durMs: 650 }
  ];

  function openSoundpadDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB unavailable"));
      const req = indexedDB.open("kimerra_soundpad_v1", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("clips")) {
          db.createObjectStore("clips", { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("IndexedDB error"));
    });
  }

  function playBuiltinSynthPad(ctx, clipId, targetGain, registerSrc) {
    const now = ctx.currentTime + 0.01;
    const tone = (freq0, freq1, type, dur, vol = 0.6, delay = 0) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      const t0 = now + delay;
      o.frequency.setValueAtTime(freq0, t0);
      if (freq1 !== freq0) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq1), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(vol, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g);
      g.connect(targetGain);
      o.start(t0);
      o.stop(t0 + dur + 0.02);
      registerSrc && registerSrc(o);
    };
    const noiseBurst = (dur, hpHz, lpHz, vol, delay = 0) => {
      const len = Math.max(512, Math.floor((ctx.sampleRate || 48000) * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate || 48000);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = hpHz;
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = lpHz;
      const g = ctx.createGain();
      const t0 = now + delay;
      g.gain.setValueAtTime(vol, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(hp); hp.connect(lp); lp.connect(g); g.connect(targetGain);
      src.start(t0);
      src.stop(t0 + dur + 0.02);
      registerSrc && registerSrc(src);
    };

    if (clipId === "airhorn") {
      tone(349, 349, "sawtooth", 0.22, 0.38, 0);
      tone(440, 440, "sawtooth", 0.22, 0.32, 0);
      tone(349, 345, "sawtooth", 0.65, 0.42, 0.26);
      tone(440, 434, "sawtooth", 0.65, 0.35, 0.26);
      return 1000;
    }
    if (clipId === "badumtss") {
      tone(145, 58, "triangle", 0.16, 0.65, 0);
      tone(180, 70, "triangle", 0.16, 0.55, 0.19);
      noiseBurst(0.65, 3200, 12000, 0.55, 0.38);
      return 1100;
    }
    if (clipId === "sad_trombone") {
      tone(293.6, 286, "sawtooth", 0.35, 0.36, 0);
      tone(277.2, 270, "sawtooth", 0.35, 0.36, 0.38);
      tone(261.6, 255, "sawtooth", 0.35, 0.36, 0.76);
      tone(246.9, 200, "sawtooth", 0.62, 0.40, 1.14);
      return 1820;
    }
    if (clipId === "bruh") {
      tone(155, 82, "sawtooth", 0.58, 0.52, 0);
      tone(155, 82, "sine", 0.58, 0.42, 0);
      return 650;
    }
    if (clipId === "coin") {
      tone(987.8, 987.8, "square", 0.09, 0.32, 0);
      tone(1318.5, 1318.5, "square", 0.38, 0.34, 0.085);
      return 520;
    }
    if (clipId === "applause") {
      for (let i = 0; i < 18; i++) {
        noiseBurst(0.11, 700, 6500, 0.32 + Math.random() * 0.22, i * 0.09 + Math.random() * 0.03);
      }
      return 1850;
    }
    if (clipId === "alert") {
      tone(760, 1080, "sawtooth", 0.28, 0.34, 0);
      tone(1080, 760, "sawtooth", 0.28, 0.34, 0.29);
      tone(760, 1080, "sawtooth", 0.28, 0.34, 0.58);
      tone(1080, 760, "sawtooth", 0.28, 0.34, 0.87);
      return 1180;
    }
    // win_error
    tone(440, 440, "sine", 0.12, 0.45, 0);
    tone(330, 330, "triangle", 0.42, 0.45, 0.04);
    return 560;
  }

  const PROFILES = ["standard", "voice_isolation", "studio", "always_on"];

  function makeDistortionCurve(amount) {
    const k = Math.max(0, amount) * 140;
    const n = 2048;
    const curve = new Float32Array(n);
    const deg = Math.PI / 180;
    for (let i = 0; i < n; ++i) {
      const x = (i * 2) / n - 1;
      curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
    }
    return curve;
  }

  function compactAudioSdp(sdp, bitrateKbps = 96, studioMode = false) {
    // Keep extmaps & msid-semantic so Chromium ontrack & jitter buffer extensions remain intact
    const lines = String(sdp || "").split(/\r?\n/).filter(Boolean);
    const out = [];
    for (let line of lines) {
      if (line.startsWith("a=fmtp:111 ")) {
        if (!line.includes("maxaveragebitrate=")) line += `;maxaveragebitrate=${bitrateKbps * 1000}`;
        if (studioMode && !line.includes("usedtx=")) line += ";usedtx=0";
      }
      out.push(line);
    }
    return out.join("\r\n") + "\r\n";
  }

  function createReverbImpulse(ctx, durSec = 1.8, decay = 2.4, lpHz = 3200) {
    const sr = ctx.sampleRate || 48000;
    const len = Math.max(2048, Math.floor(sr * durSec));
    // Single-channel impulse guarantees identical L/R energy across ConvolverNode output
    const buf = ctx.createBuffer(1, len, sr);
    const lpfAlpha = Math.min(0.95, Math.max(0.05, (2 * Math.PI * lpHz) / (sr + 2 * Math.PI * lpHz)));
    const data = buf.getChannelData(0);
    let prev = 0;
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, decay);
      const white = Math.random() * 2 - 1;
      prev = prev + lpfAlpha * (white - prev);
      data[i] = prev * env;
    }
    return buf;
  }

  function createBitcrusher(ctx, bits = 7, crushHold = 4) {
    const node = ctx.createScriptProcessor(1024, 2, 2);
    const step = Math.pow(0.5, Math.max(3, Math.min(12, bits)));
    let hold = 0;
    let held = 0;
    node.onaudioprocess = (ev) => {
      const inChs = ev.inputBuffer.numberOfChannels;
      const outChs = ev.outputBuffer.numberOfChannels;
      const in0 = ev.inputBuffer.getChannelData(0);
      const in1 = inChs > 1 ? ev.inputBuffer.getChannelData(1) : null;
      const out0 = ev.outputBuffer.getChannelData(0);
      const out1 = outChs > 1 ? ev.outputBuffer.getChannelData(1) : null;
      for (let i = 0; i < in0.length; i++) {
        const s = in1 ? (in0[i] + in1[i]) * 0.5 : in0[i];
        if (hold <= 0) {
          held = Math.round(s / step) * step;
          hold = crushHold;
        }
        hold--;
        out0[i] = held;
        if (out1) out1[i] = held;
      }
      for (let c = 2; c < outChs; c++) ev.outputBuffer.getChannelData(c).set(out0);
    };
    return node;
  }

  // Hermite cubic interpolation helper
  function readHermite(ring, bufSize, idx) {
    const base = Math.floor(idx);
    const t = idx - base;
    const wrap = (k) => {
      let m = k % bufSize;
      return m < 0 ? m + bufSize : m;
    };
    const xm1 = ring[wrap(base - 1)];
    const x0 = ring[wrap(base)];
    const x1 = ring[wrap(base + 1)];
    const x2 = ring[wrap(base + 2)];
    const c = (x1 - xm1) * 0.5;
    const v = x0 - x1;
    const w = c + v;
    const a = w + v + (x2 - x0) * 0.5;
    const bNeg = w + a;
    return (((a * t) - bNeg) * t + c) * t + x0;
  }

  // Dual-head Hann-windowed granular pitch shifter with Hermite interpolation (duplicates mono output to all channels)
  function createPitchShifter(ctx, pitchSemitones) {
    const bufSize = 16384;
    const ring = new Float32Array(bufSize);
    let writeIdx = 0;
    let phase = 0;
    const grainLen = pitchSemitones < 0 ? 3072 : 1600;
    const ratio = Math.pow(2, pitchSemitones / 12);
    const node = ctx.createScriptProcessor(1024, 2, 2);

    node.onaudioprocess = (ev) => {
      const inChs = ev.inputBuffer.numberOfChannels;
      const outChs = ev.outputBuffer.numberOfChannels;
      const in0 = ev.inputBuffer.getChannelData(0);
      const in1 = inChs > 1 ? ev.inputBuffer.getChannelData(1) : null;
      const out0 = ev.outputBuffer.getChannelData(0);
      const out1 = outChs > 1 ? ev.outputBuffer.getChannelData(1) : null;
      const speed = 1 - ratio;
      for (let i = 0; i < in0.length; i++) {
        ring[writeIdx] = in1 ? (in0[i] + in1[i]) * 0.5 : in0[i];
        phase += speed / grainLen;
        if (phase >= 1) phase -= 1;
        if (phase < 0) phase += 1;

        const pA = phase;
        const pB = (phase + 0.5) % 1;
        const dA = pA * grainLen;
        const dB = pB * grainLen;
        const sA = readHermite(ring, bufSize, writeIdx - dA);
        const sB = readHermite(ring, bufSize, writeIdx - dB);
        const wA = 0.5 * (1 - Math.cos(2 * Math.PI * pA));
        const wB = 0.5 * (1 - Math.cos(2 * Math.PI * pB));
        const val = sA * wA + sB * wB;
        out0[i] = val;
        if (out1) out1[i] = val;

        writeIdx = (writeIdx + 1) % bufSize;
      }
      for (let c = 2; c < outChs; c++) ev.outputBuffer.getChannelData(c).set(out0);
    };
    return node;
  }

  const PITCH_WORKLET_CODE = `
class KimerraPitchProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: "pitch", defaultValue: 0, minValue: -24, maxValue: 24, automationRate: "k-rate" }];
  }
  constructor() {
    super();
    this.bufSize = 16384;
    this.ring = new Float32Array(this.bufSize);
    this.w = 0;
    this.ph = 0;
  }
  readH(idx) {
    const b = Math.floor(idx), t = idx - b, n = this.bufSize;
    const g = (k) => { let m = k % n; return this.ring[m < 0 ? m + n : m]; };
    const xm1 = g(b - 1), x0 = g(b), x1 = g(b + 1), x2 = g(b + 2);
    const c = (x1 - xm1) * 0.5, v = x0 - x1, w = c + v, a = w + v + (x2 - x0) * 0.5;
    return (((a * t) - (w + a)) * t + c) * t + x0;
  }
  process(inputs, outputs, params) {
    const inList = inputs[0];
    const outList = outputs[0];
    if (!inList || !inList.length || !outList || !outList.length) return true;
    const in0 = inList[0];
    const in1 = inList.length > 1 ? inList[1] : null;
    if (!in0) return true;
    const st = params.pitch[0] || 0;
    const ratio = Math.pow(2, st / 12);
    const grain = st < 0 ? 3072 : 1600;
    const speed = 1 - ratio;
    for (let i = 0; i < in0.length; i++) {
      this.ring[this.w] = in1 ? (in0[i] + in1[i]) * 0.5 : in0[i];
      this.ph += speed / grain;
      if (this.ph >= 1) this.ph -= 1;
      if (this.ph < 0) this.ph += 1;
      const pA = this.ph, pB = (this.ph + 0.5) % 1;
      const sA = this.readH(this.w - pA * grain);
      const sB = this.readH(this.w - pB * grain);
      const wA = 0.5 * (1 - Math.cos(6.28318530718 * pA));
      const wB = 0.5 * (1 - Math.cos(6.28318530718 * pB));
      const val = sA * wA + sB * wB;
      for (let c = 0; c < outList.length; c++) {
        outList[c][i] = val;
      }
      this.w = (this.w + 1) % this.bufSize;
    }
    return true;
  }
}
registerProcessor("kimerra-pitch", KimerraPitchProcessor);

class KimerraBitcrushProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "bits", defaultValue: 7, minValue: 3, maxValue: 12, automationRate: "k-rate" },
      { name: "hold", defaultValue: 4, minValue: 1, maxValue: 16, automationRate: "k-rate" }
    ];
  }
  constructor() {
    super();
    this._h = 0;
    this._v = 0;
  }
  process(inputs, outputs, params) {
    const inList = inputs[0];
    const outList = outputs[0];
    if (!inList || !inList.length || !outList || !outList.length) return true;
    const in0 = inList[0];
    const in1 = inList.length > 1 ? inList[1] : null;
    if (!in0) return true;
    const step = Math.pow(0.5, Math.max(3, Math.min(12, params.bits[0] || 7)));
    const holdN = Math.max(1, Math.round(params.hold[0] || 4));
    for (let i = 0; i < in0.length; i++) {
      const s = in1 ? (in0[i] + in1[i]) * 0.5 : in0[i];
      if (this._h <= 0) {
        this._v = Math.round(s / step) * step;
        this._h = holdN;
      }
      this._h--;
      for (let c = 0; c < outList.length; c++) {
        outList[c][i] = this._v;
      }
    }
    return true;
  }
}
registerProcessor("kimerra-bitcrush", KimerraBitcrushProcessor);
`;

  async function ensureKimerraWorklets(ctx) {
    if (!ctx || !ctx.audioWorklet) return false;
    if (ctx.__kimerraWorkletReady) return true;
    if (!ctx.__kimerraWorkletPromise) {
      const blob = new Blob([PITCH_WORKLET_CODE], { type: "application/javascript" });
      const url = URL.createObjectURL(blob);
      ctx.__kimerraWorkletPromise = ctx.audioWorklet.addModule(url).then(() => {
        ctx.__kimerraWorkletReady = true;
        try { URL.revokeObjectURL(url); } catch {}
        return true;
      }).catch((e) => {
        try { URL.revokeObjectURL(url); } catch {}
        ctx.__kimerraWorkletPromise = null;
        throw e;
      });
    }
    return ctx.__kimerraWorkletPromise;
  }

  async function buildBitcrushNode(ctx, bits = 7, crushHold = 4) {
    if (ctx.audioWorklet && typeof AudioWorkletNode === "function" && typeof Blob === "function") {
      try {
        await ensureKimerraWorklets(ctx);
        const aw = new AudioWorkletNode(ctx, "kimerra-bitcrush", {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2]
        });
        const bp = aw.parameters.get("bits");
        const hp = aw.parameters.get("hold");
        if (bp) bp.value = bits;
        if (hp) hp.value = crushHold || 4;
        return aw;
      } catch {}
    }
    return createBitcrusher(ctx, bits, crushHold || 4);
  }

  async function buildPitchNode(ctx, pitchSemitones, formantSemitones = 0, formantBaseHz = 0) {
    if (typeof NS.SignalsmithStretch === "function") {
      try {
        const stretch = await Promise.race([
          (async () => {
            const node = await NS.SignalsmithStretch(ctx, {
              numberOfInputs: 1,
              numberOfOutputs: 1,
              outputChannelCount: [1]
            });
            if (typeof node.configure === "function") {
              await node.configure({ preset: "default" }).catch(() =>
                node.configure({ preset: "cheaper" }).catch(() => {})
              );
            }
            await node.schedule({
              active: true,
              semitones: pitchSemitones,
              rate: 1.0,
              formantSemitones: formantSemitones || 0,
              formantCompensation: Math.abs(formantSemitones || 0) > 0.05,
              formantBaseHz: formantBaseHz || 0
            });
            return node;
          })(),
          new Promise((_, rej) => setTimeout(() => rej(new Error("Signalsmith timeout")), 3000))
        ]);
        if (NS.VoiceFx) NS.VoiceFx.engineType = "signalsmith-wasm";
        return stretch;
      } catch (err) {
        console.warn("[Kimerra VoiceFX] Signalsmith WASM fallback:", err);
      }
    }
    if (ctx.audioWorklet && typeof AudioWorkletNode === "function" && typeof Blob === "function") {
      try {
        await ensureKimerraWorklets(ctx);
        const aw = new AudioWorkletNode(ctx, "kimerra-pitch", {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [1],
          channelCount: 1,
          channelCountMode: "explicit",
          parameterData: { pitch: pitchSemitones }
        });
        if (NS.VoiceFx) NS.VoiceFx.engineType = "worklet-fallback";
        return aw;
      } catch {}
    }
    if (NS.VoiceFx) NS.VoiceFx.engineType = "script-fallback";
    return createPitchShifter(ctx, pitchSemitones);
  }

  async function applyProfileChain(ctx, tail, prof, vadThreshold, fxNodes, timers) {
    if (prof === "voice_isolation") {
      // 2x cascaded 115 Hz HPF + 7.2 kHz LPF + +3.5 dB presence + smooth Noise Gate
      const hp1 = ctx.createBiquadFilter();
      hp1.type = "highpass";
      hp1.frequency.value = 115;
      const hp2 = ctx.createBiquadFilter();
      hp2.type = "highpass";
      hp2.frequency.value = 115;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 7200;
      const pres = ctx.createBiquadFilter();
      pres.type = "peaking";
      pres.frequency.value = 2800;
      pres.Q.value = 1.2;
      pres.gain.value = 3.5;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -20;
      comp.ratio.value = 4;

      tail.connect(hp1);
      hp1.connect(hp2);
      hp2.connect(lp);
      lp.connect(pres);
      pres.connect(comp);
      fxNodes.push(hp1, hp2, lp, pres, comp);
      tail = comp;

      // LiveNoiseGate only if AnalyserNode can inspect live input (skip static ramp during OfflineAudioContext)
      if (timers) {
        const an = ctx.createAnalyser();
        an.fftSize = 256;
        const gateGain = ctx.createGain();
        gateGain.gain.value = 0.004; // -48 dB idle floor
        tail.connect(an);
        tail.connect(gateGain);
        fxNodes.push(an, gateGain);
        const buf = new Float32Array(an.fftSize);
        let holdUntil = 0;
        let isOpen = false;
        const getThr = () => Math.max(0.006, ((typeof vadThreshold === "function" ? vadThreshold() : vadThreshold) || 22) / 350);
        const tid = setInterval(() => {
          if (!ctx || ctx.state === "closed") return;
          an.getFloatTimeDomainData(buf);
          let sumSq = 0;
          for (let i = 0; i < buf.length; i++) sumSq += buf[i] * buf[i];
          const rms = Math.sqrt(sumSq / buf.length);
          const nowMs = Date.now();
          const now = ctx.currentTime;
          if (rms >= getThr()) {
            holdUntil = nowMs + 220;
            if (!isOpen) {
              isOpen = true;
              gateGain.gain.cancelScheduledValues(now);
              gateGain.gain.setTargetAtTime(1.0, now, 0.006); // fast 12ms attack
            }
          } else if (isOpen && nowMs > holdUntil) {
            isOpen = false;
            gateGain.gain.cancelScheduledValues(now);
            gateGain.gain.setTargetAtTime(0.004, now, 0.06); // smooth ~180ms release
          }
        }, 25);
        timers.push(tid);
        tail = gateGain;
      }
      return tail;
    }

    if (prof === "studio") {
      // Gentle 65 Hz HPF + warm chest +4.5 dB @ 140 Hz + cut mud -2.5 dB @ 380 Hz + air +4.0 dB @ 6.5 kHz + studio compressor +3 dB makeup
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 65;
      const warm = ctx.createBiquadFilter();
      warm.type = "peaking";
      warm.frequency.value = 140;
      warm.Q.value = 1.0;
      warm.gain.value = 4.5;
      const mud = ctx.createBiquadFilter();
      mud.type = "peaking";
      mud.frequency.value = 380;
      mud.Q.value = 1.3;
      mud.gain.value = -2.5;
      const air = ctx.createBiquadFilter();
      air.type = "highshelf";
      air.frequency.value = 6500;
      air.gain.value = 4.0;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.ratio.value = 3.5;
      comp.attack.value = 0.004;
      comp.release.value = 0.14;
      const makeup = ctx.createGain();
      makeup.gain.value = 1.15; // gentle +1.2 dB studio presence without overdrive

      tail.connect(hp);
      hp.connect(warm);
      warm.connect(mud);
      mud.connect(air);
      air.connect(comp);
      comp.connect(makeup);
      fxNodes.push(hp, warm, mud, air, comp, makeup);
      return makeup;
    }

    if (prof === "always_on") {
      // Transparent compressor keeping start of words unclipped
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 2.5;
      tail.connect(comp);
      fxNodes.push(comp);
      return comp;
    }

    // "standard"
    return tail;
  }

  async function applyEffectChain(ctx, tail, eff, fxNodes, pitchBuilderFn, timers = null) {
    if (!eff || eff.id === "none") return tail;

    // 1. Primary pitch + optional warm/shimmer accent layer (single WASM node avoids comb-filter phase issues)
    if (eff.pitchSt && Math.abs(eff.pitchSt) > 0.05) {
      const ps = await pitchBuilderFn(ctx, eff.pitchSt, eff.formantSt || 0, eff.formantBaseHz || 0);
      if (eff.subPitchSt && Math.abs(eff.subPitchSt) > 0.05) {
        const sumPitch = ctx.createGain();
        const accentFlt = ctx.createBiquadFilter();
        accentFlt.type = eff.subPitchSt < 0 ? "lowpass" : "bandpass";
        accentFlt.frequency.value = eff.subPitchSt < 0 ? 280 : 1650;
        accentFlt.Q.value = eff.subPitchSt < 0 ? 0.9 : 1.1;
        const accentGain = ctx.createGain();
        accentGain.gain.value = Math.min(0.32, (eff.subMix || 0.4) * 0.45);
        tail.connect(ps);
        ps.connect(sumPitch);
        ps.connect(accentFlt);
        accentFlt.connect(accentGain);
        accentGain.connect(sumPitch);
        fxNodes.push(sumPitch, ps, accentFlt, accentGain);
        tail = sumPitch;
      } else {
        tail.connect(ps);
        fxNodes.push(ps);
        tail = ps;
      }
    }

    // 2. EQ / Filters / Wall resonance
    if (eff.hp) {
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = eff.hp;
      tail.connect(hp);
      fxNodes.push(hp);
      tail = hp;
    }
    if (eff.wallResHz) {
      const wr = ctx.createBiquadFilter();
      wr.type = "peaking";
      wr.frequency.value = eff.wallResHz;
      wr.Q.value = 2.5;
      wr.gain.value = 9;
      tail.connect(wr);
      fxNodes.push(wr);
      tail = wr;
    }
    if (eff.lowBoostDb) {
      const ls = ctx.createBiquadFilter();
      ls.type = "lowshelf";
      ls.frequency.value = 125;
      ls.gain.value = eff.lowBoostDb;
      tail.connect(ls);
      fxNodes.push(ls);
      tail = ls;
    }
    if (eff.lp) {
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = eff.lp;
      lp.Q.value = eff.lpQ || 0.9;
      if (eff.lfoHz && eff.lfoDepth) {
        const lfo = ctx.createOscillator();
        const lfoG = ctx.createGain();
        lfo.frequency.value = eff.lfoHz;
        lfoG.gain.value = eff.lfoDepth;
        lfo.connect(lfoG);
        lfoG.connect(lp.frequency);
        lfo.start();
        fxNodes.push(lfo, lfoG);
      }
      tail.connect(lp);
      fxNodes.push(lp);
      tail = lp;
    }
    if (eff.peakHz && eff.peakDb) {
      const pk = ctx.createBiquadFilter();
      pk.type = "peaking";
      pk.frequency.value = eff.peakHz;
      pk.Q.value = 1.4;
      pk.gain.value = eff.peakDb;
      tail.connect(pk);
      fxNodes.push(pk);
      tail = pk;
    }

    // 3. Bitcrusher (Robot / Phone / Walkie / Radio 1940s)
    if (eff.bits) {
      const bc = await buildBitcrushNode(ctx, eff.bits, eff.crushHold || 4);
      tail.connect(bc);
      fxNodes.push(bc);
      tail = bc;
    }

    // 4. Drive / Saturation
    if (eff.drive) {
      const ws = ctx.createWaveShaper();
      ws.curve = makeDistortionCurve(eff.drive);
      ws.oversample = "2x";
      tail.connect(ws);
      fxNodes.push(ws);
      tail = ws;
    }

    // 5. Ring modulation / Tremolo (100% configurable carrier wet blend)
    if (eff.ringHz || eff.tremHz) {
      const dryWetMix = ctx.createGain();
      const ringWet = typeof eff.ringWet === "number" ? eff.ringWet : 0.75;
      const dryG = ctx.createGain();
      dryG.gain.value = Math.max(0, 1 - ringWet);
      const modGain = ctx.createGain();
      modGain.gain.value = 0.0;
      const osc = ctx.createOscillator();
      osc.type = eff.ringHz ? "sine" : "triangle";
      osc.frequency.value = eff.ringHz || eff.tremHz;
      const depth = ctx.createGain();
      depth.gain.value = ringWet;
      osc.connect(depth);
      depth.connect(modGain.gain);
      osc.start();
      tail.connect(dryG);
      tail.connect(modGain);
      dryG.connect(dryWetMix);
      modGain.connect(dryWetMix);
      fxNodes.push(dryWetMix, dryG, modGain, osc, depth);
      tail = dryWetMix;
    }

    // 6. Comb metallic delay
    if (eff.combMs) {
      const mix = ctx.createGain();
      const dl = ctx.createDelay(0.2);
      dl.delayTime.value = eff.combMs / 1000;
      const fb = ctx.createGain();
      fb.gain.value = eff.combFb || 0.5;
      tail.connect(mix);
      tail.connect(dl);
      dl.connect(fb);
      fb.connect(dl);
      dl.connect(mix);
      fxNodes.push(mix, dl, fb);
      tail = mix;
    }

    // 7. Echo / Slapback delay network
    if (eff.delayMs) {
      const sum = ctx.createGain();
      const dl = ctx.createDelay(1.0);
      dl.delayTime.value = eff.delayMs / 1000;
      const fb = ctx.createGain();
      fb.gain.value = eff.feedback || 0.4;
      const wet = ctx.createGain();
      wet.gain.value = eff.wet || 0.5;
      tail.connect(sum);
      tail.connect(dl);
      dl.connect(fb);
      fb.connect(dl);
      dl.connect(wet);
      wet.connect(sum);
      if (eff.slapMs) {
        const sl = ctx.createDelay(0.5);
        sl.delayTime.value = eff.slapMs / 1000;
        const sw = ctx.createGain();
        sw.gain.value = 0.42;
        tail.connect(sl);
        sl.connect(sw);
        sw.connect(sum);
        fxNodes.push(sl, sw);
      }
      fxNodes.push(sum, dl, fb, wet);
      tail = sum;
    }

    // 8. Convolution Reverb (Cave / Stadium / Space / Demon / Giant / Ghost)
    if (eff.reverbSec) {
      const revSum = ctx.createGain();
      const dryG = ctx.createGain();
      dryG.gain.value = Math.max(0.35, 1 - (eff.reverbWet || 0.4) * 0.5);
      const conv = ctx.createConvolver();
      conv.channelCount = 1;
      conv.channelCountMode = "explicit";
      conv.channelInterpretation = "speakers";
      conv.buffer = createReverbImpulse(ctx, eff.reverbSec, eff.reverbDecay || 2.3, eff.lp || 3600);
      const wetG = ctx.createGain();
      wetG.gain.value = eff.reverbWet || 0.5;
      tail.connect(dryG);
      tail.connect(conv);
      conv.connect(wetG);
      dryG.connect(revSum);
      wetG.connect(revSum);
      fxNodes.push(revSum, dryG, conv, wetG);
      tail = revSum;
    }

    // 9. Static radio hiss (gated by speech RMS when real-time timers are active)
    if (eff.noiseLevel) {
      const sum = ctx.createGain();
      const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const ch = nb.getChannelData(0);
      for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * eff.noiseLevel;
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = nb;
      nSrc.loop = true;
      nSrc.start();
      const nGate = ctx.createGain();
      nGate.gain.value = Array.isArray(timers) ? 0.0 : 1.0;
      tail.connect(sum);
      nSrc.connect(nGate);
      nGate.connect(sum);
      fxNodes.push(sum, nSrc, nGate);
      if (Array.isArray(timers) && typeof ctx.createAnalyser === "function") {
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        tail.connect(analyser);
        fxNodes.push(analyser);
        const td = new Float32Array(analyser.fftSize);
        let sq = 0;
        const tid = setInterval(() => {
          try {
            analyser.getFloatTimeDomainData(td);
            sq = 0;
            for (let i = 0; i < td.length; i++) sq += td[i] * td[i];
            const rms = Math.sqrt(sq / td.length);
            const target = rms > 0.015 ? 1.0 : 0.0;
            nGate.gain.setTargetAtTime(target, ctx.currentTime, 0.03);
          } catch (_) {}
        }, 45);
        timers.push(tid);
      }
      tail = sum;
    }

    // 10. Makeup gain for attenuating filter/mod/bitcrush chains so every preset stays balanced
    const makeup = eff.makeup || (eff.ringHz ? 1.65 : ((eff.hp && eff.hp >= 400) ? 1.5 : (eff.bits ? 1.25 : 1.0)));
    if (makeup > 1.01) {
      const mk = ctx.createGain();
      mk.gain.value = makeup;
      tail.connect(mk);
      fxNodes.push(mk);
      tail = mk;
    }

    return tail;
  }

  class VoiceFxManager {
    constructor() {
      this.fxEnabled = localStorage.getItem("tc_vfx_enabled") === "1";
      this.effectId = localStorage.getItem("tc_vfx_id") || "none";
      if (!EFFECTS.some((e) => e.id === this.effectId)) this.effectId = "none";
      this.profile = "standard";
      this.vadThreshold = 22;
      this.inputDeviceId = "";
      this.selfMonitor = false;
      this.active = false;
      this.ctx = null;
      this.micStream = null;
      this.destNode = null;
      this.monitorGain = null;
      this.outStream = null;
      this.fxNodes = [];
      this._timers = [];
      this.vfxId = null;

      this._signalSender = null;
      this._relayStateCallback = null;
      this._incomingRelayCallback = null;
      this._lastRelayConnected = false;
      this._chatId = null;
      this._roomId = null;
      this._outPeers = new Map();
      this._inPeers = new Map(); // senderGuid -> { pc, audioEl, srcNode, gainNode, compNode }
      this._sentOffersTo = new Set();
      this._pendingOutIce = new Map();
      this._pendingInIce = new Map();
      this._boostRequesters = new Set();
      this._boostSentTo = new Map();
      this._boostStream = null;
      this._playCtx = null;
      this._micGainValue = 1.0;
      this._compNode = null;
      this.engineType = "signalsmith-wasm";
      this.soundpadPlaying = false;
      this.activeSoundpadId = null;
      this.soundpadVolume = Math.max(0, Math.min(200, Number(localStorage.getItem("tc_soundpad_vol") ?? 100)));
      this._customSoundpads = [];
      this._soundpadSources = new Set();
      this._soundpadTimer = null;
      this._soundpadCallback = null;
      this._spCtx = null;
      this._spDest = null;
      this._spStream = null;
      this._spMasterGain = null;
      this._spKeepOsc = null;
      this._spOutPeers = new Map();
      this._spInPeers = new Map();
      this._spPendingOutIce = new Map();
      this._spPendingInIce = new Map();
      this._spPlayedSeqs = new Set();
      this._whisperOutPeers = new Map();
      this._whisperInPeers = new Map();
      this._whisperPendingOutIce = new Map();
      this._whisperPendingInIce = new Map();
      this._whisperStream = null;
      this._whisperCtx = null;
      this._whisperSrc = null;
      this._whisperActiveTarget = null;
      this._whisperCallback = null;
      this._loadCustomSoundpads().catch(() => {});

      if (typeof document !== "undefined") {
        const unlockPlayCtx = () => {
          if (this._playCtx && this._playCtx.state === "suspended") {
            this._playCtx.resume().catch(() => {});
          }
        };
        document.addEventListener("pointerdown", unlockPlayCtx, { passive: true });
        document.addEventListener("keydown", unlockPlayCtx, { passive: true });
      }
    }

    getEffectsList() {
      return EFFECTS;
    }

    getEffectMeta(id) {
      return EFFECTS.find((e) => e.id === id) || EFFECTS[0];
    }

    getProfilesList() {
      return PROFILES;
    }

    getEffectiveEffectId() {
      return this.fxEnabled ? (this.effectId || "none") : "none";
    }

    needsVoiceFxRelay() {
      return this.getEffectiveEffectId() !== "none" || this.profile === "voice_isolation" || this.profile === "studio";
    }

    needsWebRtcRelay() {
      return this.needsVoiceFxRelay();
    }

    setSoundpadStateCallback(fn) {
      this._soundpadCallback = typeof fn === "function" ? fn : null;
    }

    setSignalSender(fn) {
      this._signalSender = fn;
    }

    setRelayStateCallback(fn) {
      this._relayStateCallback = typeof fn === "function" ? fn : null;
    }

    setIncomingRelayCallback(fn) {
      this._incomingRelayCallback = typeof fn === "function" ? fn : null;
    }

    hasConnectedOutgoingPeer() {
      for (const entry of this._outPeers.values()) {
        const pc = entry && entry.pc;
        if (!pc) continue;
        if (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed" || pc.connectionState === "connected") {
          return true;
        }
      }
      return false;
    }

    areAllPeersConnected(peerGuids) {
      if (!Array.isArray(peerGuids) || peerGuids.length === 0) return false;
      for (const g of peerGuids) {
        const entry = this._outPeers.get(g);
        const pc = entry && entry.pc;
        if (!pc) return false;
        const ok = pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed" || pc.connectionState === "connected";
        if (!ok) return false;
      }
      return true;
    }

    hasConnectedIncomingPeer(guid) {
      const entry = this._inPeers.get(guid);
      const pc = entry && entry.pc;
      if (!pc) return false;
      return pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed" || pc.connectionState === "connected";
    }

    requestPeerBoost(chatId, targetGuid, want) {
      if (!chatId || !targetGuid || !this._signalSender) return;
      const key = `${chatId}:${targetGuid}`;
      const prev = this._boostSentTo.get(key) === true;
      const next = !!want;
      if (prev === next) return;
      this._boostSentTo.set(key, next);
      this._signalSender(chatId, {
        kind: "vfx",
        t: "boost-req",
        want: next,
        to: targetGuid
      }).catch(() => {});
    }

    async _ensureBoostStream() {
      if (this._boostStream && this._boostStream.getAudioTracks().some((t) => t.readyState === "live")) {
        return this._boostStream;
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return null;
      const constraints = await this._resolveMicConstraint();
      try {
        this._boostStream = await navigator.mediaDevices.getUserMedia(constraints);
      } catch {
        delete constraints.audio.deviceId;
        this._boostStream = await navigator.mediaDevices.getUserMedia(constraints);
      }
      return this._boostStream;
    }

    _ensurePlayCtx() {
      if (!this._playCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) {
          this._playCtx = new AC();
          this._playCtx.onstatechange = () => {
            // Re-apply element volume + additive boost for every incoming peer (never mute elements).
            try {
              const S = NS.Sync;
              const guids = new Set([...this._inPeers.keys(), ...this._whisperInPeers.keys()]);
              for (const g of guids) {
                const uv = S && typeof S.getUserVolume === "function" ? S.getUserVolume(g) : { vol: 100, muted: false };
                this.applyUserVolume(g, uv.vol, uv.muted, !!(S && S.selfDeafened));
              }
            } catch (_) {}
          };
        }
      }
      if (this._playCtx && this._playCtx.state === "suspended") {
        this._playCtx.resume().catch(() => {});
      }
      return this._playCtx;
    }

    _notifyIncomingRelay() {
      if (this._incomingRelayCallback) {
        try { this._incomingRelayCallback(); } catch {}
      }
    }

    _notifyRelayState() {
      const conn = this.hasConnectedOutgoingPeer();
      if (conn !== this._lastRelayConnected) {
        this._lastRelayConnected = conn;
        if (this._relayStateCallback) {
          try { this._relayStateCallback(conn); } catch {}
        }
      }
    }

    getIceConfig() {
      if (NS.HdRtc && typeof NS.HdRtc._getIceConfig === "function") {
        return NS.HdRtc._getIceConfig();
      }
      return {
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:stun1.l.google.com:19302" }
        ]
      };
    }

    setInputDeviceId(devId) {
      this.inputDeviceId = devId || "";
      if (this.active) {
        this._ensureGraph().catch(() => {});
      }
    }

    setVadThreshold(pct) {
      this.vadThreshold = Math.max(0, Math.min(100, Number(pct) ?? 22));
    }

    async setProfile(profileId, opts = {}) {
      this.profile = PROFILES.includes(profileId) ? profileId : "standard";
      const needGraph = this.needsWebRtcRelay() || this.selfMonitor;
      if (!needGraph) {
        this._teardownGraph();
        this._closeOutgoingPeers();
        return false;
      }
      await this._ensureGraph();
      if (opts.inRoom && opts.canTransmit) {
        await this.syncRoomState(opts.chatId, opts.roomId, opts.peerGuids || [], true);
      } else if (opts.inRoom && !opts.canTransmit) {
        this._closeOutgoingPeers();
      }
      return true;
    }

    _teardownGraph() {
      this.active = false;
      for (const tid of this._timers) clearInterval(tid);
      this._timers = [];
      for (const n of this.fxNodes) {
        try { if (typeof n.stop === "function") n.stop(); } catch {}
        try { n.disconnect(); } catch {}
      }
      this.fxNodes = [];
      this._compNode = null;
      this.monitorGain = null;
      this.destNode = null;
      this.outStream = null;
      if (this.ctx) {
        try { this.ctx.close(); } catch {}
        this.ctx = null;
      }
      if (this.micStream) {
        try { this.micStream.getTracks().forEach((t) => t.stop()); } catch {}
        this.micStream = null;
      }
    }

    async _resolveMicConstraint() {
      const effId = this.getEffectiveEffectId();
      const hasCustomFx = effId !== "none";
      const isStudio = this.profile === "studio";
      const isIso = this.profile === "voice_isolation";
      const bypassAllBrowser = hasCustomFx || isStudio;
      const baseAudio = {
        echoCancellation: !bypassAllBrowser,
        noiseSuppression: !bypassAllBrowser && isIso,
        autoGainControl: !bypassAllBrowser,
        channelCount: 1,
        sampleRate: 48000
      };
      if (this.inputDeviceId && navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
        try {
          const devs = await navigator.mediaDevices.enumerateDevices();
          const audioIns = devs.filter((d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications");
          const exact = audioIns.find((d) => d.deviceId === this.inputDeviceId);
          if (exact) {
            baseAudio.deviceId = { ideal: exact.deviceId };
          } else if (NS.Api && typeof NS.Api.nativeAudioDevices === "function") {
            const nat = await NS.Api.nativeAudioDevices();
            const sel = nat && Array.isArray(nat.inputs) ? nat.inputs.find((d) => d.id === this.inputDeviceId) : null;
            if (sel && sel.name) {
              const clean = (s) => String(s || "").replace(/^(?:По умолчанию|Default|Связь|Communications)\s*-\s*/i, "").trim().toLowerCase();
              const targetName = clean(sel.name);
              const matched = audioIns.find((d) => clean(d.label) === targetName || clean(d.label).includes(targetName) || targetName.includes(clean(d.label)));
              if (matched) baseAudio.deviceId = { ideal: matched.deviceId };
            }
          }
        } catch {}
      }
      return { audio: baseAudio };
    }

    async _ensureGraph() {
      const eff = this.getEffectMeta(this.getEffectiveEffectId());
      const needGraph = this.needsWebRtcRelay() || this.selfMonitor;
      if (!needGraph) {
        this._teardownGraph();
        return null;
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return null;

      this._teardownGraph();
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;

      const constraints = await this._resolveMicConstraint();
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
      } catch {
        // Retry without strict deviceId constraint
        delete constraints.audio.deviceId;
        stream = await navigator.mediaDevices.getUserMedia(constraints);
      }

      const ctx = new AC({ sampleRate: 48000, latencyHint: "interactive" });
      if (ctx.state === "suspended") await ctx.resume().catch(() => {});

      const src = ctx.createMediaStreamSource(stream);
      const inGain = ctx.createGain();
      inGain.channelCount = 1;
      inGain.channelCountMode = "explicit";
      inGain.channelInterpretation = "speakers";
      inGain.gain.value = this._micGainValue;
      src.connect(inGain);

      this.ctx = ctx;
      this.micStream = stream;
      this.fxNodes = [src, inGain];

      let tail = await applyProfileChain(ctx, inGain, this.profile, () => this.vadThreshold, this.fxNodes, this._timers);
      tail = await applyEffectChain(ctx, tail, eff, this.fxNodes, buildPitchNode, this._timers);

      // Final broadcast safety limiter (replaces Telemost AGC when browser NS/AGC are bypassed)
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 12;
      comp.ratio.value = 8;
      comp.attack.value = 0.003;
      comp.release.value = 0.12;
      tail.connect(comp);

      const dest = ctx.createMediaStreamDestination();
      comp.connect(dest);

      const mon = ctx.createGain();
      mon.gain.value = this.selfMonitor ? 0.95 : 0.0;
      comp.connect(mon);
      mon.connect(ctx.destination);

      // Keep Chromium AudioWorklet/ScriptProcessor clock alive when selfMonitor is off
      const keepG = ctx.createGain();
      keepG.gain.value = 1e-5;
      const keepOsc = ctx.createOscillator();
      keepOsc.frequency.value = 18;
      keepOsc.connect(keepG);
      comp.connect(keepG);
      keepG.connect(ctx.destination);
      keepOsc.start();

      this.fxNodes.push(comp, dest, mon, keepG, keepOsc);
      this._compNode = comp;
      this.destNode = dest;
      this.monitorGain = mon;
      this.outStream = dest.stream;
      this.active = true;
      this.vfxId = "vfx-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);

      const newTrack = this.outStream.getAudioTracks()[0];
      if (newTrack) {
        for (const entry of this._outPeers.values()) {
          const sender = entry.pc.getSenders().find((s) => s.track && s.track.kind === "audio");
          if (sender) sender.replaceTrack(newTrack).catch(() => {});
        }
      }
      return this.outStream;
    }

    setMicVolume(percent) {
      this._micGainValue = Math.max(0, Math.min(2.0, (Number(percent) ?? 100) / 100));
      if (this.fxNodes[1] && this.ctx) {
        this.fxNodes[1].gain.setValueAtTime(this._micGainValue, this.ctx.currentTime);
      }
    }

    async setSelfMonitor(enabled) {
      this.selfMonitor = !!enabled;
      if (this.monitorGain && this.ctx) {
        this.monitorGain.gain.setValueAtTime(this.selfMonitor ? 0.95 : 0.0, this.ctx.currentTime);
        return;
      }
      if (this.selfMonitor || this.needsWebRtcRelay()) {
        await this._ensureGraph().catch(() => {});
      }
    }

    async setFxEnabled(enabled, opts = {}) {
      this.fxEnabled = !!enabled;
      localStorage.setItem("tc_vfx_enabled", this.fxEnabled ? "1" : "0");
      return this._applyRelayConfig(opts);
    }

    async setEffect(effectId, opts = {}) {
      const valid = EFFECTS.some((e) => e.id === effectId) ? effectId : "none";
      this.effectId = valid;
      localStorage.setItem("tc_vfx_id", valid);
      return this._applyRelayConfig(opts);
    }

    async _applyRelayConfig(opts = {}) {
      if (!this.needsWebRtcRelay() && !this.selfMonitor) {
        this._teardownGraph();
        this._closeOutgoingPeers();
        return false;
      }
      await this._ensureGraph();
      if (opts.inRoom && opts.canTransmit) {
        await this.syncRoomState(opts.chatId, opts.roomId, opts.peerGuids || [], true);
      } else if (opts.inRoom && !opts.canTransmit) {
        this._closeOutgoingPeers();
      }
      return true;
    }

    _closeOutgoingPeers(keepBoostRequesters = false) {
      for (const [g, entry] of Array.from(this._outPeers.entries())) {
        if (keepBoostRequesters && this._boostRequesters.has(g)) continue;
        try { entry.pc.close(); } catch {}
        this._outPeers.delete(g);
        this._sentOffersTo.delete(g);
        this._pendingOutIce.delete(g);
      }
      this._notifyRelayState();
    }

    _closeIncomingPeer(guid) {
      const entry = this._inPeers.get(guid);
      if (!entry) return;
      try { entry.pc.close(); } catch {}
      try { if (entry.srcNode) entry.srcNode.disconnect(); } catch {}
      try { if (entry.gainNode) entry.gainNode.disconnect(); } catch {}
      try { if (entry.compNode) entry.compNode.disconnect(); } catch {}
      try { if (entry.audioEl) { entry.audioEl.srcObject = null; entry.audioEl.remove(); } } catch {}
      this._inPeers.delete(guid);
      this._pendingInIce.delete(guid);
      this._notifyIncomingRelay();
    }

    stopAll() {
      this.stopSoundpad(false);
      this.setWhisperActiveTarget(null);
      this._chatId = null;
      this._roomId = null;
      this._boostRequesters.clear();
      this._boostSentTo.clear();
      this._closeOutgoingPeers(false);
      for (const g of Array.from(this._inPeers.keys())) this._closeIncomingPeer(g);
      for (const g of Array.from(this._whisperOutPeers.keys())) this._closeWhisperOutPeer(g);
      for (const g of Array.from(this._whisperInPeers.keys())) this._closeWhisperInPeer(g);
      for (const g of Array.from(this._spOutPeers.keys())) this._closeSoundpadOutPeer(g);
      for (const g of Array.from(this._spInPeers.keys())) this._closeSoundpadInPeer(g);
      this._spPlayedSeqs.clear();
      if (this._spKeepOsc) { try { this._spKeepOsc.stop(); } catch {} this._spKeepOsc = null; }
      if (this._spCtx) { try { this._spCtx.close(); } catch {} this._spCtx = null; this._spDest = null; this._spStream = null; this._spMasterGain = null; }
      if (this._whisperCtx) { try { this._whisperCtx.close(); } catch {} this._whisperCtx = null; this._whisperSrc = null; }
      if (this._whisperStream) {
        try { this._whisperStream.getTracks().forEach((t) => t.stop()); } catch {}
        this._whisperStream = null;
      }
      if (this._boostStream) {
        try { this._boostStream.getTracks().forEach((t) => t.stop()); } catch {}
        this._boostStream = null;
      }
      if (!this.selfMonitor) this._teardownGraph();
    }

    setWhisperCallback(fn) {
      this._whisperCallback = fn;
    }

    _closeWhisperOutPeer(guid) {
      const e = this._whisperOutPeers.get(guid);
      if (!e) return;
      try { if (e.dc && e.dc.readyState === "open") e.dc.send(JSON.stringify({ t: "w", active: false })); } catch {}
      try { e.pc && e.pc.close(); } catch {}
      try { if (e.gainNode) e.gainNode.disconnect(); } catch {}
      try { if (e.dest) e.dest.disconnect(); } catch {}
      this._whisperOutPeers.delete(guid);
      this._whisperPendingOutIce.delete(guid);
    }

    _closeWhisperInPeer(guid) {
      const e = this._whisperInPeers.get(guid);
      if (!e) return;
      const wasActive = !!e.active;
      try { e.pc && e.pc.close(); } catch {}
      try { if (e.srcNode) e.srcNode.disconnect(); } catch {}
      try { if (e.gainNode) e.gainNode.disconnect(); } catch {}
      try { if (e.audioEl) { e.audioEl.srcObject = null; e.audioEl.remove(); } } catch {}
      this._whisperInPeers.delete(guid);
      this._whisperPendingInIce.delete(guid);
      if (wasActive && typeof this._whisperCallback === "function") {
        try { this._whisperCallback(guid, false); } catch {}
      }
    }

    async _ensureWhisperGraph() {
      if (this._whisperCtx && this._whisperSrc && this._whisperStream) return true;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      try {
        const rawCfg = await this._resolveMicConstraint().catch(() => ({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }));
        const audioCfg = Object.assign({}, (rawCfg && rawCfg.audio) ? rawCfg.audio : rawCfg);
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: audioCfg });
        } catch {
          delete audioCfg.deviceId;
          stream = await navigator.mediaDevices.getUserMedia({ audio: audioCfg });
        }
        const ctx = new AC({ sampleRate: 48000, latencyHint: "interactive" });
        if (ctx.state === "suspended") await ctx.resume().catch(() => {});
        const src = ctx.createMediaStreamSource(stream);
        this._whisperStream = stream;
        this._whisperCtx = ctx;
        this._whisperSrc = src;
        return true;
      } catch {
        return false;
      }
    }

    async _ensureWhisperOutPeer(chatId, targetGuid) {
      if (this._whisperOutPeers.has(targetGuid)) return this._whisperOutPeers.get(targetGuid);
      const ok = await this._ensureWhisperGraph();
      if (!ok || !this._whisperCtx || !this._whisperSrc) return null;
      if (this._whisperOutPeers.has(targetGuid)) return this._whisperOutPeers.get(targetGuid);

      const ctx = this._whisperCtx;
      const gainNode = ctx.createGain();
      gainNode.gain.setValueAtTime(this._whisperActiveTarget === targetGuid ? 1.0 : 0.0, ctx.currentTime);
      const dest = ctx.createMediaStreamDestination();
      this._whisperSrc.connect(gainNode);
      gainNode.connect(dest);

      const pc = new RTCPeerConnection(this.getIceConfig());
      const tr = dest.stream.getAudioTracks()[0];
      if (tr) pc.addTrack(tr, dest.stream);
      let dc = null;
      try {
        dc = pc.createDataChannel("kimerra-whisper", { ordered: true });
        dc.onopen = () => {
          try { dc.send(JSON.stringify({ t: "w", active: this._whisperActiveTarget === targetGuid })); } catch {}
        };
      } catch {}

      const entry = { pc, dc, gainNode, dest };
      this._whisperOutPeers.set(targetGuid, entry);

      let iceBuf = [];
      let iceTm = null;
      pc.onicecandidate = (e) => {
        if (!e.candidate) return;
        iceBuf.push(e.candidate.toJSON ? e.candidate.toJSON() : e.candidate);
        if (!iceTm) {
          iceTm = setTimeout(() => {
            iceTm = null;
            if (!iceBuf.length || !this._signalSender || this._whisperOutPeers.get(targetGuid) !== entry) { iceBuf = []; return; }
            const batch = iceBuf.splice(0, iceBuf.length);
            this._signalSender(chatId, { kind: "whisper", t: "w-ice", id: "wh", to: targetGuid, cs: batch }).catch(() => {});
          }, 120);
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (this._signalSender) {
        await this._signalSender(chatId, {
          kind: "whisper",
          t: "w-offer",
          id: "wh",
          to: targetGuid,
          sdp: compactAudioSdp(offer.sdp, 96, false)
        });
      }
      return entry;
    }

    syncWhisperPeers(chatId, roomId, targetGuids = [], roomPeerGuids = []) {
      if (!chatId || !roomId) return;
      const roomSet = new Set(roomPeerGuids || []);
      const targetSet = new Set((targetGuids || []).filter((g) => roomSet.has(g)));
      for (const g of Array.from(this._whisperOutPeers.keys())) {
        if (!targetSet.has(g)) this._closeWhisperOutPeer(g);
      }
      for (const g of Array.from(this._whisperInPeers.keys())) {
        if (!roomSet.has(g)) this._closeWhisperInPeer(g);
      }
      for (const g of targetSet) {
        this._ensureWhisperOutPeer(chatId, g).catch(() => {});
      }
    }

    async setWhisperActiveTarget(targetGuidOrNull) {
      const next = targetGuidOrNull || null;
      this._whisperActiveTarget = next;
      // Mute normal VoiceFx outgoing relay gain while whispering so room never hears private audio
      if (this.fxNodes[1] && this.ctx) {
        this.fxNodes[1].gain.setValueAtTime(next ? 0.0 : this._micGainValue, this.ctx.currentTime);
      }
      if (next && this._chatId && this._roomId && !this._whisperOutPeers.has(next)) {
        await this._ensureWhisperOutPeer(this._chatId, next).catch(() => {});
      }
      const now = this._whisperCtx ? this._whisperCtx.currentTime : 0;
      for (const [g, e] of this._whisperOutPeers.entries()) {
        const active = (g === next);
        if (e.gainNode && this._whisperCtx) {
          e.gainNode.gain.setValueAtTime(active ? 1.0 : 0.0, now);
        }
        try { if (e.dc && e.dc.readyState === "open") e.dc.send(JSON.stringify({ t: "w", active })); } catch {}
      }
      if (next && this._whisperCtx && this._whisperCtx.state === "suspended") {
        this._whisperCtx.resume().catch(() => {});
      }
    }

    async _loadCustomSoundpads() {
      try {
        const db = await openSoundpadDb();
        const items = await new Promise((resolve) => {
          const tx = db.transaction("clips", "readonly");
          const req = tx.objectStore("clips").getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => resolve([]);
        });
        db.close();
        this._customSoundpads = Array.isArray(items) ? items : [];
      } catch {}
    }

    getSoundpadClips() {
      const custom = (this._customSoundpads || []).map((c) => ({
        id: c.id,
        icon: "🔊",
        name: c.name || "Клип",
        builtin: false,
        size: c.buffer ? c.buffer.byteLength : 0
      }));
      return [...BUILTIN_SOUNDPADS, ...custom];
    }

    setSoundpadVolume(pct) {
      this.soundpadVolume = Math.max(0, Math.min(200, Math.round(Number(pct) ?? 100)));
      localStorage.setItem("tc_soundpad_vol", String(this.soundpadVolume));
      const spCtx = this._spCtx || this._playCtx;
      if (this._spOutGain && spCtx) {
        this._spOutGain.gain.setValueAtTime((this.soundpadVolume / 100) * 0.85, spCtx.currentTime);
      }
    }

    async addCustomSoundpadClip(file) {
      if (!file || typeof file.arrayBuffer !== "function") throw new Error("Выберите аудиофайл");
      if (file.size > 15 * 1024 * 1024) throw new Error("Максимальный размер звука — 15 МБ");
      const ab = await file.arrayBuffer();
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        const testCtx = new AC();
        try {
          await testCtx.decodeAudioData(ab.slice(0));
        } finally {
          try { await testCtx.close(); } catch {}
        }
      }
      const cleanName = String(file.name || "Звук").replace(/\.[^.]+$/, "").trim().slice(0, 28) || "Звук";
      const rec = { id: "sp-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: cleanName, buffer: ab };
      const db = await openSoundpadDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction("clips", "readwrite");
        tx.objectStore("clips").put(rec);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error("Save error"));
      });
      db.close();
      this._customSoundpads.push(rec);
      return rec;
    }

    async removeCustomSoundpadClip(id) {
      if (!id) return;
      this._customSoundpads = (this._customSoundpads || []).filter((c) => c.id !== id);
      try {
        const db = await openSoundpadDb();
        await new Promise((resolve) => {
          const tx = db.transaction("clips", "readwrite");
          tx.objectStore("clips").delete(id);
          tx.oncomplete = resolve;
          tx.onerror = resolve;
        });
        db.close();
      } catch {}
    }

    _ensureSoundpadGraph() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!this._spCtx || this._spCtx.state === "closed") {
        const ctx = new AC({ sampleRate: 48000, latencyHint: "interactive" });
        const master = ctx.createGain();
        master.gain.value = 1.0;
        const dest = ctx.createMediaStreamDestination();
        master.connect(dest);
        const keepG = ctx.createGain();
        keepG.gain.value = 1e-5;
        const keepOsc = ctx.createOscillator();
        keepOsc.frequency.value = 18;
        keepOsc.connect(keepG);
        master.connect(keepG);
        keepG.connect(ctx.destination);
        keepOsc.start();
        this._spCtx = ctx;
        this._spMasterGain = master;
        this._spDest = dest;
        this._spStream = dest.stream;
        this._spKeepOsc = keepOsc;
      }
      if (this._spCtx.state === "suspended") this._spCtx.resume().catch(() => {});
      return this._spCtx;
    }

    _closeSoundpadOutPeer(guid) {
      const e = this._spOutPeers.get(guid);
      if (!e) return;
      try { e.pc && e.pc.close(); } catch {}
      this._spOutPeers.delete(guid);
      this._spPendingOutIce.delete(guid);
    }

    _closeSoundpadInPeer(guid) {
      const e = this._spInPeers.get(guid);
      if (!e) return;
      try { e.pc && e.pc.close(); } catch {}
      try { if (e.srcNode) e.srcNode.disconnect(); } catch {}
      try { if (e.gainNode) e.gainNode.disconnect(); } catch {}
      try { if (e.compNode) e.compNode.disconnect(); } catch {}
      try { if (e.audioEl) { e.audioEl.srcObject = null; e.audioEl.remove(); } } catch {}
      this._spInPeers.delete(guid);
      this._spPendingInIce.delete(guid);
    }

    _hasConnectedSpOutPeer(guid) {
      const e = this._spOutPeers.get(guid);
      const pc = e && e.pc;
      if (!pc) return false;
      return pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed" || pc.connectionState === "connected";
    }

    _hasConnectedSpInPeer(guid) {
      const e = this._spInPeers.get(guid);
      const pc = e && e.pc;
      if (!pc) return false;
      return pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed" || pc.connectionState === "connected";
    }

    async _createSoundpadOfferForPeer(chatId, targetGuid) {
      this._ensureSoundpadGraph();
      const txStream = this._spStream;
      if (!txStream || !this._signalSender) return;
      const existing = this._spOutPeers.get(targetGuid);
      if (existing && existing.pc && existing.pc.connectionState !== "closed" && existing.pc.iceConnectionState !== "failed") {
        const track = txStream.getAudioTracks()[0];
        const sender = existing.pc.getSenders().find((s) => s.track && s.track.kind === "audio");
        if (sender && track) await sender.replaceTrack(track).catch(() => {});
        return;
      }
      this._closeSoundpadOutPeer(targetGuid);
      const pc = new RTCPeerConnection(this.getIceConfig());
      this._spOutPeers.set(targetGuid, { pc });
      this._spPendingOutIce.delete(targetGuid);
      const track = txStream.getAudioTracks()[0];
      if (track) pc.addTrack(track, txStream);

      let iceBuf = [];
      let iceTm = null;
      pc.onicecandidate = (e) => {
        if (!e.candidate) return;
        iceBuf.push(e.candidate.toJSON ? e.candidate.toJSON() : e.candidate);
        if (!iceTm) {
          iceTm = setTimeout(() => {
            iceTm = null;
            if (!iceBuf.length || !this._signalSender || this._spOutPeers.get(targetGuid)?.pc !== pc) { iceBuf = []; return; }
            const batch = iceBuf.splice(0, iceBuf.length);
            this._signalSender(chatId, { kind: "vfx", t: "sp-ice", id: "sp", to: targetGuid, cs: batch }).catch(() => {});
          }, 120);
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await this._signalSender(chatId, {
        kind: "vfx",
        t: "sp-offer",
        id: "sp",
        mode: "soundpad",
        to: targetGuid,
        sdp: compactAudioSdp(offer.sdp, 96, true)
      }).catch(() => {});
    }

    stopSoundpad(notify = true) {
      if (this._soundpadTimer) {
        clearTimeout(this._soundpadTimer);
        this._soundpadTimer = null;
      }
      for (const s of this._soundpadSources) {
        try { if (typeof s.stop === "function") s.stop(); } catch {}
        try { s.disconnect(); } catch {}
      }
      this._soundpadSources.clear();
      try { if (this._spOutGain) this._spOutGain.disconnect(); } catch {}
      this._spOutGain = null;
      const wasPlaying = this.soundpadPlaying;
      this.soundpadPlaying = false;
      this.activeSoundpadId = null;
      if (notify && wasPlaying && this._soundpadCallback) {
        try { this._soundpadCallback(false, null); } catch {}
      }
    }

    async playSoundpad(clipId, opts = {}) {
      this.stopSoundpad(false);
      this.soundpadPlaying = true;
      this.activeSoundpadId = clipId;
      const ctx = this._ensureSoundpadGraph() || this._ensurePlayCtx();
      if (!ctx || ctx.state === "closed") {
        this.stopSoundpad(true);
        throw new Error("WebAudio unavailable");
      }
      if (ctx.state === "suspended") await ctx.resume().catch(() => {});

      const spGain = ctx.createGain();
      spGain.gain.value = (this.soundpadVolume / 100) * 0.85;
      if (this._spMasterGain) {
        spGain.connect(this._spMasterGain);
      }
      const locMon = ctx.createGain();
      locMon.gain.value = 1.0;
      spGain.connect(locMon);
      locMon.connect(ctx.destination);
      this._soundpadSources.add(locMon);
      this._spOutGain = spGain;

      if (opts.inRoom && opts.canTransmit && opts.chatId && Array.isArray(opts.peerGuids)) {
        for (const pg of opts.peerGuids) {
          this._createSoundpadOfferForPeer(opts.chatId, pg).catch(() => {});
        }
      }

      let durMs = 1200;
      const reg = (node) => this._soundpadSources.add(node);
      const custom = (this._customSoundpads || []).find((c) => c.id === clipId);
      if (custom && custom.buffer) {
        const decoded = await ctx.decodeAudioData(custom.buffer.slice(0));
        const src = ctx.createBufferSource();
        src.buffer = decoded;
        src.connect(spGain);
        src.start();
        reg(src);
        durMs = Math.max(250, Math.round(decoded.duration * 1000) + 120);
      } else {
        durMs = playBuiltinSynthPad(ctx, clipId, spGain, reg);
        if (opts.inRoom && opts.canTransmit && opts.chatId && this._signalSender && Array.isArray(opts.peerGuids)) {
          const seq = Date.now() + "_" + Math.random().toString(36).slice(2, 6);
          for (const pg of opts.peerGuids) {
            if (!this._hasConnectedSpOutPeer(pg)) {
              this._signalSender(opts.chatId, {
                kind: "vfx",
                t: "sp-play",
                clipId,
                seq,
                vol: this.soundpadVolume,
                to: pg
              }).catch(() => {});
            }
          }
        }
      }

      if (this._soundpadCallback) {
        try { this._soundpadCallback(true, clipId); } catch {}
      }
      this._soundpadTimer = setTimeout(() => {
        if (this.activeSoundpadId === clipId) this.stopSoundpad(true);
      }, durMs);
      return durMs;
    }

    _peerUsesVfx(guid) {
      try {
        const S = NS.Sync;
        const rec = S && S._latestPresenceByGuid && S._latestPresenceByGuid.get(guid);
        if (!rec) return true;
        return (rec.voiceFx && rec.voiceFx !== "none") || rec.voiceProfile === "voice_isolation" || rec.voiceProfile === "studio";
      } catch (_) { return true; }
    }

    // Plays the incoming WebRTC stream through the (never muted) <audio> element at 0..1 and adds
    // ONLY the >100% boost part through WebAudio. Muting the element while routing via
    // MediaStreamSource triggers a Chromium bug where the source renders silence -> peers' VoiceFX
    // voice was never heard.
    _applyEntryGain(entry, elVol, boost) {
      if (!entry) return;
      const ctx = this._playCtx;
      const ev = Math.max(0, Math.min(1, Number(elVol) || 0));
      if (entry.audioEl) {
        try {
          entry.audioEl.muted = ev === 0;
          entry.audioEl.volume = ev;
          if (entry.audioEl.paused && entry.audioEl.srcObject) entry.audioEl.play().catch(() => {});
        } catch (_) {}
      }
      if (entry.gainNode && ctx) {
        const g = (ctx.state === "running" && boost > 0.01) ? Math.min(1.0, boost) : 0.0;
        try { entry.gainNode.gain.setValueAtTime(g, ctx.currentTime); } catch (_) {}
      }
    }

    applyUserVolume(guid, volPercent, muted, globalDeafened) {
      const v02 = (muted || globalDeafened) ? 0 : Math.max(0, Math.min(2.0, (Number(volPercent) ?? 100) / 100));
      const wIn = this._whisperInPeers.get(guid);
      if (wIn) {
        this._applyEntryGain(wIn, Math.min(1.0, v02), Math.max(0, v02 - 1.0));
      }
      const spIn = this._spInPeers.get(guid);
      if (spIn) {
        this._applyEntryGain(spIn, Math.min(1.0, v02), Math.max(0, v02 - 1.0));
      }
      const entry = this._inPeers.get(guid);
      if (!entry) return;
      entry.effVol = v02;
      if (entry.isSoundpad || this._peerUsesVfx(guid)) {
        // Peer's native Telemost mic is muted (or Soundpad track) -> play full volume via relay.
        this._applyEntryGain(entry, Math.min(1.0, v02), Math.max(0, v02 - 1.0));
      } else {
        // Boost relay: Telemost already plays the peer at 100%, add only the extra part.
        this._applyEntryGain(entry, Math.max(0, Math.min(1.0, v02 - 1.0)), 0);
      }
    }

    async syncRoomState(chatId, roomId, remotePeerGuids = [], canTransmit = false) {
      this._chatId = chatId;
      this._roomId = roomId;

      if (!chatId || !roomId) {
        this.stopAll();
        return;
      }

      const activeSet = new Set(remotePeerGuids);
      for (const g of Array.from(this._boostRequesters)) {
        if (!activeSet.has(g)) this._boostRequesters.delete(g);
      }
      for (const g of Array.from(this._outPeers.keys())) {
        if (!activeSet.has(g)) {
          try { this._outPeers.get(g).pc.close(); } catch {}
          this._outPeers.delete(g);
          this._sentOffersTo.delete(g);
          this._pendingOutIce.delete(g);
        }
      }
      for (const g of Array.from(this._inPeers.keys())) {
        if (!activeSet.has(g)) this._closeIncomingPeer(g);
      }
      for (const g of Array.from(this._spOutPeers.keys())) {
        if (!activeSet.has(g)) this._closeSoundpadOutPeer(g);
      }
      for (const g of Array.from(this._spInPeers.keys())) {
        if (!activeSet.has(g)) this._closeSoundpadInPeer(g);
      }

      const wantFx = this.needsWebRtcRelay() && canTransmit;
      if (!wantFx && this._boostRequesters.size === 0) {
        this._closeOutgoingPeers(false);
        return;
      }

      if (wantFx) {
        if (!this.outStream) {
          await this._ensureGraph().catch(() => {});
        }
        if (!this.outStream) return;
        for (const peerGuid of remotePeerGuids) {
          if (!this._sentOffersTo.has(peerGuid)) {
            this._sentOffersTo.add(peerGuid);
            await this._createOfferForPeer(chatId, peerGuid, this.outStream).catch(() => {});
          }
        }
        return;
      }

      // Pass-through volume boost only for specific peers requesting >100% boost (never affects sender's Telemost mic)
      this._closeOutgoingPeers(true);
      const bStream = await this._ensureBoostStream().catch(() => null);
      if (!bStream) return;
      for (const reqGuid of this._boostRequesters) {
        if (!this._sentOffersTo.has(reqGuid)) {
          this._sentOffersTo.add(reqGuid);
          await this._createOfferForPeer(chatId, reqGuid, bStream).catch(() => {});
        }
      }
    }

    async _createOfferForPeer(chatId, targetGuid, streamOverride = null) {
      const txStream = streamOverride || this.outStream;
      if (!txStream) return;
      const pc = new RTCPeerConnection(this.getIceConfig());
      this._outPeers.set(targetGuid, { pc });
      this._pendingOutIce.delete(targetGuid);

      let retries = 0;
      pc.oniceconnectionstatechange = () => {
        this._notifyRelayState();
        if (pc.iceConnectionState === "failed" && retries < 2 && this._chatId === chatId && this._roomId && this._outPeers.get(targetGuid)?.pc === pc) {
          retries++;
          this._sentOffersTo.delete(targetGuid);
          try { pc.close(); } catch {}
          this._outPeers.delete(targetGuid);
          setTimeout(() => {
            if (this._chatId === chatId && this._roomId && !this._sentOffersTo.has(targetGuid)) {
              this._sentOffersTo.add(targetGuid);
              this._createOfferForPeer(chatId, targetGuid, this.outStream || this._boostStream).catch(() => {});
            }
          }, 900);
        }
      };
      pc.onconnectionstatechange = () => this._notifyRelayState();
      const track = txStream.getAudioTracks()[0];
      if (track) pc.addTrack(track, txStream);

      let iceBuf = [];
      let iceFlushTm = null;
      pc.onicecandidate = (e) => {
        if (!e.candidate) return;
        iceBuf.push(e.candidate.toJSON ? e.candidate.toJSON() : e.candidate);
        if (!iceFlushTm) {
          iceFlushTm = setTimeout(() => {
            iceFlushTm = null;
            if (!iceBuf.length || !this._signalSender || this._outPeers.get(targetGuid)?.pc !== pc) { iceBuf = []; return; }
            const batch = iceBuf.splice(0, iceBuf.length);
            this._signalSender(chatId, {
              kind: "vfx",
              t: "ice",
              id: this.vfxId || "boost",
              to: targetGuid,
              cs: batch
            }).catch(() => {});
          }, 150);
        }
      };

      const isStudio = this.profile === "studio";
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (this._signalSender) {
        await this._signalSender(chatId, {
          kind: "vfx",
          t: "offer",
          id: this.vfxId || "boost",
          to: targetGuid,
          sdp: compactAudioSdp(offer.sdp, isStudio ? 128 : 96, isStudio)
        });
      }
    }

    async handleSignal(chatId, fromGuid, pkt) {
      if (!pkt) return;
      if (pkt.kind === "whisper") {
        if (pkt.t === "w-offer") {
          this._closeWhisperInPeer(fromGuid);
          const pc = new RTCPeerConnection(this.getIceConfig());
          const audioEl = document.createElement("audio");
          audioEl.autoplay = true;
          audioEl.muted = false;
          audioEl.style.display = "none";
          document.body.appendChild(audioEl);
          const entry = { pc, audioEl, srcNode: null, gainNode: null, active: false };
          this._whisperInPeers.set(fromGuid, entry);

          pc.ondatachannel = (ev) => {
            if (ev && ev.channel && ev.channel.label === "kimerra-whisper") {
              ev.channel.onmessage = (me) => {
                try {
                  const m = JSON.parse(String(me.data || ""));
                  if (m && m.t === "w") {
                    entry.active = !!m.active;
                    if (typeof this._whisperCallback === "function") this._whisperCallback(fromGuid, entry.active);
                  }
                } catch {}
              };
            }
          };
          pc.ontrack = (ev) => {
            const st = (ev.streams && ev.streams[0]) || new MediaStream([ev.track]);
            audioEl.srcObject = st;
            audioEl.play().catch(() => {});
            try {
              const ctx = this._ensurePlayCtx();
              if (ctx) {
                const srcNode = ctx.createMediaStreamSource(st);
                const gainNode = ctx.createGain();
                const uv = NS.Sync ? NS.Sync.getUserVolume(fromGuid) : { vol: 100, muted: false };
                const deaf = !!(NS.Sync && NS.Sync.selfDeafened);
                gainNode.gain.setValueAtTime(0, ctx.currentTime);
                srcNode.connect(gainNode);
                gainNode.connect(ctx.destination);
                entry.srcNode = srcNode;
                entry.gainNode = gainNode;
                const v02 = (uv.muted || deaf) ? 0 : Math.min(2.0, (uv.vol ?? 100) / 100);
                this._applyEntryGain(entry, Math.min(1.0, v02), Math.max(0, v02 - 1.0));
              }
            } catch {}
          };
          let iceBack = [];
          let iceTm = null;
          pc.onicecandidate = (e) => {
            if (!e.candidate) return;
            iceBack.push(e.candidate.toJSON ? e.candidate.toJSON() : e.candidate);
            if (!iceTm) {
              iceTm = setTimeout(() => {
                iceTm = null;
                if (!iceBack.length || !this._signalSender || this._whisperInPeers.get(fromGuid) !== entry) { iceBack = []; return; }
                const batch = iceBack.splice(0, iceBack.length);
                this._signalSender(chatId, { kind: "whisper", t: "w-ice-back", id: "wh", to: fromGuid, cs: batch }).catch(() => {});
              }, 120);
            }
          };
          await pc.setRemoteDescription(new RTCSessionDescription({ type: "offer", sdp: pkt.sdp }));
          const qIn = this._whisperPendingInIce.get(fromGuid) || [];
          this._whisperPendingInIce.delete(fromGuid);
          for (const c of qIn) await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          const ans = await pc.createAnswer();
          await pc.setLocalDescription(ans);
          if (this._signalSender) {
            await this._signalSender(chatId, { kind: "whisper", t: "w-answer", id: "wh", to: fromGuid, sdp: compactAudioSdp(ans.sdp, 96, false) });
          }
        } else if (pkt.t === "w-answer") {
          const out = this._whisperOutPeers.get(fromGuid);
          if (out && out.pc) {
            await out.pc.setRemoteDescription(new RTCSessionDescription({ type: "answer", sdp: pkt.sdp })).catch(() => {});
            const qOut = this._whisperPendingOutIce.get(fromGuid) || [];
            this._whisperPendingOutIce.delete(fromGuid);
            for (const c of qOut) await out.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          }
        } else if (pkt.t === "w-ice") {
          const list = Array.isArray(pkt.cs) ? pkt.cs : [];
          const inc = this._whisperInPeers.get(fromGuid);
          if (inc && inc.pc && inc.pc.remoteDescription) {
            for (const c of list) await inc.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          } else if (list.length) {
            const q = this._whisperPendingInIce.get(fromGuid) || [];
            q.push(...list);
            this._whisperPendingInIce.set(fromGuid, q);
          }
        } else if (pkt.t === "w-ice-back") {
          const list = Array.isArray(pkt.cs) ? pkt.cs : [];
          const out = this._whisperOutPeers.get(fromGuid);
          if (out && out.pc && out.pc.remoteDescription) {
            for (const c of list) await out.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          } else if (list.length) {
            const q = this._whisperPendingOutIce.get(fromGuid) || [];
            q.push(...list);
            this._whisperPendingOutIce.set(fromGuid, q);
          }
        }
        return;
      }
      if (pkt.kind !== "vfx") return;
      if (pkt.t === "sp-play") {
        if (pkt.seq && this._spPlayedSeqs.has(pkt.seq)) return;
        if (pkt.seq) {
          this._spPlayedSeqs.add(pkt.seq);
          if (this._spPlayedSeqs.size > 80) {
            const first = this._spPlayedSeqs.values().next().value;
            this._spPlayedSeqs.delete(first);
          }
        }
        if (this._hasConnectedSpInPeer(fromGuid)) return;
        const view = NS.Sync && NS.Sync.channelCache && NS.Sync.channelCache.get(chatId);
        const isSrvMuted = !!(view && view.serverMuted && view.serverMuted[fromGuid]);
        const uv = NS.Sync ? NS.Sync.getUserVolume(fromGuid) : { vol: 100, muted: false };
        const deaf = !!(NS.Sync && NS.Sync.selfDeafened);
        if (isSrvMuted || uv.muted || deaf) return;
        const ctx = this._ensurePlayCtx();
        if (!ctx) return;
        if (ctx.state === "suspended") ctx.resume().catch(() => {});
        const spG = ctx.createGain();
        const remoteVol = Math.max(0, Math.min(200, Number(pkt.vol) ?? 100)) / 100;
        const peerMult = Math.max(0, Math.min(2.0, (uv.vol ?? 100) / 100));
        spG.gain.value = Math.min(1.8, remoteVol * peerMult * 0.85);
        spG.connect(ctx.destination);
        try { playBuiltinSynthPad(ctx, pkt.clipId, spG, () => {}); } catch {}
        return;
      }
      if (pkt.t === "sp-offer") {
        this._closeSoundpadInPeer(fromGuid);
        const pc = new RTCPeerConnection(this.getIceConfig());
        const audioEl = document.createElement("audio");
        audioEl.autoplay = true;
        audioEl.muted = false;
        audioEl.style.display = "none";
        document.body.appendChild(audioEl);
        const entry = { pc, audioEl, srcNode: null, gainNode: null, compNode: null, isSoundpad: true };
        this._spInPeers.set(fromGuid, entry);
        pc.ontrack = (ev) => {
          const st = (ev.streams && ev.streams[0]) || new MediaStream([ev.track]);
          audioEl.srcObject = st;
          audioEl.play().catch(() => {});
          try {
            const ctx = this._ensurePlayCtx();
            if (ctx) {
              const srcNode = ctx.createMediaStreamSource(st);
              const gainNode = ctx.createGain();
              const compNode = ctx.createDynamicsCompressor();
              compNode.threshold.value = -3;
              compNode.ratio.value = 10;
              srcNode.connect(gainNode);
              gainNode.connect(compNode);
              compNode.connect(ctx.destination);
              entry.srcNode = srcNode;
              entry.gainNode = gainNode;
              entry.compNode = compNode;
            }
          } catch {}
          if (NS.Sync) {
            const view = NS.Sync.channelCache && NS.Sync.channelCache.get(chatId);
            const isSrvMuted = !!(view && view.serverMuted && view.serverMuted[fromGuid]);
            const uv = NS.Sync.getUserVolume(fromGuid);
            this.applyUserVolume(fromGuid, isSrvMuted ? 0 : uv.vol, isSrvMuted || uv.muted, NS.Sync.selfDeafened);
          }
        };
        let iceBack = [];
        let iceTm = null;
        pc.onicecandidate = (e) => {
          if (!e.candidate) return;
          iceBack.push(e.candidate.toJSON ? e.candidate.toJSON() : e.candidate);
          if (!iceTm) {
            iceTm = setTimeout(() => {
              iceTm = null;
              if (!iceBack.length || !this._signalSender || this._spInPeers.get(fromGuid)?.pc !== pc) { iceBack = []; return; }
              const batch = iceBack.splice(0, iceBack.length);
              this._signalSender(chatId, { kind: "vfx", t: "sp-ice-back", id: "sp", to: fromGuid, cs: batch }).catch(() => {});
            }, 120);
          }
        };
        await pc.setRemoteDescription(new RTCSessionDescription({ type: "offer", sdp: pkt.sdp }));
        const qIn = this._spPendingInIce.get(fromGuid) || [];
        this._spPendingInIce.delete(fromGuid);
        for (const c of qIn) await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        if (this._signalSender) {
          await this._signalSender(chatId, { kind: "vfx", t: "sp-answer", id: "sp", to: fromGuid, sdp: compactAudioSdp(ans.sdp, 96, true) });
        }
        return;
      }
      if (pkt.t === "sp-answer") {
        const out = this._spOutPeers.get(fromGuid);
        if (out && out.pc) {
          await out.pc.setRemoteDescription(new RTCSessionDescription({ type: "answer", sdp: pkt.sdp })).catch(() => {});
          const qOut = this._spPendingOutIce.get(fromGuid) || [];
          this._spPendingOutIce.delete(fromGuid);
          for (const c of qOut) await out.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        return;
      }
      if (pkt.t === "sp-ice") {
        const list = Array.isArray(pkt.cs) ? pkt.cs : [];
        const inc = this._spInPeers.get(fromGuid);
        if (inc && inc.pc && inc.pc.remoteDescription) {
          for (const c of list) await inc.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        } else if (list.length) {
          const q = this._spPendingInIce.get(fromGuid) || [];
          q.push(...list);
          this._spPendingInIce.set(fromGuid, q);
        }
        return;
      }
      if (pkt.t === "sp-ice-back") {
        const list = Array.isArray(pkt.cs) ? pkt.cs : [];
        const out = this._spOutPeers.get(fromGuid);
        if (out && out.pc && out.pc.remoteDescription) {
          for (const c of list) await out.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        } else if (list.length) {
          const q = this._spPendingOutIce.get(fromGuid) || [];
          q.push(...list);
          this._spPendingOutIce.set(fromGuid, q);
        }
        return;
      }
      if (pkt.t === "boost-req") {
        if (pkt.want) {
          this._boostRequesters.add(fromGuid);
          if (this._chatId === chatId && this._roomId && (!NS.Sync || (!NS.Sync.selfMuted && !NS.Sync.selfDeafened && !NS.Sync.isSelfServerMuted(chatId)))) {
            if (!this._sentOffersTo.has(fromGuid)) {
              const st = (this.needsWebRtcRelay() && this.outStream) ? this.outStream : await this._ensureBoostStream().catch(() => null);
              if (st) {
                this._sentOffersTo.add(fromGuid);
                await this._createOfferForPeer(chatId, fromGuid, st).catch(() => {});
              }
            }
          }
        } else {
          this._boostRequesters.delete(fromGuid);
          if (!this.needsWebRtcRelay() && this._outPeers.has(fromGuid)) {
            try { this._outPeers.get(fromGuid).pc.close(); } catch {}
            this._outPeers.delete(fromGuid);
            this._sentOffersTo.delete(fromGuid);
            this._pendingOutIce.delete(fromGuid);
          }
        }
        return;
      }
      if (pkt.t === "offer") {
        this._closeIncomingPeer(fromGuid);
        const pc = new RTCPeerConnection(this.getIceConfig());
        const audioEl = document.createElement("audio");
        audioEl.autoplay = true;
        audioEl.muted = false;
        audioEl.style.display = "none";
        document.body.appendChild(audioEl);
        const entry = { pc, audioEl, srcNode: null, gainNode: null, compNode: null, id: pkt.id, effVol: 1.0 };
        this._inPeers.set(fromGuid, entry);

        pc.oniceconnectionstatechange = () => {
          this._notifyIncomingRelay();
          if (pc.iceConnectionState === "failed" || pc.iceConnectionState === "disconnected") {
            const st0 = pc.iceConnectionState;
            setTimeout(() => {
              if (this._inPeers.get(fromGuid) !== entry) return;
              if (pc.iceConnectionState === "failed" || (st0 === "disconnected" && pc.iceConnectionState === "disconnected")) {
                try { if (typeof pc.restartIce === "function") pc.restartIce(); } catch (_) {}
                this._notifyIncomingRelay();
              }
            }, st0 === "failed" ? 300 : 3500);
          }
        };
        pc.onconnectionstatechange = () => {
          this._notifyIncomingRelay();
        };

        pc.ontrack = (ev) => {
          const st = (ev.streams && ev.streams[0]) || new MediaStream([ev.track]);
          audioEl.srcObject = st;
          audioEl.play().catch(() => {});

          try {
            const ctx = this._ensurePlayCtx();
            if (ctx) {
              const srcNode = ctx.createMediaStreamSource(st);
              const gainNode = ctx.createGain();
              const compNode = ctx.createDynamicsCompressor();
              compNode.threshold.value = -3;
              compNode.ratio.value = 10;
              srcNode.connect(gainNode);
              gainNode.connect(compNode);
              compNode.connect(ctx.destination);
              entry.srcNode = srcNode;
              entry.gainNode = gainNode;
              entry.compNode = compNode;
            }
          } catch {}

          if (NS.Sync) {
            const view = NS.Sync.channelCache && NS.Sync.channelCache.get(chatId);
            const isSrvMuted = !!(view && view.serverMuted && view.serverMuted[fromGuid]);
            const uv = NS.Sync.getUserVolume(fromGuid);
            this.applyUserVolume(fromGuid, isSrvMuted ? 0 : uv.vol, isSrvMuted || uv.muted, NS.Sync.selfDeafened);
          }
          this._notifyIncomingRelay();
        };
        let iceBackBuf = [];
        let iceBackTm = null;
        pc.onicecandidate = (e) => {
          if (!e.candidate) return;
          iceBackBuf.push(e.candidate.toJSON ? e.candidate.toJSON() : e.candidate);
          if (!iceBackTm) {
            iceBackTm = setTimeout(() => {
              iceBackTm = null;
              if (!iceBackBuf.length || !this._signalSender || this._inPeers.get(fromGuid)?.pc !== pc) { iceBackBuf = []; return; }
              const batch = iceBackBuf.splice(0, iceBackBuf.length);
              this._signalSender(chatId, {
                kind: "vfx",
                t: "ice-back",
                id: pkt.id,
                to: fromGuid,
                cs: batch
              }).catch(() => {});
            }, 150);
          }
        };

        await pc.setRemoteDescription(new RTCSessionDescription({ type: "offer", sdp: pkt.sdp }));
        const qIn = this._pendingInIce.get(fromGuid) || [];
        this._pendingInIce.delete(fromGuid);
        for (const c of qIn) {
          await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        if (this._signalSender) {
          await this._signalSender(chatId, {
            kind: "vfx",
            t: "answer",
            id: pkt.id,
            to: fromGuid,
            sdp: compactAudioSdp(ans.sdp, 128, this.profile === "studio")
          });
        }
      } else if (pkt.t === "answer") {
        const out = this._outPeers.get(fromGuid);
        if (out && out.pc) {
          await out.pc.setRemoteDescription(new RTCSessionDescription({ type: "answer", sdp: pkt.sdp })).catch(() => {});
          const qOut = this._pendingOutIce.get(fromGuid) || [];
          this._pendingOutIce.delete(fromGuid);
          for (const c of qOut) {
            await out.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          }
        }
      } else if (pkt.t === "ice") {
        const list = Array.isArray(pkt.cs) ? pkt.cs : (pkt.c ? [pkt.c] : []);
        const inc = this._inPeers.get(fromGuid);
        if (inc && inc.pc && inc.pc.remoteDescription) {
          for (const c of list) await inc.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        } else if (list.length) {
          const q = this._pendingInIce.get(fromGuid) || [];
          q.push(...list);
          this._pendingInIce.set(fromGuid, q);
        }
      } else if (pkt.t === "ice-back") {
        const list = Array.isArray(pkt.cs) ? pkt.cs : (pkt.c ? [pkt.c] : []);
        const out = this._outPeers.get(fromGuid);
        if (out && out.pc && out.pc.remoteDescription) {
          for (const c of list) await out.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        } else if (list.length) {
          const q = this._pendingOutIce.get(fromGuid) || [];
          q.push(...list);
          this._pendingOutIce.set(fromGuid, q);
        }
      }
    }

    // Offline 2-channel stereo DSP self-test (verifies every preset & voice profile outputs balanced audio on both channels)
    async testEffectDsp(effectId, profileId = "standard", monoOnlyXlr = false) {
      const eff = this.getEffectMeta(effectId);
      const prof = PROFILES.includes(profileId) ? profileId : "standard";
      const OC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!OC) return { ok: false, error: "OfflineAudioContext missing" };
      const sr = 48000;
      const len = sr / 2;
      const oac = new OC(2, len, sr);
      const osc = oac.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = 180;

      const fxNodes = [osc];
      const inGain = oac.createGain();
      inGain.channelCount = 1;
      inGain.channelCountMode = "explicit";
      inGain.channelInterpretation = "speakers";
      if (monoOnlyXlr) {
        // Feed signal strictly into Left channel (R = silence), simulating single-channel XLR mic
        const merger = oac.createChannelMerger(2);
        osc.connect(merger, 0, 0);
        merger.connect(inGain);
        fxNodes.push(merger, inGain);
      } else {
        osc.connect(inGain);
        fxNodes.push(inGain);
      }

      let tail = await applyProfileChain(oac, inGain, prof, 22, fxNodes, null);
      tail = await applyEffectChain(oac, tail, eff, fxNodes, (c, st) => Promise.resolve(createPitchShifter(c, st)));
      tail.connect(oac.destination);
      osc.start();
      const rendered = await oac.startRendering();
      const dL = rendered.getChannelData(0);
      const dR = rendered.getChannelData(1);
      let sqL = 0, sqR = 0;
      for (let i = 0; i < len; i++) {
        sqL += dL[i] * dL[i];
        sqR += dR[i] * dR[i];
      }
      const rmsL = Math.sqrt(sqL / len);
      const rmsR = Math.sqrt(sqR / len);
      const maxRms = Math.max(rmsL, rmsR, 1e-6);
      const balanced = Math.abs(rmsL - rmsR) / maxRms < 0.2;
      return {
        ok: rmsL > 0.01 && rmsR > 0.01 && balanced,
        id: eff.id,
        name: eff.name,
        profile: prof,
        rms: Number(rmsL.toFixed(4)),
        rmsL: Number(rmsL.toFixed(4)),
        rmsR: Number(rmsR.toFixed(4)),
        balanced
      };
    }
  }

  NS.VoiceFx = new VoiceFxManager();
})();
