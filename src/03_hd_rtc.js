(function () {
  "use strict";

  const NS = (window.Kimerra = window.TeleCord = window.YanTrixcord = window.Kimerra || window.TeleCord || {});

  const DEFAULT_PREFS = {
    streamMode: "hd",      // hd | interactive | telemost
    defaultEngine: "hd",   // telemost | hd | interactive
    sourceId: "",          // last chosen monitor/window
    preset: "fhd60",       // hd60 | fhd60 | qhd60 | native60
    fps: 60,               // 30 | 60
    bitrate: 15000,        // kbps (4000..80000)
    codec: "H264",         // auto | H264 | VP9 | AV1 (DXGI)
    contentHint: "motion", // motion (игры 60 FPS) | detail (текст)
    qualityMode: "balanced",
    nativeQuality: false,
    audio: true,
    audioBitrate: 256,     // 128 | 192 | 256 | 320 kbps
    showCursor: true,
    sharpness: 0,          // 0..100 (viewer enhancer)
    brightness: 0,         // -100..+100 (viewer enhancer)
    contrast: 0,           // -100..+100 (viewer enhancer)
    saturation: 0,         // -100..+100 (viewer enhancer)
    streamVolume: 100,     // 0..200 (%)
    showStats: true,
    interactiveAccess: "request",     // request | open | view_only
    interactiveQuality: "balanced",   // native | best | balanced | low_latency
    interactiveKeyboard: true,
    interactiveBlockDangerous: true,
    interactiveShowCursor: true,
    interactiveClipboard: false,
    customTurnUrl: "",
    customTurnUser: "",
    customTurnPass: "",
    standard: {
      preset: "fhd60",
      fps: 60,
      audio: true,
      contentHint: "motion"
    },
    hd: {
      preset: "fhd60",
      fps: 60,
      bitrate: 15000,
      codec: "H264",
      contentHint: "motion",
      qualityMode: "balanced",
      nativeQuality: false,
      audio: true,
      audioBitrate: 256,
      showCursor: true
    },
    interactive: {
      quality: "balanced",
      accessMode: "request",
      fps: 60,
      bitrate: 14000,
      qualityMode: "balanced",
      nativeQuality: false,
      contentHint: "motion",
      audio: true,
      audioBitrate: 256,
      allowKeyboard: true,
      blockDangerousKeys: true,
      showRemoteCursor: true,
      allowClipboard: false,
      viewMode: "contain",
      scalePct: 100
    },
    viewer: {
      sharpness: 0,
      brightness: 0,
      contrast: 0,
      saturation: 0,
      streamVolume: 100,
      showStats: true
    },
    network: {
      customTurnUrl: "",
      customTurnUser: "",
      customTurnPass: ""
    }
  };

  const INTERACTIVE_QUALITY = {
    native:      { preset: "native60", fps: 60, bitrate: 50000, contentHint: "detail", nativeQuality: true, label: "Нативное (Макс.)" },
    best:        { preset: "qhd60",    fps: 60, bitrate: 22000, contentHint: "detail", nativeQuality: false },
    balanced:    { preset: "fhd60",    fps: 60, bitrate: 14000, contentHint: "motion", nativeQuality: false },
    low_latency: { preset: "hd60",     fps: 60, bitrate: 6000,  contentHint: "motion", nativeQuality: false }
  };

  const PRESETS = {
    hd60:     { label: "HD 720p",     w: 1280, h: 720 },
    fhd60:    { label: "FullHD 1080p", w: 1920, h: 1080 },
    qhd60:    { label: "2K 1440p",    w: 2560, h: 1440 },
    native60: { label: "Нативное",    w: 0,    h: 0 }
  };

  function b64ToU8(b64) {
    const bin = atob(b64);
    const len = bin.length;
    const u8 = new Uint8Array(len);
    for (let i = 0; i < len; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }

  function hex2(n) {
    return (n & 0xff).toString(16).padStart(2, "0");
  }

  function parseAnnexBNals(u8) {
    const starts = [];
    const len = u8.length;
    for (let i = 0; i + 3 < len; i++) {
      if (u8[i] === 0 && u8[i + 1] === 0 && u8[i + 2] === 1) {
        starts.push([i, 3]);
        i += 2;
      } else if (i + 4 < len && u8[i] === 0 && u8[i + 1] === 0 && u8[i + 2] === 0 && u8[i + 3] === 1) {
        starts.push([i, 4]);
        i += 3;
      }
    }
    return starts.map((s, idx) => {
      const start = s[0] + s[1];
      const end = idx + 1 < starts.length ? starts[idx + 1][0] : len;
      const nal = u8.subarray(start, end);
      return { type: nal.length ? (nal[0] & 0x1f) : 0, nal };
    }).filter((n) => n.nal.length > 0);
  }

  function buildAvcC(sps, pps) {
    const avcC = new Uint8Array(11 + sps.length + pps.length);
    avcC[0] = 1;
    avcC[1] = sps[1] || 0x4d;
    avcC[2] = sps[2] || 0x40;
    avcC[3] = sps[3] || 0x1f;
    avcC[4] = 0xff;
    avcC[5] = 0xe1;
    avcC[6] = (sps.length >> 8) & 0xff;
    avcC[7] = sps.length & 0xff;
    avcC.set(sps, 8);
    let o = 8 + sps.length;
    avcC[o++] = 1;
    avcC[o++] = (pps.length >> 8) & 0xff;
    avcC[o++] = pps.length & 0xff;
    avcC.set(pps, o);
    return avcC;
  }

  function annexBToAvcc(nals) {
    const vcl = nals.filter((n) => n.type !== 7 && n.type !== 8 && n.type !== 9);
    let total = 0;
    for (const n of vcl) total += 4 + n.nal.length;
    if (total === 0) return null;
    const out = new Uint8Array(total);
    let p = 0;
    for (const n of vcl) {
      const l = n.nal.length;
      out[p++] = (l >>> 24) & 0xff;
      out[p++] = (l >>> 16) & 0xff;
      out[p++] = (l >>> 8) & 0xff;
      out[p++] = l & 0xff;
      out.set(n.nal, p);
      p += l;
    }
    return out;
  }

  function compactSdp(sdp, audioKbps = 256, videoKbps = 15000) {
    // Preserve standard extmaps & msid-semantic; enforce min/start/max bitrate across all video codecs
    const lines = String(sdp || "").split(/\r?\n/).filter(Boolean);
    const out = [];
    let inVideo = false;
    let videoBwInjected = false;
    const vKbps = Math.max(2500, Math.min(80000, parseInt(videoKbps, 10) || 15000));
    const startKbps = Math.min(vKbps, Math.max(8000, Math.round(vKbps * 0.75)));
    const bwParams = `x-google-min-bitrate=3000;x-google-start-bitrate=${startKbps};x-google-max-bitrate=${vKbps}`;
    const videoCodecPts = new Set();
    const seenFmtpPts = new Set();

    const flushMissingVideoFmtps = () => {
      for (const pt of videoCodecPts) {
        if (!seenFmtpPts.has(pt)) {
          out.push(`a=fmtp:${pt} ${bwParams}`);
        }
      }
      videoCodecPts.clear();
      seenFmtpPts.clear();
    };

    for (let line of lines) {
      if (line.startsWith("m=")) {
        if (inVideo) flushMissingVideoFmtps();
        inVideo = line.startsWith("m=video ");
        videoBwInjected = false;
      }
      if (inVideo && (line.startsWith("b=AS:") || line.startsWith("b=TIAS:"))) continue;
      if (inVideo) {
        const rtpm = /^a=rtpmap:(\d+)\s+(H264|VP8|VP9|AV1)\/90000/i.exec(line);
        if (rtpm) videoCodecPts.add(rtpm[1]);
      }
      if (!inVideo && line.startsWith("a=fmtp:111 ")) {
        if (!line.includes("stereo=")) line += ";stereo=1;sprop-stereo=1";
        if (!line.includes("maxaveragebitrate=")) line += `;maxaveragebitrate=${audioKbps * 1000}`;
      }
      if (inVideo && line.startsWith("a=fmtp:") && !line.includes("apt=")) {
        const fm = /^a=fmtp:(\d+)\s+/.exec(line);
        if (fm) seenFmtpPts.add(fm[1]);
        if (!line.includes("x-google-max-bitrate")) {
          line += `;${bwParams}`;
        }
      }
      out.push(line);
      if (inVideo && !videoBwInjected && line.startsWith("c=IN ")) {
        out.push(`b=AS:${vKbps}`);
        out.push(`b=TIAS:${vKbps * 1000}`);
        videoBwInjected = true;
      }
    }
    if (inVideo) flushMissingVideoFmtps();
    return out.join("\r\n") + "\r\n";
  }

  class HdRtcManager {
    constructor() {
      let saved = {};
      try {
        const rawV9 = localStorage.getItem("tc_hd_prefs_v9");
        if (rawV9) {
          saved = JSON.parse(rawV9) || {};
        } else {
          const rawV8 = localStorage.getItem("tc_hd_prefs_v8");
          if (rawV8) {
            saved = JSON.parse(rawV8) || {};
          } else {
            const rawV7 = localStorage.getItem("tc_hd_prefs_v7");
            if (rawV7) {
              const p7 = JSON.parse(rawV7) || {};
              const keepKeys = ["preset", "fps", "bitrate", "codec", "contentHint", "audio", "audioBitrate", "showCursor", "showStats", "customTurnUrl", "customTurnUser", "customTurnPass"];
              for (const k of keepKeys) {
                if (p7[k] !== undefined) saved[k] = p7[k];
              }
            }
          }
        }
      } catch {}
      this.prefs = {
        ...DEFAULT_PREFS,
        ...(saved || {}),
        standard: { ...DEFAULT_PREFS.standard, ...((saved && saved.standard) || {}) },
        hd: { ...DEFAULT_PREFS.hd, ...((saved && saved.hd) || {}) },
        interactive: { ...DEFAULT_PREFS.interactive, ...((saved && saved.interactive) || {}) },
        viewer: { ...DEFAULT_PREFS.viewer, ...((saved && saved.viewer) || {}) },
        network: { ...DEFAULT_PREFS.network, ...((saved && saved.network) || {}) }
      };
      if (!saved || !saved.hd) {
        this.prefs.hd.preset = this.prefs.preset || "fhd60";
        this.prefs.hd.fps = this.prefs.fps || 60;
        this.prefs.hd.bitrate = this.prefs.bitrate || 15000;
        this.prefs.hd.codec = this.prefs.codec || "H264";
        this.prefs.hd.contentHint = this.prefs.contentHint || "motion";
        this.prefs.hd.audio = this.prefs.audio !== false;
        this.prefs.hd.audioBitrate = this.prefs.audioBitrate || 256;
        this.prefs.hd.showCursor = this.prefs.showCursor !== false;
      }
      if (!saved || !saved.interactive) {
        this.prefs.interactive.quality = this.prefs.interactiveQuality || "balanced";
        this.prefs.interactive.accessMode = this.prefs.interactiveAccess || "request";
        this.prefs.interactive.allowKeyboard = this.prefs.interactiveKeyboard !== false;
        this.prefs.interactive.blockDangerousKeys = this.prefs.interactiveBlockDangerous !== false;
        this.prefs.interactive.showRemoteCursor = this.prefs.interactiveShowCursor !== false;
        this.prefs.interactive.allowClipboard = !!this.prefs.interactiveClipboard;
      }
      if (!saved || !saved.viewer) {
        this.prefs.viewer.sharpness = Number(this.prefs.sharpness || 0);
        this.prefs.viewer.brightness = Number(this.prefs.brightness || 0);
        this.prefs.viewer.contrast = Number(this.prefs.contrast || 0);
        this.prefs.viewer.saturation = Number(this.prefs.saturation || 0);
        this.prefs.viewer.streamVolume = Number(this.prefs.streamVolume ?? 100);
        this.prefs.viewer.showStats = this.prefs.showStats !== false;
      }
      if (!saved || !saved.network) {
        this.prefs.network.customTurnUrl = this.prefs.customTurnUrl || "";
        this.prefs.network.customTurnUser = this.prefs.customTurnUser || "";
        this.prefs.network.customTurnPass = this.prefs.customTurnPass || "";
      }
      if (saved && saved.streamMode && !saved.defaultEngine) {
        this.prefs.defaultEngine = saved.streamMode;
      }
      this._syncPrefsMirror();
      this.listeners = new Set();

      // Capture / Streamer state
      this.streaming = false;
      this.streamInfo = null;
      this.chatId = null;
      this.videoDecoder = null;
      this.videoCodec = "";
      this.needKeyframe = true;
      this._droppedDeltaStreak = 0;
      this._decMode = "avcc";
      this._cfgMode = "";
      this._decFallbackTries = 0;
      this._lastKeyframe = null;
      this._forceSwDecoder = false;
      this.curW = 0;
      this.curH = 0;
      this.videoGen = null;
      this.videoWriter = null;
      this.audioGen = null;
      this.audioWriter = null;
      this.localStream = null;
      this.decodedFrames = 0;
      this.decodedAudioChunks = 0;
      this.viewerPeers = new Map(); // viewerGuid -> RTCPeerConnection
      this.syncChannels = new Map(); // streamer: viewerGuid -> RTCDataChannel ("kimerra-sync")
      this._hostDisconnectTimers = new Map();
      this._binWs = null;
      this._binWsPort = 0;
      this._binWsReconnectTimer = null;
      this._hostLastFramesSent = 0;
      this._hostLastDecodedFrames = 0;
      this._hostStallSec = 0;

      // Viewer state
      this.viewing = false;
      this.viewingInfo = null;
      this.viewingPeer = null;
      this.viewerSyncDc = null;
      this.remoteStream = null;
      this.audioCtx = null;
      this.audioSrc = null;
      this.audioGain = null;
      this.audioLimiter = null;
      this.viewerMasterVol = Math.max(0, Math.min(2.0, Number(this.prefs.streamVolume ?? 100) / 100)); // 0..2
      this.viewerUserVol = 1.0;   // 0..2
      this.viewerMuted = false;
      this._viewerRetryCount = 0;
      this._viewerDisconnectTimer = null;
      this._viewerRetryTimer = null;
      this._viewerJoinRetryTimer = null;
      this._viewerPendingIce = [];
      this._viewerLastDecoded = 0;
      this._viewerStallSec = 0;
      this._viewerZeroDimSec = 0;
      this._lastKfReqAt = 0;
      this._peerIceQueues = new Map();

      // Interactive Remote Control state
      this.ctrlChannels = new Map();       // streamer: viewerGuid -> RTCDataChannel ("kimerra-ctrl")
      this.ctrlFastChannels = new Map();   // streamer: viewerGuid -> RTCDataChannel ("kimerra-ctrl-fast")
      this.grantedControllers = new Set(); // streamer: allowed viewerGuids
      this.pendingCtrlRequests = new Set();
      this.remoteCursors = new Map();      // streamer: viewerGuid -> { nx, ny, down, at }
      this.controllerActivity = new Map(); // streamer: viewerGuid -> last input ts
      this.hostMonitors = [];              // available host monitors/sources
      this.viewerCtrlDc = null;
      this.viewerCtrlFastDc = null;
      this.viewerCtrlGranted = false;
      this.viewerCtrlActive = false;
      this.viewerCtrlAccessMode = "view_only";
      this.viewerCtrlAllowKb = false;
      this.viewerCtrlAllowClip = false;
      this.viewerCtrlRequested = false;
      this.viewerViewMode = (this.prefs.interactive && this.prefs.interactive.viewMode) || "contain";
      this.viewerScalePct = Number((this.prefs.interactive && this.prefs.interactive.scalePct) || 100);
      this.heldByViewer = new Set();       // client-tracked held keyboard keys
      this._statsBusy = false;
      this._keepAliveCtx = null;
      this._keepAliveOsc = null;
      this._keepAliveGain = null;

      // Live stats HUD
      this.stats = { width: 0, height: 0, fps: 0, mbps: 0, rttMs: 0, codec: "", mode: "" };
      this._statsTimer = null;
      this._prevBytes = 0;
      this._prevStatsAt = 0;
      this._attachedVideoEl = null;
      this._signalSender = null;

      this._installNativeReceivers();
      if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", () => {
          if (this.streaming && this.viewerPeers.size > 0) {
            NS.Api.nativeHdKeyframe();
            setTimeout(() => {
              if (this.streaming && this.viewerPeers.size > 0) NS.Api.nativeHdKeyframe();
            }, 350);
          }
          if (!document.hidden && this.viewing) {
            this._requestHostKeyframe();
          }
        });
      }
    }

    onChange(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }

    emit() {
      for (const fn of this.listeners) {
        try { fn(this); } catch {}
      }
    }

    setSignalSender(fn) {
      this._signalSender = fn;
    }

    _syncPrefsMirror() {
      const p = this.prefs;
      const hd = p.hd || {};
      const it = p.interactive || {};
      const vw = p.viewer || {};
      const nw = p.network || {};
      p.preset = hd.preset || p.preset || "fhd60";
      p.fps = hd.fps || p.fps || 60;
      p.bitrate = hd.bitrate || p.bitrate || 15000;
      p.codec = hd.codec || p.codec || "H264";
      p.contentHint = hd.contentHint || p.contentHint || "motion";
      p.qualityMode = hd.qualityMode || (p.preset === "native60" ? "native" : "balanced");
      p.nativeQuality = !!(hd.nativeQuality || p.qualityMode === "native");
      p.audio = hd.audio !== false;
      p.audioBitrate = hd.audioBitrate || p.audioBitrate || 256;
      p.showCursor = hd.showCursor !== false;

      p.interactiveAccess = it.accessMode || p.interactiveAccess || "request";
      p.interactiveQuality = it.quality || p.interactiveQuality || "balanced";
      p.interactiveKeyboard = it.allowKeyboard !== false;
      p.interactiveBlockDangerous = it.blockDangerousKeys !== false;
      p.interactiveShowCursor = it.showRemoteCursor !== false;
      p.interactiveClipboard = !!it.allowClipboard;

      p.sharpness = Number(vw.sharpness ?? p.sharpness ?? 0);
      p.brightness = Number(vw.brightness ?? p.brightness ?? 0);
      p.contrast = Number(vw.contrast ?? p.contrast ?? 0);
      p.saturation = Number(vw.saturation ?? p.saturation ?? 0);
      p.streamVolume = Number(vw.streamVolume ?? p.streamVolume ?? 100);
      p.showStats = vw.showStats !== false;

      p.customTurnUrl = nw.customTurnUrl ?? p.customTurnUrl ?? "";
      p.customTurnUser = nw.customTurnUser ?? p.customTurnUser ?? "";
      p.customTurnPass = nw.customTurnPass ?? p.customTurnPass ?? "";
    }

    getEnginePrefs(engine) {
      if (engine === "standard" || engine === "telemost") return { ...this.prefs.standard };
      if (engine === "interactive") return { ...this.prefs.interactive };
      if (engine === "viewer") return { ...this.prefs.viewer };
      if (engine === "network") return { ...this.prefs.network };
      return { ...this.prefs.hd };
    }

    updateEnginePrefs(engine, patch) {
      const key = (engine === "telemost") ? "standard" : engine;
      if (key && this.prefs[key] && typeof this.prefs[key] === "object") {
        this.prefs[key] = { ...this.prefs[key], ...(patch || {}) };
      }
      if (key === "hd" && patch && patch.preset === "native60") {
        this.prefs.hd.qualityMode = "native";
        this.prefs.hd.nativeQuality = true;
      } else if (key === "hd" && patch && patch.preset && patch.preset !== "native60" && patch.nativeQuality === undefined) {
        this.prefs.hd.qualityMode = "balanced";
        this.prefs.hd.nativeQuality = false;
      }
      this.updatePrefs({});
    }

    updatePrefs(patch) {
      const next = { ...this.prefs, ...(patch || {}) };
      if (patch) {
        if (patch.standard) next.standard = { ...this.prefs.standard, ...patch.standard };
        if (patch.hd) next.hd = { ...this.prefs.hd, ...patch.hd };
        if (patch.interactive) next.interactive = { ...this.prefs.interactive, ...patch.interactive };
        if (patch.viewer) next.viewer = { ...this.prefs.viewer, ...patch.viewer };
        if (patch.network) next.network = { ...this.prefs.network, ...patch.network };

        const hdMap = ["preset", "fps", "bitrate", "codec", "contentHint", "qualityMode", "nativeQuality", "audio", "audioBitrate", "showCursor"];
        if (!(patch.interactive || patch.engine === "interactive")) {
          for (const k of hdMap) {
            if (patch[k] !== undefined) next.hd[k] = patch[k];
          }
        }
        if (patch.interactiveAccess !== undefined) next.interactive.accessMode = patch.interactiveAccess;
        if (patch.interactiveQuality !== undefined) next.interactive.quality = patch.interactiveQuality;
        if (patch.interactiveKeyboard !== undefined) next.interactive.allowKeyboard = patch.interactiveKeyboard;
        if (patch.interactiveBlockDangerous !== undefined) next.interactive.blockDangerousKeys = patch.interactiveBlockDangerous;
        if (patch.interactiveShowCursor !== undefined) next.interactive.showRemoteCursor = patch.interactiveShowCursor;
        if (patch.interactiveClipboard !== undefined) next.interactive.allowClipboard = patch.interactiveClipboard;

        for (const k of ["sharpness", "brightness", "contrast", "saturation", "streamVolume", "showStats"]) {
          if (patch[k] !== undefined) next.viewer[k] = patch[k];
        }
        for (const k of ["customTurnUrl", "customTurnUser", "customTurnPass"]) {
          if (patch[k] !== undefined) next.network[k] = patch[k];
        }
        if (patch.streamMode !== undefined && patch.defaultEngine === undefined) {
          next.defaultEngine = patch.streamMode;
        }
      }
      this.prefs = next;
      this._syncPrefsMirror();
      localStorage.setItem("tc_hd_prefs_v9", JSON.stringify(this.prefs));
      if (patch && (patch.streamVolume !== undefined || (patch.viewer && patch.viewer.streamVolume !== undefined))) {
        this.viewerMasterVol = Math.max(0, Math.min(2.0, (Number(this.prefs.streamVolume) ?? 100) / 100));
        this._applyGain();
      }
      if (this.localStream) {
        const vt = this.localStream.getVideoTracks()[0];
        if (vt) vt.contentHint = (this.streamInfo && this.streamInfo.contentHint) || this.prefs.contentHint || "motion";
      }
      if (this.streaming) {
        for (const pc of this.viewerPeers.values()) {
          this._tuneSenders(pc);
        }
      }
      this.emit();
    }

    getPresets() { return PRESETS; }

    isStreaming() { return this.streaming; }
    isViewing() { return this.viewing; }

    getActiveStream() {
      if (this.streaming) return this.localStream;
      if (this.viewing) return this.remoteStream;
      return null;
    }

    _getIceConfig() {
      const iceServers = [
        { urls: "stun:stun.sipnet.ru:3478" },
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
        { urls: "stun:stun.cloudflare.com:3478" },
        { urls: "stun:global.stun.twilio.com:3478" }
      ];
      if (this.prefs.customTurnUrl && String(this.prefs.customTurnUrl).trim()) {
        const entry = { urls: String(this.prefs.customTurnUrl).trim() };
        if (this.prefs.customTurnUser) entry.username = String(this.prefs.customTurnUser);
        if (this.prefs.customTurnPass) entry.credential = String(this.prefs.customTurnPass);
        iceServers.push(entry);
      }
      return { iceServers, iceCandidatePoolSize: 2 };
    }

    _handleEncodedVideoChunk(u8, tsUs, isKey, w, h) {
      if (!this.streaming || !this.videoWriter) return;
      try {
        if (this.needKeyframe && !isKey) return;
        if (this.videoDecoder && this.videoDecoder.decodeQueueSize > 8 && !isKey) {
          this._droppedDeltaStreak++;
          if (this._droppedDeltaStreak > 10) {
            this.needKeyframe = true;
            this._droppedDeltaStreak = 0;
            NS.Api.nativeHdKeyframe();
          }
          return;
        }
        this._droppedDeltaStreak = 0;

        const nals = parseAnnexBNals(u8);
        if (isKey) {
          const sps = nals.find((n) => n.type === 7)?.nal;
          const pps = nals.find((n) => n.type === 8)?.nal;
          if (sps && pps) {
            this._lastKeyframe = { u8: u8.slice ? u8.slice() : new Uint8Array(u8), tsUs, w, h };
            const codec = `avc1.${hex2(sps[1])}${hex2(sps[2])}${hex2(sps[3])}`;
            const mode = this._decMode || "avcc";
            if (!this.videoDecoder || this.videoDecoder.state === "closed" ||
                this.curW !== w || this.curH !== h || codec !== this.videoCodec || this._cfgMode !== mode) {
              this.curW = w;
              this.curH = h;
              this.videoCodec = codec;
              this._cfgMode = mode;
              this._recreateVideoDecoder(codec, mode === "avcc" ? buildAvcC(sps, pps) : null);
            }
          }
        }

        if (this.videoDecoder && this.videoDecoder.state === "configured") {
          let data;
          if (this._cfgMode === "avcc") {
            data = annexBToAvcc(nals);
          } else {
            data = u8;
          }
          if (!data || !data.length) return;
          if (isKey) this.needKeyframe = false;
          this.videoDecoder.decode(new EncodedVideoChunk({
            type: isKey ? "key" : "delta",
            timestamp: tsUs,
            data
          }));
        }
      } catch (err) {
        console.warn("[Kimerra HdRtc] video frame err:", err);
        this._advanceDecoderFallback(err);
      }
    }

    _handleRawAudioChunk(u8, tsUs, sampleRate, channels) {
      if (!this.streaming || !this.audioWriter || typeof AudioData !== "function") return;
      try {
        const ch = channels || 2;
        const frames = Math.floor(u8.byteLength / (2 * ch));
        if (frames <= 0) return;
        const ad = new AudioData({
          format: "s16",
          sampleRate: sampleRate || 48000,
          numberOfChannels: ch,
          numberOfFrames: frames,
          timestamp: tsUs,
          data: u8
        });
        this.audioWriter.write(ad).catch(() => {});
        ad.close();
        this.decodedAudioChunks++;
      } catch {}
    }

    _connectBinaryWs(port, attempt = 0) {
      if (!port || port <= 0 || !this.streaming) return;
      this._binWsPort = port;
      if (this._binWsReconnectTimer) {
        clearTimeout(this._binWsReconnectTimer);
        this._binWsReconnectTimer = null;
      }
      try {
        if (this._binWs) { try { this._binWs.close(); } catch {} this._binWs = null; }
        const ws = new WebSocket(`ws://127.0.0.1:${port}`);
        ws.binaryType = "arraybuffer";
        let curAttempt = attempt;
        ws.onopen = () => {
          curAttempt = 0;
          this.needKeyframe = true;
          NS.Api.nativeHdKeyframe();
        };
        ws.onmessage = (ev) => {
          if (!(ev.data instanceof ArrayBuffer) || ev.data.byteLength < 14) return;
          const dv = new DataView(ev.data);
          const type = dv.getUint8(0);
          const tsUs = Number(dv.getBigInt64(1, true));
          const flags = dv.getUint8(9);
          const a = dv.getUint16(10, true);
          const b = dv.getUint16(12, true);
          const payload = new Uint8Array(ev.data, 14);
          if (type === 1) {
            this._handleEncodedVideoChunk(payload, tsUs, flags === 1, a, b);
          } else if (type === 2) {
            this._handleRawAudioChunk(payload, tsUs, b, a);
          }
        };
        ws.onerror = () => {};
        ws.onclose = () => {
          if (this._binWs === ws) this._binWs = null;
          if (this.streaming && this._binWsPort === port && !this._binWsReconnectTimer) {
            const delay = Math.min(250 * Math.pow(1.5, Math.min(curAttempt, 8)), 2000);
            this._binWsReconnectTimer = setTimeout(() => {
              this._binWsReconnectTimer = null;
              if (this.streaming && this._binWsPort === port) {
                this._connectBinaryWs(port, curAttempt + 1);
              }
            }, delay);
          }
        };
        this._binWs = ws;
      } catch {
        if (this.streaming && this._binWsPort === port && !this._binWsReconnectTimer) {
          this._binWsReconnectTimer = setTimeout(() => {
            this._binWsReconnectTimer = null;
            if (this.streaming && this._binWsPort === port) {
              this._connectBinaryWs(port, attempt + 1);
            }
          }, 500);
        }
      }
    }

    _installNativeReceivers() {
      window.__tcHdOnVideo = (b64, tsUs, isKey, w, h) => {
        if (!this.streaming || !this.videoWriter) return;
        this._handleEncodedVideoChunk(b64ToU8(b64), tsUs, isKey, w, h);
      };

      window.__tcHdOnAudio = (b64, tsUs, sampleRate, channels) => {
        if (!this.streaming || !this.audioWriter || typeof AudioData !== "function") return;
        this._handleRawAudioChunk(b64ToU8(b64), tsUs, sampleRate, channels);
      };
    }

    _advanceDecoderFallback(err) {
      if (!this.streaming) return;
      this._decFallbackTries = (this._decFallbackTries || 0) + 1;
      if (this._decFallbackTries > 6) {
        this.needKeyframe = true;
        return;
      }
      // Fallback chain: avcc(hw) -> avcc(sw) -> annexb(hw) -> annexb(sw)
      const curMode = this._decMode || "avcc";
      if (curMode === "avcc" && !this._forceSwDecoder) {
        this._forceSwDecoder = true;
      } else if (curMode === "avcc" && this._forceSwDecoder) {
        this._decMode = "annexb";
        this._forceSwDecoder = false;
      } else if (curMode === "annexb" && !this._forceSwDecoder) {
        this._forceSwDecoder = true;
      } else {
        this._decMode = "avcc";
        this._forceSwDecoder = false;
      }
      try { if (this.videoDecoder && this.videoDecoder.state !== "closed") this.videoDecoder.close(); } catch {}
      this.videoDecoder = null;
      this._cfgMode = "";
      this.needKeyframe = true;
      const kf = this._lastKeyframe;
      if (kf && this.streaming && this._decFallbackTries <= 4) {
        setTimeout(() => {
          try { if (this.streaming) this._handleEncodedVideoChunk(kf.u8, kf.tsUs, true, kf.w, kf.h); } catch (_) {}
        }, 0);
      }
      NS.Api.nativeHdKeyframe();
    }

    _recreateVideoDecoder(codec, description) {
      try {
        if (this.videoDecoder && this.videoDecoder.state !== "closed") {
          this.videoDecoder.close();
        }
      } catch {}
      this.needKeyframe = true;
      const decRef = { dec: null };
      this.videoDecoder = new VideoDecoder({
        output: (frame) => {
          this.decodedFrames++;
          this._decFallbackTries = 0;
          this._decoderOkAt = Date.now();
          if (this.videoWriter && this.streaming && (this.videoWriter.desiredSize === null || this.videoWriter.desiredSize > 0)) {
            this.videoWriter.write(frame).then(
              () => { try { frame.close(); } catch {} },
              () => { try { frame.close(); } catch {} }
            );
          } else {
            try { frame.close(); } catch {}
          }
          if (this.decodedFrames === 1) {
            // First decoded frame: make sure the self-preview / stage <video> is attached now.
            setTimeout(() => {
              try { this._attachStreamIfMounted(); } catch (_) {}
              try { this.emit && this.emit(); } catch (_) {}
            }, 0);
          }
        },
        error: (e) => {
          console.warn("[Kimerra HdRtc] VideoDecoder error:", e);
          if (decRef.dec !== this.videoDecoder) return;
          this._advanceDecoderFallback(e);
        }
      });
      decRef.dec = this.videoDecoder;
      const isNativeDec = !!(this.streamInfo && this.streamInfo.nativeQuality);
      const cfg = {
        codec: codec || "avc1.4d401f",
        optimizeForLatency: !isNativeDec,
        hardwareAcceleration: this._forceSwDecoder ? "prefer-software" : "no-preference"
      };
      if (description) cfg.description = description;
      this.videoDecoder.configure(cfg);
    }

    async startCapture(chatId, myGuid, opts = {}) {
      await this.stopAll();
      const isInt = !!(opts && (opts.interactive || opts.engine === "interactive"));
      const engineCfg = isInt ? (this.prefs.interactive || {}) : (this.prefs.hd || {});
      const merged = { ...this.prefs, ...engineCfg, ...(opts || {}) };
      if (isInt) {
        const qKey = opts.interactiveQuality || opts.quality || merged.quality || merged.interactiveQuality || "balanced";
        const qMeta = INTERACTIVE_QUALITY[qKey] || INTERACTIVE_QUALITY.balanced;
        merged.interactiveQuality = qKey;
        merged.preset = opts.preset || qMeta.preset;
        merged.fps = typeof opts.fps === "number" ? opts.fps : qMeta.fps;
        merged.bitrate = typeof opts.bitrate === "number" ? opts.bitrate : qMeta.bitrate;
        merged.contentHint = opts.contentHint || qMeta.contentHint;
        if (qMeta.nativeQuality) {
          merged.nativeQuality = true;
          merged.qualityMode = "native";
        }
      }
      const isNativeQuality = !!(merged.nativeQuality || merged.qualityMode === "native" || merged.preset === "native60" || (isInt && merged.interactiveQuality === "native"));
      if (isNativeQuality) {
        merged.preset = "native60";
        merged.qualityMode = "native";
        merged.nativeQuality = true;
        if (!opts.bitrate) merged.bitrate = Math.max(45000, Number(merged.bitrate) || 50000);
        if (!opts.contentHint) merged.contentHint = "detail";
      } else {
        merged.qualityMode = merged.qualityMode || "balanced";
        merged.nativeQuality = false;
      }
      if (opts && Object.keys(opts).length) {
        if (isInt) this.updateEnginePrefs("interactive", { quality: merged.interactiveQuality || merged.quality || "balanced", accessMode: merged.interactiveAccess || merged.accessMode || "request", allowKeyboard: merged.interactiveKeyboard !== false && merged.allowKeyboard !== false, blockDangerousKeys: merged.interactiveBlockDangerous !== false && merged.blockDangerousKeys !== false, showRemoteCursor: merged.interactiveShowCursor !== false && merged.showRemoteCursor !== false, allowClipboard: !!(merged.interactiveClipboard || merged.allowClipboard), nativeQuality: isNativeQuality, qualityMode: merged.qualityMode, bitrate: merged.bitrate, fps: merged.fps });
        else this.updateEnginePrefs("hd", { preset: merged.preset, fps: merged.fps, bitrate: merged.bitrate, codec: merged.codec, contentHint: merged.contentHint, audio: merged.audio !== false, audioBitrate: merged.audioBitrate, showCursor: merged.showCursor !== false, nativeQuality: isNativeQuality, qualityMode: merged.qualityMode });
      }

      const p = PRESETS[merged.preset] || PRESETS.fhd60;
      const w = isNativeQuality ? 0 : (typeof opts.w === "number" ? opts.w : p.w);
      const h = isNativeQuality ? 0 : (typeof opts.h === "number" ? opts.h : p.h);
      const fps = Number(merged.fps) === 30 ? 30 : 60;
      const bitrate = Math.max(4000, Math.min(80000, parseInt(merged.bitrate, 10) || (isNativeQuality ? 50000 : 15000)));
      const streamId = (isInt ? "ki" : "tc") + Math.random().toString(36).slice(2, 9);

      if (typeof MediaStreamTrackGenerator !== "function" || typeof VideoDecoder !== "function") {
        throw new Error("Встроенный WebCodecs недоступен в этой версии клиента");
      }

      this.videoGen = new MediaStreamTrackGenerator({ kind: "video" });
      this.videoGen.contentHint = merged.contentHint || "motion";
      this.videoWriter = this.videoGen.writable.getWriter();

      const tracks = [this.videoGen];
      if (merged.audio && typeof AudioData === "function") {
        this.audioGen = new MediaStreamTrackGenerator({ kind: "audio" });
        this.audioWriter = this.audioGen.writable.getWriter();
        tracks.push(this.audioGen);
      }

      const amRaw = merged.interactiveAccess || merged.accessMode || "request";
      const intMeta = isInt ? {
        accessMode: (amRaw === "open" || amRaw === "view_only") ? amRaw : "request",
        quality: merged.interactiveQuality || merged.quality || "balanced",
        allowKeyboard: merged.interactiveKeyboard !== false && merged.allowKeyboard !== false,
        blockDangerousKeys: merged.interactiveBlockDangerous !== false && merged.blockDangerousKeys !== false,
        showRemoteCursor: merged.interactiveShowCursor !== false && merged.showRemoteCursor !== false,
        allowClipboard: !!(merged.interactiveClipboard || merged.allowClipboard)
      } : null;

      const mRes = await NS.Api.nativeHdMonitors().catch(() => null);
      this.hostMonitors = (mRes && Array.isArray(mRes.monitors)) ? mRes.monitors : [];
      const activeSrc = opts.sourceId || merged.sourceId || "mon:0";

      this.localStream = new MediaStream(tracks);
      this.chatId = chatId;
      this.streaming = true;
      this.needKeyframe = true;
      this._decMode = "avcc";
      this._cfgMode = "";
      this._lastKeyframe = null;
      this._decFallbackTries = 0;
      this._forceSwDecoder = false;
      this.decodedFrames = 0;
      this.decodedAudioChunks = 0;
      this.curW = 0;
      this.curH = 0;
      this.streamInfo = {
        id: streamId,
        engine: isInt ? "interactive" : "dxgi",
        label: isInt ? `Interactive ${p.label} • ${fps} FPS` : `${p.label} • ${fps} FPS`,
        w,
        h,
        fps,
        bitrate,
        audioBitrate: merged.audioBitrate || 256,
        codec: merged.codec || "H264",
        contentHint: merged.contentHint || "motion",
        qualityMode: merged.qualityMode,
        nativeQuality: isNativeQuality,
        audio: !!merged.audio,
        monitors: this.hostMonitors,
        activeSourceId: activeSrc,
        interactive: intMeta
      };

      const res = await NS.Api.nativeHdStreamStart({
        sourceId: activeSrc,
        width: w,
        height: h,
        fps,
        bitrateKbps: bitrate,
        qualityMode: merged.qualityMode,
        nativeQuality: isNativeQuality,
        audio: !!merged.audio,
        showCursor: merged.showCursor !== false
      });

      if (!res || !res.ok || res.encoderOk === false) {
        const errCode = (res && res.error) ? ` (${res.error})` : "";
        await this.stopAll();
        throw new Error("Не удалось запустить нативный захват экрана" + errCode);
      }
      if (res.width > 0 && res.height > 0) {
        this.streamInfo.w = res.width;
        this.streamInfo.h = res.height;
      }
      if (res.fps > 0) {
        this.streamInfo.fps = res.fps;
      }
      if (isInt && intMeta) {
        await NS.Api.nativeInteractiveState({
          enabled: true,
          sourceId: activeSrc,
          allowKeyboard: intMeta.allowKeyboard,
          blockDangerous: intMeta.blockDangerousKeys,
          allowClipboard: intMeta.allowClipboard
        }).catch(() => {});
        this._syncInteractiveToOverlay();
      } else {
        await NS.Api.nativeInteractiveState({ enabled: false }).catch(() => {});
      }
      if (res.wsPort > 0) {
        this._connectBinaryWs(res.wsPort);
      }
      this._startKeepAlive();

      this._startStatsLoop();
      this.emit();
      return this.streamInfo;
    }

    async joinRemoteStream(chatId, myGuid, streamerGuid, hdInfo, userVol = 1.0, userMuted = false) {
      await this.stopViewing();
      this.chatId = chatId;
      this.viewing = true;
      this.viewingInfo = { streamerGuid, ...(hdInfo || {}) };
      this.viewerMasterVol = Math.max(0, Math.min(2.0, Number(this.prefs.streamVolume ?? 100) / 100));
      this.viewerUserVol = Math.max(0, Math.min(2.0, Number(userVol) ?? 1));
      this.viewerMuted = !!userMuted;
      this._viewerRetryCount = 0;
      this._viewerLastDecoded = 0;
      this._viewerStallSec = 0;
      this._viewerZeroDimSec = 0;

      this._openViewerPeer(chatId, myGuid, streamerGuid, hdInfo);
      this._startStatsLoop();
      await this._sendSignal(chatId, myGuid, streamerGuid, {
        id: hdInfo.id,
        t: "join"
      });
      let joinRetries = 0;
      this._viewerJoinRetryTimer = setInterval(() => {
        if (!this.viewing || !this.viewingInfo || this.viewingInfo.id !== hdInfo.id ||
            (this.viewingPeer && this.viewingPeer.remoteDescription) || joinRetries >= 8) {
          clearInterval(this._viewerJoinRetryTimer);
          this._viewerJoinRetryTimer = null;
          return;
        }
        joinRetries++;
        this._sendSignal(chatId, myGuid, streamerGuid, { id: hdInfo.id, t: "join" }).catch(() => {});
      }, 2500);
      this.emit();
    }

    _requestHostKeyframe() {
      if (!this.viewing || !this.viewingInfo) return;
      if (this.viewerSyncDc && this.viewerSyncDc.readyState === "open") {
        try {
          this.viewerSyncDc.send(JSON.stringify({ t: "kf" }));
          return;
        } catch {}
      }
      const now = Date.now();
      if (now - this._lastKfReqAt < 3000) return;
      this._lastKfReqAt = now;
      const myGuid = NS.Api.getMyGuid();
      if (this.chatId && myGuid && this.viewingInfo.streamerGuid) {
        this._sendSignal(this.chatId, myGuid, this.viewingInfo.streamerGuid, {
          id: this.viewingInfo.id,
          t: "kf"
        }).catch(() => {});
      }
    }

    _openViewerPeer(chatId, myGuid, streamerGuid, hdInfo) {
      if (this.viewingPeer) {
        try { this.viewingPeer.close(); } catch {}
        this.viewingPeer = null;
      }
      if (this.viewerCtrlDc) {
        try { this.viewerCtrlDc.close(); } catch {}
        this.viewerCtrlDc = null;
      }
      if (this.viewerCtrlFastDc) {
        try { this.viewerCtrlFastDc.close(); } catch {}
        this.viewerCtrlFastDc = null;
      }
      if (this.viewerSyncDc) {
        try { this.viewerSyncDc.close(); } catch {}
        this.viewerSyncDc = null;
      }
      this.viewerCtrlGranted = false;
      this.viewerCtrlActive = false;
      this.viewerCtrlAccessMode = "view_only";
      this.viewerCtrlAllowKb = false;
      this.viewerCtrlAllowClip = false;
      this.viewerCtrlRequested = false;
      this.hostMonitors = [];
      this.heldByViewer.clear();
      this._viewerPendingIce = [];
      this._viewerLastDecoded = 0;
      this._viewerStallSec = 0;
      this._viewerZeroDimSec = 0;
      const pc = new RTCPeerConnection(this._getIceConfig());
      this.viewingPeer = pc;
      this.remoteStream = new MediaStream();

      let iceBuf = [];
      let iceFlushTm = null;
      pc.onicecandidate = (e) => {
        if (!e.candidate) return;
        iceBuf.push(e.candidate.toJSON ? e.candidate.toJSON() : e.candidate);
        if (!iceFlushTm) {
          iceFlushTm = setTimeout(() => {
            iceFlushTm = null;
            if (!iceBuf.length || !this.viewing || pc !== this.viewingPeer) { iceBuf = []; return; }
            const batch = iceBuf.splice(0, iceBuf.length);
            this._sendSignal(chatId, myGuid, streamerGuid, { id: hdInfo.id, t: "ice-v", cs: batch }).catch(() => {});
          }, 150);
        }
      };

      pc.ontrack = (ev) => {
        try {
          if (ev.receiver) {
            const eng = this.viewingInfo && this.viewingInfo.engine;
            const isNat = !!(this.viewingInfo && this.viewingInfo.nativeQuality);
            const pdh = eng === "interactive" ? 0.04 : (isNat ? 0.08 : 0);
            const jbt = eng === "interactive" ? 0.02 : (isNat ? 0.06 : 0);
            if ("playoutDelayHint" in ev.receiver) ev.receiver.playoutDelayHint = pdh;
            if ("jitterBufferTarget" in ev.receiver) ev.receiver.jitterBufferTarget = jbt;
          }
        } catch {}
        if (this.remoteStream) {
          this.remoteStream.addTrack(ev.track);
        }
        ev.track.onunmute = () => {
          this._attachStreamIfMounted();
          if (this._attachedVideoEl) this._attachedVideoEl.play().catch(() => {});
        };
        this._attachStreamIfMounted();
        this._setupViewerAudioGain();
        this.emit();
      };
      pc.ondatachannel = (ev) => {
        if (!ev || !ev.channel) return;
        if (ev.channel.label === "kimerra-ctrl") {
          this._bindViewerCtrlDc(ev.channel);
        } else if (ev.channel.label === "kimerra-ctrl-fast") {
          ev.channel.binaryType = "arraybuffer";
          if (this.viewerCtrlFastDc && this.viewerCtrlFastDc !== ev.channel) {
            try { this.viewerCtrlFastDc.close(); } catch {}
          }
          this.viewerCtrlFastDc = ev.channel;
          ev.channel.onclose = () => {
            if (this.viewerCtrlFastDc === ev.channel) this.viewerCtrlFastDc = null;
          };
        } else if (ev.channel.label === "kimerra-sync") {
          this.viewerSyncDc = ev.channel;
          ev.channel.onclose = () => {
            if (this.viewerSyncDc === ev.channel) this.viewerSyncDc = null;
          };
        }
      };
      pc.oniceconnectionstatechange = () => {
        const st = pc.iceConnectionState;
        if (st === "connected" || st === "completed") {
          this._viewerRetryCount = 0;
          this._viewerStallSec = 0;
          if (this._viewerDisconnectTimer) { clearTimeout(this._viewerDisconnectTimer); this._viewerDisconnectTimer = null; }
          if (this._viewerRetryTimer) { clearTimeout(this._viewerRetryTimer); this._viewerRetryTimer = null; }
          this.stats.mode = "P2P LIVE";
        } else if (st === "disconnected") {
          this.stats.mode = "Переподкл...";
          if (!this._viewerDisconnectTimer) {
            this._viewerDisconnectTimer = setTimeout(() => {
              this._viewerDisconnectTimer = null;
              if (this.viewing && pc === this.viewingPeer && (pc.iceConnectionState === "disconnected" || pc.iceConnectionState === "failed")) {
                this._scheduleViewerReconnect();
              }
            }, 4000);
          }
        } else if (st === "failed") {
          this.stats.mode = "Повтор...";
          this._scheduleViewerReconnect();
        }
        this.emit();
      };
    }

    _scheduleViewerReconnect() {
      if (!this.viewing || !this.viewingInfo || this._viewerRetryTimer) return;
      this._viewerRetryCount++;
      const delay = Math.min(2000 + Math.min(this._viewerRetryCount - 1, 6) * 1000, 8000);
      const chId = this.chatId;
      const myGuid = NS.Api.getMyGuid();
      const info = this.viewingInfo;
      this._viewerRetryTimer = setTimeout(async () => {
        this._viewerRetryTimer = null;
        if (!this.viewing || !this.viewingInfo || this.viewingInfo.id !== info.id) return;
        this._openViewerPeer(chId, myGuid, info.streamerGuid, info);
        this.emit();
        await this._sendSignal(chId, myGuid, info.streamerGuid, { id: info.id, t: "join" }).catch(() => {});
      }, delay);
    }

    async stopViewing() {
      const had = this.viewing;
      const info = this.viewingInfo;
      const chId = this.chatId;
      this.viewing = false;
      this.viewingInfo = null;
      this._viewerRetryCount = 0;
      this._viewerPendingIce = [];
      this._viewerLastDecoded = 0;
      this._viewerStallSec = 0;
      this._viewerZeroDimSec = 0;
      if (this._viewerJoinRetryTimer) { clearInterval(this._viewerJoinRetryTimer); this._viewerJoinRetryTimer = null; }
      if (this._viewerDisconnectTimer) { clearTimeout(this._viewerDisconnectTimer); this._viewerDisconnectTimer = null; }
      if (this._viewerRetryTimer) { clearTimeout(this._viewerRetryTimer); this._viewerRetryTimer = null; }
      if (this.viewingPeer) {
        try { this.viewingPeer.close(); } catch {}
        this.viewingPeer = null;
      }
      if (this.viewerCtrlDc) {
        try { this.viewerCtrlDc.close(); } catch {}
        this.viewerCtrlDc = null;
      }
      if (this.viewerCtrlFastDc) {
        try { this.viewerCtrlFastDc.close(); } catch {}
        this.viewerCtrlFastDc = null;
      }
      if (this.viewerSyncDc) {
        try { this.viewerSyncDc.close(); } catch {}
        this.viewerSyncDc = null;
      }
      this.viewerCtrlGranted = false;
      this.viewerCtrlActive = false;
      this.viewerCtrlAccessMode = "view_only";
      this.viewerCtrlAllowKb = false;
      this.viewerCtrlAllowClip = false;
      this.viewerCtrlRequested = false;
      this.hostMonitors = [];
      this.heldByViewer.clear();
      if (this.remoteStream) {
        this.remoteStream.getTracks().forEach((t) => { try { t.stop(); } catch {} });
        this.remoteStream = null;
      }
      this._teardownAudioGain();
      this._stopStatsLoopIfIdle();
      if (had && info && chId && NS.Api.getMyGuid()) {
        this._sendSignal(chId, NS.Api.getMyGuid(), info.streamerGuid, { id: info.id, t: "bye" }).catch(() => {});
      }
      if (had) this.emit();
    }

    async stopAll() {
      const wasStreaming = this.streaming;
      const wasInt = !!(this.streamInfo && this.streamInfo.engine === "interactive");
      this.streaming = false;
      this.streamInfo = null;
      this._binWsPort = 0;
      if (this._binWsReconnectTimer) {
        clearTimeout(this._binWsReconnectTimer);
        this._binWsReconnectTimer = null;
      }
      this._hostLastFramesSent = 0;
      this._hostLastDecodedFrames = 0;
      this._hostStallSec = 0;
      for (const tm of this._hostDisconnectTimers.values()) clearTimeout(tm);
      this._hostDisconnectTimers.clear();
      for (const dc of this.ctrlChannels.values()) {
        try { dc.close(); } catch {}
      }
      this.ctrlChannels.clear();
      for (const dc of this.ctrlFastChannels.values()) {
        try { dc.close(); } catch {}
      }
      this.ctrlFastChannels.clear();
      this._stopKeepAlive();
      for (const dc of this.syncChannels.values()) {
        try { dc.close(); } catch {}
      }
      this.syncChannels.clear();
      this.grantedControllers.clear();
      this.pendingCtrlRequests.clear();
      this.remoteCursors.clear();
      this.controllerActivity.clear();
      this.hostMonitors = [];
      if (wasInt) {
        await NS.Api.nativeInteractiveState({ enabled: false }).catch(() => {});
        this._syncInteractiveToOverlay();
      }
      if (this._binWs) {
        try { this._binWs.close(); } catch {}
        this._binWs = null;
      }
      await NS.Api.nativeHdStreamStop().catch(() => {});

      for (const pc of this.viewerPeers.values()) {
        try { pc.close(); } catch {}
      }
      this.viewerPeers.clear();
      this._peerIceQueues.clear();

      try { if (this.videoDecoder && this.videoDecoder.state !== "closed") this.videoDecoder.close(); } catch {}
      this.videoDecoder = null;
      try { if (this.videoWriter) this.videoWriter.close().catch(() => {}); } catch {}
      try { if (this.audioWriter) this.audioWriter.close().catch(() => {}); } catch {}
      try { if (this.videoGen) this.videoGen.stop(); } catch {}
      try { if (this.audioGen) this.audioGen.stop(); } catch {}
      this.videoWriter = null;
      this.audioWriter = null;
      this.videoGen = null;
      this.audioGen = null;
      if (this.localStream) {
        this.localStream.getTracks().forEach((t) => { try { t.stop(); } catch {} });
        this.localStream = null;
      }

      await this.stopViewing();
      this._stopStatsLoopIfIdle();
      this.stats = { width: 0, height: 0, fps: 0, mbps: 0, rttMs: 0, codec: "", mode: "" };
      if (wasStreaming) this.emit();
    }

    _cleanupHostViewer(viewerGuid) {
      const tm = this._hostDisconnectTimers.get(viewerGuid);
      if (tm) { clearTimeout(tm); this._hostDisconnectTimers.delete(viewerGuid); }
      const pc = this.viewerPeers.get(viewerGuid);
      this.viewerPeers.delete(viewerGuid);
      this._peerIceQueues.delete(viewerGuid);
      const dc = this.ctrlChannels.get(viewerGuid);
      if (dc) { try { dc.close(); } catch {} this.ctrlChannels.delete(viewerGuid); }
      const fdc = this.ctrlFastChannels.get(viewerGuid);
      if (fdc) { try { fdc.close(); } catch {} this.ctrlFastChannels.delete(viewerGuid); }
      const sdc = this.syncChannels.get(viewerGuid);
      if (sdc) { try { sdc.close(); } catch {} this.syncChannels.delete(viewerGuid); }
      const wasCtrl = this.grantedControllers.delete(viewerGuid);
      const wasPending = this.pendingCtrlRequests.delete(viewerGuid);
      this.remoteCursors.delete(viewerGuid);
      this.controllerActivity.delete(viewerGuid);
      if (wasCtrl || wasPending) {
        if (wasCtrl) NS.Api.nativeInteractiveReleaseAll().catch(() => {});
        this._syncInteractiveToOverlay();
      }
      try { pc && pc.close(); } catch {}
      if (wasCtrl || wasPending) this.emit();
    }

    async handleSignal(chatId, fromGuid, payload) {
      if (!payload || !payload.t) return;
      const myGuid = NS.Api.getMyGuid();
      if (!myGuid || fromGuid === myGuid) return;
      if (payload.to && payload.to !== myGuid) return;

      if (payload.t === "join" && this.streaming && this.streamInfo && payload.id === this.streamInfo.id) {
        await this._handleViewerJoin(chatId, myGuid, fromGuid);
      } else if (payload.t === "kf" && this.streaming && this.streamInfo && payload.id === this.streamInfo.id) {
        await NS.Api.nativeHdKeyframe();
      } else if (payload.t === "answer" && this.streaming && this.viewerPeers.has(fromGuid)) {
        const pc = this.viewerPeers.get(fromGuid);
        if (pc && payload.sdp && pc.signalingState === "have-local-offer") {
          await pc.setRemoteDescription({ type: "answer", sdp: payload.sdp });
          const queued = this._peerIceQueues.get(fromGuid) || [];
          this._peerIceQueues.delete(fromGuid);
          for (const c of queued) { await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {}); }
          await this._tuneSenders(pc);
          await NS.Api.nativeHdKeyframe();
        }
      } else if (payload.t === "ice-v" && this.streaming && Array.isArray(payload.cs)) {
        const pc = this.viewerPeers.get(fromGuid);
        if (pc && pc.remoteDescription) {
          for (const c of payload.cs) { await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {}); }
        } else {
          const q = this._peerIceQueues.get(fromGuid) || [];
          q.push(...payload.cs);
          this._peerIceQueues.set(fromGuid, q);
        }
      } else if (payload.t === "bye" && this.viewerPeers.has(fromGuid)) {
        this._cleanupHostViewer(fromGuid);
      } else if (payload.t === "offer" && this.viewing && this.viewingInfo && payload.id === this.viewingInfo.id) {
        if (this._viewerJoinRetryTimer) { clearInterval(this._viewerJoinRetryTimer); this._viewerJoinRetryTimer = null; }
        const pc = this.viewingPeer;
        if (!pc || !payload.sdp) return;
        await pc.setRemoteDescription({ type: "offer", sdp: payload.sdp });
        const queued = this._viewerPendingIce.splice(0, this._viewerPendingIce.length);
        for (const c of queued) { await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {}); }
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        await this._waitIceGather(pc, 800);
        if (!this.viewing || this.viewingPeer !== pc || !this.viewingInfo) return;
        const vKbps = (this.viewingInfo && this.viewingInfo.bitrate) || this.prefs.bitrate || 15000;
        const aKbps = (this.viewingInfo && this.viewingInfo.audioBitrate) || this.prefs.audioBitrate || 256;
        const sdp = compactSdp(pc.localDescription ? pc.localDescription.sdp : ans.sdp, aKbps, vKbps);
        await this._sendSignal(chatId, myGuid, fromGuid, {
          id: this.viewingInfo.id,
          t: "answer",
          sdp
        });
      } else if (payload.t === "ice-s" && this.viewing && this.viewingInfo && payload.id === this.viewingInfo.id && Array.isArray(payload.cs)) {
        const pc = this.viewingPeer;
        if (pc && pc.remoteDescription) {
          for (const c of payload.cs) { await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {}); }
        } else {
          this._viewerPendingIce.push(...payload.cs);
        }
      }
    }

    async _handleViewerJoin(chatId, myGuid, viewerGuid) {
      this._cleanupHostViewer(viewerGuid);

      const pc = new RTCPeerConnection(this._getIceConfig());
      this.viewerPeers.set(viewerGuid, pc);

      let iceBuf = [];
      let iceFlushTm = null;
      pc.onicecandidate = (e) => {
        if (!e.candidate) return;
        iceBuf.push(e.candidate.toJSON ? e.candidate.toJSON() : e.candidate);
        if (!iceFlushTm) {
          iceFlushTm = setTimeout(() => {
            iceFlushTm = null;
            if (!iceBuf.length || !this.streaming || this.viewerPeers.get(viewerGuid) !== pc) { iceBuf = []; return; }
            const batch = iceBuf.splice(0, iceBuf.length);
            if (this.streamInfo) {
              this._sendSignal(chatId, myGuid, viewerGuid, { id: this.streamInfo.id, t: "ice-s", cs: batch }).catch(() => {});
            }
          }, 150);
        }
      };

      if (this.localStream) {
        for (const trk of this.localStream.getTracks()) {
          pc.addTrack(trk, this.localStream);
        }
      }
      try {
        const sdc = pc.createDataChannel("kimerra-sync", { ordered: true });
        this.syncChannels.set(viewerGuid, sdc);
        sdc.onmessage = (ev) => {
          try {
            const msg = JSON.parse(String(ev.data || ""));
            if (msg && msg.t === "kf" && this.streaming) {
              NS.Api.nativeHdKeyframe();
            }
          } catch {}
        };
        sdc.onclose = () => {
          if (this.syncChannels.get(viewerGuid) === sdc) this.syncChannels.delete(viewerGuid);
        };
      } catch {}
      if (this.streamInfo && this.streamInfo.engine === "interactive") {
        try {
          const dc = pc.createDataChannel("kimerra-ctrl", { ordered: true });
          this._bindHostCtrlDc(viewerGuid, dc);
        } catch {}
        try {
          const fastDc = pc.createDataChannel("kimerra-ctrl-fast", { ordered: false, maxRetransmits: 0 });
          this._bindHostFastCtrlDc(viewerGuid, fastDc);
        } catch {}
      }

      this._applyCodecPreference(pc);
      this._tuneSenders(pc);

      pc.oniceconnectionstatechange = () => {
        if (this.viewerPeers.get(viewerGuid) !== pc) return;
        const st = pc.iceConnectionState;
        if (st === "connected" || st === "completed") {
          const tm = this._hostDisconnectTimers.get(viewerGuid);
          if (tm) { clearTimeout(tm); this._hostDisconnectTimers.delete(viewerGuid); }
          this._tuneSenders(pc);
          NS.Api.nativeHdKeyframe();
        } else if (st === "disconnected") {
          if (!this._hostDisconnectTimers.has(viewerGuid)) {
            this._hostDisconnectTimers.set(viewerGuid, setTimeout(() => {
              this._hostDisconnectTimers.delete(viewerGuid);
              if (this.viewerPeers.get(viewerGuid) === pc &&
                  (pc.iceConnectionState === "disconnected" || pc.iceConnectionState === "failed" || pc.iceConnectionState === "closed")) {
                this._cleanupHostViewer(viewerGuid);
              }
            }, 10000));
          }
        } else if (st === "failed" || st === "closed") {
          this._cleanupHostViewer(viewerGuid);
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await this._waitIceGather(pc, 800);
      if (!this.streaming || this.viewerPeers.get(viewerGuid) !== pc || !this.streamInfo) return;
      const vKbps = this.streamInfo.bitrate || this.prefs.bitrate || 15000;
      const aKbps = this.streamInfo.audioBitrate || this.prefs.audioBitrate || 256;
      const sdp = compactSdp(pc.localDescription ? pc.localDescription.sdp : offer.sdp, aKbps, vKbps);
      await NS.Api.nativeHdKeyframe();
      await this._sendSignal(chatId, myGuid, viewerGuid, {
        id: this.streamInfo.id,
        t: "offer",
        sdp
      });
    }

    _applyCodecPreference(pc) {
      const pref = this.prefs.codec || "auto";
      if (pref === "auto" || typeof RTCRtpSender.getCapabilities !== "function") return;
      const mimeWant = "video/" + pref.toLowerCase();
      const caps = RTCRtpSender.getCapabilities("video");
      if (!caps || !caps.codecs) return;
      const sorted = [
        ...caps.codecs.filter((c) => c.mimeType.toLowerCase() === mimeWant),
        ...caps.codecs.filter((c) => c.mimeType.toLowerCase() !== mimeWant)
      ];
      for (const tr of pc.getTransceivers()) {
        if (tr.sender && tr.sender.track && tr.sender.track.kind === "video" && tr.setCodecPreferences) {
          try { tr.setCodecPreferences(sorted); } catch {}
        }
      }
    }

    async _tuneSenders(pc) {
      const si = this.streamInfo;
      const bps = ((si && si.bitrate) || Number(this.prefs.bitrate) || 15000) * 1000;
      const fps = Number((si && si.fps) || this.prefs.fps) === 30 ? 30 : 60;
      const aBps = ((si && si.audioBitrate) || Number(this.prefs.audioBitrate) || 256) * 1000;
      for (const sender of pc.getSenders()) {
        if (!sender.track) continue;
        try {
          const p = sender.getParameters() || {};
          if (!p.encodings || !p.encodings.length) p.encodings = [{}];
          if (sender.track.kind === "video") {
            p.encodings[0].maxBitrate = bps;
            p.encodings[0].maxFramerate = fps;
            p.encodings[0].scaleResolutionDownBy = 1.0;
            p.encodings[0].priority = "high";
            p.encodings[0].networkPriority = "high";
            p.degradationPreference = "maintain-resolution";
          } else if (sender.track.kind === "audio") {
            p.encodings[0].maxBitrate = aBps;
            p.encodings[0].priority = "high";
          }
          await sender.setParameters(p);
        } catch {}
      }
    }

    _waitIceGather(pc, maxMs) {
      if (pc.iceGatheringState === "complete") return Promise.resolve();
      return new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(tm);
          pc.removeEventListener("icegatheringstatechange", onCh);
          pc.removeEventListener("icecandidate", onCand);
          resolve();
        };
        const onCh = () => { if (pc.iceGatheringState === "complete") finish(); };
        const onCand = (e) => { if (!e.candidate) finish(); };
        const tm = setTimeout(finish, maxMs);
        pc.addEventListener("icegatheringstatechange", onCh);
        pc.addEventListener("icecandidate", onCand);
      });
    }

    async _sendSignal(chatId, fromGuid, toGuid, data) {
      if (this._signalSender) {
        await this._signalSender(chatId, { ...data, from: fromGuid, to: toGuid });
      }
    }

    attachVideoElement(videoEl) {
      this._attachedVideoEl = videoEl;
      if (!videoEl) return;
      const stream = this.getActiveStream();
      if (stream && videoEl.srcObject === stream && !videoEl.paused) {
        if (this.viewing) this._setupViewerAudioGain();
        return;
      }
      if (stream && videoEl.srcObject !== stream) {
        videoEl.srcObject = stream;
      }
      // Mute raw <video> playback: streamer shouldn't hear self-audio; viewer audio plays through WebAudio GainNode
      videoEl.muted = true;
      videoEl.play().catch(() => {});
      if (this.viewing) this._setupViewerAudioGain();
    }

    _attachStreamIfMounted() {
      if (this._attachedVideoEl) {
        this.attachVideoElement(this._attachedVideoEl);
      }
    }

    _setupViewerAudioGain() {
      if (!this.viewing || !this.remoteStream) return;
      const audioTracks = this.remoteStream.getAudioTracks();
      if (!audioTracks.length) return;
      try {
        if (!this.audioCtx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          this.audioCtx = new AC();
        }
        if (this.audioCtx && typeof this.audioCtx.onstatechange !== "function") {
          this.audioCtx.onstatechange = () => this._applyGain();
        }
        if (this.audioCtx.state === "suspended") {
          this.audioCtx.resume().then(() => this._applyGain()).catch(() => {});
        }
        if (this.audioSrc) { try { this.audioSrc.disconnect(); } catch {} }
        if (this.audioGain) { try { this.audioGain.disconnect(); } catch {} }

        const aOnly = new MediaStream([audioTracks[0]]);
        this.audioSrc = this.audioCtx.createMediaStreamSource(aOnly);
        this.audioGain = this.audioCtx.createGain();
        this.audioLimiter = this.audioCtx.createDynamicsCompressor();
        this.audioLimiter.threshold.value = -3;
        this.audioLimiter.ratio.value = 10;
        this.audioSrc.connect(this.audioGain);
        this.audioGain.connect(this.audioLimiter);
        this.audioLimiter.connect(this.audioCtx.destination);
        this._applyGain();
      } catch (err) {
        console.warn("[Kimerra HdRtc] AudioGain setup note:", err);
      }
    }

    _teardownAudioGain() {
      if (this.audioSrc) { try { this.audioSrc.disconnect(); } catch {} this.audioSrc = null; }
      if (this.audioGain) { try { this.audioGain.disconnect(); } catch {} this.audioGain = null; }
      if (this.audioLimiter) { try { this.audioLimiter.disconnect(); } catch {} this.audioLimiter = null; }
      if (this.audioCtx) { try { this.audioCtx.close(); } catch {} this.audioCtx = null; }
    }

    _applyGain() {
      const eff = this.viewerMuted ? 0 : Math.max(0, Math.min(2.5, this.viewerMasterVol * this.viewerUserVol));
      const ctxRunning = !!(this.audioGain && this.audioCtx && this.audioCtx.state === "running");
      if (this.audioGain && this.audioCtx) {
        this.audioGain.gain.setValueAtTime(eff, this.audioCtx.currentTime);
      }
      if (this._attachedVideoEl) {
        if (this.viewing && !ctxRunning) {
          this._attachedVideoEl.muted = (eff === 0);
          this._attachedVideoEl.volume = Math.min(1.0, eff);
        } else {
          this._attachedVideoEl.muted = true;
        }
      }
    }

    setViewerMasterVolume(vol01) {
      const clamped = Math.max(0, Math.min(2.0, Number(vol01) ?? 1));
      this.viewerMasterVol = clamped;
      this.prefs.streamVolume = Math.round(clamped * 100);
      if (this.prefs.viewer) this.prefs.viewer.streamVolume = this.prefs.streamVolume;
      localStorage.setItem("tc_hd_prefs_v9", JSON.stringify(this.prefs));
      this._applyGain();
    }

    setViewerUserVolume(streamerGuid, volPct, muted) {
      if (!this.viewing || !this.viewingInfo || this.viewingInfo.streamerGuid !== streamerGuid) return;
      this.viewerUserVol = Math.max(0, Math.min(2.0, (Number(volPct) ?? 100) / 100));
      this.viewerMuted = !!muted;
      this._applyGain();
    }

    async setSinkDevice(deviceId) {
      if (this.audioCtx && typeof this.audioCtx.setSinkId === "function" && deviceId) {
        try { await this.audioCtx.setSinkId(deviceId); } catch {}
      }
    }

    _startStatsLoop() {
      if (this._statsTimer) return;
      this._prevBytes = 0;
      this._prevStatsAt = Date.now();
      this._statsTimer = setInterval(async () => {
        if (this._statsBusy) return;
        this._statsBusy = true;
        try {
          if (!this.streaming && !this.viewing) {
            this._stopStatsLoopIfIdle();
            return;
          }
          const now = Date.now();
          let pruneAct = false;
          for (const [g, ts] of this.controllerActivity.entries()) {
            if (now - ts > 4500) {
              this.controllerActivity.delete(g);
              pruneAct = true;
            }
          }
          if (pruneAct) {
            this._syncInteractiveToOverlay();
            this.emit();
          }
          if (this.viewing && this.viewingPeer) {
          try {
            const pc = this.viewingPeer;
            const iceSt = pc.iceConnectionState;
            const rep = await pc.getStats();
            let width = 0, height = 0, fps = 0, bytes = 0, rttMs = 0, codec = "", framesDecoded = 0;
            rep.forEach((s) => {
              if (s.type === "inbound-rtp" && s.kind === "video") {
                width = s.frameWidth || width;
                height = s.frameHeight || height;
                fps = Math.round(s.framesPerSecond || fps);
                bytes = s.bytesReceived || bytes;
                framesDecoded = s.framesDecoded || framesDecoded;
                if (s.codecId && rep.get(s.codecId)) {
                  codec = String(rep.get(s.codecId).mimeType || "").replace("video/", "").toUpperCase();
                }
              }
              if (s.type === "candidate-pair" && s.state === "succeeded" && typeof s.currentRoundTripTime === "number") {
                rttMs = Math.round(s.currentRoundTripTime * 1000);
              }
            });
            const dt = Math.max(0.2, (now - this._prevStatsAt) / 1000);
            const mbps = this._prevBytes > 0 && bytes >= this._prevBytes
              ? Math.round(((bytes - this._prevBytes) * 8 / dt / 1e6) * 10) / 10
              : 0;
            this._prevBytes = bytes;
            this._prevStatsAt = now;

            // Viewer frozen-video / black-screen watchdog
            let modeLabel = (iceSt === "connected" || iceSt === "completed") ? "P2P LIVE" : (this.stats.mode || "Подключение...");
            if (iceSt === "connected" || iceSt === "completed") {
              if (framesDecoded > this._viewerLastDecoded) {
                this._viewerLastDecoded = framesDecoded;
                this._viewerStallSec = 0;
                this._viewerRetryCount = 0;
              } else {
                this._viewerStallSec++;
              }
              const el = this._attachedVideoEl;
              if (el && el.srcObject && el.videoWidth === 0) {
                this._viewerZeroDimSec++;
              } else {
                this._viewerZeroDimSec = 0;
              }
              if (this._viewerStallSec === 4 || this._viewerZeroDimSec === 4) {
                this._requestHostKeyframe();
                this._attachStreamIfMounted();
                if (el) el.play().catch(() => {});
                modeLabel = "Синхр. кадра...";
              } else if (this._viewerStallSec >= 9 || this._viewerZeroDimSec >= 9) {
                this._viewerStallSec = 0;
                this._viewerZeroDimSec = 0;
                modeLabel = "Восстановление...";
                this._scheduleViewerReconnect();
              }
            }
            this.stats = { width, height, fps, mbps, rttMs, codec: codec || "P2P", mode: modeLabel };
            this.emit();
          } catch {}
        } else if (this.streaming) {
          if ((!this._binWs || this._binWs.readyState >= WebSocket.CLOSING) && this._binWsPort > 0 && !this._binWsReconnectTimer) {
            this._connectBinaryWs(this._binWsPort, 0);
          }
          const st = await NS.Api.nativeHdStreamStatus();
          if (st && st.ok) {
            const fs = Number(st.framesSent || 0);
            if (fs > this._hostLastFramesSent && this.decodedFrames === this._hostLastDecodedFrames) {
              this._hostStallSec++;
              if (this._hostStallSec === 4) {
                NS.Api.nativeHdKeyframe();
              } else if (this._hostStallSec >= 7) {
                this._hostStallSec = 0;
                this._decFallbackTries = 0;
                this._advanceDecoderFallback(new Error("decoder_stall_watchdog"));
              }
            } else {
              this._hostStallSec = 0;
            }
            this._hostLastFramesSent = fs;
            this._hostLastDecodedFrames = this.decodedFrames;

            this.stats = {
              width: st.width || (this.streamInfo && this.streamInfo.w) || 0,
              height: st.height || (this.streamInfo && this.streamInfo.h) || 0,
              fps: st.fps || (this.streamInfo && this.streamInfo.fps) || 60,
              mbps: Math.round((((this.streamInfo && this.streamInfo.bitrate) || this.prefs.bitrate || 15000) / 1000) * 10) / 10,
              rttMs: 0,
              codec: (this.streamInfo && this.streamInfo.nativeQuality) ? "H264 VBR (Native)" : "H264 CBR",
              mode: `${st.captureMode || "DXGI"} • ${this.viewerPeers.size} зрит.`
            };
            this.emit();
          }
        }
        } finally {
          this._statsBusy = false;
        }
      }, 1000);
    }

    _stopStatsLoopIfIdle() {
      if (this._statsTimer && !this.streaming && !this.viewing) {
        clearInterval(this._statsTimer);
        this._statsTimer = null;
      }
    }

    compactSdp(sdp, audioKbps = 256, videoKbps = 15000) {
      return compactSdp(sdp, audioKbps, videoKbps);
    }

    _startKeepAlive() {
      this._stopKeepAlive();
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        const ctx = new AC();
        if (ctx.state === "suspended") ctx.resume().catch(() => {});
        const osc = ctx.createOscillator();
        osc.frequency.value = 18;
        const g = ctx.createGain();
        g.gain.value = 1e-5;
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start();
        this._keepAliveCtx = ctx;
        this._keepAliveOsc = osc;
        this._keepAliveGain = g;
      } catch {}
    }

    _stopKeepAlive() {
      try { if (this._keepAliveOsc) this._keepAliveOsc.stop(); } catch {}
      try { if (this._keepAliveGain) this._keepAliveGain.disconnect(); } catch {}
      try { if (this._keepAliveCtx) this._keepAliveCtx.close(); } catch {}
      this._keepAliveOsc = null;
      this._keepAliveGain = null;
      this._keepAliveCtx = null;
    }

    _encodeFastInput(evt) {
      if (!evt || !evt.t) return null;
      let op = 0, p1 = 0, p2 = 0;
      if (evt.t === "move") {
        op = 0x10;
      } else if (evt.t === "down" || evt.t === "up") {
        op = 0x11;
        p1 = evt.t === "down" ? 1 : 0;
        p2 = parseInt(evt.btn, 10) || 0;
      } else if (evt.t === "wheel") {
        op = 0x12;
        p1 = parseInt(evt.dy, 10) || 0;
      } else if (evt.t === "keydown" || evt.t === "keyup") {
        op = 0x13;
        p1 = evt.t === "keydown" ? 1 : 0;
        p2 = parseInt(evt.vk, 10) || 0;
        if (!p2) return null;
      } else {
        return null;
      }
      const ab = new ArrayBuffer(17);
      const dv = new DataView(ab);
      dv.setUint8(0, op);
      dv.setFloat32(1, Number(evt.nx) || 0, true);
      dv.setFloat32(5, Number(evt.ny) || 0, true);
      dv.setInt32(9, p1, true);
      dv.setInt32(13, p2, true);
      return ab;
    }

    _dispatchHostBinaryOrFallback(viewerGuid, ab) {
      if (!ab || ab.byteLength < 17) return;
      if (!this.streaming || !this.streamInfo || this.streamInfo.engine !== "interactive") return;
      if (!this.grantedControllers.has(viewerGuid)) return;
      const dv = new DataView(ab);
      const op = dv.getUint8(0);
      if (op < 0x10 || op > 0x13) return;
      const nx = dv.getFloat32(1, true);
      const ny = dv.getFloat32(5, true);
      const p1 = dv.getInt32(9, true);
      const p2 = dv.getInt32(13, true);
      const im = this.streamInfo.interactive || {};
      if (op === 0x13 && im.allowKeyboard === false) return;
      const now = Date.now();
      this._touchControllerActivity(viewerGuid);
      if (op !== 0x13 && im.showRemoteCursor !== false) {
        this.remoteCursors.set(viewerGuid, {
          nx: Math.max(0, Math.min(1, nx)),
          ny: Math.max(0, Math.min(1, ny)),
          clickAt: (op === 0x11 && p1 === 1) ? now : ((this.remoteCursors.get(viewerGuid) || {}).clickAt || 0),
          at: now
        });
        if (!this._cursorEmitRaf) {
          this._cursorEmitRaf = requestAnimationFrame(() => {
            this._cursorEmitRaf = 0;
            this.emit();
          });
        }
      }
      if (this._binWs && this._binWs.readyState === WebSocket.OPEN) {
        try {
          this._binWs.send(ab);
          return;
        } catch {}
      }
      let evt = null;
      if (op === 0x10) evt = { t: "move", nx, ny };
      else if (op === 0x11) evt = { t: p1 ? "down" : "up", nx, ny, btn: p2 };
      else if (op === 0x12) evt = { t: "wheel", nx, ny, dy: p1 };
      else if (op === 0x13) evt = { t: p1 ? "keydown" : "keyup", vk: p2 };
      if (evt) NS.Api.nativeInteractiveInput(evt).catch(() => {});
    }

    _bindHostFastCtrlDc(viewerGuid, dc) {
      const old = this.ctrlFastChannels.get(viewerGuid);
      if (old && old !== dc) { try { old.close(); } catch {} }
      dc.binaryType = "arraybuffer";
      this.ctrlFastChannels.set(viewerGuid, dc);
      dc.onmessage = (ev) => {
        if (ev.data instanceof ArrayBuffer) {
          this._dispatchHostBinaryOrFallback(viewerGuid, ev.data);
        } else if (ev.data && typeof ev.data.arrayBuffer === "function") {
          ev.data.arrayBuffer().then((ab) => this._dispatchHostBinaryOrFallback(viewerGuid, ab)).catch(() => {});
        }
      };
      dc.onclose = () => {
        if (this.ctrlFastChannels.get(viewerGuid) === dc) this.ctrlFastChannels.delete(viewerGuid);
      };
    }

    // ---------- Interactive Remote Control (RustDesk-style DataChannel) ----------
    _pushAclToViewer(viewerGuid) {
      const dc = this.ctrlChannels.get(viewerGuid);
      const im = (this.streamInfo && this.streamInfo.interactive) || {};
      if (!dc || dc.readyState !== "open") return;
      try {
        dc.send(JSON.stringify({
          t: "acl",
          accessMode: im.accessMode || "request",
          granted: this.grantedControllers.has(viewerGuid),
          allowKeyboard: im.allowKeyboard !== false,
          allowClipboard: !!im.allowClipboard,
          monitors: this.hostMonitors || [],
          activeSourceId: (this.streamInfo && this.streamInfo.activeSourceId) || "mon:0"
        }));
      } catch {}
    }

    _touchControllerActivity(viewerGuid) {
      if (!viewerGuid) return;
      const now = Date.now();
      const prev = this.controllerActivity.get(viewerGuid) || 0;
      this.controllerActivity.set(viewerGuid, now);
      if (now - prev >= 800) {
        this._syncInteractiveToOverlay();
        this.emit();
      }
    }

    _syncInteractiveToOverlay() {
      if (!NS.Api || typeof NS.Api.nativeOverlayInteractive !== "function") return;
      const isInt = !!(this.streaming && this.streamInfo && this.streamInfo.engine === "interactive");
      const nameOf = (g) => {
        try {
          const S = NS.Sync;
          const chId = this.chatId || (S && (S.voiceChannelId || S.activeChannelId)) || null;
          if (S && typeof S.getDisplayName === "function" && chId) {
            return S.getDisplayName(chId, g);
          }
          const u = NS.Api && typeof NS.Api.getUser === "function" ? NS.Api.getUser(g) : null;
          return (u && (u.display_name || u.public_name || u.nickname)) || String(g).slice(0, 8);
        } catch { return String(g).slice(0, 8); }
      };
      const palette = ["#5865f2", "#23a55a", "#eb459e", "#f0b232", "#00a8fc", "#c084fc"];
      const colorOf = (g) => {
        let h = 0;
        const s = String(g || "");
        for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
        return palette[Math.abs(h) % palette.length];
      };
      const now = Date.now();
      const reqs = isInt ? Array.from(this.pendingCtrlRequests).map((g) => ({ guid: g, name: nameOf(g) })) : [];
      const ctrls = isInt ? Array.from(this.grantedControllers).map((g) => ({
        guid: g,
        name: nameOf(g),
        color: colorOf(g),
        active: (now - (this.controllerActivity.get(g) || 0)) < 3500
      })) : [];
      NS.Api.nativeOverlayInteractive({ enabled: isInt, requests: reqs, controllers: ctrls }).catch(() => {});
    }

    _bindHostCtrlDc(viewerGuid, dc) {
      const old = this.ctrlChannels.get(viewerGuid);
      if (old && old !== dc) { try { old.close(); } catch {} }
      this.ctrlChannels.set(viewerGuid, dc);

      dc.onopen = () => {
        const im = (this.streamInfo && this.streamInfo.interactive) || {};
        if (im.accessMode === "open") {
          this.grantedControllers.add(viewerGuid);
          this.pendingCtrlRequests.delete(viewerGuid);
        }
        this._pushAclToViewer(viewerGuid);
        this._syncInteractiveToOverlay();
        this.emit();
      };

      dc.onmessage = (ev) => {
        let msg = null;
        try { msg = JSON.parse(String(ev.data || "")); } catch { return; }
        if (!msg || !msg.t || !this.streaming || !this.streamInfo || this.streamInfo.engine !== "interactive") return;
        const im = this.streamInfo.interactive || {};
        if (msg.t === "ctrl-req") {
          if (im.accessMode === "open") {
            this.grantedControllers.add(viewerGuid);
            this._pushAclToViewer(viewerGuid);
          } else if (im.accessMode === "request") {
            this.pendingCtrlRequests.add(viewerGuid);
            if (NS.Sounds && typeof NS.Sounds.notify === "function") NS.Sounds.notify();
            if (NS.UI && typeof NS.UI.toast === "function") {
              NS.UI.toast("Запрос на управление экраном", "info");
            }
          } else {
            this._pushAclToViewer(viewerGuid);
          }
          this._syncInteractiveToOverlay();
          this.emit();
          return;
        }
        if (msg.t === "switch-monitor" && msg.sourceId) {
          if (!this.grantedControllers.has(viewerGuid)) return;
          this.switchHostMonitor(msg.sourceId).catch(() => {});
          return;
        }
        if (msg.t === "clip" && typeof msg.text === "string") {
          if (!this.grantedControllers.has(viewerGuid) || !im.allowClipboard) return;
          NS.Api.nativeInteractiveInput({ t: "clip", text: msg.text }).catch(() => {});
          return;
        }
        if (msg.t === "clip-req") {
          if (!this.grantedControllers.has(viewerGuid) || !im.allowClipboard) return;
          NS.Api.nativeClipboardGet().then((txt) => {
            if (dc.readyState === "open") {
              dc.send(JSON.stringify({ t: "clip", text: String(txt || "") }));
            }
          }).catch(() => {});
          return;
        }
        if (msg.t === "input" && msg.evt) {
          if (!this.grantedControllers.has(viewerGuid)) return;
          const e = msg.evt;
          const now = Date.now();
          this._touchControllerActivity(viewerGuid);
          if (typeof e.nx === "number" && typeof e.ny === "number" && im.showRemoteCursor !== false) {
            this.remoteCursors.set(viewerGuid, {
              nx: Math.max(0, Math.min(1, e.nx)),
              ny: Math.max(0, Math.min(1, e.ny)),
              clickAt: e.t === "down" ? now : ((this.remoteCursors.get(viewerGuid) || {}).clickAt || 0),
              at: now
            });
            if (!this._cursorEmitRaf) {
              this._cursorEmitRaf = requestAnimationFrame(() => {
                this._cursorEmitRaf = 0;
                this.emit();
              });
            }
          }
          if ((e.t === "keydown" || e.t === "keyup" || e.t === "unicode" || e.t === "combo") && im.allowKeyboard === false) return;
          if (e.t === "clip" && !im.allowClipboard) return;
          const bin = this._encodeFastInput(e);
          if (bin && this._binWs && this._binWs.readyState === WebSocket.OPEN) {
            try {
              this._binWs.send(bin);
              return;
            } catch {}
          }
          NS.Api.nativeInteractiveInput(e).catch(() => {});
        }
      };

      dc.onclose = () => {
        if (this.ctrlChannels.get(viewerGuid) === dc) this.ctrlChannels.delete(viewerGuid);
        const was = this.grantedControllers.delete(viewerGuid);
        this.pendingCtrlRequests.delete(viewerGuid);
        this.remoteCursors.delete(viewerGuid);
        this.controllerActivity.delete(viewerGuid);
        if (was) NS.Api.nativeInteractiveReleaseAll().catch(() => {});
        this._syncInteractiveToOverlay();
        this.emit();
      };
    }

    _bindViewerCtrlDc(dc) {
      if (this.viewerCtrlDc && this.viewerCtrlDc !== dc) {
        try { this.viewerCtrlDc.close(); } catch {}
      }
      this.viewerCtrlDc = dc;
      this.viewerCtrlAccessMode = (this.viewingInfo && this.viewingInfo.interactive && this.viewingInfo.interactive.accessMode) || "request";
      this.hostMonitors = (this.viewingInfo && this.viewingInfo.monitors) || [];

      dc.onopen = () => {
        if (this.viewerCtrlAccessMode === "open") {
          this.viewerCtrlGranted = true;
          this.viewerCtrlActive = true;
          this.viewerCtrlRequested = false;
          this.emit();
          setTimeout(() => {
            const pv = document.getElementById("tc-hd-player");
            if (pv && typeof pv.focus === "function") pv.focus({ preventScroll: true });
          }, 50);
          if (NS.UI && typeof NS.UI.toast === "function") {
            NS.UI.toast("Управление активно (сразу) — Esc / Shift+Esc отпустить", "success");
          }
        }
      };

      dc.onmessage = (ev) => {
        let msg = null;
        try { msg = JSON.parse(String(ev.data || "")); } catch { return; }
        if (!msg || !msg.t) return;
        if (msg.t === "clip" && typeof msg.text === "string") {
          NS.Api.nativeClipboardSet(msg.text).catch(() => {});
          if (NS.UI && typeof NS.UI.toast === "function") NS.UI.toast("Буфер обмена хоста скопирован", "success");
          return;
        }
        if (msg.t !== "acl") return;
        this.viewerCtrlAccessMode = msg.accessMode || "request";
        const wasGranted = this.viewerCtrlGranted;
        this.viewerCtrlGranted = !!msg.granted;
        this.viewerCtrlAllowKb = !!msg.allowKeyboard;
        this.viewerCtrlAllowClip = !!msg.allowClipboard;
        if (Array.isArray(msg.monitors)) this.hostMonitors = msg.monitors;
        if (msg.activeSourceId && this.viewingInfo) this.viewingInfo.activeSourceId = msg.activeSourceId;
        if (!this.viewerCtrlGranted) {
          this.viewerCtrlActive = false;
        } else {
          this.viewerCtrlRequested = false;
          if (!wasGranted) {
            this.viewerCtrlActive = true;
            setTimeout(() => {
              const pv = document.getElementById("tc-hd-player");
              if (pv && typeof pv.focus === "function") pv.focus({ preventScroll: true });
            }, 50);
          }
        }
        this.emit();
      };

      dc.onclose = () => {
        if (this.viewerCtrlDc === dc) this.viewerCtrlDc = null;
        this.viewerCtrlGranted = false;
        this.viewerCtrlActive = false;
        this.heldByViewer.clear();
        this.emit();
      };
    }

    requestControl() {
      if (!this.viewing || !this.viewerCtrlDc || this.viewerCtrlDc.readyState !== "open") return false;
      this.viewerCtrlRequested = true;
      try {
        this.viewerCtrlDc.send(JSON.stringify({ t: "ctrl-req" }));
      } catch {
        return false;
      }
      this.emit();
      return true;
    }

    toggleViewerControlActive(force) {
      if (!this.viewerCtrlGranted) return false;
      this.viewerCtrlActive = (typeof force === "boolean") ? force : !this.viewerCtrlActive;
      if (!this.viewerCtrlActive) this.releaseAllViewerKeys();
      this.emit();
      return this.viewerCtrlActive;
    }

    releaseAllViewerKeys() {
      this.heldByViewer.clear();
      if (!this.viewerCtrlDc || this.viewerCtrlDc.readyState !== "open") return;
      try { this.viewerCtrlDc.send(JSON.stringify({ t: "input", evt: { t: "release-all" } })); } catch {}
    }

    sendInteractiveCombo(name) {
      if (!name) return false;
      return this.sendInteractiveInput({ t: "combo", name: String(name) });
    }

    sendInteractiveUnicode(text) {
      if (!text) return false;
      return this.sendInteractiveInput({ t: "unicode", text: String(text) });
    }

    sendClipboardToHost(text) {
      if (!this.viewing || !this.viewerCtrlGranted || !this.viewerCtrlAllowClip) return false;
      if (!this.viewerCtrlDc || this.viewerCtrlDc.readyState !== "open") return false;
      try {
        this.viewerCtrlDc.send(JSON.stringify({ t: "clip", text: String(text || "") }));
        return true;
      } catch { return false; }
    }

    requestHostClipboard() {
      if (!this.viewing || !this.viewerCtrlGranted || !this.viewerCtrlAllowClip) return false;
      if (!this.viewerCtrlDc || this.viewerCtrlDc.readyState !== "open") return false;
      try {
        this.viewerCtrlDc.send(JSON.stringify({ t: "clip-req" }));
        return true;
      } catch { return false; }
    }

    async switchHostMonitor(sourceId) {
      if (this.streaming && this.streamInfo) {
        const res = await NS.Api.nativeHdSwitchSource(sourceId);
        if (res && res.ok) {
          this.streamInfo.activeSourceId = sourceId;
          if (this.streamInfo.engine === "interactive") {
            const im = this.streamInfo.interactive || {};
            await NS.Api.nativeInteractiveState({
              enabled: true,
              sourceId,
              allowKeyboard: im.allowKeyboard !== false,
              blockDangerous: im.blockDangerousKeys !== false,
              allowClipboard: !!im.allowClipboard
            }).catch(() => {});
          }
          for (const g of this.ctrlChannels.keys()) this._pushAclToViewer(g);
          this.emit();
        }
        return res;
      }
      if (this.viewing && this.viewerCtrlGranted && this.viewerCtrlDc && this.viewerCtrlDc.readyState === "open") {
        try {
          this.viewerCtrlDc.send(JSON.stringify({ t: "switch-monitor", sourceId }));
          return { ok: true };
        } catch {}
      }
      return { ok: false };
    }

    setViewerViewMode(mode) {
      const m = (mode === "fill" || mode === "native") ? mode : "contain";
      this.viewerViewMode = m;
      this.updateEnginePrefs("interactive", { viewMode: m });
    }

    setViewerScalePct(pct) {
      const s = Math.max(50, Math.min(200, parseInt(pct, 10) || 100));
      this.viewerScalePct = s;
      this.updateEnginePrefs("interactive", { scalePct: s });
    }

    sendInteractiveInput(evt) {
      if (!this.viewing || !this.viewerCtrlGranted || !this.viewerCtrlActive) return false;
      if (evt && evt.t === "keydown" && evt.vk) this.heldByViewer.add(Number(evt.vk));
      else if (evt && evt.t === "keyup" && evt.vk) this.heldByViewer.delete(Number(evt.vk));
      else if (evt && evt.t === "release-all") this.heldByViewer.clear();
      if (evt && evt.t === "move" && this.viewerCtrlFastDc && this.viewerCtrlFastDc.readyState === "open") {
        const bin = this._encodeFastInput(evt);
        if (bin) {
          try {
            this.viewerCtrlFastDc.send(bin);
            return true;
          } catch {}
        }
      }
      if (!this.viewerCtrlDc || this.viewerCtrlDc.readyState !== "open") return false;
      try {
        this.viewerCtrlDc.send(JSON.stringify({ t: "input", evt }));
        return true;
      } catch {
        return false;
      }
    }

    grantController(viewerGuid) {
      if (!viewerGuid) return;
      this.pendingCtrlRequests.delete(viewerGuid);
      this.grantedControllers.add(viewerGuid);
      this._pushAclToViewer(viewerGuid);
      this._syncInteractiveToOverlay();
      this.emit();
    }

    denyController(viewerGuid) {
      if (!viewerGuid) return;
      this.pendingCtrlRequests.delete(viewerGuid);
      this.grantedControllers.delete(viewerGuid);
      this._pushAclToViewer(viewerGuid);
      this._syncInteractiveToOverlay();
      this.emit();
    }

    revokeController(viewerGuid) {
      if (!viewerGuid) return;
      this.pendingCtrlRequests.delete(viewerGuid);
      this.grantedControllers.delete(viewerGuid);
      this.remoteCursors.delete(viewerGuid);
      this.controllerActivity.delete(viewerGuid);
      this._pushAclToViewer(viewerGuid);
      NS.Api.nativeInteractiveReleaseAll().catch(() => {});
      this._syncInteractiveToOverlay();
      this.emit();
    }

    revokeAllControllers() {
      this.pendingCtrlRequests.clear();
      const guids = Array.from(this.grantedControllers);
      this.grantedControllers.clear();
      this.remoteCursors.clear();
      this.controllerActivity.clear();
      for (const g of guids) this._pushAclToViewer(g);
      for (const g of this.ctrlChannels.keys()) this._pushAclToViewer(g);
      NS.Api.nativeInteractiveReleaseAll().catch(() => {});
      this._syncInteractiveToOverlay();
      this.emit();
    }

    mapVideoClientToNorm(videoEl, clientX, clientY) {
      if (!videoEl) return null;
      const r = videoEl.getBoundingClientRect();
      if (!r || r.width <= 1 || r.height <= 1) return null;
      const vw = videoEl.videoWidth || r.width;
      const vh = videoEl.videoHeight || r.height;
      const fit = (videoEl.style && videoEl.style.objectFit) || getComputedStyle(videoEl).objectFit || "contain";
      let dispW = r.width, dispH = r.height, offX = 0, offY = 0;
      if (fit !== "fill" && fit !== "none") {
        const elemAspect = r.width / r.height;
        const vidAspect = vw / vh;
        if (vidAspect > elemAspect) {
          dispW = r.width;
          dispH = r.width / vidAspect;
          offY = (r.height - dispH) / 2;
        } else {
          dispH = r.height;
          dispW = r.height * vidAspect;
          offX = (r.width - dispW) / 2;
        }
      }
      const nx = (clientX - (r.left + offX)) / Math.max(1, dispW);
      const ny = (clientY - (r.top + offY)) / Math.max(1, dispH);
      return {
        nx: Math.max(0, Math.min(1, nx)),
        ny: Math.max(0, Math.min(1, ny))
      };
    }

    setInteractiveAccessMode(mode) {
      if (!this.streamInfo || this.streamInfo.engine !== "interactive" || !this.streamInfo.interactive) return;
      const norm = (mode === "open" || mode === "view_only") ? mode : "request";
      this.streamInfo.interactive.accessMode = norm;
      this.updateEnginePrefs("interactive", { accessMode: norm });
      if (norm === "view_only") {
        this.revokeAllControllers();
      } else if (norm === "open") {
        this.pendingCtrlRequests.clear();
        for (const g of this.ctrlChannels.keys()) {
          this.grantedControllers.add(g);
          this._pushAclToViewer(g);
        }
      } else {
        for (const g of this.ctrlChannels.keys()) this._pushAclToViewer(g);
      }
      this._syncInteractiveToOverlay();
      this.emit();
    }
  }

  NS.HdRtc = new HdRtcManager();
})();
