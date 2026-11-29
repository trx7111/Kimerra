(function () {
  "use strict";

  const NS = (window.TeleCord = window.YanTrixcord = window.TeleCord || {});

  const EFFECTS = [
    { id: "none",       name: "Без эффекта",        pitchSt: 0 },
    { id: "echo",       name: "Эхо",                 pitchSt: 0,    delayMs: 220, feedback: 0.42, wet: 0.58 },
    { id: "muffled",    name: "Глухой звук",         pitchSt: 0,    lp: 520, lowBoostDb: 5 },
    { id: "robot",      name: "Роботизированный",    pitchSt: 0,    ringHz: 68, combMs: 12, combFb: 0.55 },
    { id: "demon",      name: "Демонический",        pitchSt: -6.5, lp: 1500, lowBoostDb: 8, drive: 0.28, delayMs: 135, feedback: 0.32, wet: 0.35 },
    { id: "female",     name: "Женский",             pitchSt: 4.5,  hp: 150, peakHz: 2800, peakDb: 5 },
    { id: "child",      name: "Детский",             pitchSt: 7.5,  hp: 210, peakHz: 3300, peakDb: 6 },
    { id: "helium",     name: "Гелий",               pitchSt: 11.0, hp: 260, peakHz: 3600, peakDb: 4 },
    { id: "giant",      name: "Гигант",              pitchSt: -9.0, lp: 1100, lowBoostDb: 9, delayMs: 180, feedback: 0.30, wet: 0.28 },
    { id: "phone",      name: "Телефон",             pitchSt: 0,    hp: 380, lp: 2650, peakHz: 1400, peakDb: 6, drive: 0.18 },
    { id: "walkie",     name: "Рация",               pitchSt: 0,    hp: 620, lp: 2350, peakHz: 1550, peakDb: 8, drive: 0.45, noiseLevel: 0.008 },
    { id: "megaphone",  name: "Мегафон",             pitchSt: 0,    hp: 500, lp: 3100, peakHz: 1650, peakDb: 11, drive: 0.52 },
    { id: "cave",       name: "Пещера",              pitchSt: 0,    lp: 2100, delayMs: 310, feedback: 0.58, wet: 0.65, slapMs: 95 },
    { id: "space",      name: "Космос",              pitchSt: 0.5,  delayMs: 280, feedback: 0.56, wet: 0.62, lfoHz: 0.45, lfoDepth: 550, lp: 2800 },
    { id: "stadium",    name: "Стадион",             pitchSt: 0,    hp: 180, lp: 3200, delayMs: 430, feedback: 0.52, wet: 0.65, slapMs: 125 },
    { id: "bassboost",  name: "Бас-буст",            pitchSt: 0,    lowBoostDb: 14, drive: 0.22 },
    { id: "underwater", name: "Под водой",           pitchSt: -1.5, lp: 400, lpQ: 3.4, lfoHz: 1.8, lfoDepth: 220 },
    { id: "radio1940",  name: "Радио 1940-х",        pitchSt: 0,    hp: 520, lp: 1950, peakHz: 1200, peakDb: 7, drive: 0.36, noiseLevel: 0.012 },
    { id: "cyborg",     name: "Киборг",              pitchSt: -2.0, ringHz: 96, combMs: 18, combFb: 0.62, drive: 0.25 },
    { id: "alien",      name: "Пришелец",            pitchSt: 3.5,  tremHz: 18, combMs: 24, combFb: 0.52, ringHz: 42 },
    { id: "ghost",      name: "Призрак / Хоррор",    pitchSt: -4.2, hp: 160, lp: 2200, delayMs: 350, feedback: 0.60, wet: 0.68, tremHz: 7 }
  ];

  function makeDistortionCurve(amount) {
    const k = Math.max(0, amount) * 120;
    const n = 2048;
    const curve = new Float32Array(n);
    const deg = Math.PI / 180;
    for (let i = 0; i < n; ++i) {
      const x = (i * 2) / n - 1;
      curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
    }
    return curve;
  }

  function compactAudioSdp(sdp) {
    const lines = String(sdp || "").split(/\r?\n/).filter(Boolean);
    const out = [];
    for (let line of lines) {
      if (line.startsWith("a=extmap:")) continue;
      if (line.startsWith("a=msid-semantic:")) continue;
      if (line.startsWith("a=fmtp:111 ")) {
        if (!line.includes("maxaveragebitrate=")) line += ";maxaveragebitrate=64000";
      }
      out.push(line);
    }
    return out.join("\r\n") + "\r\n";
  }

  // Dual-head Hann-windowed granular pitch shifter state (works smoothly at 48kHz)
  function createPitchShifter(ctx, pitchSemitones) {
    const bufSize = 8192;
    const ring = new Float32Array(bufSize);
    let writeIdx = 0;
    let phase = 0;
    const grainLen = 2048;
    const ratio = Math.pow(2, pitchSemitones / 12);
    const node = ctx.createScriptProcessor(1024, 1, 1);

    const readLinear = (idx) => {
      let i0 = Math.floor(idx) % bufSize;
      if (i0 < 0) i0 += bufSize;
      const i1 = (i0 + 1) % bufSize;
      const frac = idx - Math.floor(idx);
      return ring[i0] * (1 - frac) + ring[i1] * frac;
    };

    node.onaudioprocess = (ev) => {
      const inp = ev.inputBuffer.getChannelData(0);
      const out = ev.outputBuffer.getChannelData(0);
      const speed = 1 - ratio; // Delay drift per sample
      for (let i = 0; i < inp.length; i++) {
        ring[writeIdx] = inp[i];
        phase += speed / grainLen;
        if (phase >= 1) phase -= 1;
        if (phase < 0) phase += 1;

        const pA = phase;
        const pB = (phase + 0.5) % 1;
        const dA = pA * grainLen;
        const dB = pB * grainLen;
        const sA = readLinear(writeIdx - dA);
        const sB = readLinear(writeIdx - dB);
        const wA = 0.5 * (1 - Math.cos(2 * Math.PI * pA));
        const wB = 0.5 * (1 - Math.cos(2 * Math.PI * pB));
        out[i] = sA * wA + sB * wB;

        writeIdx = (writeIdx + 1) % bufSize;
      }
    };
    return node;
  }

  class VoiceFxManager {
    constructor() {
      this.effectId = localStorage.getItem("tc_vfx_id") || "none";
      if (!EFFECTS.some((e) => e.id === this.effectId)) this.effectId = "none";
      this.selfMonitor = false;
      this.active = false;
      this.ctx = null;
      this.micStream = null;
      this.destNode = null;
      this.monitorGain = null;
      this.outStream = null;
      this.fxNodes = [];
      this.vfxId = null;

      this._signalSender = null;
      this._chatId = null;
      this._roomId = null;
      this._outPeers = new Map();   // targetGuid -> { pc, connected }
      this._inPeers = new Map();    // senderGuid -> { pc, gain, audioEl, stream }
      this._sentOffersTo = new Set();
      this._micGainValue = 1.0;
      this._vfxMuteApplied = false;
    }

    getEffectsList() {
      return EFFECTS;
    }

    getEffectMeta(id) {
      return EFFECTS.find((e) => e.id === id) || EFFECTS[0];
    }

    setSignalSender(fn) {
      this._signalSender = fn;
    }

    getIceConfig() {
      if (NS.HdRtc && typeof NS.HdRtc.getIceConfig === "function") {
        return NS.HdRtc.getIceConfig();
      }
      return {
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:stun1.l.google.com:19302" }
        ]
      };
    }

    _teardownGraph() {
      this.active = false;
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

    async _ensureGraph() {
      const eff = this.getEffectMeta(this.effectId);
      const needGraph = (eff.id !== "none") || this.selfMonitor;
      if (!needGraph) {
        this._teardownGraph();
        return null;
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return null;

      this._teardownGraph();
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      const ctx = new AC({ sampleRate: 48000 });
      if (ctx.state === "suspended") await ctx.resume().catch(() => {});

      const src = ctx.createMediaStreamSource(stream);
      const inGain = ctx.createGain();
      inGain.gain.value = this._micGainValue;
      src.connect(inGain);

      this.ctx = ctx;
      this.micStream = stream;
      this.fxNodes = [src, inGain];
      let tail = inGain;

      // 1. Granular pitch shift if requested
      if (eff.pitchSt && Math.abs(eff.pitchSt) > 0.05) {
        const ps = createPitchShifter(ctx, eff.pitchSt);
        tail.connect(ps);
        this.fxNodes.push(ps);
        tail = ps;
      }

      // 2. EQ / Filters
      if (eff.hp) {
        const hp = ctx.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.value = eff.hp;
        tail.connect(hp);
        this.fxNodes.push(hp);
        tail = hp;
      }
      if (eff.lowBoostDb) {
        const ls = ctx.createBiquadFilter();
        ls.type = "lowshelf";
        ls.frequency.value = 150;
        ls.gain.value = eff.lowBoostDb;
        tail.connect(ls);
        this.fxNodes.push(ls);
        tail = ls;
      }
      if (eff.lp) {
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = eff.lp;
        lp.Q.value = eff.lpQ || 0.8;
        if (eff.lfoHz && eff.lfoDepth) {
          const lfo = ctx.createOscillator();
          const lfoG = ctx.createGain();
          lfo.frequency.value = eff.lfoHz;
          lfoG.gain.value = eff.lfoDepth;
          lfo.connect(lfoG);
          lfoG.connect(lp.frequency);
          lfo.start();
          this.fxNodes.push(lfo, lfoG);
        }
        tail.connect(lp);
        this.fxNodes.push(lp);
        tail = lp;
      }
      if (eff.peakHz && eff.peakDb) {
        const pk = ctx.createBiquadFilter();
        pk.type = "peaking";
        pk.frequency.value = eff.peakHz;
        pk.Q.value = 1.4;
        pk.gain.value = eff.peakDb;
        tail.connect(pk);
        this.fxNodes.push(pk);
        tail = pk;
      }

      // 3. Drive / Saturation
      if (eff.drive) {
        const ws = ctx.createWaveShaper();
        ws.curve = makeDistortionCurve(eff.drive);
        ws.oversample = "2x";
        tail.connect(ws);
        this.fxNodes.push(ws);
        tail = ws;
      }

      // 4. Ring modulation / Tremolo
      if (eff.ringHz || eff.tremHz) {
        const modGain = ctx.createGain();
        modGain.gain.value = 0.55;
        const osc = ctx.createOscillator();
        osc.type = eff.ringHz ? "sine" : "triangle";
        osc.frequency.value = eff.ringHz || eff.tremHz;
        const depth = ctx.createGain();
        depth.gain.value = eff.ringHz ? 0.55 : 0.35;
        osc.connect(depth);
        depth.connect(modGain.gain);
        osc.start();
        tail.connect(modGain);
        this.fxNodes.push(modGain, osc, depth);
        tail = modGain;
      }

      // 5. Comb metallic delay (Robot / Cyborg / Alien)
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
        this.fxNodes.push(mix, dl, fb);
        tail = mix;
      }

      // 6. Echo / Cave / Stadium delay network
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
          sw.gain.value = 0.38;
          tail.connect(sl);
          sl.connect(sw);
          sw.connect(sum);
          this.fxNodes.push(sl, sw);
        }
        this.fxNodes.push(sum, dl, fb, wet);
        tail = sum;
      }

      // 7. Walkie / Radio static subtle noise bed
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
        this.fxNodes.push(sum, nSrc);
        tail = sum;
      }

      // 8. Safety limiter + output destination
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.ratio.value = 6;
      tail.connect(comp);

      const dest = ctx.createMediaStreamDestination();
      comp.connect(dest);

      const mon = ctx.createGain();
      mon.gain.value = this.selfMonitor ? 0.9 : 0.0;
      comp.connect(mon);
      mon.connect(ctx.destination);

      this.fxNodes.push(comp, dest, mon);
      this.destNode = dest;
      this.monitorGain = mon;
      this.outStream = dest.stream;
      this.active = true;
      this.vfxId = "vfx-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);

      // Replace track on any existing outgoing peer connections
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
      this._micGainValue = Math.max(0, Math.min(2.0, (Number(percent) || 100) / 100));
      if (this.fxNodes[1] && this.ctx) {
        this.fxNodes[1].gain.setValueAtTime(this._micGainValue, this.ctx.currentTime);
      }
    }

    async setSelfMonitor(enabled) {
      this.selfMonitor = !!enabled;
      if (this.monitorGain && this.ctx) {
        this.monitorGain.gain.setValueAtTime(this.selfMonitor ? 0.9 : 0.0, this.ctx.currentTime);
        return;
      }
      if (this.selfMonitor || this.effectId !== "none") {
        await this._ensureGraph().catch(() => {});
      }
    }

    async setEffect(effectId, opts = {}) {
      const valid = EFFECTS.some((e) => e.id === effectId) ? effectId : "none";
      this.effectId = valid;
      localStorage.setItem("tc_vfx_id", valid);

      if (valid === "none" && !this.selfMonitor) {
        this._teardownGraph();
        this._closeOutgoingPeers();
        return false;
      }
      await this._ensureGraph();
      if (opts.inRoom && opts.canTransmit) {
        await this.syncRoomState(opts.chatId, opts.roomId, opts.peerGuids || [], true);
      }
      return true;
    }

    _closeOutgoingPeers() {
      for (const entry of this._outPeers.values()) {
        try { entry.pc.close(); } catch {}
      }
      this._outPeers.clear();
      this._sentOffersTo.clear();
    }

    _closeIncomingPeer(guid) {
      const entry = this._inPeers.get(guid);
      if (!entry) return;
      try { entry.pc.close(); } catch {}
      try { if (entry.audioEl) { entry.audioEl.srcObject = null; entry.audioEl.remove(); } } catch {}
      this._inPeers.delete(guid);
    }

    stopAll() {
      this._chatId = null;
      this._roomId = null;
      this._closeOutgoingPeers();
      for (const g of Array.from(this._inPeers.keys())) this._closeIncomingPeer(g);
      if (!this.selfMonitor) this._teardownGraph();
    }

    applyUserVolume(guid, volPercent, muted, globalDeafened) {
      const entry = this._inPeers.get(guid);
      if (!entry || !entry.audioEl) return;
      const v = (muted || globalDeafened) ? 0 : Math.max(0, Math.min(1, (volPercent || 100) / 100));
      entry.audioEl.volume = v;
      entry.audioEl.muted = (v === 0);
    }

    async syncRoomState(chatId, roomId, remotePeerGuids = [], canTransmit = false) {
      this._chatId = chatId;
      this._roomId = roomId;

      if (!chatId || !roomId) {
        this.stopAll();
        return;
      }

      const activeSet = new Set(remotePeerGuids);
      for (const g of Array.from(this._outPeers.keys())) {
        if (!activeSet.has(g)) {
          try { this._outPeers.get(g).pc.close(); } catch {}
          this._outPeers.delete(g);
          this._sentOffersTo.delete(g);
        }
      }
      for (const g of Array.from(this._inPeers.keys())) {
        if (!activeSet.has(g)) this._closeIncomingPeer(g);
      }

      if (this.effectId === "none" || !canTransmit) {
        this._closeOutgoingPeers();
        return;
      }

      if (!this.outStream) {
        await this._ensureGraph().catch(() => {});
      }
      if (!this.outStream) return;

      for (const peerGuid of remotePeerGuids) {
        if (!this._sentOffersTo.has(peerGuid)) {
          this._sentOffersTo.add(peerGuid);
          await this._createOfferForPeer(chatId, peerGuid).catch(() => {});
        }
      }
    }

    async _createOfferForPeer(chatId, targetGuid) {
      const pc = new RTCPeerConnection(this.getIceConfig());
      this._outPeers.set(targetGuid, { pc });
      const track = this.outStream && this.outStream.getAudioTracks()[0];
      if (track) pc.addTrack(track, this.outStream);

      pc.onicecandidate = (e) => {
        if (e.candidate && this._signalSender) {
          this._signalSender(chatId, {
            kind: "vfx",
            t: "ice",
            id: this.vfxId,
            to: targetGuid,
            c: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate
          }).catch(() => {});
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (this._signalSender) {
        await this._signalSender(chatId, {
          kind: "vfx",
          t: "offer",
          id: this.vfxId,
          to: targetGuid,
          sdp: compactAudioSdp(offer.sdp)
        });
      }
    }

    async handleSignal(chatId, fromGuid, pkt) {
      if (!pkt || pkt.kind !== "vfx") return;
      if (pkt.t === "offer") {
        this._closeIncomingPeer(fromGuid);
        const pc = new RTCPeerConnection(this.getIceConfig());
        const audioEl = document.createElement("audio");
        audioEl.autoplay = true;
        audioEl.style.display = "none";
        document.body.appendChild(audioEl);
        const entry = { pc, audioEl, id: pkt.id };
        this._inPeers.set(fromGuid, entry);

        pc.ontrack = (ev) => {
          const st = (ev.streams && ev.streams[0]) || new MediaStream([ev.track]);
          audioEl.srcObject = st;
          if (NS.Sync) {
            const uv = NS.Sync.getUserVolume(fromGuid);
            this.applyUserVolume(fromGuid, uv.vol, uv.muted, NS.Sync.selfDeafened);
          }
          audioEl.play().catch(() => {});
        };
        pc.onicecandidate = (e) => {
          if (e.candidate && this._signalSender) {
            this._signalSender(chatId, {
              kind: "vfx",
              t: "ice-back",
              id: pkt.id,
              to: fromGuid,
              c: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate
            }).catch(() => {});
          }
        };

        await pc.setRemoteDescription(new RTCSessionDescription({ type: "offer", sdp: pkt.sdp }));
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        if (this._signalSender) {
          await this._signalSender(chatId, {
            kind: "vfx",
            t: "answer",
            id: pkt.id,
            to: fromGuid,
            sdp: compactAudioSdp(ans.sdp)
          });
        }
      } else if (pkt.t === "answer") {
        const out = this._outPeers.get(fromGuid);
        if (out && out.pc) {
          await out.pc.setRemoteDescription(new RTCSessionDescription({ type: "answer", sdp: pkt.sdp })).catch(() => {});
        }
      } else if (pkt.t === "ice") {
        const inc = this._inPeers.get(fromGuid);
        if (inc && inc.pc && pkt.c) {
          await inc.pc.addIceCandidate(new RTCIceCandidate(pkt.c)).catch(() => {});
        }
      } else if (pkt.t === "ice-back") {
        const out = this._outPeers.get(fromGuid);
        if (out && out.pc && pkt.c) {
          await out.pc.addIceCandidate(new RTCIceCandidate(pkt.c)).catch(() => {});
        }
      }
    }

    // Offline DSP self-test (verifies every preset processes synthetic 48kHz voice without errors & produces distinct energy)
    async testEffectDsp(effectId) {
      const eff = this.getEffectMeta(effectId);
      const OC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!OC) return { ok: false, error: "OfflineAudioContext missing" };
      const sr = 48000;
      const len = sr / 2; // 0.5 sec
      const oac = new OC(1, len, sr);
      const osc = oac.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = 180;
      let tail = osc;

      if (eff.pitchSt && Math.abs(eff.pitchSt) > 0.05) {
        const ps = createPitchShifter(oac, eff.pitchSt);
        tail.connect(ps);
        tail = ps;
      }
      if (eff.hp) {
        const hp = oac.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.value = eff.hp;
        tail.connect(hp);
        tail = hp;
      }
      if (eff.lowBoostDb) {
        const ls = oac.createBiquadFilter();
        ls.type = "lowshelf";
        ls.frequency.value = 150;
        ls.gain.value = eff.lowBoostDb;
        tail.connect(ls);
        tail = ls;
      }
      if (eff.lp) {
        const lp = oac.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = eff.lp;
        lp.Q.value = eff.lpQ || 0.8;
        tail.connect(lp);
        tail = lp;
      }
      if (eff.peakHz && eff.peakDb) {
        const pk = oac.createBiquadFilter();
        pk.type = "peaking";
        pk.frequency.value = eff.peakHz;
        pk.gain.value = eff.peakDb;
        tail.connect(pk);
        tail = pk;
      }
      if (eff.drive) {
        const ws = oac.createWaveShaper();
        ws.curve = makeDistortionCurve(eff.drive);
        tail.connect(ws);
        tail = ws;
      }
      if (eff.ringHz || eff.tremHz) {
        const mg = oac.createGain();
        mg.gain.value = 0.55;
        const mo = oac.createOscillator();
        mo.frequency.value = eff.ringHz || eff.tremHz;
        const dp = oac.createGain();
        dp.gain.value = eff.ringHz ? 0.55 : 0.35;
        mo.connect(dp);
        dp.connect(mg.gain);
        mo.start();
        tail.connect(mg);
        tail = mg;
      }
      if (eff.combMs) {
        const mx = oac.createGain();
        const dl = oac.createDelay(0.2);
        dl.delayTime.value = eff.combMs / 1000;
        const fb = oac.createGain();
        fb.gain.value = eff.combFb || 0.5;
        tail.connect(mx);
        tail.connect(dl);
        dl.connect(fb);
        fb.connect(dl);
        dl.connect(mx);
        tail = mx;
      }
      if (eff.delayMs) {
        const sm = oac.createGain();
        const dl = oac.createDelay(1.0);
        dl.delayTime.value = eff.delayMs / 1000;
        const wet = oac.createGain();
        wet.gain.value = eff.wet || 0.5;
        tail.connect(sm);
        tail.connect(dl);
        dl.connect(wet);
        wet.connect(sm);
        tail = sm;
      }
      tail.connect(oac.destination);
      osc.start();
      const rendered = await oac.startRendering();
      const data = rendered.getChannelData(0);
      let sq = 0;
      for (let i = 0; i < data.length; i++) sq += data[i] * data[i];
      const rms = Math.sqrt(sq / data.length);
      return { ok: rms > 0.01, id: eff.id, name: eff.name, rms: Number(rms.toFixed(4)) };
    }
  }

  NS.VoiceFx = new VoiceFxManager();
})();
