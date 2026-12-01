(function () {
  "use strict";

  const NS = (window.Kimerra = window.TeleCord = window.YanTrixcord = window.Kimerra || window.TeleCord || {});

  const EFFECTS = [
    { id: "none",       name: "Без эффекта",        pitchSt: 0 },
    { id: "echo",       name: "Эхо",                 pitchSt: 0,    delayMs: 240, feedback: 0.48, wet: 0.65, slapMs: 110 },
    { id: "muffled",    name: "Глухой (Из-за стены)", pitchSt: 0,   lp: 380, lpQ: 1.3, lowBoostDb: 7, wallResHz: 120 },
    { id: "robot",      name: "Роботизированный",    pitchSt: 0,    ringHz: 74, ringWet: 0.92, combMs: 11, combFb: 0.62, bits: 6, crushHold: 3 },
    { id: "demon",      name: "Демонический",        pitchSt: -5.5, subPitchSt: -11.0, subMix: 0.55, lp: 1550, lowBoostDb: 9, drive: 0.36, reverbSec: 1.4, reverbDecay: 2.8, reverbWet: 0.38 },
    { id: "female",     name: "Женский",             pitchSt: 4.8,  hp: 165, peakHz: 2950, peakDb: 6.5 },
    { id: "child",      name: "Детский",             pitchSt: 7.8,  hp: 225, peakHz: 3450, peakDb: 7.0 },
    { id: "helium",     name: "Гелий",               pitchSt: 11.5, hp: 280, peakHz: 3750, peakDb: 5.5 },
    { id: "giant",      name: "Гигант",              pitchSt: -8.5, lp: 980, lowBoostDb: 11, drive: 0.16, delayMs: 170, feedback: 0.28, wet: 0.28, reverbSec: 1.6, reverbDecay: 2.5, reverbWet: 0.34 },
    { id: "phone",      name: "Телефон",             pitchSt: 0,    hp: 420, lp: 2400, peakHz: 1450, peakDb: 8, drive: 0.28, bits: 7, crushHold: 4 },
    { id: "walkie",     name: "Рация",               pitchSt: 0,    hp: 650, lp: 2250, peakHz: 1600, peakDb: 9, drive: 0.52, bits: 6, crushHold: 5, noiseLevel: 0.012 },
    { id: "megaphone",  name: "Мегафон",             pitchSt: 0,    hp: 520, lp: 3150, peakHz: 1750, peakDb: 12, drive: 0.60, reverbSec: 0.7, reverbDecay: 3.6, reverbWet: 0.25 },
    { id: "cave",       name: "Пещера",              pitchSt: 0,    lp: 2100, delayMs: 290, feedback: 0.54, wet: 0.52, slapMs: 95, reverbSec: 2.6, reverbDecay: 2.1, reverbWet: 0.72 },
    { id: "space",      name: "Космос",              pitchSt: 0.5,  subPitchSt: 12.0, subMix: 0.32, delayMs: 280, feedback: 0.56, wet: 0.55, lfoHz: 0.38, lfoDepth: 650, lp: 2900, reverbSec: 3.1, reverbDecay: 1.9, reverbWet: 0.68 },
    { id: "stadium",    name: "Стадион",             pitchSt: 0,    hp: 210, lp: 3100, delayMs: 410, feedback: 0.48, wet: 0.58, slapMs: 135, reverbSec: 2.3, reverbDecay: 2.2, reverbWet: 0.62 },
    { id: "bassboost",  name: "Бас-буст",            pitchSt: 0,    lowBoostDb: 18, drive: 0.32 },
    { id: "underwater", name: "Под водой",           pitchSt: -1.8, lp: 360, lpQ: 4.2, lfoHz: 2.1, lfoDepth: 230, combMs: 22, combFb: 0.45 },
    { id: "radio1940",  name: "Радио 1940-х",        pitchSt: 0,    hp: 560, lp: 1850, peakHz: 1180, peakDb: 8.5, drive: 0.42, bits: 6, crushHold: 6, noiseLevel: 0.016 },
    { id: "cyborg",     name: "Киборг",              pitchSt: -2.5, ringHz: 92, ringWet: 0.88, combMs: 16, combFb: 0.68, drive: 0.32 },
    { id: "alien",      name: "Пришелец",            pitchSt: 3.8,  tremHz: 16, combMs: 24, combFb: 0.56, ringHz: 46, ringWet: 0.72, reverbSec: 1.2, reverbDecay: 2.8, reverbWet: 0.32 },
    { id: "ghost",      name: "Призрак / Хоррор",    pitchSt: -3.5, subPitchSt: 3.0, subMix: 0.42, hp: 170, lp: 2200, delayMs: 340, feedback: 0.56, wet: 0.52, tremHz: 6.5, reverbSec: 2.8, reverbDecay: 1.9, reverbWet: 0.65 }
  ];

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
`;

  async function buildPitchNode(ctx, pitchSemitones) {
    if (ctx.audioWorklet && typeof AudioWorkletNode === "function" && typeof Blob === "function") {
      try {
        if (!ctx.__kimerraWorkletReady) {
          const blob = new Blob([PITCH_WORKLET_CODE], { type: "application/javascript" });
          const url = URL.createObjectURL(blob);
          await ctx.audioWorklet.addModule(url);
          URL.revokeObjectURL(url);
          ctx.__kimerraWorkletReady = true;
        }
        const aw = new AudioWorkletNode(ctx, "kimerra-pitch", {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [1],
          channelCount: 1,
          channelCountMode: "explicit",
          parameterData: { pitch: pitchSemitones }
        });
        return aw;
      } catch {}
    }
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
      makeup.gain.value = 1.41; // +3 dB studio presence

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

  async function applyEffectChain(ctx, tail, eff, fxNodes, pitchBuilderFn) {
    if (!eff || eff.id === "none") return tail;

    // 1. Primary pitch + optional dual-voice layer
    if (eff.pitchSt && Math.abs(eff.pitchSt) > 0.05) {
      if (eff.subPitchSt && Math.abs(eff.subPitchSt) > 0.05) {
        const sumPitch = ctx.createGain();
        const pMain = await pitchBuilderFn(ctx, eff.pitchSt);
        const pSub = await pitchBuilderFn(ctx, eff.subPitchSt);
        const subGain = ctx.createGain();
        subGain.gain.value = eff.subMix || 0.45;
        tail.connect(pMain);
        tail.connect(pSub);
        pMain.connect(sumPitch);
        pSub.connect(subGain);
        subGain.connect(sumPitch);
        fxNodes.push(sumPitch, pMain, pSub, subGain);
        tail = sumPitch;
      } else {
        const ps = await pitchBuilderFn(ctx, eff.pitchSt);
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
      const bc = createBitcrusher(ctx, eff.bits, eff.crushHold || 4);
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

    // 9. Static radio hiss
    if (eff.noiseLevel) {
      const sum = ctx.createGain();
      const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const ch = nb.getChannelData(0);
      for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * eff.noiseLevel;
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = nb;
      nSrc.loop = true;
      nSrc.start();
      tail.connect(sum);
      nSrc.connect(sum);
      fxNodes.push(sum, nSrc);
      tail = sum;
    }

    return tail;
  }

  class VoiceFxManager {
    constructor() {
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

    needsWebRtcRelay() {
      return this.effectId !== "none" || this.profile === "voice_isolation" || this.profile === "studio";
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
            const running = this._playCtx && this._playCtx.state === "running";
            for (const entry of this._inPeers.values()) {
              if (entry.audioEl) {
                entry.audioEl.muted = running ? true : (entry.effVol === 0);
                if (!running) entry.audioEl.volume = Math.min(1.0, entry.effVol ?? 1.0);
              }
            }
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
      const isStudio = this.profile === "studio";
      const isIso = this.profile === "voice_isolation";
      const baseAudio = {
        echoCancellation: !isStudio,
        noiseSuppression: isIso || (this.profile === "standard"),
        autoGainControl: !isStudio,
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
      const eff = this.getEffectMeta(this.effectId);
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
      tail = await applyEffectChain(ctx, tail, eff, this.fxNodes, buildPitchNode);

      // Final broadcast safety limiter
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -8;
      comp.ratio.value = 6;
      tail.connect(comp);

      const dest = ctx.createMediaStreamDestination();
      comp.connect(dest);

      const mon = ctx.createGain();
      mon.gain.value = this.selfMonitor ? 0.95 : 0.0;
      comp.connect(mon);
      mon.connect(ctx.destination);

      this.fxNodes.push(comp, dest, mon);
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

    async setEffect(effectId, opts = {}) {
      const valid = EFFECTS.some((e) => e.id === effectId) ? effectId : "none";
      this.effectId = valid;
      localStorage.setItem("tc_vfx_id", valid);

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
      this._chatId = null;
      this._roomId = null;
      this._boostRequesters.clear();
      this._boostSentTo.clear();
      this._closeOutgoingPeers(false);
      for (const g of Array.from(this._inPeers.keys())) this._closeIncomingPeer(g);
      if (this._boostStream) {
        try { this._boostStream.getTracks().forEach((t) => t.stop()); } catch {}
        this._boostStream = null;
      }
      if (!this.selfMonitor) this._teardownGraph();
    }

    applyUserVolume(guid, volPercent, muted, globalDeafened) {
      const entry = this._inPeers.get(guid);
      if (!entry) return;
      const v02 = (muted || globalDeafened) ? 0 : Math.max(0, Math.min(2.0, (Number(volPercent) ?? 100) / 100));
      entry.effVol = v02;
      const ctx = this._playCtx;
      if (entry.gainNode && ctx) {
        entry.gainNode.gain.setValueAtTime(v02, ctx.currentTime);
      }
      if (entry.audioEl) {
        const running = !!(entry.gainNode && ctx && ctx.state === "running");
        entry.audioEl.muted = running ? true : (v02 === 0);
        if (!running) entry.audioEl.volume = Math.min(1.0, v02);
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
      if (!pkt || pkt.kind !== "vfx") return;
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
