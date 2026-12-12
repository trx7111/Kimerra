(function () {
  "use strict";

  const NS = (window.Kimerra = window.TeleCord = window.YanTrixcord = window.Kimerra || window.TeleCord || {});

  const ACTIVITY_CATALOG = [
    {
      id: "whiteboard",
      icon: "🎨",
      name: "Whiteboard",
      nameEn: "Whiteboard",
      desc: "Бесконечный холст для рисования, картинок, стикеров, тир-листов и отправки в чат",
      descEn: "Infinite canvas with drawing, images, sticky notes, tier lists and Send-to-Chat PNG"
    },
    {
      id: "cinema",
      icon: "🎬",
      name: "Кинотеатр",
      nameEn: "Cinema",
      desc: "Совместный просмотр видео и стримов с общей перемоткой, паузой и режимом Danmaku",
      descEn: "Synced watch party (YouTube, Twitch, VK, Rutube, MP4) with floating Danmaku"
    },
    {
      id: "dj",
      icon: "🎧",
      name: "Диджей",
      nameEn: "DJ Deck",
      desc: "Общая музыкальная дека: очередь треков, эквалайзер и управление для модераторов",
      descEn: "Shared music deck with queue, spectrum bars and moderator playback controls"
    }
  ];

  const DANMAKU_STICKERS = ["🔥", "😂", "😱", "❤️", "💀", "👏", "🍿", "🚀", "👀", "⚡", "👑", "💯"];
  const DANMAKU_GIFS = [
    { id: "hype", label: "HYPE!", color: "#f59e0b", bg: "linear-gradient(90deg,#ea580c,#facc15)" },
    { id: "gg", label: "GG WP", color: "#22c55e", bg: "linear-gradient(90deg,#16a34a,#4ade80)" },
    { id: "rip", label: "F / RIP", color: "#ef4444", bg: "linear-gradient(90deg,#b91c1c,#f87171)" },
    { id: "wow", label: "OMG!!", color: "#38bdf8", bg: "linear-gradient(90deg,#0284c7,#38bdf8)" },
    { id: "pog", label: "POG", color: "#a855f7", bg: "linear-gradient(90deg,#7e22ce,#c084fc)" }
  ];

  const TIER_DEFAULTS = [
    { label: "S", color: "#ff7f7f" },
    { label: "A", color: "#ffbf7f" },
    { label: "B", color: "#ffdf7f" },
    { label: "C", color: "#bfff7f" },
    { label: "D", color: "#7fbfff" }
  ];

  function uid() {
    return "a" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function resolveMediaSource(rawInput) {
    let url = String(rawInput || "").trim();
    if (!url) return null;
    const iframeMatch = url.match(/<iframe[^>]+src=["']([^"']+)["']/i);
    if (iframeMatch && iframeMatch[1]) {
      url = iframeMatch[1].replace(/&amp;/g, "&").trim();
    }
    if (url.startsWith("//")) url = "https:" + url;
    if (!/^https?:\/\//i.test(url) && !/^data:audio\//i.test(url)) {
      if (/\./.test(url) && !/\s/.test(url)) url = "https://" + url;
      else return null;
    }

    if (/\.m3u8(\?.*)?$/i.test(url)) {
      return { kind: "hls", provider: "HLS", url, directUrl: url, embedUrl: url };
    }
    if (/^data:audio\//i.test(url) || /\.(mp4|webm|ogv|mov|m4v)(\?.*)?$/i.test(url)) {
      return { kind: "video", provider: "Video", url, directUrl: url, playUrl: url, embedUrl: url };
    }
    if (/\.(mp3|ogg|wav|flac|aac|m4a)(\?.*)?$/i.test(url)) {
      return { kind: "audio", provider: "Audio", url, directUrl: url, playUrl: url, embedUrl: url };
    }

    const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,15})/i);
    if (ytMatch && ytMatch[1]) {
      const id = ytMatch[1];
      return {
        kind: "youtube",
        provider: "YouTube",
        id,
        url,
        embedUrl: `https://www.youtube.com/embed/${encodeURIComponent(id)}?enablejsapi=1&rel=0&autoplay=1&playsinline=1`,
        altEmbedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?enablejsapi=1&rel=0&autoplay=1&playsinline=1`
      };
    }

    const twParents = (() => {
      const h = (typeof location !== "undefined" && location.hostname) || "";
      const list = ["telemost.yandex.ru", "yandex.ru", "127.0.0.1", "localhost"];
      if (h && !list.includes(h)) list.unshift(h);
      return list.map((x) => `parent=${encodeURIComponent(x)}`).join("&");
    })();

    const twClip = url.match(/clips\.twitch\.tv\/([A-Za-z0-9_-]+)/i);
    if (twClip && twClip[1]) {
      return {
        kind: "iframe",
        provider: "Twitch Clip",
        url,
        embedUrl: `https://clips.twitch.tv/embed?clip=${encodeURIComponent(twClip[1])}&${twParents}&autoplay=true`
      };
    }
    const twVod = url.match(/twitch\.tv\/videos\/(\d+)/i);
    if (twVod && twVod[1]) {
      return {
        kind: "iframe",
        provider: "Twitch VOD",
        url,
        embedUrl: `https://player.twitch.tv/?video=${encodeURIComponent(twVod[1])}&${twParents}&autoplay=true`
      };
    }
    const twCh = url.match(/twitch\.tv\/([A-Za-z0-9_]+)/i);
    if (twCh && twCh[1]) {
      return {
        kind: "iframe",
        provider: "Twitch",
        url,
        embedUrl: `https://player.twitch.tv/?channel=${encodeURIComponent(twCh[1])}&${twParents}&autoplay=true`
      };
    }

    const kickMatch = url.match(/kick\.com\/([A-Za-z0-9_-]+)/i);
    if (kickMatch && kickMatch[1]) {
      return { kind: "iframe", provider: "Kick", url, embedUrl: `https://player.kick.com/${encodeURIComponent(kickMatch[1])}` };
    }

    const rtMatch = url.match(/rutube\.ru\/(?:video\/(?:private\/)?|shorts\/|play\/embed\/)([a-zA-Z0-9]+)/i);
    if (rtMatch && rtMatch[1]) {
      const pm = url.match(/[?&]p=([A-Za-z0-9_-]+)/);
      return {
        kind: "iframe",
        provider: "Rutube",
        url,
        embedUrl: `https://rutube.ru/play/embed/${encodeURIComponent(rtMatch[1])}${pm ? `?p=${encodeURIComponent(pm[1])}` : ""}`
      };
    }

    const vkMatch = url.match(/(?:vk\.com|vkvideo\.ru)\/(?:[^#]*?(?:video|clip)|z=video)(-?\d+)_(\d+)/i);
    if (vkMatch) {
      return {
        kind: "iframe",
        provider: "VK Video",
        url,
        embedUrl: `https://vk.com/video_ext.php?oid=${encodeURIComponent(vkMatch[1])}&id=${encodeURIComponent(vkMatch[2])}&hd=2&autoplay=1`
      };
    }

    const okMatch = url.match(/ok\.ru\/(?:video|live)\/(\d+)/i);
    if (okMatch && okMatch[1]) {
      return { kind: "iframe", provider: "OK.ru", url, embedUrl: `https://ok.ru/videoembed/${encodeURIComponent(okMatch[1])}?autoplay=1` };
    }

    const vimeo = url.match(/vimeo\.com\/(?:video\/)?(\d+)/i);
    if (vimeo && vimeo[1]) {
      return { kind: "iframe", provider: "Vimeo", url, embedUrl: `https://player.vimeo.com/video/${vimeo[1]}?autoplay=1` };
    }

    const dmMatch = url.match(/(?:dailymotion\.com\/video\/|dai\.ly\/)([A-Za-z0-9]+)/i);
    if (dmMatch && dmMatch[1]) {
      return { kind: "iframe", provider: "Dailymotion", url, embedUrl: `https://www.dailymotion.com/embed/video/${encodeURIComponent(dmMatch[1])}?autoplay=1` };
    }

    const stMatch = url.match(/streamable\.com\/(?:e\/|o\/)?([A-Za-z0-9]+)/i);
    if (stMatch && stMatch[1]) {
      return { kind: "iframe", provider: "Streamable", url, embedUrl: `https://streamable.com/e/${encodeURIComponent(stMatch[1])}?autoplay=1` };
    }

    const kinMatch = url.match(/kinescope\.io\/(?:embed\/)?([A-Za-z0-9-]+)/i);
    if (kinMatch && kinMatch[1]) {
      return { kind: "iframe", provider: "Kinescope", url, embedUrl: `https://kinescope.io/embed/${encodeURIComponent(kinMatch[1])}` };
    }

    return { kind: "iframe", provider: "Web", url, embedUrl: url };
  }

  // ---- Shared media helpers (Cinema + DJ) ----
  const isLocalUrl = (u) => /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(String(u || ""));
  const serverNowMs = () => (NS.Api && typeof NS.Api.getServerNowMs === "function") ? NS.Api.getServerNowMs() : Date.now();

  // Removes machine-local (127.0.0.1 proxy) URLs before broadcasting media to peers: each
  // client resolves the stream through its OWN native proxy (signed CDN links are per-IP).
  function stripLocalMedia(m) {
    if (!m || typeof m !== "object") return m;
    const out = {};
    for (const [k, v] of Object.entries(m)) {
      if (typeof v === "string" && isLocalUrl(v)) continue;
      if (k === "__pending" || k === "qualities") continue;
      out[k] = v;
    }
    return out;
  }

  function b64ToBytes(b64) {
    const bin = atob(b64 || "");
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }

  // Last-resort playback path: pull the media through the native bridge (/api/media/chunk) in
  // 512 KB ranges and play it from a Blob URL. Works even if the page cannot reach the local
  // proxy port (CORS/CORP/CSP) or the CDN rejects the browser's request headers.
  function attachCdpBlobFallback(mediaEl, directUrl, referer, uaProfile, onFail) {
    if (!mediaEl || !directUrl || !NS.Api || typeof NS.Api.nativeMediaChunk !== "function") {
      if (onFail) onFail();
      return () => {};
    }
    let cancelled = false;
    let blobUrl = null;
    const parts = [];
    let pos = 0;
    let ctype = "video/mp4";
    let attachedBytes = 0;
    const MAX_BYTES = 600 * 1024 * 1024;
    const swapBlob = (final) => {
      if (cancelled) return;
      const resumeAt = mediaEl.currentTime || 0;
      const wasPlaying = !mediaEl.paused;
      const next = URL.createObjectURL(new Blob(parts, { type: ctype }));
      const prev = blobUrl;
      blobUrl = next;
      attachedBytes = pos;
      mediaEl.__tcBlobFallback = true;
      mediaEl.src = next;
      const onMeta = () => {
        mediaEl.removeEventListener("loadedmetadata", onMeta);
        try {
          if (resumeAt > 0) {
            mediaEl.__tcSuppressSeek = Date.now() + 2000;
            mediaEl.currentTime = resumeAt;
          }
        } catch (_) {}
        if (wasPlaying || mediaEl.autoplay) mediaEl.play().catch(() => {});
      };
      mediaEl.addEventListener("loadedmetadata", onMeta);
      if (prev) setTimeout(() => { try { URL.revokeObjectURL(prev); } catch (_) {} }, 4000);
      if (final) mediaEl.dataset.tcBlobComplete = "1";
    };
    (async () => {
      let fails = 0;
      while (!cancelled && pos < MAX_BYTES) {
        let r = null;
        try {
          r = await NS.Api.nativeMediaChunk({ url: directUrl, referer: referer || "", ua: uaProfile || "", start: pos, length: 524288 });
        } catch (_) { r = null; }
        if (cancelled) return;
        if (!r || !r.ok || (r.status && r.status >= 400)) {
          if (++fails >= 3) { if (!parts.length && onFail) onFail(); break; }
          await new Promise((res) => setTimeout(res, 400));
          continue;
        }
        fails = 0;
        if (r.contentType && /^(video|audio)\//i.test(r.contentType)) ctype = r.contentType.split(";")[0];
        const bytes = b64ToBytes(r.dataB64);
        if (bytes.length) { parts.push(bytes); pos += bytes.length; }
        const firstAttach = !blobUrl && pos >= 3 * 1024 * 1024;
        const growAttach = blobUrl && pos - attachedBytes >= 24 * 1024 * 1024 &&
          (mediaEl.paused || (mediaEl.duration && mediaEl.buffered.length && mediaEl.currentTime > mediaEl.buffered.end(mediaEl.buffered.length - 1) - 20));
        if (r.eof || !bytes.length) { swapBlob(true); break; }
        if (firstAttach || growAttach) swapBlob(false);
      }
    })();
    return () => {
      cancelled = true;
      if (blobUrl) { const u = blobUrl; setTimeout(() => { try { URL.revokeObjectURL(u); } catch (_) {} }, 1000); }
    };
  }

  // HLS: uses native HLS if available, otherwise loads hls.js (preferring our local MediaProxy /hls.js
  // endpoint backed by WinHTTP system proxy, with CDN fallbacks). Returns a destroy function.
  function attachHls(mediaEl, src, onFatal, onInst) {
    if (mediaEl.canPlayType("application/vnd.apple.mpegurl")) {
      mediaEl.src = src;
      return () => {};
    }
    let inst = null;
    let dead = false;
    const notifyInst = () => {
      if (!dead && inst && typeof onInst === "function") {
        try { onInst(inst); } catch (_) {}
      }
    };
    const start = () => {
      if (dead) return true;
      if (window.Hls && window.Hls.isSupported()) {
        inst = new window.Hls({ enableWorker: false, lowLatencyMode: true, maxBufferLength: 24 });
        inst.loadSource(src);
        inst.attachMedia(mediaEl);
        notifyInst();
        inst.on(window.Hls.Events.MANIFEST_PARSED, () => {
          notifyInst();
          mediaEl.play().catch(() => {});
        });
        if (window.Hls.Events.LEVEL_SWITCHED) inst.on(window.Hls.Events.LEVEL_SWITCHED, notifyInst);
        if (window.Hls.Events.AUDIO_TRACKS_UPDATED) inst.on(window.Hls.Events.AUDIO_TRACKS_UPDATED, notifyInst);
        if (window.Hls.Events.AUDIO_TRACK_SWITCHED) inst.on(window.Hls.Events.AUDIO_TRACK_SWITCHED, notifyInst);
        if (window.Hls.Events.SUBTITLE_TRACKS_UPDATED) inst.on(window.Hls.Events.SUBTITLE_TRACKS_UPDATED, notifyInst);
        if (window.Hls.Events.SUBTITLE_TRACK_SWITCH) inst.on(window.Hls.Events.SUBTITLE_TRACK_SWITCH, notifyInst);
        inst.on(window.Hls.Events.ERROR, (_, data) => {
          if (!data || !data.fatal) return;
          if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) { try { inst.recoverMediaError(); return; } catch (_) {} }
          if (onFatal) onFatal(data);
        });
        return true;
      }
      return false;
    };
    if (!start()) {
      const proxyPort = window.__TC_NATIVE__ && window.__TC_NATIVE__.mediaProxyPort;
      const cdns = [];
      if (proxyPort > 0) cdns.push(`http://127.0.0.1:${proxyPort}/hls.js`);
      cdns.push(
        "https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js",
        "https://unpkg.com/hls.js@1/dist/hls.min.js",
        "https://cdnjs.cloudflare.com/ajax/libs/hls.js/1.5.13/hls.min.js"
      );
      const tryCdn = (i) => {
        if (dead) return;
        if (window.Hls) { start(); return; }
        if (i >= cdns.length) { if (onFatal) onFatal({ details: "hls_script_failed" }); return; }
        const sc = document.createElement("script");
        sc.src = cdns[i];
        sc.onload = () => { if (!start()) tryCdn(i + 1); };
        sc.onerror = () => { sc.remove(); tryCdn(i + 1); };
        document.head.appendChild(sc);
      };
      tryCdn(0);
    }
    return () => {
      dead = true;
      if (inst) { try { inst.destroy(); } catch (_) {} inst = null; }
    };
  }

  const fmtTime = (sec) => {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${m}:${String(ss).padStart(2, "0")}`;
  };

  class ActivitiesEngine {
    constructor() {
      this.states = new Map(); // chatId -> { wb, cinema, dj }
      this.seenOps = new Set();
      this.listeners = new Set();
      try {
        this.mutedMap = JSON.parse(localStorage.getItem("tc_act_muted_v1") || "{}") || {};
      } catch {
        this.mutedMap = {};
      }
      this.danmakuEnabled = localStorage.getItem("tc_danmaku_enabled") !== "0";
      this.cinemaLocalVol = Math.max(0, Math.min(100, parseInt(localStorage.getItem("tc_cinema_vol") || "80", 10) || 80));
      this.djLocalVol = Math.max(0, Math.min(100, parseInt(localStorage.getItem("tc_dj_local_vol") || "75", 10) || 75));

      this._mounted = null; // { chatId, tab, container, cleanup }
      this._rtcSend = null;
      this._cinRuntime = null; // Persistent Cinema player across tab switches
      this.cinemaPrefQuality = localStorage.getItem("tc_cin_pref_q") || "auto";
      this._djResolvedCache = new Map();
      this._djHlsDestroy = null;
      this._djBlobCancel = null;
      this._djStallTimer = null;
      this._djCurKey = "";
      this._djActiveChatId = null;
      this._djStatus = { state: "idle", provider: "", error: "" };
      this._djLocalFiles = new Map();
      this._djOutPeers = new Map();
      this._djInPeer = null;
      this._djUiTick = null;
      this._djAudio = null;
      this._djCtx = null;
      this._djGain = null;
      this._djAnalyser = null;
      this._djSrcNode = null;
      this._djDsp = null;
      this._djConsoleOpen = localStorage.getItem("tc_dj_console_open") === "1";
      this._djTimer = null;
      this._imgCache = new Map();
      this._danmakuLaneCursor = 0;
    }

    setSignalSender(fn) {
      this._rtcSend = typeof fn === "function" ? fn : null;
    }

    calcCinPos(c) {
      if (!c) return 0;
      return Math.max(0, (Number(c.baseTimeSec) || 0) + (c.playing && c.updatedAtMs ? ((serverNowMs() - c.updatedAtMs) / 1000) * (c.rate || 1) : 0));
    }

    calcDjPos(d) {
      if (!d) return 0;
      return Math.max(0, (Number(d.baseTimeSec) || 0) + (d.playing && d.updatedAtMs ? (serverNowMs() - d.updatedAtMs) / 1000 : 0));
    }

    isCinemaActive(chatId) {
      const rt = this._cinRuntime;
      return !!(rt && rt.chatId === chatId && rt.url && rt.videoEl);
    }

    isCinemaPlayingInBg(chatId) {
      const rt = this._cinRuntime;
      if (!rt || rt.chatId !== chatId || !rt.url || !rt.videoEl) return false;
      const onCinTab = !!(this._mounted && this._mounted.chatId === chatId && this._mounted.tab === "cinema");
      return !onCinTab && !rt.videoEl.paused;
    }

    _ensureCinBgHost() {
      let host = document.getElementById("tc-cin-bg-host");
      if (!host) {
        host = document.createElement("div");
        host.id = "tc-cin-bg-host";
        host.style.cssText = "position:fixed;left:-9999px;top:-9999px;width:16px;height:9px;opacity:0.001;pointer-events:none;overflow:hidden;z-index:-1;";
        document.body.appendChild(host);
      }
      return host;
    }

    _stopCinemaPairAudio(rt) {
      if (!rt || !rt.audioEl) return;
      try { rt.audioEl.pause(); rt.audioEl.src = ""; rt.audioEl.remove(); } catch {}
      rt.audioEl = null;
      rt.pairedAudioSrc = "";
    }

    _stopCinemaRuntime(onlyChatId = null) {
      const rt = this._cinRuntime;
      if (!rt) return;
      if (onlyChatId && rt.chatId !== onlyChatId) return;
      this._cinRuntime = null;
      if (rt.syncTimer) { clearInterval(rt.syncTimer); rt.syncTimer = null; }
      if (rt.stallTimer) { clearTimeout(rt.stallTimer); rt.stallTimer = null; }
      if (rt.hlsDestroy) { try { rt.hlsDestroy(); } catch {} rt.hlsDestroy = null; }
      rt.hlsInst = null;
      if (rt.blobCancel) { try { rt.blobCancel(); } catch {} rt.blobCancel = null; }
      this._stopCinemaPairAudio(rt);
      if (rt.videoEl) {
        try {
          if (document.pictureInPictureElement === rt.videoEl) document.exitPictureInPicture().catch(() => {});
        } catch {}
        try { rt.videoEl.pause(); rt.videoEl.src = ""; rt.videoEl.remove(); } catch {}
        rt.videoEl = null;
      }
      this.emit();
    }

    stopChannelMedia(chatId) {
      if (!chatId) return;
      if (this._djActiveChatId === chatId) this._stopDjAudio();
      this._stopCinemaRuntime(chatId);
    }

    getCatalog() {
      return ACTIVITY_CATALOG.slice();
    }

    getCatalogItem(id) {
      return ACTIVITY_CATALOG.find((x) => x.id === id) || null;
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

    isMuted(chatId, actId) {
      if (!chatId || !actId) return false;
      return !!this.mutedMap[`${chatId}:${actId}`];
    }

    setMuted(chatId, actId, flag) {
      if (!chatId || !actId) return;
      const key = `${chatId}:${actId}`;
      if (flag) this.mutedMap[key] = true;
      else delete this.mutedMap[key];
      try { localStorage.setItem("tc_act_muted_v1", JSON.stringify(this.mutedMap)); } catch {}
      if (flag) {
        this._teardownRuntimeForTab(chatId, actId);
      }
      if (this._mounted && this._mounted.chatId === chatId && this._mounted.tab === actId) {
        this.mountTab(this._mounted.container, chatId, actId);
      }
      this.emit();
    }

    toggleMute(chatId, actId) {
      this.setMuted(chatId, actId, !this.isMuted(chatId, actId));
    }

    setDanmakuEnabled(flag) {
      this.danmakuEnabled = !!flag;
      try { localStorage.setItem("tc_danmaku_enabled", this.danmakuEnabled ? "1" : "0"); } catch {}
      const layer = document.querySelector("#tc-cin-danmaku");
      if (layer) {
        layer.style.display = this.danmakuEnabled ? "block" : "none";
        if (!this.danmakuEnabled) layer.innerHTML = "";
      }
      this.emit();
    }

    _teardownRuntimeForTab(chatId, actId) {
      if (actId === "dj") {
        this._stopDjAudio();
      } else if (actId === "cinema") {
        this._stopCinemaRuntime(chatId);
      }
      if (this._mounted && this._mounted.chatId === chatId && this._mounted.tab === actId && typeof this._mounted.cleanup === "function") {
        try { this._mounted.cleanup(); } catch {}
      }
    }

    _stopDjAudio() {
      if (this._djTimer) { clearInterval(this._djTimer); this._djTimer = null; }
      if (this._djStallTimer) { clearTimeout(this._djStallTimer); this._djStallTimer = null; }
      if (this._djHlsDestroy) { try { this._djHlsDestroy(); } catch {} this._djHlsDestroy = null; }
      if (this._djBlobCancel) { try { this._djBlobCancel(); } catch {} this._djBlobCancel = null; }
      this._djCurKey = "";
      this._djActiveChatId = null;
      this._djStatus = { state: "idle", provider: "", error: "" };
      if (this._djAudio) {
        try { this._djAudio.pause(); this._djAudio.src = ""; this._djAudio.remove(); } catch {}
        this._djAudio = null;
      }
      if (this._djOutPeers) {
        for (const ep of this._djOutPeers.values()) {
          try { ep.pc && ep.pc.close(); } catch {}
        }
        this._djOutPeers.clear();
      }
      if (this._djInPeer) {
        try { this._djInPeer.pc && this._djInPeer.pc.close(); } catch {}
        if (this._djInPeer.audioEl) {
          try { this._djInPeer.audioEl.pause(); this._djInPeer.audioEl.srcObject = null; this._djInPeer.audioEl.remove(); } catch {}
        }
        this._djInPeer = null;
      }
      if (this._djSrcNode) { try { this._djSrcNode.disconnect(); } catch {} this._djSrcNode = null; }
      if (this._djDsp) {
        try { this._djDsp.lfo && this._djDsp.lfo.stop(); } catch {}
        try { this._djDsp.outGain && this._djDsp.outGain.disconnect(); } catch {}
        this._djDsp = null;
      }
      if (this._djGain) { try { this._djGain.disconnect(); } catch {} this._djGain = null; }
      if (this._djAnalyser) { try { this._djAnalyser.disconnect(); } catch {} this._djAnalyser = null; }
      if (this._djCtx) { try { this._djCtx.close(); } catch {} this._djCtx = null; }
    }

    unmount() {
      if (this._mounted && typeof this._mounted.cleanup === "function") {
        try { this._mounted.cleanup(); } catch {}
      }
      this._mounted = null;
    }

    _defaultDjFx() {
      return {
        bpmPct: 100,
        keyLock: true,
        eqLow: 0,
        eqMid: 0,
        eqHigh: 0,
        killLow: false,
        killMid: false,
        killHigh: false,
        filter: 0,
        reverb: 0,
        echo: 0,
        pan8d: false,
        loopA: null,
        loopB: null,
        cues: [null, null, null]
      };
    }

    getState(chatId) {
      let s = this.states.get(chatId);
      if (!s) {
        s = {
          wb: { items: [], cursors: {}, undoStack: [], redoStack: [] },
          cinema: { url: "", title: "", media: null, playing: false, baseTimeSec: 0, updatedAtMs: 0, rate: 1, byName: "", queue: [] },
          dj: { queue: [], index: 0, playing: false, baseTimeSec: 0, updatedAtMs: 0, volume: 100, shuffle: false, loop: "all", fx: this._defaultDjFx() }
        };
        this.states.set(chatId, s);
      } else if (s.dj && !s.dj.fx) {
        s.dj.fx = this._defaultDjFx();
      }
      return s;
    }

    ingestMessages(chatId, actMsgs, view) {
      let changed = false;
      for (const am of actMsgs) {
        const d = am.data;
        if (!d || !d.tab) continue;
        const opKey = String(d.id || (am.msg && (am.msg.messageId || am.msg.timestamp)) || "");
        if (opKey && this.seenOps.has(opKey)) continue;
        if (opKey) this.seenOps.add(opKey);
        if (this._applyOp(chatId, d, am.fromGuid, view, true)) changed = true;
      }
      if (changed) {
        this.syncRoomPlayback(chatId);
        if (this._cinRuntime && this._cinRuntime.chatId === chatId) {
          this._syncCinemaRuntimeState(chatId);
        }
        if (this._mounted && this._mounted.chatId === chatId && typeof this._mounted.onSync === "function") {
          try { this._mounted.onSync(); } catch {}
        }
        this.emit();
      }
    }

    handleRtcSignal(chatId, fromGuid, pkt) {
      if (!pkt || pkt.kind !== "act") return;
      if (pkt.sub === "dj-rtc") {
        this._handleDjRtcSignal(chatId, fromGuid, pkt);
        return;
      }
      if (!pkt.op) return;
      const op = pkt.op;
      if (op.id && this.seenOps.has(op.id)) return;
      if (op.id) this.seenOps.add(op.id);
      const view = NS.Sync ? NS.Sync.getChannelView(chatId) : null;
      if (this._applyOp(chatId, op, fromGuid, view, false)) {
        if (op.tab === "dj") this.syncRoomPlayback(chatId);
        if (op.tab === "cinema" && this._cinRuntime && this._cinRuntime.chatId === chatId) {
          this._syncCinemaRuntimeState(chatId, op);
        }
        if (this._mounted && this._mounted.chatId === chatId && typeof this._mounted.onSync === "function") {
          try { this._mounted.onSync(op); } catch {}
        }
      }
    }

    async _sendOp(chatId, tab, opBody, persist = true) {
      const myGuid = NS.Api.getMyGuid();
      const sNow = Math.round(serverNowMs());
      const op = { id: uid(), tab, from: myGuid, ts: Date.now(), sts: sNow, ...opBody };
      this.seenOps.add(op.id);
      const view = NS.Sync ? NS.Sync.getChannelView(chatId) : null;
      this._applyOp(chatId, op, myGuid, view, false);
      if (tab === "dj") this.syncRoomPlayback(chatId);
      if (tab === "cinema" && this._cinRuntime && this._cinRuntime.chatId === chatId) {
        this._syncCinemaRuntimeState(chatId, op);
      }
      if (this._mounted && this._mounted.chatId === chatId && typeof this._mounted.onSync === "function") {
        try { this._mounted.onSync(op); } catch {}
      }
      if (persist && NS.Sync && typeof NS.Sync.sendActivityMessage === "function") {
        NS.Sync.sendActivityMessage(chatId, op).catch(() => {});
      }
      return op;
    }

    syncRoomPlayback(chatId) {
      if (!chatId) return;
      const inRoom = !!(NS.Sync && NS.Sync.voiceChannelId === chatId && NS.Sync.activeRoomId);
      const djMounted = !!(this._mounted && this._mounted.chatId === chatId && this._mounted.tab === "dj");
      if ((!inRoom && !djMounted) || this.isMuted(chatId, "dj")) {
        if (this._djActiveChatId === chatId) this._stopDjAudio();
        return;
      }
      const d = this.getState(chatId).dj;
      this._syncDjAudioElement(chatId, d);
    }

    _canControlDj(chatId, actorGuid, view) {
      const v = view || (NS.Sync ? NS.Sync.getChannelView(chatId) : null);
      if (!v || !actorGuid) return false;
      if (v.adminGuid && actorGuid === v.adminGuid) return true;
      if (v.memberRoles && v.memberRoles[actorGuid] === "moder") return true;
      return NS.Sync ? NS.Sync.isModerator(chatId, actorGuid) : false;
    }

    _applyOp(chatId, op, fromGuid, view, isHistorical = false) {
      const s = this.getState(chatId);
      const tab = op.tab;
      const now = Date.now();

      if (tab === "whiteboard") {
        const wb = s.wb;
        if (op.a === "add" && op.item && op.item.id) {
          if (!wb.items.some((x) => x.id === op.item.id)) {
            wb.items.push(op.item);
            return true;
          }
        } else if (op.a === "upd" && op.item && op.item.id) {
          const idx = wb.items.findIndex((x) => x.id === op.item.id);
          if (idx >= 0) wb.items[idx] = { ...wb.items[idx], ...op.item };
          else wb.items.push(op.item);
          return true;
        } else if (op.a === "del" && op.itemId) {
          const before = wb.items.length;
          wb.items = wb.items.filter((x) => x.id !== op.itemId);
          return wb.items.length !== before;
        } else if (op.a === "clear") {
          wb.items = [];
          return true;
        } else if (op.a === "cursor" && fromGuid && fromGuid !== NS.Api.getMyGuid()) {
          wb.cursors[fromGuid] = { x: op.x || 0, y: op.y || 0, name: op.name || "", color: op.color || "#5865f2", at: now };
          return true;
        }
        return false;
      }

      if (tab === "cinema") {
        const c = s.cinema;
        const opMs = Number(op.sts || op.ts || serverNowMs());
        if (op.a === "load" || op.a === "set") {
          const media = op.media || resolveMediaSource(op.url);
          if (!media) return false;
          c.url = op.url || media.url || "";
          c.title = op.title || media.provider || "Видео";
          c.media = media;
          c.playing = op.playing !== false;
          c.baseTimeSec = Number(op.t || 0) || 0;
          c.updatedAtMs = opMs;
          c.rate = Number(op.rate || 1) || 1;
          c.byName = op.byName || "";
          return true;
        } else if (op.a === "ctrl") {
          if (typeof op.playing === "boolean") c.playing = op.playing;
          if (typeof op.t === "number") c.baseTimeSec = Math.max(0, op.t);
          if (typeof op.rate === "number") c.rate = Math.max(0.25, Math.min(2.0, op.rate));
          c.updatedAtMs = opMs;
          return true;
        } else if (op.a === "stop") {
          c.url = "";
          c.title = "";
          c.media = null;
          c.playing = false;
          c.baseTimeSec = 0;
          c.updatedAtMs = opMs;
          this._stopCinemaRuntime(chatId);
          return true;
        } else if (op.a === "qadd" && op.url) {
          if (!c.queue.some((q) => q.id === op.qid)) {
            c.queue.push({ id: op.qid || uid(), url: op.url, title: op.title || op.url, byName: op.byName || "" });
            return true;
          }
        } else if (op.a === "qdel" && op.qid) {
          c.queue = c.queue.filter((q) => q.id !== op.qid);
          return true;
        } else if (op.a === "danmaku") {
          if (!isHistorical || now - (op.ts || 0) < 15000) {
            if (this._mounted && this._mounted.chatId === chatId && this._mounted.tab === "cinema" && !this.isMuted(chatId, "cinema")) {
              this._spawnDanmaku(op);
            }
          }
          return false;
        }
        return false;
      }

      if (tab === "dj") {
        const d = s.dj;
        const opMs = Number(op.sts || op.ts || serverNowMs());
        if (op.a === "add" && op.track && op.track.url) {
          if (!d.queue.some((t) => t.id === op.track.id)) {
            d.queue.push(op.track);
            if (d.queue.length === 1) {
              d.index = 0;
              if ((op.playing === true || op.autoPlay !== false) && !isHistorical) {
                d.playing = true;
                d.baseTimeSec = 0;
                d.updatedAtMs = opMs;
              }
            }
            return true;
          }
        } else if (op.a === "add_many" && Array.isArray(op.tracks)) {
          const wasEmpty = d.queue.length === 0;
          let added = 0;
          for (const tr of op.tracks) {
            if (!tr || !tr.id || !tr.url) continue;
            if (!d.queue.some((x) => x.id === tr.id)) {
              d.queue.push(tr);
              added++;
            }
          }
          if (d.queue.length > 250) d.queue.splice(250);
          if (added > 0 && wasEmpty) {
            d.index = 0;
            if ((op.playing === true || op.autoPlay !== false) && !isHistorical) {
              d.playing = true;
              d.baseTimeSec = 0;
              d.updatedAtMs = opMs;
            }
          }
          return added > 0;
        } else if (op.a === "clear") {
          const actor = fromGuid || op.from;
          if (actor && view && !this._canControlDj(chatId, actor, view)) return false;
          d.queue = [];
          d.index = 0;
          d.playing = false;
          d.baseTimeSec = 0;
          d.updatedAtMs = opMs;
          return true;
        } else if (op.a === "ctrl") {
          const actor = fromGuid || op.from;
          if (actor && view && !this._canControlDj(chatId, actor, view)) {
            return false;
          }
          const idxChanged = (typeof op.index === "number" && op.index >= 0 && op.index < d.queue.length && op.index !== d.index);
          if (typeof op.index === "number" && op.index >= 0 && op.index < d.queue.length) d.index = op.index;
          if (idxChanged && typeof op.t !== "number") d.baseTimeSec = 0;
          if (typeof op.playing === "boolean") {
            if (op.playing !== d.playing && typeof op.t !== "number") {
              d.baseTimeSec = this.calcDjPos(d);
            }
            d.playing = op.playing;
          }
          if (typeof op.t === "number") d.baseTimeSec = Math.max(0, op.t);
          if (typeof op.volume === "number") d.volume = Math.max(0, Math.min(100, op.volume));
          if (typeof op.shuffle === "boolean") d.shuffle = op.shuffle;
          if (typeof op.loop === "string") d.loop = op.loop;
          d.updatedAtMs = opMs;
          return true;
        } else if (op.a === "fx" && op.fx && typeof op.fx === "object") {
          const actor = fromGuid || op.from;
          if (actor && view && !this._canControlDj(chatId, actor, view)) return false;
          if (!d.fx) d.fx = this._defaultDjFx();
          const f = op.fx;
          if (typeof f.bpmPct === "number") d.fx.bpmPct = Math.max(50, Math.min(150, Math.round(f.bpmPct)));
          if (typeof f.keyLock === "boolean") d.fx.keyLock = f.keyLock;
          if (typeof f.eqLow === "number") d.fx.eqLow = Math.max(-18, Math.min(12, f.eqLow));
          if (typeof f.eqMid === "number") d.fx.eqMid = Math.max(-18, Math.min(12, f.eqMid));
          if (typeof f.eqHigh === "number") d.fx.eqHigh = Math.max(-18, Math.min(12, f.eqHigh));
          if (typeof f.killLow === "boolean") d.fx.killLow = f.killLow;
          if (typeof f.killMid === "boolean") d.fx.killMid = f.killMid;
          if (typeof f.killHigh === "boolean") d.fx.killHigh = f.killHigh;
          if (typeof f.filter === "number") d.fx.filter = Math.max(-100, Math.min(100, f.filter));
          if (typeof f.reverb === "number") d.fx.reverb = Math.max(0, Math.min(100, f.reverb));
          if (typeof f.echo === "number") d.fx.echo = Math.max(0, Math.min(100, f.echo));
          if (typeof f.pan8d === "boolean") d.fx.pan8d = f.pan8d;
          if (f.loopA !== undefined) d.fx.loopA = (typeof f.loopA === "number" && isFinite(f.loopA)) ? Math.max(0, f.loopA) : null;
          if (f.loopB !== undefined) d.fx.loopB = (typeof f.loopB === "number" && isFinite(f.loopB)) ? Math.max(0, f.loopB) : null;
          if (Array.isArray(f.cues)) d.fx.cues = [0, 1, 2].map((i) => (typeof f.cues[i] === "number" && isFinite(f.cues[i])) ? Math.max(0, f.cues[i]) : null);
          return true;
        } else if (op.a === "del" && op.tid) {
          const actor = fromGuid || op.from;
          if (actor && view && !this._canControlDj(chatId, actor, view)) return false;
          const idx = d.queue.findIndex((t) => t.id === op.tid);
          if (idx >= 0) {
            d.queue.splice(idx, 1);
            if (d.index >= d.queue.length) d.index = Math.max(0, d.queue.length - 1);
            if (d.queue.length === 0) d.playing = false;
            return true;
          }
        }
        return false;
      }
      return false;
    }

    mountTab(containerEl, chatId, tabId) {
      if (!containerEl || !chatId || !tabId) return;
      this.unmount();

      if (this.isMuted(chatId, tabId)) {
        const item = this.getCatalogItem(tabId);
        containerEl.innerHTML = `
          <div class="tc-act-muted-screen">
            <div style="font-size:38px">${item ? item.icon : "🔇"}</div>
            <div style="font-size:16px;font-weight:700;color:#fff">Вкладка «${esc(item ? item.name : tabId)}» заглушена</div>
            <div style="font-size:13px;color:var(--tc-text-muted);max-width:380px">
              Медиа, плеер и фоновые ресурсы этой вкладки отключены локально для вас.
            </div>
            <button type="button" class="tc-btn tc-btn-primary" id="tc-act-unmute-btn">Включить вкладку</button>
          </div>
        `;
        const ub = containerEl.querySelector("#tc-act-unmute-btn");
        if (ub) ub.onclick = () => this.setMuted(chatId, tabId, false);
        this._mounted = { chatId, tab: tabId, container: containerEl, cleanup: () => {}, onSync: () => {} };
        return;
      }

      if (tabId === "whiteboard") {
        this._mountWhiteboard(containerEl, chatId);
      } else if (tabId === "cinema") {
        this._mountCinema(containerEl, chatId);
      } else if (tabId === "dj") {
        this._mountDj(containerEl, chatId);
      }
    }

    // ==================== WHITEBOARD ====================
    _drawItemToCtx(ctx, item, isSelected = false) {
      if (!item) return;
      ctx.save();
      const baseAlpha = (typeof item.opacity === "number" && item.opacity >= 0.05 && item.opacity <= 1) ? item.opacity : 1;
      ctx.globalAlpha = baseAlpha;
      const lw = item.lw || 3;
      const clr = item.color || "#ffffff";
      if (item.type === "pen" || item.type === "hl") {
        const pts = item.pts || [];
        if (pts.length > 0) {
          ctx.beginPath();
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.strokeStyle = clr;
          ctx.lineWidth = item.type === "hl" ? Math.max(12, lw * 3) : lw;
          ctx.globalAlpha = item.type === "hl" ? Math.min(0.45, baseAlpha) : baseAlpha;
          ctx.moveTo(pts[0][0], pts[0][1]);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
          ctx.stroke();
        }
      } else if (item.type === "line" || item.type === "arrow") {
        ctx.beginPath();
        ctx.strokeStyle = clr;
        ctx.lineWidth = lw;
        ctx.lineCap = "round";
        ctx.moveTo(item.x, item.y);
        ctx.lineTo(item.x2, item.y2);
        ctx.stroke();
        if (item.type === "arrow") {
          const ang = Math.atan2(item.y2 - item.y, item.x2 - item.x);
          const head = Math.max(10, lw * 3.5);
          ctx.beginPath();
          ctx.moveTo(item.x2, item.y2);
          ctx.lineTo(item.x2 - head * Math.cos(ang - Math.PI / 6), item.y2 - head * Math.sin(ang - Math.PI / 6));
          ctx.lineTo(item.x2 - head * Math.cos(ang + Math.PI / 6), item.y2 - head * Math.sin(ang + Math.PI / 6));
          ctx.closePath();
          ctx.fillStyle = clr;
          ctx.fill();
        }
      } else if (item.type === "rect") {
        const rx = Math.min(item.x, item.x + item.w), ry = Math.min(item.y, item.y + item.h);
        const rw = Math.abs(item.w), rh = Math.abs(item.h);
        if (item.fill) {
          ctx.fillStyle = clr + "33";
          ctx.fillRect(rx, ry, rw, rh);
        }
        ctx.strokeStyle = clr;
        ctx.lineWidth = lw;
        ctx.strokeRect(rx, ry, rw, rh);
      } else if (item.type === "ellipse") {
        const cx = item.x + item.w / 2, cy = item.y + item.h / 2;
        const rx = Math.max(2, Math.abs(item.w) / 2), ry = Math.max(2, Math.abs(item.h) / 2);
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        if (item.fill) {
          ctx.fillStyle = clr + "33";
          ctx.fill();
        }
        ctx.strokeStyle = clr;
        ctx.lineWidth = lw;
        ctx.stroke();
      } else if (item.type === "text") {
        ctx.fillStyle = clr;
        ctx.font = `600 ${item.fs || 20}px Inter, Segoe UI, sans-serif`;
        ctx.textBaseline = "top";
        const lines = String(item.text || "").split("\n");
        lines.forEach((ln, idx) => ctx.fillText(ln, item.x, item.y + idx * ((item.fs || 20) * 1.25)));
      } else if (item.type === "sticky") {
        const w = item.w || 180, h = item.h || 120;
        ctx.fillStyle = item.bg || "#fef08a";
        ctx.strokeStyle = "rgba(0,0,0,0.25)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(item.x, item.y, w, h, 8);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#111827";
        ctx.font = "600 14px Inter, Segoe UI, sans-serif";
        ctx.textBaseline = "top";
        const words = String(item.text || "Заметка").split(" ");
        let line = "", yy = item.y + 12;
        for (const word of words) {
          const test = line ? line + " " + word : word;
          if (ctx.measureText(test).width > w - 22 && line) {
            ctx.fillText(line, item.x + 11, yy);
            line = word;
            yy += 18;
          } else line = test;
        }
        if (line) ctx.fillText(line, item.x + 11, yy);
      } else if (item.type === "img" && item.src) {
        let img = this._imgCache.get(item.src);
        if (!img) {
          img = new Image();
          img.onload = () => {
            if (this._mounted && this._mounted.tab === "whiteboard" && this._mounted.onSync) this._mounted.onSync();
          };
          img.src = item.src;
          this._imgCache.set(item.src, img);
        }
        if (img.complete && img.naturalWidth > 0) {
          ctx.drawImage(img, item.x, item.y, item.w || 220, item.h || 150);
        } else {
          ctx.strokeStyle = "#5865f2";
          ctx.strokeRect(item.x, item.y, item.w || 220, item.h || 150);
        }
      } else if (item.type === "tierlist") {
        const rows = Array.isArray(item.rows) ? item.rows : TIER_DEFAULTS.map((t) => ({ ...t, entries: [] }));
        const tw = item.w || 540, rowH = 58, lblW = 58;
        const th = rows.length * rowH;
        ctx.fillStyle = "#181a20";
        ctx.strokeStyle = "#3f434e";
        ctx.lineWidth = 2;
        ctx.fillRect(item.x, item.y, tw, th);
        ctx.strokeRect(item.x, item.y, tw, th);
        rows.forEach((row, rIdx) => {
          const ry = item.y + rIdx * rowH;
          ctx.fillStyle = row.color || "#ff7f7f";
          ctx.fillRect(item.x + 1, ry + 1, lblW - 2, rowH - 2);
          ctx.fillStyle = "#111";
          ctx.font = "800 18px Inter, Segoe UI, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(row.label || "?").slice(0, 4), item.x + lblW / 2, ry + rowH / 2);
          ctx.strokeStyle = "#2b2e38";
          ctx.beginPath();
          ctx.moveTo(item.x, ry + rowH);
          ctx.lineTo(item.x + tw, ry + rowH);
          ctx.stroke();

          let ex = item.x + lblW + 8;
          ctx.textAlign = "left";
          for (const ent of (row.entries || [])) {
            const ew = Math.min(120, Math.max(54, String(ent.label || "").length * 8 + 18));
            if (ex + ew > item.x + tw - 6) break;
            ctx.fillStyle = "#2b2f3a";
            ctx.strokeStyle = "#4b5263";
            ctx.beginPath();
            ctx.roundRect(ex, ry + 8, ew, rowH - 16, 6);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#f2f3f5";
            ctx.font = "600 12px Inter, Segoe UI, sans-serif";
            ctx.fillText(String(ent.label || "Item").slice(0, 14), ex + 8, ry + rowH / 2);
            ex += ew + 6;
          }
        });
      }

      if (isSelected) {
        const b = this._getItemBounds(item);
        if (b) {
          ctx.strokeStyle = "#5865f2";
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 4]);
          ctx.strokeRect(b.x - 4, b.y - 4, b.w + 8, b.h + 8);
        }
      }
      ctx.restore();
    }

    _getItemBounds(item) {
      if (!item) return null;
      if (item.type === "pen" || item.type === "hl") {
        const pts = item.pts || [];
        if (!pts.length) return null;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const [px, py] of pts) {
          if (px < x0) x0 = px; if (px > x1) x1 = px;
          if (py < y0) y0 = py; if (py > y1) y1 = py;
        }
        return { x: x0 - 6, y: y0 - 6, w: Math.max(16, x1 - x0 + 12), h: Math.max(16, y1 - y0 + 12) };
      }
      if (item.type === "line" || item.type === "arrow") {
        const x0 = Math.min(item.x, item.x2), y0 = Math.min(item.y, item.y2);
        return { x: x0 - 6, y: y0 - 6, w: Math.max(16, Math.abs(item.x2 - item.x) + 12), h: Math.max(16, Math.abs(item.y2 - item.y) + 12) };
      }
      if (item.type === "text") {
        const lines = String(item.text || "A").split("\n");
        const fs = item.fs || 20;
        const maxLen = Math.max(...lines.map((l) => l.length), 1);
        return { x: item.x, y: item.y, w: maxLen * fs * 0.62, h: lines.length * fs * 1.3 };
      }
      if (item.type === "tierlist") {
        const rows = Array.isArray(item.rows) ? item.rows : TIER_DEFAULTS;
        return { x: item.x, y: item.y, w: item.w || 540, h: rows.length * 58 };
      }
      const rx = Math.min(item.x || 0, (item.x || 0) + (item.w || 160));
      const ry = Math.min(item.y || 0, (item.y || 0) + (item.h || 100));
      return { x: rx, y: ry, w: Math.abs(item.w || 160), h: Math.abs(item.h || 100) };
    }

    async renderWhiteboardPngBlob(chatId) {
      const wb = this.getState(chatId).wb;
      const items = wb.items || [];
      let minX = 0, minY = 0, maxX = 960, maxY = 560;
      if (items.length > 0) {
        minX = Infinity; minY = Infinity; maxX = -Infinity; maxY = -Infinity;
        for (const it of items) {
          const b = this._getItemBounds(it);
          if (!b) continue;
          minX = Math.min(minX, b.x);
          minY = Math.min(minY, b.y);
          maxX = Math.max(maxX, b.x + b.w);
          maxY = Math.max(maxY, b.y + b.h);
        }
        if (!isFinite(minX)) { minX = 0; minY = 0; maxX = 960; maxY = 560; }
      }
      const pad = 28;
      const cw = Math.max(320, Math.min(2048, Math.ceil(maxX - minX + pad * 2)));
      const ch = Math.max(200, Math.min(2048, Math.ceil(maxY - minY + pad * 2)));
      const c = document.createElement("canvas");
      c.width = cw;
      c.height = ch;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#16181f";
      ctx.fillRect(0, 0, cw, ch);
      ctx.translate(-minX + pad, -minY + pad);
      for (const it of items) this._drawItemToCtx(ctx, it, false);
      return await new Promise((resolve) => c.toBlob((blob) => resolve(blob), "image/png"));
    }

    _mountWhiteboard(containerEl, chatId) {
      const s = this.getState(chatId);
      const wb = s.wb;
      let savedWbPrefs = {};
      try { savedWbPrefs = JSON.parse(localStorage.getItem("tc_wb_prefs_v1") || "{}") || {}; } catch {}
      let tool = savedWbPrefs.tool || "pen";
      let color = savedWbPrefs.color || "#ffffff";
      let lw = Math.max(2, Math.min(48, Number(savedWbPrefs.lw) || 4));
      let opacity = Math.max(0.1, Math.min(1, Number(savedWbPrefs.opacity) || 1));
      let fillShape = !!savedWbPrefs.fillShape;
      let showGrid = savedWbPrefs.showGrid !== false;
      let panX = 0, panY = 0, zoom = 1, vpInitialized = false;
      let prevCanvasW = 0, prevCanvasH = 0;
      let selectedId = null;
      let drawing = null;
      let panning = null;
      let dragMove = null;
      let transformMode = false;
      let transformBackup = null;
      let transformDrag = null; // { handle, wx0, wy0, origBounds, origItem }
      let spaceDown = false;
      let altDown = false;

      const saveWbPrefs = () => {
        try {
          localStorage.setItem("tc_wb_prefs_v1", JSON.stringify({ tool, color, lw, opacity, fillShape, showGrid }));
        } catch {}
      };

      const COLORS = ["#ffffff", "#111827", "#ef4444", "#f97316", "#f59e0b", "#22c55e", "#38bdf8", "#6366f1", "#ec4899"];
      const RAIL_TOOLS = [
        ["select", "↖", "Выбор / Перемещение (V)", "V"],
        ["hand", "✋", "Рука / Холст (H или Space)", "H"],
        ["pen", "✏️", "Кисть (B)", "B"],
        ["hl", "🖍️", "Маркер (M)", "M"],
        ["eraser", "🧹", "Ластик (E)", "E"],
        ["line", "╱", "Линия (L)", "L"],
        ["arrow", "↗", "Стрелка (A)", "A"],
        ["rect", "▢", "Прямоугольник (U)", "U"],
        ["ellipse", "◯", "Эллипс (O)", "O"],
        ["text", "T", "Текст (T)", "T"],
        ["sticky", "📝", "Стикер (N)", "N"],
        ["eyedropper", "💧", "Пипетка (I или Alt)", "I"],
        ["tierlist", "🏆", "Тир-лист (S/A/B/C/D)", ""],
        ["img", "🖼️", "Вставить картинку (или Ctrl+V)", ""]
      ];

      containerEl.innerHTML = `
        <div class="tc-wb-wrap">
          <div class="tc-wb-topbar">
            <div class="tc-wb-group">
              <div class="tc-wb-active-clr" id="tc-wb-active-swatch" style="background:${color}" title="Текущий цвет">
                <input id="tc-wb-clr-pick" type="color" value="${color}" title="Выбрать любой цвет"/>
              </div>
              <div class="tc-wb-palette">
                ${COLORS.map((c) => `<button type="button" class="tc-wb-swatch ${c === color ? "active" : ""}" data-wb-clr="${c}" style="background:${c}" title="${c}"></button>`).join("")}
              </div>
            </div>
            <div class="tc-wb-sep"></div>
            <div class="tc-wb-group">
              <span class="tc-wb-lbl">Размер:</span>
              <input id="tc-wb-lw" type="range" min="2" max="48" value="${lw}" title="Размер кисти ([ / ])" style="width:74px"/>
              <span id="tc-wb-lw-val" class="tc-wb-val">${lw}px</span>
              <span class="tc-wb-lbl" style="margin-left:4px">Прозр.:</span>
              <input id="tc-wb-op" type="range" min="15" max="100" value="${Math.round(opacity * 100)}" title="Непрозрачность" style="width:62px"/>
              <span id="tc-wb-op-val" class="tc-wb-val">${Math.round(opacity * 100)}%</span>
              <label class="tc-wb-chk" title="Заливка фигур">
                <input id="tc-wb-fill" type="checkbox" ${fillShape ? "checked" : ""}/><span>Заливка</span>
              </label>
            </div>
            <div class="tc-wb-sep"></div>
            <div class="tc-wb-group">
              <button type="button" class="tc-wb-btn" id="tc-wb-undo" title="Отменить (Ctrl+Z / Alt+Z)">↶</button>
              <button type="button" class="tc-wb-btn" id="tc-wb-redo" title="Повторить (Ctrl+Shift+Z / Ctrl+Y)">↷</button>
              <button type="button" class="tc-wb-btn" id="tc-wb-xform" title="Трансформация объекта (Ctrl+T)">⤢</button>
              <button type="button" class="tc-wb-btn" id="tc-wb-del" title="Удалить выбранное (Del)">🗑️</button>
              <button type="button" class="tc-wb-btn ${showGrid ? "active" : ""}" id="tc-wb-grid" title="Сетка холста">#</button>
              <button type="button" class="tc-wb-btn" id="tc-wb-reset-vp" title="Центрировать и 100% (Ctrl+0)">100%</button>
              <button type="button" class="tc-wb-btn" id="tc-wb-clear" title="Очистить всю доску">Очистить</button>
            </div>
            <div style="flex:1"></div>
            <div class="tc-wb-group">
              <button type="button" class="tc-btn tc-btn-ghost" id="tc-wb-save" style="height:26px;font-size:11.5px;padding:0 9px">💾 PNG</button>
              <button type="button" class="tc-btn tc-btn-primary" id="tc-wb-send-chat" style="height:26px;font-size:11.5px;padding:0 10px">💬 В чат</button>
            </div>
            <input id="tc-wb-img-file" type="file" accept="image/*" style="display:none"/>
          </div>

          <div class="tc-wb-workspace">
            <div class="tc-wb-rail tc-scroll">
              ${RAIL_TOOLS.map(([id, ico, tip, key]) => `
                <button type="button" class="tc-wb-rail-btn ${tool === id ? "active" : ""}" data-wb-tool="${id}" title="${esc(tip)}">
                  <span class="tc-wb-rail-ico">${ico}</span>
                  ${key ? `<span class="tc-wb-rail-key">${key}</span>` : ""}
                </button>
              `).join("")}
            </div>
            <div class="tc-wb-canvas-host" id="tc-wb-host">
              <canvas id="tc-wb-canvas"></canvas>
              <div id="tc-wb-xform-bar" class="tc-wb-xform-bar" style="display:none">
                <span>⤢ Трансформация (тяните углы/грани)</span>
                <button type="button" class="tc-btn tc-btn-success" id="tc-wb-xf-ok" style="height:24px;font-size:11px;padding:0 9px">✓ Enter</button>
                <button type="button" class="tc-btn tc-btn-ghost" id="tc-wb-xf-cancel" style="height:24px;font-size:11px;padding:0 9px">✕ Esc</button>
              </div>
              <div id="tc-wb-tier-bar" class="tc-wb-tier-bar" style="display:none"></div>
              <div class="tc-wb-hud-hint" id="tc-wb-hud-hint" data-tc-no-i18n="1">Space: рука • Alt: пипетка • Alt+Z: отмена • Ctrl+T: трансформ • [ ]: размер</div>
            </div>
          </div>
        </div>
      `;

      const canvas = containerEl.querySelector("#tc-wb-canvas");
      const host = containerEl.querySelector("#tc-wb-host");
      const tierBar = containerEl.querySelector("#tc-wb-tier-bar");
      const xformBar = containerEl.querySelector("#tc-wb-xform-bar");
      const resetVpBtn = containerEl.querySelector("#tc-wb-reset-vp");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });

      const cloneItem = (it) => JSON.parse(JSON.stringify(it));

      // Zoom-independent client -> canvas-local CSS px -> world coordinates
      const toCanvasPx = (clientX, clientY) => {
        const r = canvas.getBoundingClientRect();
        const sx = canvas.width / Math.max(1, r.width);
        const sy = canvas.height / Math.max(1, r.height);
        return [(clientX - r.left) * sx, (clientY - r.top) * sy];
      };
      const toWorld = (clientX, clientY) => {
        const [cx, cy] = toCanvasPx(clientX, clientY);
        return [(cx - panX) / zoom, (cy - panY) / zoom];
      };

      const updateCursor = () => {
        if (panning) canvas.style.cursor = "grabbing";
        else if (spaceDown || tool === "hand") canvas.style.cursor = "grab";
        else if (altDown || tool === "eyedropper") canvas.style.cursor = "crosshair";
        else if (tool === "select") canvas.style.cursor = "default";
        else if (tool === "text") canvas.style.cursor = "text";
        else canvas.style.cursor = "crosshair";
      };

      const setTool = (next) => {
        tool = next;
        if (next !== "select" && transformMode) commitTransform();
        containerEl.querySelectorAll("[data-wb-tool]").forEach((x) => x.classList.toggle("active", x.dataset.wbTool === tool));
        saveWbPrefs();
        updateCursor();
      };

      const setColor = (hex) => {
        color = hex;
        const pick = containerEl.querySelector("#tc-wb-clr-pick");
        const sw = containerEl.querySelector("#tc-wb-active-swatch");
        if (pick) pick.value = color;
        if (sw) sw.style.background = color;
        containerEl.querySelectorAll("[data-wb-clr]").forEach((x) => x.classList.toggle("active", x.dataset.wbClr.toLowerCase() === color.toLowerCase()));
        saveWbPrefs();
      };

      const setBrushSize = (val) => {
        lw = Math.max(2, Math.min(48, Math.round(val)));
        const sl = containerEl.querySelector("#tc-wb-lw");
        const vl = containerEl.querySelector("#tc-wb-lw-val");
        if (sl) sl.value = String(lw);
        if (vl) vl.textContent = `${lw}px`;
        saveWbPrefs();
      };

      const centerViewport = () => {
        const cw = Math.max(300, Math.round(host.clientWidth || 700));
        const ch = Math.max(220, Math.round(host.clientHeight || 480));
        zoom = 1;
        if (wb.items.length > 0) {
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          for (const it of wb.items) {
            const b = this._getItemBounds(it);
            if (!b) continue;
            minX = Math.min(minX, b.x); minY = Math.min(minY, b.y);
            maxX = Math.max(maxX, b.x + b.w); maxY = Math.max(maxY, b.y + b.h);
          }
          if (isFinite(minX)) {
            const bw = Math.max(100, maxX - minX);
            const bh = Math.max(100, maxY - minY);
            zoom = Math.max(0.25, Math.min(1.5, Math.min((cw - 80) / bw, (ch - 80) / bh, 1)));
            panX = cw / 2 - ((minX + maxX) / 2) * zoom;
            panY = ch / 2 - ((minY + maxY) / 2) * zoom;
            redraw();
            return;
          }
        }
        panX = Math.round(cw / 2);
        panY = Math.round(ch / 2);
        redraw();
      };

      const getTransformHandles = (b) => {
        if (!b) return [];
        const mx = b.x + b.w / 2, my = b.y + b.h / 2;
        return [
          { id: "nw", x: b.x, y: b.y },
          { id: "n", x: mx, y: b.y },
          { id: "ne", x: b.x + b.w, y: b.y },
          { id: "e", x: b.x + b.w, y: my },
          { id: "se", x: b.x + b.w, y: b.y + b.h },
          { id: "s", x: mx, y: b.y + b.h },
          { id: "sw", x: b.x, y: b.y + b.h },
          { id: "w", x: b.x, y: my }
        ];
      };

      const startTransform = () => {
        if (!selectedId && wb.items.length > 0) selectedId = wb.items[wb.items.length - 1].id;
        const sel = wb.items.find((x) => x.id === selectedId);
        if (!sel) {
          NS.UI && NS.UI.toast && NS.UI.toast("Выберите элемент для трансформации (Ctrl+T)", "info");
          return;
        }
        setTool("select");
        transformMode = true;
        transformBackup = cloneItem(sel);
        if (xformBar) xformBar.style.display = "flex";
        const xfBtn = containerEl.querySelector("#tc-wb-xform");
        if (xfBtn) xfBtn.classList.add("active");
        redraw();
      };

      const commitTransform = () => {
        if (!transformMode) return;
        const sel = wb.items.find((x) => x.id === selectedId);
        transformMode = false;
        transformBackup = null;
        transformDrag = null;
        if (xformBar) xformBar.style.display = "none";
        const xfBtn = containerEl.querySelector("#tc-wb-xform");
        if (xfBtn) xfBtn.classList.remove("active");
        if (sel) this._sendOp(chatId, "whiteboard", { a: "upd", item: sel });
        redraw();
      };

      const cancelTransform = () => {
        if (!transformMode) return;
        const idx = wb.items.findIndex((x) => x.id === selectedId);
        if (idx >= 0 && transformBackup) wb.items[idx] = transformBackup;
        transformMode = false;
        transformBackup = null;
        transformDrag = null;
        if (xformBar) xformBar.style.display = "none";
        const xfBtn = containerEl.querySelector("#tc-wb-xform");
        if (xfBtn) xfBtn.classList.remove("active");
        redraw();
      };

      const applyItemScaleFromBounds = (it, origItem, ob, nb) => {
        const sx = nb.w / Math.max(8, ob.w);
        const sy = nb.h / Math.max(8, ob.h);
        if (origItem.pts) {
          it.pts = origItem.pts.map(([px, py]) => [
            Math.round(nb.x + (px - ob.x) * sx),
            Math.round(nb.y + (py - ob.y) * sy)
          ]);
        } else if (it.type === "line" || it.type === "arrow") {
          it.x = Math.round(nb.x + (origItem.x - ob.x) * sx);
          it.y = Math.round(nb.y + (origItem.y - ob.y) * sy);
          it.x2 = Math.round(nb.x + (origItem.x2 - ob.x) * sx);
          it.y2 = Math.round(nb.y + (origItem.y2 - ob.y) * sy);
        } else if (it.type === "text") {
          it.x = Math.round(nb.x);
          it.y = Math.round(nb.y);
          it.fs = Math.max(10, Math.min(140, Math.round((origItem.fs || 20) * Math.max(sx, sy))));
        } else {
          it.x = Math.round(nb.x);
          it.y = Math.round(nb.y);
          it.w = Math.max(24, Math.round(nb.w));
          it.h = Math.max(24, Math.round(nb.h));
        }
      };

      const renderTierBar = () => {
        const sel = selectedId && wb.items.find((it) => it.id === selectedId && it.type === "tierlist");
        if (!sel) {
          tierBar.style.display = "none";
          return;
        }
        const rows = sel.rows || TIER_DEFAULTS;
        tierBar.style.display = "flex";
        tierBar.innerHTML = `
          <span style="font-size:11px;font-weight:700;color:#fff">🏆 Тир-лист:</span>
          <input id="tc-wb-tl-txt" class="tc-input" placeholder="Название элемента..." style="height:26px;font-size:12px;width:150px"/>
          <select id="tc-wb-tl-row" class="tc-input" style="height:26px;font-size:12px;width:78px;padding:0 6px">
            ${rows.map((r, i) => `<option value="${i}">${esc(r.label)}</option>`).join("")}
          </select>
          <button type="button" class="tc-btn tc-btn-primary" id="tc-wb-tl-add" style="height:26px;font-size:11px;padding:0 8px">+ Добавить</button>
        `;
        tierBar.querySelector("#tc-wb-tl-add").onclick = () => {
          const inp = tierBar.querySelector("#tc-wb-tl-txt");
          const rowIdx = parseInt(tierBar.querySelector("#tc-wb-tl-row").value, 10) || 0;
          const label = String(inp.value || "").trim();
          if (!label) return;
          inp.value = "";
          const copyRows = (sel.rows || []).map((r, i) => i === rowIdx
            ? { ...r, entries: [...(r.entries || []), { id: uid(), label }] }
            : r);
          sel.rows = copyRows;
          this._sendOp(chatId, "whiteboard", { a: "upd", item: sel });
          redraw();
        };
      };

      const redraw = () => {
        const cw = Math.max(300, Math.round(host.clientWidth || 700));
        const ch = Math.max(220, Math.round(host.clientHeight || 480));
        if (!vpInitialized) {
          vpInitialized = true;
          panX = Math.round(cw / 2);
          panY = Math.round(ch / 2);
          prevCanvasW = cw;
          prevCanvasH = ch;
        } else if (cw !== prevCanvasW || ch !== prevCanvasH) {
          panX += (cw - prevCanvasW) / 2;
          panY += (ch - prevCanvasH) / 2;
          prevCanvasW = cw;
          prevCanvasH = ch;
        }
        if (canvas.width !== cw || canvas.height !== ch) {
          canvas.width = cw;
          canvas.height = ch;
        }
        if (resetVpBtn) resetVpBtn.textContent = `${Math.round(zoom * 100)}%`;

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = "#16181f";
        ctx.fillRect(0, 0, cw, ch);

        // Centered dot grid + subtle origin guide
        if (showGrid) {
          const step = Math.max(14, 28 * zoom);
          const ox = ((panX % step) + step) % step;
          const oy = ((panY % step) + step) % step;
          ctx.fillStyle = "rgba(255,255,255,0.08)";
          for (let gx = ox; gx < cw; gx += step) {
            for (let gy = oy; gy < ch; gy += step) {
              ctx.fillRect(gx, gy, 1.5, 1.5);
            }
          }
          // Subtle center crosshair at world (0,0)
          ctx.strokeStyle = "rgba(99, 102, 241, 0.22)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(panX - 14, panY); ctx.lineTo(panX + 14, panY);
          ctx.moveTo(panX, panY - 14); ctx.lineTo(panX, panY + 14);
          ctx.stroke();
        }

        ctx.save();
        ctx.translate(panX, panY);
        ctx.scale(zoom, zoom);
        for (const it of wb.items) {
          this._drawItemToCtx(ctx, it, it.id === selectedId);
        }
        if (drawing) {
          this._drawItemToCtx(ctx, drawing, false);
        }

        // Photoshop-style Free Transform (Ctrl+T) handles on selected item
        if (transformMode && selectedId) {
          const sel = wb.items.find((x) => x.id === selectedId);
          const b = sel ? this._getItemBounds(sel) : null;
          if (b) {
            ctx.strokeStyle = "#38bdf8";
            ctx.lineWidth = 1.6 / zoom;
            ctx.setLineDash([]);
            ctx.strokeRect(b.x, b.y, b.w, b.h);
            const hs = 8 / zoom;
            for (const h of getTransformHandles(b)) {
              ctx.fillStyle = "#ffffff";
              ctx.strokeStyle = "#38bdf8";
              ctx.lineWidth = 1.5 / zoom;
              ctx.fillRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
              ctx.strokeRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
            }
          }
        }

        // Collaborator cursors
        const now = Date.now();
        for (const [g, cur] of Object.entries(wb.cursors || {})) {
          if (!cur || now - cur.at > 6000) continue;
          ctx.fillStyle = cur.color || "#5865f2";
          ctx.beginPath();
          ctx.arc(cur.x, cur.y, 5 / zoom, 0, Math.PI * 2);
          ctx.fill();
          if (cur.name) {
            ctx.font = `600 ${11 / zoom}px Inter, sans-serif`;
            ctx.fillText(cur.name, cur.x + 8 / zoom, cur.y - 4 / zoom);
          }
        }
        ctx.restore();
      };

      const sampleColorAtClient = (clientX, clientY) => {
        const [cx, cy] = toCanvasPx(clientX, clientY);
        const px = Math.max(0, Math.min(canvas.width - 1, Math.round(cx)));
        const py = Math.max(0, Math.min(canvas.height - 1, Math.round(cy)));
        try {
          const d = ctx.getImageData(px, py, 1, 1).data;
          const hex = "#" + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, "0")).join("");
          setColor(hex);
          NS.UI && NS.UI.toast && NS.UI.toast(`Цвет выбран: ${hex.toUpperCase()}`, "info");
        } catch {}
      };

      const insertImageSrc = async (srcOrFile) => {
        const imgEl = await NS.Api._loadImageElement(srcOrFile).catch(() => null);
        if (!imgEl) return;
        const maxSide = 480;
        const iw = imgEl.naturalWidth || imgEl.width || 240;
        const ih = imgEl.naturalHeight || imgEl.height || 180;
        const sc = Math.min(1, maxSide / Math.max(iw, ih));
        const c = document.createElement("canvas");
        c.width = Math.max(32, Math.round(iw * sc));
        c.height = Math.max(32, Math.round(ih * sc));
        c.getContext("2d").drawImage(imgEl, 0, 0, c.width, c.height);
        const dataUrl = c.toDataURL("image/jpeg", 0.78);
        const rw = Math.min(360, c.width), rh = Math.min(270, c.height);
        const cx = (canvas.width / 2 - panX) / zoom - rw / 2;
        const cy = (canvas.height / 2 - panY) / zoom - rh / 2;
        const item = { id: uid(), type: "img", x: Math.round(cx), y: Math.round(cy), w: rw, h: rh, src: dataUrl, opacity: 1 };
        wb.undoStack.push({ t: "add", id: item.id });
        wb.redoStack = [];
        selectedId = item.id;
        this._sendOp(chatId, "whiteboard", { a: "add", item });
        redraw();
      };

      containerEl.querySelectorAll("[data-wb-tool]").forEach((b) => {
        b.onclick = () => {
          const id = b.dataset.wbTool;
          if (id === "img") {
            containerEl.querySelector("#tc-wb-img-file").click();
            return;
          }
          if (id === "tierlist") {
            const tw = 540, th = TIER_DEFAULTS.length * 58;
            const wx = (canvas.width / 2 - panX) / zoom - tw / 2;
            const wy = (canvas.height / 2 - panY) / zoom - th / 2;
            const item = {
              id: uid(),
              type: "tierlist",
              x: Math.round(wx),
              y: Math.round(wy),
              w: tw,
              rows: TIER_DEFAULTS.map((t) => ({ label: t.label, color: t.color, entries: [] }))
            };
            wb.undoStack.push({ t: "add", id: item.id });
            wb.redoStack = [];
            selectedId = item.id;
            setTool("select");
            this._sendOp(chatId, "whiteboard", { a: "add", item });
            renderTierBar();
            redraw();
            return;
          }
          setTool(id);
        };
      });

      containerEl.querySelectorAll("[data-wb-clr]").forEach((b) => {
        b.onclick = () => setColor(b.dataset.wbClr);
      });
      containerEl.querySelector("#tc-wb-clr-pick").oninput = (e) => setColor(e.target.value);
      containerEl.querySelector("#tc-wb-lw").oninput = (e) => setBrushSize(parseInt(e.target.value, 10) || 4);
      containerEl.querySelector("#tc-wb-op").oninput = (e) => {
        const pct = Math.max(15, Math.min(100, parseInt(e.target.value, 10) || 100));
        opacity = pct / 100;
        const vEl = containerEl.querySelector("#tc-wb-op-val");
        if (vEl) vEl.textContent = `${pct}%`;
        saveWbPrefs();
      };
      containerEl.querySelector("#tc-wb-fill").onchange = (e) => { fillShape = !!e.target.checked; saveWbPrefs(); };
      containerEl.querySelector("#tc-wb-grid").onclick = (e) => {
        showGrid = !showGrid;
        e.currentTarget.classList.toggle("active", showGrid);
        saveWbPrefs();
        redraw();
      };
      containerEl.querySelector("#tc-wb-img-file").onchange = (e) => {
        const f = e.target.files && e.target.files[0];
        if (f) insertImageSrc(f);
        e.target.value = "";
      };

      const doUndo = () => {
        if (transformMode) { cancelTransform(); return; }
        const act = wb.undoStack.pop();
        if (!act) return;
        if (act.t === "add") {
          const item = wb.items.find((x) => x.id === act.id);
          if (item) {
            wb.redoStack.push({ t: "add", item });
            this._sendOp(chatId, "whiteboard", { a: "del", itemId: act.id });
          }
        }
        redraw();
      };
      const doRedo = () => {
        const act = wb.redoStack.pop();
        if (!act) return;
        if (act.t === "add" && act.item) {
          wb.undoStack.push({ t: "add", id: act.item.id });
          this._sendOp(chatId, "whiteboard", { a: "add", item: act.item });
        }
        redraw();
      };
      containerEl.querySelector("#tc-wb-undo").onclick = doUndo;
      containerEl.querySelector("#tc-wb-redo").onclick = doRedo;
      containerEl.querySelector("#tc-wb-xform").onclick = () => transformMode ? commitTransform() : startTransform();
      containerEl.querySelector("#tc-wb-xf-ok").onclick = commitTransform;
      containerEl.querySelector("#tc-wb-xf-cancel").onclick = cancelTransform;
      containerEl.querySelector("#tc-wb-del").onclick = () => {
        if (!selectedId) return;
        if (transformMode) cancelTransform();
        this._sendOp(chatId, "whiteboard", { a: "del", itemId: selectedId });
        selectedId = null;
        renderTierBar();
        redraw();
      };
      containerEl.querySelector("#tc-wb-clear").onclick = () => {
        if (transformMode) cancelTransform();
        this._sendOp(chatId, "whiteboard", { a: "clear" });
        selectedId = null;
        renderTierBar();
        redraw();
      };
      containerEl.querySelector("#tc-wb-reset-vp").onclick = centerViewport;

      containerEl.querySelector("#tc-wb-save").onclick = async () => {
        const blob = await this.renderWhiteboardPngBlob(chatId);
        if (!blob) return;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `kimerra-whiteboard-${Date.now()}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        NS.UI && NS.UI.toast("Whiteboard сохранён в PNG", "success");
      };

      containerEl.querySelector("#tc-wb-send-chat").onclick = async () => {
        const btn = containerEl.querySelector("#tc-wb-send-chat");
        btn.disabled = true;
        try {
          const blob = await this.renderWhiteboardPngBlob(chatId);
          if (!blob) throw new Error("Не удалось сформировать PNG");
          const r = await NS.Api.sendImageToChat(chatId, blob, `whiteboard-${Date.now()}.png`);
          if (r && r.method === "clipboard") {
            NS.UI && NS.UI.toast("Картинка скопирована в буфер — нажмите Ctrl+V в чате", "info");
          } else {
            NS.UI && NS.UI.toast("Картинка отправлена в чат!", "success");
          }
        } catch (err) {
          NS.UI && NS.UI.toast((err && err.message) || "Ошибка отправки", "error");
        } finally {
          btn.disabled = false;
        }
      };

      canvas.onmousedown = (e) => {
        const [cx, cy] = toCanvasPx(e.clientX, e.clientY);
        const [wx, wy] = [(cx - panX) / zoom, (cy - panY) / zoom];

        // Photoshop Alt-click or Eyedropper picks pixel color instantly
        if (tool === "eyedropper" || (altDown && e.button === 0 && !spaceDown)) {
          sampleColorAtClient(e.clientX, e.clientY);
          return;
        }
        if (e.button === 1 || tool === "hand" || spaceDown) {
          panning = { sx: cx, sy: cy, ox: panX, oy: panY };
          updateCursor();
          return;
        }
        // Free Transform handles check
        if (transformMode && selectedId) {
          const sel = wb.items.find((x) => x.id === selectedId);
          const b = sel ? this._getItemBounds(sel) : null;
          if (sel && b) {
            const tol = 11 / zoom;
            const hHit = getTransformHandles(b).find((h) => Math.abs(wx - h.x) <= tol && Math.abs(wy - h.y) <= tol);
            if (hHit) {
              transformDrag = { handle: hHit.id, wx0: wx, wy0: wy, origBounds: { ...b }, origItem: cloneItem(sel), item: sel };
              return;
            }
            if (wx >= b.x && wx <= b.x + b.w && wy >= b.y && wy <= b.y + b.h) {
              dragMove = { item: sel, wx0: wx, wy0: wy, origX: sel.x || 0, origY: sel.y || 0, origX2: sel.x2 || 0, origY2: sel.y2 || 0, origPts: sel.pts ? sel.pts.map((p) => [...p]) : null };
              return;
            }
            commitTransform();
          }
        }
        if (tool === "select") {
          const hit = wb.items.slice().reverse().find((it) => {
            const b = this._getItemBounds(it);
            return b && wx >= b.x && wx <= b.x + b.w && wy >= b.y && wy <= b.y + b.h;
          });
          selectedId = hit ? hit.id : null;
          renderTierBar();
          if (hit) {
            dragMove = { item: hit, wx0: wx, wy0: wy, origX: hit.x || 0, origY: hit.y || 0, origX2: hit.x2 || 0, origY2: hit.y2 || 0, origPts: hit.pts ? hit.pts.map((p) => [...p]) : null };
          }
          redraw();
          return;
        }
        if (tool === "eraser") {
          const hit = wb.items.slice().reverse().find((it) => {
            const b = this._getItemBounds(it);
            return b && wx >= b.x && wx <= b.x + b.w && wy >= b.y && wy <= b.y + b.h;
          });
          if (hit) this._sendOp(chatId, "whiteboard", { a: "del", itemId: hit.id });
          redraw();
          return;
        }
        if (tool === "text" || tool === "sticky") {
          const txt = typeof window.prompt === "function"
            ? window.prompt(tool === "sticky" ? "Текст стикера:" : "Введите текст:", tool === "sticky" ? "Заметка" : "Текст")
            : "Текст";
          if (!txt) return;
          const item = tool === "sticky"
            ? { id: uid(), type: "sticky", x: Math.round(wx), y: Math.round(wy), w: 180, h: 120, bg: "#fef08a", text: txt, opacity }
            : { id: uid(), type: "text", x: Math.round(wx), y: Math.round(wy), color, fs: Math.max(16, lw * 3), text: txt, opacity };
          wb.undoStack.push({ t: "add", id: item.id });
          wb.redoStack = [];
          this._sendOp(chatId, "whiteboard", { a: "add", item });
          redraw();
          return;
        }
        if (tool === "pen" || tool === "hl") {
          drawing = { id: uid(), type: tool, color, lw, opacity: tool === "hl" ? Math.min(0.45, opacity) : opacity, pts: [[Math.round(wx), Math.round(wy)]] };
        } else if (tool === "line" || tool === "arrow") {
          drawing = { id: uid(), type: tool, color, lw, opacity, x: wx, y: wy, x2: wx, y2: wy };
        } else if (tool === "rect" || tool === "ellipse") {
          drawing = { id: uid(), type: tool, color, lw, opacity, fill: fillShape, x: wx, y: wy, w: 0, h: 0 };
        }
      };

      const onWinMove = (e) => {
        const [cx, cy] = toCanvasPx(e.clientX, e.clientY);
        if (panning) {
          panX = panning.ox + (cx - panning.sx);
          panY = panning.oy + (cy - panning.sy);
          redraw();
          return;
        }
        const [wx, wy] = [(cx - panX) / zoom, (cy - panY) / zoom];
        if (transformDrag) {
          const { handle, wx0, wy0, origBounds: ob, origItem, item } = transformDrag;
          const dx = wx - wx0, dy = wy - wy0;
          let nx = ob.x, ny = ob.y, nw = ob.w, nh = ob.h;
          if (handle.includes("e")) nw = Math.max(20, ob.w + dx);
          if (handle.includes("s")) nh = Math.max(20, ob.h + dy);
          if (handle.includes("w")) { const d = Math.min(ob.w - 20, dx); nx = ob.x + d; nw = ob.w - d; }
          if (handle.includes("n")) { const d = Math.min(ob.h - 20, dy); ny = ob.y + d; nh = ob.h - d; }
          if (e.shiftKey && ob.w > 0 && ob.h > 0) {
            const ratio = ob.w / ob.h;
            nh = Math.max(20, nw / ratio);
          }
          applyItemScaleFromBounds(item, origItem, ob, { x: nx, y: ny, w: nw, h: nh });
          redraw();
          return;
        }
        if (dragMove) {
          const dx = wx - dragMove.wx0, dy = wy - dragMove.wy0;
          const it = dragMove.item;
          if (dragMove.origPts) {
            it.pts = dragMove.origPts.map((p) => [Math.round(p[0] + dx), Math.round(p[1] + dy)]);
          } else {
            it.x = Math.round(dragMove.origX + dx);
            it.y = Math.round(dragMove.origY + dy);
            if (it.type === "line" || it.type === "arrow") {
              it.x2 = Math.round(dragMove.origX2 + dx);
              it.y2 = Math.round(dragMove.origY2 + dy);
            }
          }
          redraw();
          return;
        }
        if (drawing) {
          if (drawing.pts) {
            const last = drawing.pts[drawing.pts.length - 1];
            if (!last || Math.hypot(wx - last[0], wy - last[1]) >= 2) drawing.pts.push([Math.round(wx), Math.round(wy)]);
          } else if (drawing.type === "line" || drawing.type === "arrow") {
            drawing.x2 = Math.round(wx); drawing.y2 = Math.round(wy);
          } else {
            drawing.w = Math.round(wx - drawing.x); drawing.h = Math.round(wy - drawing.y);
          }
          redraw();
        }
      };

      const onWinUp = () => {
        if (panning) { panning = null; updateCursor(); }
        if (transformDrag) { transformDrag = null; redraw(); }
        if (dragMove) {
          const it = dragMove.item;
          dragMove = null;
          if (!transformMode) this._sendOp(chatId, "whiteboard", { a: "upd", item: it });
        }
        if (drawing) {
          const finished = drawing;
          drawing = null;
          wb.undoStack.push({ t: "add", id: finished.id });
          wb.redoStack = [];
          this._sendOp(chatId, "whiteboard", { a: "add", item: finished });
          redraw();
        }
      };

      canvas.onwheel = (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        const [mx, my] = toCanvasPx(e.clientX, e.clientY);
        const nextZoom = Math.max(0.15, Math.min(4.0, zoom * factor));
        panX = mx - (mx - panX) * (nextZoom / zoom);
        panY = my - (my - panY) * (nextZoom / zoom);
        zoom = nextZoom;
        redraw();
      };

      const onPaste = (e) => {
        const items = e.clipboardData && e.clipboardData.items;
        if (!items) return;
        for (const it of items) {
          if (it.type && it.type.startsWith("image/")) {
            const f = it.getAsFile();
            if (f) { insertImageSrc(f); e.preventDefault(); break; }
          }
        }
      };

      const isTypingTarget = () => {
        const ae = document.activeElement;
        return !!(ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable));
      };

      const onKey = (e) => {
        const typing = isTypingTarget();
        if (e.code === "Space" && !typing) {
          if (e.type === "keydown") e.preventDefault();
          spaceDown = e.type === "keydown";
          updateCursor();
          return;
        }
        if (e.key === "Alt") {
          altDown = e.type === "keydown";
          updateCursor();
          return;
        }
        if (e.type !== "keydown" || typing) return;
        const k = String(e.key || "").toLowerCase();
        const code = String(e.code || "");

        // Photoshop-style Undo / Redo: Ctrl+Z, Alt+Z, Ctrl+Shift+Z, Ctrl+Y
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (k === "z" || code === "KeyZ")) { e.preventDefault(); doUndo(); return; }
        if (e.altKey && !e.ctrlKey && !e.metaKey && (k === "z" || code === "KeyZ")) { e.preventDefault(); doUndo(); return; }
        if ((e.ctrlKey || e.metaKey) && ((e.shiftKey && (k === "z" || code === "KeyZ")) || k === "y" || code === "KeyY")) { e.preventDefault(); doRedo(); return; }

        // Photoshop Free Transform: Ctrl+T
        if ((e.ctrlKey || e.metaKey) && (k === "t" || code === "KeyT")) {
          e.preventDefault();
          if (transformMode) commitTransform();
          else startTransform();
          return;
        }
        if (transformMode && e.key === "Enter") { e.preventDefault(); commitTransform(); return; }
        if (transformMode && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancelTransform(); return; }

        // Zoom & Fit: Ctrl+0, Ctrl+1, Ctrl++/-
        if ((e.ctrlKey || e.metaKey) && (k === "0" || code === "Digit0")) { e.preventDefault(); centerViewport(); return; }
        if ((e.ctrlKey || e.metaKey) && (k === "1" || code === "Digit1")) { e.preventDefault(); zoom = 1; redraw(); return; }
        if ((e.ctrlKey || e.metaKey) && (k === "=" || k === "+")) { e.preventDefault(); zoom = Math.min(4, zoom * 1.15); redraw(); return; }
        if ((e.ctrlKey || e.metaKey) && k === "-") { e.preventDefault(); zoom = Math.max(0.15, zoom / 1.15); redraw(); return; }

        if (e.ctrlKey || e.metaKey || e.altKey) return;

        // Brush size [ / ]
        if (code === "BracketLeft" || k === "[") { e.preventDefault(); setBrushSize(lw - 2); return; }
        if (code === "BracketRight" || k === "]") { e.preventDefault(); setBrushSize(lw + 2); return; }

        // Delete selected item
        if ((e.key === "Delete" || e.key === "Backspace") && selectedId) {
          e.preventDefault();
          if (transformMode) cancelTransform();
          this._sendOp(chatId, "whiteboard", { a: "del", itemId: selectedId });
          selectedId = null;
          renderTierBar();
          redraw();
          return;
        }

        // Single-key Photoshop tool shortcuts (layout-independent via e.code!)
        const toolMap = {
          KeyV: "select", KeyH: "hand", KeyB: "pen", KeyM: "hl", KeyE: "eraser",
          KeyL: "line", KeyA: "arrow", KeyU: "rect", KeyO: "ellipse",
          KeyT: "text", KeyN: "sticky", KeyI: "eyedropper"
        };
        if (toolMap[code]) {
          e.preventDefault();
          setTool(toolMap[code]);
        }
      };

      const onWinBlur = () => { spaceDown = false; altDown = false; updateCursor(); };

      window.addEventListener("mousemove", onWinMove);
      window.addEventListener("mouseup", onWinUp);
      window.addEventListener("paste", onPaste);
      window.addEventListener("keydown", onKey, true);
      window.addEventListener("keyup", onKey, true);
      window.addEventListener("blur", onWinBlur);
      const ro = new ResizeObserver(redraw);
      ro.observe(host);
      updateCursor();
      redraw();

      this._mounted = {
        chatId,
        tab: "whiteboard",
        container: containerEl,
        onSync: () => { renderTierBar(); redraw(); },
        cleanup: () => {
          window.removeEventListener("mousemove", onWinMove);
          window.removeEventListener("mouseup", onWinUp);
          window.removeEventListener("paste", onPaste);
          window.removeEventListener("keydown", onKey, true);
          window.removeEventListener("keyup", onKey, true);
          window.removeEventListener("blur", onWinBlur);
          ro.disconnect();
        }
      };
    }

    // ==================== CINEMA + DANMAKU ====================
    _spawnDanmaku(op) {
      if (!this.danmakuEnabled) return;
      const layer = document.querySelector("#tc-cin-danmaku");
      if (!layer) return;
      const lane = (this._danmakuLaneCursor++) % 8;
      const el = document.createElement("div");
      el.className = "tc-danmaku-item" + (op.gif ? " is-gif" : "");
      el.style.top = `${6 + lane * 11}%`;
      el.style.color = op.color || "#ffffff";
      if (op.gif && /^https?:\/\//i.test(op.gif)) {
        el.innerHTML = `<img src="${esc(op.gif)}" alt="" style="height:44px;border-radius:6px;vertical-align:middle"/> ${op.text ? `<span>${esc(op.text)}</span>` : ""}`;
      } else if (op.badgeBg) {
        el.innerHTML = `<span class="tc-danmaku-gif-badge" style="background:${esc(op.badgeBg)}">${esc(op.text)}</span>`;
      } else {
        el.textContent = `${op.emoji ? op.emoji + " " : ""}${op.text || ""}`;
      }
      layer.appendChild(el);
      setTimeout(() => { try { el.remove(); } catch {} }, 6600);
    }

    _buildCinemaCandidates(m) {
      if (!m) return [];
      const out = [];
      const push = (mode, src, label, extra = {}) => {
        if (!src || out.some((x) => x.mode === mode && x.src === src)) return;
        out.push({ mode, src, label, ...extra });
      };
      if (m.kind === "video" || m.kind === "hls" || m.kind === "audio") {
        const isHls = m.kind === "hls" || /\.m3u8(\?|$)/i.test(m.playUrl || m.directUrl || "");
        push(isHls ? "hls" : "video", m.playUrl || m.directUrl || m.url, m.provider || (isHls ? "HLS" : "Video"), { muxed: true });
        if (m.altEmbedUrl && (/\.m3u8/i.test(m.altEmbedUrl) || /\/proxy\?/.test(m.altEmbedUrl))) {
          push("hls", m.altEmbedUrl, "HLS Alt", { muxed: true });
        }
        if (m.directUrl && m.directUrl !== (m.playUrl || m.url)) {
          push(isHls ? "hls" : "video", m.directUrl, "Direct", { muxed: true });
        }
      }
      return out;
    }

    _describeCinemaError(m) {
      const isEn = !!(NS.I18n && NS.I18n.lang === "en");
      const err = String((m && m.error) || "");
      if (err === "twitch_offline") {
        return isEn ? "This Twitch channel is currently offline." : "Этот канал Twitch сейчас офлайн.";
      }
      if (err === "twitch_vod_unavailable") {
        return isEn ? "This Twitch VOD is unavailable or subscriber-only." : "Эта запись Twitch недоступна или открыта только подписчикам.";
      }
      if (m && m.provider === "YouTube") {
        if (m.id && m.id.length !== 11) {
          return isEn
            ? `Invalid YouTube video ID ("${m.id}" — must be 11 characters). Please check the link.`
            : `Некорректный ID видео YouTube («${m.id}» — должно быть 11 символов). Проверьте ссылку.`;
        }
        return err
          ? `YouTube: ${err}`
          : (isEn
              ? "Could not extract video stream from YouTube (video may be private, age-restricted or blocked)."
              : "Не удалось получить видеопоток с YouTube (возможно, видео закрыто, ограничено или ссылка неверна).");
      }
      if (err) return err;
      return isEn
        ? "Could not extract a direct video/HLS stream from this page. Supported: YouTube, Twitch (live/VOD/clips), Rutube, VK Video, Vimeo, direct MP4/WebM/M3U8."
        : "Не удалось извлечь прямой видеопоток с этой страницы. Поддерживаются: YouTube, Twitch (стримы/VOD/клипы), Rutube, VK Видео, Vimeo, прямые MP4/WebM/M3U8.";
    }

    _applyCinemaVolumeToRt(rt) {
      if (!rt || !rt.videoEl) return;
      const vol01 = (NS.Sync && NS.Sync.selfDeafened) ? 0 : Math.max(0, Math.min(1, this.cinemaLocalVol / 100));
      if (rt.audioEl) {
        rt.videoEl.muted = true;
        rt.audioEl.muted = vol01 === 0;
        rt.audioEl.volume = vol01;
      } else {
        rt.videoEl.muted = vol01 === 0;
        rt.videoEl.volume = vol01;
      }
    }

    _syncCinemaPairedAudio(rt, forceSeek = false) {
      if (!rt || !rt.videoEl || !rt.audioEl) return;
      const vid = rt.videoEl;
      const aud = rt.audioEl;
      const c = this.getState(rt.chatId).cinema;
      this._applyCinemaVolumeToRt(rt);
      try { aud.playbackRate = vid.playbackRate || c.rate || 1; } catch {}
      if (isFinite(vid.currentTime)) {
        const diff = Math.abs((aud.currentTime || 0) - vid.currentTime);
        if (forceSeek || diff > 0.09) {
          try { aud.currentTime = vid.currentTime; } catch {}
        }
      }
      const shouldPlay = c.playing && !vid.paused && !vid.ended && vid.readyState >= 2;
      if (shouldPlay) {
        if (aud.paused) aud.play().catch(() => {});
      } else {
        if (!aud.paused) aud.pause();
      }
    }

    _applyCinemaPlaybackState(rt, forceSeek = false) {
      if (!rt || !rt.videoEl) return;
      const c = this.getState(rt.chatId).cinema;
      const vid = rt.videoEl;
      rt.suppressUntil = Date.now() + 1800;
      this._applyCinemaVolumeToRt(rt);
      const targetT = this.calcCinPos(c);
      const isVod = isFinite(vid.duration) && vid.duration > 0;
      const curT = vid.currentTime || 0;
      if (isVod && isFinite(targetT) && (forceSeek ? Math.abs(curT - targetT) > 0.6 : Math.abs(curT - targetT) > 2.2)) {
        const clamped = Math.max(0, Math.min(vid.duration - 0.1, targetT));
        rt._programmaticSeek = true;
        try { vid.currentTime = clamped; } catch {}
      }
      try { vid.playbackRate = c.rate || 1; } catch {}
      if (c.playing) {
        if (vid.paused) vid.play().catch(() => {});
      } else {
        if (!vid.paused) vid.pause();
      }
      this._syncCinemaPairedAudio(rt, forceSeek);
    }

    _syncCinemaRuntimeState(chatId, op = null) {
      const rt = this._cinRuntime;
      if (!rt || rt.chatId !== chatId) return;
      if (this.isMuted(chatId, "cinema")) {
        this._stopCinemaRuntime(chatId);
        return;
      }
      const c = this.getState(chatId).cinema;
      if (!c.url) {
        this._stopCinemaRuntime(chatId);
        return;
      }
      if (rt.url !== c.url) {
        this._startCinemaPlayback(chatId, c.url, null, true);
        return;
      }
      this._applyCinemaPlaybackState(rt, !!(op && op.a === "ctrl"));
      if (rt.uiHook) {
        try { rt.uiHook(); } catch {}
      }
    }

    _pickCinemaQuality(m, prefLabel) {
      if (!m || !Array.isArray(m.qualities) || !m.qualities.length) return null;
      const pref = String(prefLabel || "auto");
      if (pref !== "auto") {
        const exact = m.qualities.find((q) => q.label === pref);
        if (exact) return exact;
        const targetH = parseInt(pref, 10) || 0;
        if (targetH > 0) {
          const near = m.qualities.find((q) => q.height <= targetH) || m.qualities[m.qualities.length - 1];
          if (near) return near;
        }
      }
      // Auto: prefer highest muxed stream >= 720p, else highest muxed stream (reliable single-file start)
      const bestMuxed = m.qualities.find((q) => q.muxed && q.height >= 720) || m.qualities.find((q) => q.muxed);
      return bestMuxed || m.qualities[0];
    }

    _attachCinemaMediaSource(rt, opts = {}) {
      if (!rt || this._cinRuntime !== rt) return;
      const chatId = rt.chatId;
      const c = this.getState(chatId).cinema;
      const m = rt.media;

      if (rt.stallTimer) { clearTimeout(rt.stallTimer); rt.stallTimer = null; }
      if (rt.hlsDestroy) { try { rt.hlsDestroy(); } catch {} rt.hlsDestroy = null; }
      rt.hlsInst = null;
      if (rt.blobCancel) { try { rt.blobCancel(); } catch {} rt.blobCancel = null; }
      this._stopCinemaPairAudio(rt);

      const cands = this._buildCinemaCandidates(m);
      const hasQuals = !!(m && m.kind !== "hls" && Array.isArray(m.qualities) && m.qualities.length > 0);
      let chosenQ = hasQuals ? this._pickCinemaQuality(m, rt.selectedQuality) : null;
      let picked = null;
      if (chosenQ && rt.altStep === 0) {
        picked = {
          mode: "video",
          src: chosenQ.playUrl || chosenQ.directUrl,
          directUrl: chosenQ.directUrl || chosenQ.playUrl,
          muxed: chosenQ.muxed !== false,
          audioSrc: chosenQ.muxed === false ? (chosenQ.audioPlayUrl || chosenQ.audioDirectUrl || m.audioPlayUrl || m.audioDirectUrl || "") : "",
          label: chosenQ.label
        };
      } else if (cands.length > 0) {
        const base = cands[rt.altStep % cands.length];
        picked = { ...base, directUrl: m.directUrl || base.src, muxed: true, audioSrc: "" };
      }

      if (!picked || !picked.src) {
        rt.status = "error";
        rt.errorMsg = this._describeCinemaError(m);
        if (rt.videoEl) { try { rt.videoEl.pause(); rt.videoEl.src = ""; } catch {} }
        if (rt.uiHook) { try { rt.uiHook(true); } catch {} }
        this.emit();
        return;
      }

      const preserveTime = typeof opts.resumeAt === "number" && isFinite(opts.resumeAt) ? opts.resumeAt : null;
      let vid = rt.videoEl;
      if (!vid) {
        vid = document.createElement("video");
        vid.id = "tc-cin-video";
        vid.playsInline = true;
        vid.autoplay = true;
        vid.preload = "auto";
        vid.style.cssText = "width:100%;height:100%;background:#000;object-fit:contain;display:block;";
        rt.videoEl = vid;
      }
      vid.__tcBlobTried = false;
      vid.__tcBlobFallback = false;
      delete vid.dataset.tcBlobComplete;
      rt._initialAnchored = false;
      rt._programmaticSeek = false;

      rt.status = "buffering";
      rt.errorMsg = "";
      rt.activeQualityLabel = picked.label || "Авто";
      rt.activeMode = picked.mode;

      // Mount into live slot if Cinema tab is visible, otherwise keep playing in hidden background host
      const liveSlot = (this._mounted && this._mounted.chatId === chatId && this._mounted.tab === "cinema")
        ? this._mounted.container.querySelector("#tc-cin-player-slot")
        : null;
      if (liveSlot) {
        if (vid.parentNode !== liveSlot) liveSlot.appendChild(vid);
      } else {
        const bg = this._ensureCinBgHost();
        if (vid.parentNode !== bg) bg.appendChild(vid);
      }

      const failOver = () => {
        if (this._cinRuntime !== rt) return;
        // If adaptive HD paired stream failed, fall back to best muxed stream first!
        if (!picked.muxed && m && Array.isArray(m.qualities)) {
          const mux = m.qualities.find((q) => q.muxed);
          if (mux) {
            rt.selectedQuality = mux.label;
            this._attachCinemaMediaSource(rt, { resumeAt: vid.currentTime || this.calcCinPos(c) });
            return;
          }
        }
        if (picked.mode === "video" && picked.muxed) {
          const direct = picked.directUrl || (m && (m.directUrl || (!isLocalUrl(m.playUrl) ? m.playUrl : "")));
          if (direct && !vid.__tcBlobTried) {
            vid.__tcBlobTried = true;
            if (rt.blobCancel) { try { rt.blobCancel(); } catch {} }
            rt.blobCancel = attachCdpBlobFallback(vid, direct, (m && (m.finalUrl || m.url)) || "", (m && m.uaProfile) || "", () => {
              if (this._cinRuntime !== rt) return;
              if (cands.length > 1 && rt.altStep < cands.length - 1) {
                rt.altStep++;
                this._attachCinemaMediaSource(rt);
              } else {
                rt.status = "error";
                rt.errorMsg = this._describeCinemaError(m);
                if (rt.uiHook) { try { rt.uiHook(true); } catch {} }
              }
            });
            return;
          }
        }
        if (cands.length > 1 && rt.altStep < cands.length - 1) {
          rt.altStep++;
          this._attachCinemaMediaSource(rt);
        } else {
          rt.status = "error";
          rt.errorMsg = this._describeCinemaError(m);
          if (rt.uiHook) { try { rt.uiHook(true); } catch {} }
        }
      };

      if (picked.mode === "hls") {
        rt.hlsDestroy = attachHls(vid, picked.src, failOver, (inst) => {
          if (this._cinRuntime !== rt) return;
          rt.hlsInst = inst;
          if (rt.hlsLevel >= 0 && inst.levels && rt.hlsLevel < inst.levels.length) {
            try { inst.currentLevel = rt.hlsLevel; } catch {}
          }
          if (rt.uiHook) { try { rt.uiHook(false); } catch {} }
        });
      } else {
        vid.src = picked.src;
        if (!picked.muxed && picked.audioSrc) {
          const aud = document.createElement("audio");
          aud.id = "tc-cin-pair-audio";
          aud.preload = "auto";
          aud.src = picked.audioSrc;
          this._ensureCinBgHost().appendChild(aud);
          rt.audioEl = aud;
          rt.pairedAudioSrc = picked.audioSrc;
          aud.onerror = () => {
            if (this._cinRuntime !== rt || rt.audioEl !== aud) return;
            // Audio stream error -> fall back cleanly to best muxed quality so sound never breaks
            const mux = m && Array.isArray(m.qualities) && m.qualities.find((q) => q.muxed);
            if (mux) {
              rt.selectedQuality = mux.label;
              this._attachCinemaMediaSource(rt, { resumeAt: vid.currentTime || this.calcCinPos(c) });
            }
          };
          aud.oncanplay = () => {
            if (this._cinRuntime !== rt || rt.audioEl !== aud) return;
            this._syncCinemaPairedAudio(rt, true);
          };
        }
      }

      vid.onerror = () => {
        if (this._cinRuntime !== rt) return;
        if (!vid.__tcBlobFallback || !vid.dataset.tcBlobComplete) failOver();
      };
      rt.stallTimer = setTimeout(() => {
        rt.stallTimer = null;
        if (this._cinRuntime === rt && vid.readyState < 2) failOver();
      }, 13000);

      vid.onloadedmetadata = () => {
        if (this._cinRuntime !== rt) return;
        const targetT = preserveTime !== null ? preserveTime : this.calcCinPos(c);
        if (isFinite(targetT) && targetT > 0.5 && isFinite(vid.duration) && targetT < vid.duration - 0.5) {
          rt.suppressUntil = Date.now() + 500;
          try { vid.currentTime = targetT; } catch {}
          if (rt.audioEl) { try { rt.audioEl.currentTime = targetT; } catch {} }
        }
        if (rt.uiHook) { try { rt.uiHook(false); } catch {} }
      };
      vid.ondurationchange = () => {
        if (this._cinRuntime === rt && rt.uiHook) { try { rt.uiHook(false); } catch {} }
      };
      vid.oncanplay = () => {
        if (this._cinRuntime !== rt) return;
        rt.status = "playing";
        if (rt.stallTimer) { clearTimeout(rt.stallTimer); rt.stallTimer = null; }
        this._applyCinemaVolumeToRt(rt);
        if (!rt._initialAnchored) {
          rt._initialAnchored = true;
          const tTarget = this.calcCinPos(c);
          if (isFinite(vid.duration) && vid.duration > 0 && isFinite(tTarget) && Math.abs((vid.currentTime || 0) - tTarget) > 1.8) {
            rt._programmaticSeek = true;
            rt.suppressUntil = Date.now() + 1800;
            try { vid.currentTime = Math.max(0, Math.min(vid.duration - 0.1, tTarget)); } catch {}
          }
        }
        try { vid.playbackRate = c.rate || 1; } catch {}
        if (c.playing && vid.paused) vid.play().catch(() => {});
        this._syncCinemaPairedAudio(rt, true);
        if (rt.uiHook) { try { rt.uiHook(false); } catch {} }
        this.emit();
      };
      vid.onplaying = () => {
        if (this._cinRuntime !== rt) return;
        rt.status = "playing";
        this._syncCinemaPairedAudio(rt, false);
        if (rt.uiHook) { try { rt.uiHook(false); } catch {} }
        this.emit();
      };
      vid.onwaiting = () => {
        if (this._cinRuntime === rt && rt.audioEl && !rt.audioEl.paused) {
          try { rt.audioEl.pause(); } catch {}
        }
      };
      vid.ontimeupdate = () => {
        if (this._cinRuntime !== rt) return;
        if (rt.status === "buffering") rt.status = "playing";
        if (rt.uiHook) { try { rt.uiHook(false); } catch {} }
      };
      vid.onplay = () => {
        if (this._cinRuntime !== rt) return;
        this._syncCinemaPairedAudio(rt, false);
        if (Date.now() < rt.suppressUntil || c.playing) { this.emit(); return; }
        const t = Math.round((vid.currentTime || 0) * 10) / 10;
        this._sendOp(chatId, "cinema", { a: "ctrl", playing: true, t, rate: vid.playbackRate || 1 });
        this.emit();
      };
      vid.onpause = () => {
        if (this._cinRuntime !== rt) return;
        if (rt.audioEl && !rt.audioEl.paused) { try { rt.audioEl.pause(); } catch {} }
        if (Date.now() < rt.suppressUntil || !c.playing || vid.ended) { this.emit(); return; }
        const t = Math.round((vid.currentTime || 0) * 10) / 10;
        this._sendOp(chatId, "cinema", { a: "ctrl", playing: false, t, rate: vid.playbackRate || 1 });
        this.emit();
      };
      vid.onseeked = () => {
        if (this._cinRuntime !== rt) return;
        this._syncCinemaPairedAudio(rt, true);
        if (rt._programmaticSeek) {
          rt._programmaticSeek = false;
          return;
        }
        if ((vid.__tcSuppressSeek && Date.now() < vid.__tcSuppressSeek) || Date.now() < rt.suppressUntil) return;
        const t = Math.round((vid.currentTime || 0) * 10) / 10;
        this._sendOp(chatId, "cinema", { a: "ctrl", playing: c.playing, t, rate: vid.playbackRate || 1 });
      };

      if (!rt.syncTimer) {
        rt.syncTimer = setInterval(() => {
          if (this._cinRuntime !== rt) return;
          const st = this.getState(rt.chatId).cinema;
          if (!st.url) { this._stopCinemaRuntime(rt.chatId); return; }
          if (rt.videoEl && rt.videoEl.readyState >= 2) {
            const target = this.calcCinPos(st);
            const curT = rt.videoEl.currentTime || 0;
            const dur = rt.videoEl.duration;
            const baseRate = st.rate || 1;
            if (isFinite(dur) && dur > 0) {
              const drift = target - curT;
              if (Math.abs(drift) > 2.5) {
                rt._programmaticSeek = true;
                rt.suppressUntil = Date.now() + 1800;
                try { rt.videoEl.currentTime = Math.max(0, Math.min(dur - 0.1, target)); } catch {}
                if (Math.abs((rt.videoEl.playbackRate || 1) - baseRate) > 0.01) {
                  try { rt.videoEl.playbackRate = baseRate; } catch {}
                }
              } else if (st.playing && Math.abs(drift) > 0.7) {
                const catchRate = baseRate * (drift > 0 ? 1.05 : 0.95);
                if (Math.abs((rt.videoEl.playbackRate || 1) - catchRate) > 0.01) {
                  try { rt.videoEl.playbackRate = catchRate; } catch {}
                }
              } else if (Math.abs((rt.videoEl.playbackRate || 1) - baseRate) > 0.01) {
                try { rt.videoEl.playbackRate = baseRate; } catch {}
              }
            } else if (Math.abs((rt.videoEl.playbackRate || 1) - baseRate) > 0.01) {
              try { rt.videoEl.playbackRate = baseRate; } catch {}
            }
            if (st.playing && rt.videoEl.paused) rt.videoEl.play().catch(() => {});
            else if (!st.playing && !rt.videoEl.paused) rt.videoEl.pause();
            this._syncCinemaPairedAudio(rt, false);
          }
        }, 2500);
      }

      if (rt.uiHook) { try { rt.uiHook(true); } catch {} }
    }

    _startCinemaPlayback(chatId, url, preResolvedMedia = null, forceResolve = false) {
      if (!chatId || !url) {
        this._stopCinemaRuntime(chatId);
        return;
      }
      if (this._cinRuntime && this._cinRuntime.chatId !== chatId) {
        this._stopCinemaRuntime();
      }
      let rt = this._cinRuntime;
      const sameUrl = !!(rt && rt.chatId === chatId && rt.url === url);
      if (sameUrl && !forceResolve && rt.media && rt.videoEl && rt.status !== "error") {
        this._applyCinemaPlaybackState(rt, false);
        if (rt.uiHook) { try { rt.uiHook(true); } catch {} }
        return;
      }

      const prevUiHook = rt && rt.chatId === chatId ? rt.uiHook : null;
      this._stopCinemaRuntime();
      rt = {
        chatId,
        url,
        media: preResolvedMedia || null,
        resolving: !preResolvedMedia,
        videoEl: null,
        audioEl: null,
        pairedAudioSrc: "",
        hlsInst: null,
        hlsDestroy: null,
        blobCancel: null,
        stallTimer: null,
        syncTimer: null,
        altStep: 0,
        selectedQuality: this.cinemaPrefQuality || "auto",
        hlsLevel: -1,
        activeQualityLabel: "Авто",
        activeMode: "video",
        status: preResolvedMedia ? "buffering" : "resolving",
        errorMsg: "",
        suppressUntil: 0,
        uiHook: prevUiHook
      };
      this._cinRuntime = rt;

      if (preResolvedMedia) {
        this._attachCinemaMediaSource(rt);
        return;
      }

      if (rt.uiHook) { try { rt.uiHook(true); } catch {} }
      const c = this.getState(chatId).cinema;
      const baseMedia = c.media || resolveMediaSource(url) || null;
      const finish = (nat) => {
        if (this._cinRuntime !== rt) return;
        rt.resolving = false;
        rt.media = (nat && (nat.ok || nat.error) && (nat.playUrl || nat.directUrl || nat.error))
          ? { ...(baseMedia || {}), ...nat, url }
          : baseMedia;
        this._attachCinemaMediaSource(rt);
      };
      if (NS.Api && typeof NS.Api.nativeMediaResolve === "function") {
        NS.Api.nativeMediaResolve(url).then(finish).catch(() => finish(null));
      } else {
        finish(null);
      }
    }

    _mountCinema(containerEl, chatId) {
      const c = this.getState(chatId).cinema;
      let dmColor = "#ffffff";
      let drawerMode = null; // null | "emoji" | "gif"
      let settingsOpen = false;
      let resolvingInput = false;

      const isEn = () => !!(NS.I18n && NS.I18n.lang === "en");
      const myName = () => {
        const g = NS.Api.getMyGuid();
        return (NS.Sync && NS.Sync.getDisplayName(chatId, g)) || "Участник";
      };

      containerEl.innerHTML = `
        <div class="tc-cin-wrap">
          <div class="tc-cin-topbar tc-cin-top">
            <input id="tc-cin-url" class="tc-input" placeholder="Ссылка на видео, поток (.m3u8/.mp4), YouTube, Twitch, Rutube, VK..." value="${esc(c.url || "")}" style="flex:1;height:32px;font-size:12px"/>
            <button type="button" class="tc-btn tc-btn-primary" id="tc-cin-load" style="height:32px;font-size:12px">Открыть</button>
            <button type="button" class="tc-btn tc-btn-ghost" id="tc-cin-qadd" style="height:32px;font-size:12px" title="Добавить в очередь">+ Очередь</button>
            <button type="button" class="tc-pill-btn ${this.danmakuEnabled ? "active" : ""}" id="tc-cin-dm-tog" title="Вкл./выкл. летящий чат поверх видео">💬 Danmaku: ${this.danmakuEnabled ? "Вкл" : "Выкл"}</button>
          </div>
          <div id="tc-cin-selector-bar" class="tc-cin-selector-bar" style="display:none">
            <div id="tc-cin-player-wrap" style="display:none;align-items:center;gap:6px">
              <span style="font-size:11px;color:var(--tc-text-muted)">Плеер:</span>
              <select id="tc-cin-player-sel" class="tc-select" style="height:26px;font-size:11px;max-width:210px"></select>
            </div>
            <div id="tc-cin-ep-wrap" style="display:none;align-items:center;gap:6px">
              <button type="button" class="tc-btn tc-btn-ghost" id="tc-cin-ep-prev" style="height:26px;padding:0 7px;font-size:11px">⏮</button>
              <span style="font-size:11px;color:var(--tc-text-muted)">Серия:</span>
              <select id="tc-cin-ep-sel" class="tc-select" style="height:26px;font-size:11px;max-width:250px"></select>
              <button type="button" class="tc-btn tc-btn-ghost" id="tc-cin-ep-next" style="height:26px;padding:0 7px;font-size:11px">⏭</button>
            </div>
          </div>
          <div class="tc-cin-stage" id="tc-cin-stage">
            <div id="tc-cin-player-slot" style="width:100%;height:100%;position:relative;display:flex;align-items:center;justify-content:center"></div>
            <div id="tc-cin-overlay" class="tc-cin-overlay" style="display:none"></div>
            <div id="tc-cin-danmaku" class="tc-danmaku-layer ${this.danmakuEnabled ? "" : "is-hidden"}" style="display:${this.danmakuEnabled ? "block" : "none"}"></div>
            <div id="tc-cin-settings-pop" class="tc-cin-settings-pop"></div>
          </div>
          <div class="tc-cin-controls">
            <button type="button" class="tc-btn tc-btn-ghost" id="tc-cin-play" style="height:28px;font-size:12px">${c.playing ? "⏸ Пауза" : "▶ Играть"}</button>
            <input id="tc-cin-seek" type="range" min="0" max="7200" step="1" value="${Math.round(this.calcCinPos(c))}" style="flex:1"/>
            <span id="tc-cin-time" style="font-size:11px;color:var(--tc-text-muted);min-width:74px;text-align:center;font-variant-numeric:tabular-nums">0:00</span>
            <button type="button" class="tc-btn tc-btn-ghost" id="tc-cin-sync" style="height:28px;padding:0 8px;font-size:11px" title="Синхронизировать с комнатой">🔄</button>
            <button type="button" class="tc-btn tc-btn-ghost" id="tc-cin-stop" style="height:28px;padding:0 8px;font-size:11px;display:none" title="Остановить видео для всех">⏹</button>
            <button type="button" class="tc-btn tc-btn-ghost" id="tc-cin-gear" style="height:28px;padding:0 9px;font-size:11px;gap:4px" title="Настройки видео (качество, скорость, дорожки)">⚙️ <span id="tc-cin-q-badge" data-tc-no-i18n="1">Авто</span></button>
            <button type="button" class="tc-btn tc-btn-ghost" id="tc-cin-pip" style="height:28px;padding:0 8px;font-size:11px" title="Картинка в картинке (PiP)">⧉</button>
            <button type="button" class="tc-btn tc-btn-ghost" id="tc-cin-fs" style="height:28px;padding:0 8px;font-size:11px" title="На весь экран монитора">⛶</button>
            <span id="tc-cin-src-chip" style="font-size:11px;color:var(--tc-text-muted);max-width:120px;display:none" class="tc-ellipsis" data-tc-no-i18n="1"></span>
            <span style="font-size:11px;color:var(--tc-text-muted)">🔊</span>
            <input id="tc-cin-vol" type="range" min="0" max="100" value="${this.cinemaLocalVol}" style="width:66px" title="Локальная громкость"/>
          </div>
          <div class="tc-cin-danmaku-bar">
            <input id="tc-cin-dm-in" class="tc-input" placeholder="Написать Danmaku поверх видео..." maxlength="80" style="flex:1;height:30px;font-size:12px"/>
            <div style="display:flex;gap:4px">
              ${["#ffffff", "#facc15", "#38bdf8", "#fb7185", "#4ade80"].map((clr) => `<button type="button" class="tc-wb-swatch ${dmColor === clr ? "active" : ""}" data-dm-clr="${clr}" style="background:${clr};width:18px;height:18px"></button>`).join("")}
            </div>
            <button type="button" class="tc-btn tc-btn-ghost" id="tc-cin-dm-emo" style="height:30px;font-size:12px">😀 Стикер</button>
            <button type="button" class="tc-btn tc-btn-ghost" id="tc-cin-dm-gif" style="height:30px;font-size:12px">GIF</button>
            <button type="button" class="tc-btn tc-btn-primary" id="tc-cin-dm-send" style="height:30px;font-size:12px">Пустить</button>
          </div>
          <div id="tc-cin-drawer" class="tc-cin-drawer" style="display:none"></div>
        </div>
      `;

      const urlIn = containerEl.querySelector("#tc-cin-url");
      const loadBtn = containerEl.querySelector("#tc-cin-load");
      const slot = containerEl.querySelector("#tc-cin-player-slot");
      const overlay = containerEl.querySelector("#tc-cin-overlay");
      const settingsPop = containerEl.querySelector("#tc-cin-settings-pop");
      const dmLayer = containerEl.querySelector("#tc-cin-danmaku");
      const dmTogBtn = containerEl.querySelector("#tc-cin-dm-tog");
      const playBtn = containerEl.querySelector("#tc-cin-play");
      const seekIn = containerEl.querySelector("#tc-cin-seek");
      const timeLbl = containerEl.querySelector("#tc-cin-time");
      const stopBtn = containerEl.querySelector("#tc-cin-stop");
      const gearBtn = containerEl.querySelector("#tc-cin-gear");
      const qBadge = containerEl.querySelector("#tc-cin-q-badge");
      const pipBtn = containerEl.querySelector("#tc-cin-pip");
      const fsBtn = containerEl.querySelector("#tc-cin-fs");
      const srcChip = containerEl.querySelector("#tc-cin-src-chip");
      const volIn = containerEl.querySelector("#tc-cin-vol");
      const drawer = containerEl.querySelector("#tc-cin-drawer");
      const selBar = containerEl.querySelector("#tc-cin-selector-bar");
      const playerWrap = containerEl.querySelector("#tc-cin-player-wrap");
      const playerSel = containerEl.querySelector("#tc-cin-player-sel");
      const epWrap = containerEl.querySelector("#tc-cin-ep-wrap");
      const epSel = containerEl.querySelector("#tc-cin-ep-sel");
      const epPrev = containerEl.querySelector("#tc-cin-ep-prev");
      const epNext = containerEl.querySelector("#tc-cin-ep-next");
      let lastSelSig = "";

      const getRt = () => (this._cinRuntime && this._cinRuntime.chatId === chatId ? this._cinRuntime : null);

      const getQualityBadgeText = (rt) => {
        if (!rt) return isEn() ? "Auto" : "Авто";
        if (rt.hlsInst && Array.isArray(rt.hlsInst.levels) && rt.hlsInst.levels.length > 0) {
          const curIdx = rt.hlsInst.currentLevel >= 0 ? rt.hlsInst.currentLevel : rt.hlsInst.loadLevel;
          const lv = rt.hlsInst.levels[curIdx];
          const hTxt = lv && lv.height ? `${lv.height}p${lv.frameRate >= 48 ? Math.round(lv.frameRate) : ""}` : "";
          if (rt.hlsLevel < 0) return hTxt ? `${isEn() ? "Auto" : "Авто"} (${hTxt})` : (isEn() ? "Auto" : "Авто");
          return hTxt || (isEn() ? "Auto" : "Авто");
        }
        if (rt.activeQualityLabel && rt.activeQualityLabel !== "Авто") return rt.activeQualityLabel;
        const vid = rt.videoEl;
        if (vid && vid.videoHeight > 0) return `${vid.videoHeight}p`;
        return isEn() ? "Auto" : "Авто";
      };

      const renderSettingsMenu = () => {
        if (!settingsOpen) {
          settingsPop.classList.remove("open");
          gearBtn.classList.remove("active");
          return;
        }
        settingsPop.classList.add("open");
        gearBtn.classList.add("active");
        const rt = getRt();
        const sections = [];

        // 1. Quality options (HLS levels OR multi-quality MP4/YouTube/VK/Vimeo ladder)
        if (rt && rt.hlsInst && Array.isArray(rt.hlsInst.levels) && rt.hlsInst.levels.length > 0) {
          const lvls = rt.hlsInst.levels
            .map((lv, idx) => ({
              idx,
              height: lv.height || 0,
              fps: Math.round(lv.frameRate || 0),
              br: lv.bitrate || 0,
              label: lv.height ? `${lv.height}p${lv.frameRate >= 48 ? Math.round(lv.frameRate) : ""}` : (lv.name || `${Math.round((lv.bitrate || 0) / 1000)}k`)
            }))
            .sort((a, b) => (b.height - a.height) || (b.fps - a.fps) || (b.br - a.br));
          const seen = new Set();
          const uniqueLvls = lvls.filter((x) => {
            if (seen.has(x.label)) return false;
            seen.add(x.label);
            return true;
          });
          sections.push(`
            <div class="tc-cin-set-sec">
              <div class="tc-cin-set-title">${isEn() ? "Quality" : "Качество видео"}</div>
              <div class="tc-cin-set-grid">
                <button type="button" class="tc-cin-set-opt ${rt.hlsLevel < 0 ? "active" : ""}" data-hls-lvl="-1">${isEn() ? "Auto" : "Авто"}</button>
                ${uniqueLvls.map((l) => `<button type="button" class="tc-cin-set-opt ${rt.hlsLevel === l.idx ? "active" : ""}" data-hls-lvl="${l.idx}">${esc(l.label)}${l.height >= 720 ? `<span class="tc-cin-hd-tag">HD</span>` : ""}</button>`).join("")}
              </div>
            </div>
          `);
        } else if (rt && rt.media && Array.isArray(rt.media.qualities) && rt.media.qualities.length > 0) {
          sections.push(`
            <div class="tc-cin-set-sec">
              <div class="tc-cin-set-title">${isEn() ? "Quality" : "Качество видео"}</div>
              <div class="tc-cin-set-grid">
                <button type="button" class="tc-cin-set-opt ${rt.selectedQuality === "auto" ? "active" : ""}" data-mp4-q="auto">${isEn() ? "Auto" : "Авто"}</button>
                ${rt.media.qualities.map((q) => `<button type="button" class="tc-cin-set-opt ${rt.selectedQuality === q.label ? "active" : ""}" data-mp4-q="${esc(q.label)}">${esc(q.label)}${q.height >= 720 ? `<span class="tc-cin-hd-tag">HD</span>` : ""}</button>`).join("")}
              </div>
            </div>
          `);
        } else {
          const curRes = rt && rt.videoEl && rt.videoEl.videoHeight ? `${rt.videoEl.videoHeight}p` : (isEn() ? "Source" : "Исходное");
          sections.push(`
            <div class="tc-cin-set-sec">
              <div class="tc-cin-set-title">${isEn() ? "Quality" : "Качество видео"}</div>
              <div style="font-size:11px;color:var(--tc-text-muted)">${esc(curRes)}</div>
            </div>
          `);
        }

        // 2. Playback Speed (synced across room)
        const rates = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
        sections.push(`
          <div class="tc-cin-set-sec">
            <div class="tc-cin-set-title">${isEn() ? "Playback speed (synced)" : "Скорость (синхронно)"}</div>
            <div class="tc-cin-set-grid">
              ${rates.map((r) => `<button type="button" class="tc-cin-set-opt ${(c.rate || 1) === r ? "active" : ""}" data-cin-rate="${r}">${r === 1 ? (isEn() ? "Normal" : "1x") : `${r}x`}</button>`).join("")}
            </div>
          </div>
        `);

        // 3. HLS Audio Tracks (when multiple exist)
        if (rt && rt.hlsInst && Array.isArray(rt.hlsInst.audioTracks) && rt.hlsInst.audioTracks.length > 1) {
          const curA = rt.hlsInst.audioTrack;
          sections.push(`
            <div class="tc-cin-set-sec">
              <div class="tc-cin-set-title">${isEn() ? "Audio track" : "Аудиодорожка"}</div>
              <div class="tc-cin-set-grid">
                ${rt.hlsInst.audioTracks.map((tr, i) => `<button type="button" class="tc-cin-set-opt ${curA === i ? "active" : ""}" data-hls-aud="${i}">${esc(tr.name || tr.lang || `#${i + 1}`)}</button>`).join("")}
              </div>
            </div>
          `);
        }

        // 4. Subtitles (HLS or native textTracks)
        if (rt && rt.hlsInst && Array.isArray(rt.hlsInst.subtitleTracks) && rt.hlsInst.subtitleTracks.length > 0) {
          const curS = rt.hlsInst.subtitleTrack;
          sections.push(`
            <div class="tc-cin-set-sec">
              <div class="tc-cin-set-title">${isEn() ? "Subtitles" : "Субтитры"}</div>
              <div class="tc-cin-set-grid">
                <button type="button" class="tc-cin-set-opt ${curS < 0 ? "active" : ""}" data-hls-sub="-1">${isEn() ? "Off" : "Выкл"}</button>
                ${rt.hlsInst.subtitleTracks.map((tr, i) => `<button type="button" class="tc-cin-set-opt ${curS === i ? "active" : ""}" data-hls-sub="${i}">${esc(tr.name || tr.lang || `#${i + 1}`)}</button>`).join("")}
              </div>
            </div>
          `);
        } else if (rt && rt.videoEl && rt.videoEl.textTracks && rt.videoEl.textTracks.length > 0) {
          const tracks = Array.from(rt.videoEl.textTracks);
          const anyShowing = tracks.some((t) => t.mode === "showing");
          sections.push(`
            <div class="tc-cin-set-sec">
              <div class="tc-cin-set-title">${isEn() ? "Subtitles" : "Субтитры"}</div>
              <div class="tc-cin-set-grid">
                <button type="button" class="tc-cin-set-opt ${!anyShowing ? "active" : ""}" data-txt-sub="-1">${isEn() ? "Off" : "Выкл"}</button>
                ${tracks.map((tr, i) => `<button type="button" class="tc-cin-set-opt ${tr.mode === "showing" ? "active" : ""}" data-txt-sub="${i}">${esc(tr.label || tr.language || `#${i + 1}`)}</button>`).join("")}
              </div>
            </div>
          `);
        }

        // 5. Fallback source switch if multiple candidates exist
        const cands = rt && rt.media ? this._buildCinemaCandidates(rt.media) : [];
        if (cands.length > 1) {
          sections.push(`
            <div class="tc-cin-set-sec" style="display:flex;justify-content:space-between;align-items:center">
              <span class="tc-cin-set-title" style="margin:0">${isEn() ? "Stream source" : "Резервный поток"}</span>
              <button type="button" class="tc-btn tc-btn-ghost" id="tc-cin-alt-btn" style="height:24px;padding:0 8px;font-size:11px">🔀 ${isEn() ? "Switch" : "Переключить"}</button>
            </div>
          `);
        }

        settingsPop.innerHTML = sections.join("");

        settingsPop.querySelectorAll("[data-hls-lvl]").forEach((b) => {
          b.onclick = (e) => {
            e.stopPropagation();
            const r = getRt();
            if (!r || !r.hlsInst) return;
            const lv = parseInt(b.dataset.hlsLvl, 10);
            r.hlsLevel = isNaN(lv) ? -1 : lv;
            try { r.hlsInst.currentLevel = r.hlsLevel; } catch {}
            renderSettingsMenu();
            syncControlsUi();
          };
        });
        settingsPop.querySelectorAll("[data-mp4-q]").forEach((b) => {
          b.onclick = (e) => {
            e.stopPropagation();
            const r = getRt();
            if (!r) return;
            const q = b.dataset.mp4Q || "auto";
            r.selectedQuality = q;
            r.altStep = 0;
            this.cinemaPrefQuality = q;
            try { localStorage.setItem("tc_cin_pref_q", q); } catch {}
            const curT = r.videoEl && isFinite(r.videoEl.currentTime) ? r.videoEl.currentTime : this.calcCinPos(c);
            this._attachCinemaMediaSource(r, { resumeAt: curT });
            settingsOpen = false;
            renderSettingsMenu();
            syncControlsUi();
          };
        });
        settingsPop.querySelectorAll("[data-cin-rate]").forEach((b) => {
          b.onclick = (e) => {
            e.stopPropagation();
            const rate = parseFloat(b.dataset.cinRate) || 1;
            const r = getRt();
            const t = r && r.videoEl && isFinite(r.videoEl.currentTime) ? Math.round(r.videoEl.currentTime * 10) / 10 : Math.round(this.calcCinPos(c) * 10) / 10;
            this._sendOp(chatId, "cinema", { a: "ctrl", rate, t });
            renderSettingsMenu();
            syncControlsUi();
          };
        });
        settingsPop.querySelectorAll("[data-hls-aud]").forEach((b) => {
          b.onclick = (e) => {
            e.stopPropagation();
            const r = getRt();
            if (r && r.hlsInst) { try { r.hlsInst.audioTrack = parseInt(b.dataset.hlsAud, 10) || 0; } catch {} }
            renderSettingsMenu();
          };
        });
        settingsPop.querySelectorAll("[data-hls-sub]").forEach((b) => {
          b.onclick = (e) => {
            e.stopPropagation();
            const r = getRt();
            if (r && r.hlsInst) { try { r.hlsInst.subtitleTrack = parseInt(b.dataset.hlsSub, 10); } catch {} }
            renderSettingsMenu();
          };
        });
        settingsPop.querySelectorAll("[data-txt-sub]").forEach((b) => {
          b.onclick = (e) => {
            e.stopPropagation();
            const r = getRt();
            const idx = parseInt(b.dataset.txtSub, 10);
            if (r && r.videoEl && r.videoEl.textTracks) {
              Array.from(r.videoEl.textTracks).forEach((tr, i) => { tr.mode = (i === idx ? "showing" : "disabled"); });
            }
            renderSettingsMenu();
          };
        });
        const altBtn = settingsPop.querySelector("#tc-cin-alt-btn");
        if (altBtn) {
          altBtn.onclick = (e) => {
            e.stopPropagation();
            const r = getRt();
            if (r) {
              r.altStep++;
              this._attachCinemaMediaSource(r, { resumeAt: r.videoEl ? r.videoEl.currentTime : this.calcCinPos(c) });
            }
            settingsOpen = false;
            renderSettingsMenu();
          };
        }
      };

      const renderOverlay = () => {
        const rt = getRt();
        if (!c.url) {
          if (slot.firstChild) slot.innerHTML = "";
          overlay.style.display = "flex";
          overlay.innerHTML = `
            <div class="tc-cin-empty">
              <div style="font-size:38px">🎬</div>
              <div style="font-size:15px;font-weight:700;color:#fff">${isEn() ? "Kimerra Cinema" : "Кинотеатр Kimerra"}</div>
              <div style="font-size:12px;color:var(--tc-text-muted)">${isEn()
                ? "Paste a link (YouTube, Twitch, Rutube, VK Video, Vimeo, MP4/WebM/M3U8) — everyone watches & controls together"
                : "Вставьте ссылку (YouTube, Twitch, Rutube, VK Видео, Vimeo, MP4/WebM/M3U8) — видео продолжает играть в фоне при переходе на другие вкладки"}</div>
            </div>
          `;
          return;
        }
        if (rt && rt.videoEl && rt.videoEl.parentNode !== slot) {
          slot.innerHTML = "";
          slot.appendChild(rt.videoEl);
          rt.videoEl.onclick = () => playBtn.click();
          rt.videoEl.ondblclick = () => {
            if (NS.UI) NS.UI.setStageMode(NS.UI.stageMode === "fullscreen" ? "embedded" : "fullscreen");
          };
        }
        if (!rt || rt.status === "resolving") {
          overlay.style.display = "flex";
          overlay.innerHTML = `
            <div class="tc-cin-empty">
              <div style="font-size:30px">⏳</div>
              <div style="font-size:13px;color:var(--tc-text-muted)">${isEn() ? "Resolving video stream…" : "Получаем видеопоток…"}</div>
            </div>
          `;
        } else if (rt.status === "buffering") {
          overlay.style.display = "flex";
          overlay.innerHTML = `<div style="font-size:13px;color:#e5e7eb;padding:8px 14px;border-radius:8px;background:rgba(0,0,0,0.6)">⏳ ${isEn() ? "Buffering stream…" : "Загрузка видеопотока…"}</div>`;
        } else if (rt.status === "error") {
          overlay.style.display = "flex";
          overlay.innerHTML = `
            <div class="tc-cin-empty">
              <div style="font-size:34px">⚠️</div>
              <div style="font-size:15px;font-weight:700;color:#fff">${isEn() ? "Stream unavailable" : "Не удалось открыть поток"}</div>
              <div style="font-size:12px;color:var(--tc-text-muted);max-width:460px;line-height:1.45">${esc(rt.errorMsg || this._describeCinemaError(rt.media))}</div>
              <div style="display:flex;gap:8px;margin-top:6px">
                <button type="button" class="tc-btn tc-btn-primary" id="tc-cin-retry-btn" style="height:30px;font-size:12px">🔄 ${isEn() ? "Retry" : "Повторить"}</button>
              </div>
            </div>
          `;
          const rb = overlay.querySelector("#tc-cin-retry-btn");
          if (rb) rb.onclick = () => this._startCinemaPlayback(chatId, c.url, null, true);
        } else {
          overlay.style.display = "none";
          overlay.innerHTML = "";
        }
      };

      const syncControlsUi = () => {
        const rt = getRt();
        const vid = rt && rt.videoEl;
        if (document.activeElement !== urlIn && c.url && !urlIn.value) urlIn.value = c.url;
        playBtn.textContent = c.playing ? (isEn() ? "⏸ Pause" : "⏸ Пауза") : (isEn() ? "▶ Play" : "▶ Играть");
        const curPos = (vid && vid.readyState >= 1 && isFinite(vid.currentTime)) ? vid.currentTime : this.calcCinPos(c);
        const durS = vid && isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
        if (durS) seekIn.max = String(Math.max(1, Math.floor(durS)));
        if (document.activeElement !== seekIn) seekIn.value = String(Math.floor(curPos));
        timeLbl.textContent = durS ? `${fmtTime(curPos)} / ${fmtTime(durS)}` : fmtTime(curPos);
        if (stopBtn) stopBtn.style.display = c.url ? "" : "none";
        if (qBadge) qBadge.textContent = getQualityBadgeText(rt);
        dmTogBtn.classList.toggle("active", this.danmakuEnabled);
        dmTogBtn.textContent = `💬 Danmaku: ${this.danmakuEnabled ? (isEn() ? "On" : "Вкл") : (isEn() ? "Off" : "Выкл")}`;
        dmLayer.style.display = this.danmakuEnabled ? "block" : "none";
        dmLayer.classList.toggle("is-hidden", !this.danmakuEnabled);
        if (srcChip) {
          const m = (rt && rt.media) || c.media;
          if (m && c.url) {
            const pLbl = m.provider || "Web";
            srcChip.textContent = m.title ? `${pLbl}: ${m.title}` : pLbl;
            srcChip.title = srcChip.textContent;
            srcChip.style.display = "";
          } else {
            srcChip.style.display = "none";
          }
        }
        if (selBar) {
          const m = (rt && rt.media) || c.media;
          const players = (m && Array.isArray(m.players)) ? m.players.filter((x) => x && x.url) : [];
          const episodes = (m && Array.isArray(m.episodes)) ? m.episodes.filter((x) => x && x.url) : [];
          const showP = players.length > 1;
          const showE = episodes.length > 1;
          selBar.style.display = (showP || showE) ? "flex" : "none";
          if (playerWrap) playerWrap.style.display = showP ? "flex" : "none";
          if (epWrap) epWrap.style.display = showE ? "flex" : "none";
          const sig = `${c.url || ""}|P:${players.map((x) => x.url).join(",")}|E:${episodes.map((x) => x.url).join(",")}`;
          if ((showP || showE) && sig !== lastSelSig) {
            lastSelSig = sig;
            const curU = String(c.url || (m && m.finalUrl) || "");
            if (showP && playerSel) {
              playerSel.innerHTML = players.map((p) => `<option value="${esc(p.url)}">${esc(p.label || p.url)}</option>`).join("");
              const matchP = players.find((p) => p.url === curU);
              if (matchP) playerSel.value = matchP.url;
            }
            if (showE && epSel) {
              epSel.innerHTML = episodes.map((ep) => `<option value="${esc(ep.url)}">${esc(ep.label || ep.url)}</option>`).join("");
              const matchE = episodes.find((ep) => ep.url === curU);
              if (matchE) epSel.value = matchE.url;
            }
          }
          if (showE && epSel) {
            if (epPrev) epPrev.disabled = epSel.selectedIndex <= 0;
            if (epNext) epNext.disabled = epSel.selectedIndex < 0 || epSel.selectedIndex >= epSel.options.length - 1;
          }
        }
        if (settingsOpen) renderSettingsMenu();
      };

      const refreshView = (withOverlay = false) => {
        if (!containerEl.isConnected) return;
        if (withOverlay) renderOverlay();
        else if (getRt() && getRt().status === "playing" && overlay.style.display !== "none") renderOverlay();
        syncControlsUi();
      };

      // Reuse already-running Cinema runtime for this channel (zero interruption on tab switch!),
      // or start playback if the channel has a shared URL and runtime isn't active yet.
      if (c.url) {
        const existingRt = getRt();
        if (existingRt && existingRt.url === c.url && existingRt.videoEl) {
          existingRt.uiHook = refreshView;
          slot.innerHTML = "";
          slot.appendChild(existingRt.videoEl);
          existingRt.videoEl.onclick = () => playBtn.click();
          existingRt.videoEl.ondblclick = () => {
            if (NS.UI) NS.UI.setStageMode(NS.UI.stageMode === "fullscreen" ? "embedded" : "fullscreen");
          };
          this._applyCinemaPlaybackState(existingRt, false);
        } else {
          this._startCinemaPlayback(chatId, c.url, null, false);
          const nr = getRt();
          if (nr) nr.uiHook = refreshView;
        }
      }
      renderOverlay();
      syncControlsUi();

      const loadUrlFn = async (rawInput) => {
        const raw = String(rawInput || "").trim();
        if (!raw || resolvingInput) return;
        const quick = resolveMediaSource(raw);
        if (!quick) return NS.UI && NS.UI.toast("Некорректная ссылка на видео/стрим", "warn");
        resolvingInput = true;
        loadBtn.disabled = true;
        const prevBtnTxt = loadBtn.textContent;
        loadBtn.textContent = isEn() ? "Loading..." : "Загрузка...";
        overlay.style.display = "flex";
        overlay.innerHTML = `
          <div class="tc-cin-empty">
            <div style="font-size:30px">⏳</div>
            <div style="font-size:13px;color:var(--tc-text-muted)">${isEn() ? "Resolving video stream…" : "Получаем видеопоток…"}</div>
          </div>
        `;
        let resolved = quick;
        try {
          if (NS.Api && typeof NS.Api.nativeMediaResolve === "function") {
            const nat = await NS.Api.nativeMediaResolve(raw).catch(() => null);
            if (nat && (nat.ok || nat.error)) {
              resolved = { ...quick, ...nat, url: nat.url || quick.url };
            }
          }
        } finally {
          resolvingInput = false;
          loadBtn.disabled = false;
          loadBtn.textContent = prevBtnTxt;
        }
        const sharedUrl = resolved.url || raw;
        await this._sendOp(chatId, "cinema", {
          a: "load",
          url: sharedUrl,
          media: stripLocalMedia(resolved),
          title: resolved.title || resolved.provider,
          playing: true,
          t: 0,
          rate: 1,
          byName: myName()
        });
        this._startCinemaPlayback(chatId, sharedUrl, { ...resolved, url: sharedUrl }, true);
        const nr = getRt();
        if (nr) nr.uiHook = refreshView;
        refreshView(true);
      };

      loadBtn.onclick = () => loadUrlFn(urlIn.value);
      urlIn.onkeydown = (e) => { if (e.key === "Enter") loadUrlFn(urlIn.value); };
      if (playerSel) {
        playerSel.onchange = () => {
          if (playerSel.value) {
            urlIn.value = playerSel.value;
            loadUrlFn(playerSel.value);
          }
        };
      }
      if (epSel) {
        epSel.onchange = () => {
          if (epSel.value) {
            urlIn.value = epSel.value;
            loadUrlFn(epSel.value);
          }
        };
      }
      if (epPrev && epSel) {
        epPrev.onclick = () => {
          const i = epSel.selectedIndex;
          if (i > 0) {
            const val = epSel.options[i - 1].value;
            urlIn.value = val;
            loadUrlFn(val);
          }
        };
      }
      if (epNext && epSel) {
        epNext.onclick = () => {
          const i = epSel.selectedIndex;
          if (i >= 0 && i < epSel.options.length - 1) {
            const val = epSel.options[i + 1].value;
            urlIn.value = val;
            loadUrlFn(val);
          }
        };
      }
      containerEl.querySelector("#tc-cin-qadd").onclick = () => {
        const u = String(urlIn.value || "").trim();
        if (u) this._sendOp(chatId, "cinema", { a: "qadd", qid: uid(), url: u, byName: myName() });
      };
      dmTogBtn.onclick = () => {
        this.setDanmakuEnabled(!this.danmakuEnabled);
        syncControlsUi();
      };
      playBtn.onclick = () => {
        const rt = getRt();
        const vid = rt && rt.videoEl;
        const t = vid && isFinite(vid.currentTime) ? Math.round(vid.currentTime * 10) / 10 : Math.round(this.calcCinPos(c) * 10) / 10;
        this._sendOp(chatId, "cinema", { a: "ctrl", playing: !c.playing, t, rate: c.rate || 1 });
        refreshView(false);
      };
      seekIn.onchange = (e) => {
        const t = parseInt(e.target.value, 10) || 0;
        this._sendOp(chatId, "cinema", { a: "ctrl", t, playing: c.playing, rate: c.rate || 1 });
        refreshView(false);
      };
      containerEl.querySelector("#tc-cin-sync").onclick = () => {
        const rt = getRt();
        if (rt && rt.videoEl) {
          this._applyCinemaPlaybackState(rt, true);
        } else if (c.url) {
          this._startCinemaPlayback(chatId, c.url, null, true);
          const nr = getRt();
          if (nr) nr.uiHook = refreshView;
        }
        refreshView(true);
      };
      if (stopBtn) {
        stopBtn.onclick = () => {
          this._sendOp(chatId, "cinema", { a: "stop" });
          urlIn.value = "";
          refreshView(true);
        };
      }
      if (gearBtn) {
        gearBtn.onclick = (e) => {
          e.stopPropagation();
          settingsOpen = !settingsOpen;
          renderSettingsMenu();
        };
      }
      containerEl.addEventListener("click", (e) => {
        if (settingsOpen && !settingsPop.contains(e.target) && !gearBtn.contains(e.target)) {
          settingsOpen = false;
          renderSettingsMenu();
        }
      });
      if (pipBtn) {
        pipBtn.onclick = async () => {
          const rt = getRt();
          const vid = rt && rt.videoEl;
          if (!vid || typeof vid.requestPictureInPicture !== "function") {
            return NS.UI && NS.UI.toast("Картинка в картинке недоступна для этого видео", "warn");
          }
          try {
            if (document.pictureInPictureElement === vid) await document.exitPictureInPicture();
            else await vid.requestPictureInPicture();
          } catch {}
        };
      }
      if (fsBtn) {
        fsBtn.onclick = () => {
          if (NS.UI) NS.UI.setStageMode(NS.UI.stageMode === "fullscreen" ? "embedded" : "fullscreen");
        };
      }
      volIn.oninput = (e) => {
        this.cinemaLocalVol = parseInt(e.target.value, 10) || 0;
        try { localStorage.setItem("tc_cinema_vol", String(this.cinemaLocalVol)); } catch {}
        const rt = getRt();
        if (rt) this._applyCinemaVolumeToRt(rt);
      };

      containerEl.querySelectorAll("[data-dm-clr]").forEach((b) => {
        b.onclick = () => { dmColor = b.dataset.dmClr; containerEl.querySelectorAll("[data-dm-clr]").forEach((x) => x.classList.toggle("active", x === b)); };
      });

      const sendDm = (extra = {}) => {
        const inp = containerEl.querySelector("#tc-cin-dm-in");
        const text = String((extra.text !== undefined ? extra.text : inp.value) || "").trim().slice(0, 80);
        if (!text && !extra.gif) return;
        if (extra.text === undefined && inp) inp.value = "";
        this._sendOp(chatId, "cinema", { a: "danmaku", text, color: dmColor, ...extra }, true);
      };
      containerEl.querySelector("#tc-cin-dm-send").onclick = () => sendDm();
      containerEl.querySelector("#tc-cin-dm-in").onkeydown = (e) => { if (e.key === "Enter") sendDm(); };

      const toggleDrawer = (mode) => {
        drawerMode = drawerMode === mode ? null : mode;
        if (!drawerMode) { drawer.style.display = "none"; return; }
        drawer.style.display = "flex";
        if (drawerMode === "emoji") {
          drawer.innerHTML = DANMAKU_STICKERS.map((em) => `<button type="button" class="tc-btn tc-btn-ghost" data-dm-pick="${em}" style="height:30px;padding:0 8px;font-size:17px">${em}</button>`).join("");
          drawer.querySelectorAll("[data-dm-pick]").forEach((b) => {
            b.onclick = () => { sendDm({ text: b.dataset.dmPick }); drawer.style.display = "none"; drawerMode = null; };
          });
        } else {
          drawer.innerHTML = `
            ${DANMAKU_GIFS.map((g) => `<button type="button" class="tc-danmaku-gif-badge" data-dm-gif-badge="${g.id}" style="background:${g.bg};border:0;cursor:pointer">${esc(g.label)}</button>`).join("")}
            <input id="tc-cin-gif-url" class="tc-input" placeholder="Ссылка на .gif / .webp..." style="flex:1;height:28px;font-size:11px;min-width:160px"/>
            <button type="button" class="tc-btn tc-btn-primary" id="tc-cin-gif-go" style="height:28px;font-size:11px">Отправить GIF</button>
          `;
          drawer.querySelectorAll("[data-dm-gif-badge]").forEach((b) => {
            const g = DANMAKU_GIFS.find((x) => x.id === b.dataset.dmGifBadge);
            b.onclick = () => { if (g) sendDm({ text: g.label, badgeBg: g.bg }); drawer.style.display = "none"; drawerMode = null; };
          });
          drawer.querySelector("#tc-cin-gif-go").onclick = () => {
            const gu = String(drawer.querySelector("#tc-cin-gif-url").value || "").trim();
            if (/^https?:\/\//i.test(gu)) { sendDm({ gif: gu, text: "" }); drawer.style.display = "none"; drawerMode = null; }
          };
        }
      };
      containerEl.querySelector("#tc-cin-dm-emo").onclick = () => toggleDrawer("emoji");
      containerEl.querySelector("#tc-cin-dm-gif").onclick = () => toggleDrawer("gif");

      this._mounted = {
        chatId,
        tab: "cinema",
        container: containerEl,
        onSync: (op) => {
          if (op && op.a === "danmaku") return;
          const rt = getRt();
          if (c.url) {
            if (!rt || rt.url !== c.url) {
              this._startCinemaPlayback(chatId, c.url, null, true);
              const nr = getRt();
              if (nr) nr.uiHook = refreshView;
            } else {
              rt.uiHook = refreshView;
              this._applyCinemaPlaybackState(rt, !!(op && op.a === "ctrl"));
            }
          }
          refreshView(true);
        },
        cleanup: () => {
          // Continuous background playback: reparent live <video> into hidden bg host instead of stopping!
          const rt = getRt();
          if (rt) {
            rt.uiHook = null;
            if (!this.isMuted(chatId, "cinema") && rt.videoEl && c.url) {
              const bg = this._ensureCinBgHost();
              if (rt.videoEl.parentNode !== bg) bg.appendChild(rt.videoEl);
            }
          }
          this.emit();
        }
      };
    }

    // ==================== DJ DECK ====================
    _getDjCaptureStream() {
      if (!this._djAudio) return null;
      try {
        if (typeof this._djAudio.captureStream === "function") return this._djAudio.captureStream();
        if (typeof this._djAudio.mozCaptureStream === "function") return this._djAudio.mozCaptureStream();
      } catch (_) {}
      try {
        if (!this._djCaptureDest) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return null;
          this._djCaptureCtx = this._djCaptureCtx || new AC();
          if (this._djCaptureCtx.state === "suspended") this._djCaptureCtx.resume().catch(() => {});
          this._djCaptureSrc = this._djCaptureCtx.createMediaElementSource(this._djAudio);
          this._djCaptureDest = this._djCaptureCtx.createMediaStreamDestination();
          this._djCaptureSrc.connect(this._djCaptureDest);
          this._djCaptureSrc.connect(this._djCaptureCtx.destination);
        }
        return this._djCaptureDest.stream;
      } catch (_) {
        return null;
      }
    }

    async _handleDjRtcSignal(chatId, fromGuid, pkt) {
      if (!pkt || !fromGuid || fromGuid === NS.Api.getMyGuid()) return;
      const iceCfg = (NS.VoiceFx && NS.VoiceFx.getIceConfig && NS.VoiceFx.getIceConfig()) || {
        iceServers: [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }]
      };
      const sendSig = (payload) => {
        if (this._rtcSend) this._rtcSend(chatId, { kind: "act", sub: "dj-rtc", ...payload }).catch(() => {});
      };
      try {
        if (pkt.t === "req" && pkt.trackId) {
          if (!this._djLocalFiles.has(pkt.trackId) || !this._djAudio) return;
          const prev = this._djOutPeers.get(fromGuid);
          if (prev && prev.pc) { try { prev.pc.close(); } catch {} }
          const pc = new RTCPeerConnection(iceCfg);
          const stream = this._getDjCaptureStream();
          if (stream) {
            for (const tr of stream.getAudioTracks()) pc.addTrack(tr, stream);
          }
          const outEntry = { pc, trackId: pkt.trackId, iceBuf: [], iceTm: null };
          this._djOutPeers.set(fromGuid, outEntry);
          pc.onicecandidate = (e) => {
            if (!e.candidate) return;
            outEntry.iceBuf.push(e.candidate.toJSON ? e.candidate.toJSON() : e.candidate);
            if (!outEntry.iceTm) {
              outEntry.iceTm = setTimeout(() => {
                outEntry.iceTm = null;
                if (outEntry.iceBuf.length) sendSig({ t: "ice", role: "out", trackId: pkt.trackId, cs: outEntry.iceBuf.splice(0, 12), to: fromGuid });
              }, 80);
            }
          };
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sendSig({ t: "offer", trackId: pkt.trackId, sdp: pc.localDescription.sdp, to: fromGuid });
        } else if (pkt.t === "offer" && pkt.sdp && pkt.trackId) {
          if (this._djInPeer) {
            try { this._djInPeer.pc && this._djInPeer.pc.close(); } catch {}
            if (this._djInPeer.audioEl) {
              try { this._djInPeer.audioEl.pause(); this._djInPeer.audioEl.srcObject = null; this._djInPeer.audioEl.remove(); } catch {}
            }
          }
          const pc = new RTCPeerConnection(iceCfg);
          const audioEl = document.createElement("audio");
          audioEl.autoplay = true;
          audioEl.style.display = "none";
          document.body.appendChild(audioEl);
          const inEntry = { pc, fromGuid, trackId: pkt.trackId, audioEl, reqAt: Date.now(), iceBuf: [], iceTm: null };
          this._djInPeer = inEntry;
          pc.ontrack = (ev) => {
            const st = (ev.streams && ev.streams[0]) || new MediaStream([ev.track]);
            audioEl.srcObject = st;
            const d = this.getState(chatId).dj;
            const vol01 = (NS.Sync && NS.Sync.selfDeafened) ? 0 : Math.max(0, Math.min(1, Number(this.djLocalVol ?? 75) / 100));
            audioEl.volume = vol01;
            audioEl.muted = vol01 === 0;
            if (d.playing) audioEl.play().catch(() => {});
          };
          pc.onicecandidate = (e) => {
            if (!e.candidate) return;
            inEntry.iceBuf.push(e.candidate.toJSON ? e.candidate.toJSON() : e.candidate);
            if (!inEntry.iceTm) {
              inEntry.iceTm = setTimeout(() => {
                inEntry.iceTm = null;
                if (inEntry.iceBuf.length) sendSig({ t: "ice", role: "in", trackId: pkt.trackId, cs: inEntry.iceBuf.splice(0, 12), to: fromGuid });
              }, 80);
            }
          };
          await pc.setRemoteDescription({ type: "offer", sdp: pkt.sdp });
          const ans = await pc.createAnswer();
          await pc.setLocalDescription(ans);
          sendSig({ t: "answer", trackId: pkt.trackId, sdp: pc.localDescription.sdp, to: fromGuid });
        } else if (pkt.t === "answer" && pkt.sdp) {
          const out = this._djOutPeers.get(fromGuid);
          if (out && out.pc && out.trackId === pkt.trackId) {
            await out.pc.setRemoteDescription({ type: "answer", sdp: pkt.sdp });
          }
        } else if (pkt.t === "ice" && Array.isArray(pkt.cs)) {
          const pc = pkt.role === "in" ? (this._djOutPeers.get(fromGuid)?.pc) : (this._djInPeer?.pc);
          if (pc) {
            for (const c of pkt.cs) {
              pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
            }
          }
        }
      } catch (_) {}
    }

    _ensureDjDsp(aud) {
      if (!aud) return null;
      if (this._djDsp && this._djSrcNode) {
        if (this._djCtx && this._djCtx.state === "suspended") this._djCtx.resume().catch(() => {});
        return this._djDsp;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        const ctx = new AC();
        if (ctx.state === "suspended") ctx.resume().catch(() => {});
        const src = ctx.createMediaElementSource(aud);
        const low = ctx.createBiquadFilter();
        low.type = "lowshelf";
        low.frequency.value = 220;
        const mid = ctx.createBiquadFilter();
        mid.type = "peaking";
        mid.frequency.value = 1000;
        mid.Q.value = 1.0;
        const high = ctx.createBiquadFilter();
        high.type = "highshelf";
        high.frequency.value = 4000;
        const flt = ctx.createBiquadFilter();
        flt.type = "allpass";
        flt.frequency.value = 1000;

        // Echo network
        const echoDry = ctx.createGain();
        echoDry.gain.value = 1.0;
        const echoDelay = ctx.createDelay(1.0);
        echoDelay.delayTime.value = 0.28;
        const echoFb = ctx.createGain();
        echoFb.gain.value = 0.35;
        const echoWet = ctx.createGain();
        echoWet.gain.value = 0.0;
        const echoMix = ctx.createGain();
        echoMix.gain.value = 1.0;
        flt.connect(echoDry);
        flt.connect(echoDelay);
        echoDelay.connect(echoFb);
        echoFb.connect(echoDelay);
        echoDelay.connect(echoWet);
        echoDry.connect(echoMix);
        echoWet.connect(echoMix);

        // Reverb network (stereo 1.3s exponential noise)
        const revDry = ctx.createGain();
        revDry.gain.value = 1.0;
        const conv = ctx.createConvolver();
        const revLen = Math.floor(ctx.sampleRate * 1.3);
        const revBuf = ctx.createBuffer(2, revLen, ctx.sampleRate);
        for (let c = 0; c < 2; c++) {
          const ch = revBuf.getChannelData(c);
          for (let i = 0; i < revLen; i++) {
            ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / revLen, 2.5);
          }
        }
        conv.buffer = revBuf;
        const revWet = ctx.createGain();
        revWet.gain.value = 0.0;
        const revMix = ctx.createGain();
        revMix.gain.value = 1.0;
        echoMix.connect(revDry);
        echoMix.connect(conv);
        conv.connect(revWet);
        revDry.connect(revMix);
        revWet.connect(revMix);

        // 8D Stereo Panner + LFO
        const panner = ctx.createStereoPanner();
        panner.pan.value = 0;
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.25;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 0.0;
        lfo.connect(lfoGain);
        lfoGain.connect(panner.pan);
        lfo.start();

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        const outGain = ctx.createGain();
        outGain.gain.value = 1.0;

        src.connect(low);
        low.connect(mid);
        mid.connect(high);
        high.connect(flt);
        revMix.connect(panner);
        panner.connect(analyser);
        analyser.connect(outGain);
        outGain.connect(ctx.destination);

        this._djCtx = ctx;
        this._djSrcNode = src;
        this._djAnalyser = analyser;
        this._djGain = outGain;
        this._djDsp = { low, mid, high, flt, echoWet, revWet, lfo, lfoGain, outGain };
        return this._djDsp;
      } catch {
        return null;
      }
    }

    _applyDjDsp(chatId, d) {
      const fx = (d && d.fx) || this._defaultDjFx();
      const aud = this._djAudio;
      if (aud) {
        const rate = Math.max(0.5, Math.min(1.5, (Number(fx.bpmPct) || 100) / 100));
        if (Math.abs((aud.playbackRate || 1) - rate) > 0.005) {
          try { aud.playbackRate = rate; } catch {}
        }
        const kl = fx.keyLock !== false;
        try {
          if ("preservesPitch" in aud) aud.preservesPitch = kl;
          if ("mozPreservesPitch" in aud) aud.mozPreservesPitch = kl;
          if ("webkitPreservesPitch" in aud) aud.webkitPreservesPitch = kl;
        } catch {}
      }
      if (!this._djDsp || !this._djCtx) return;
      const now = this._djCtx.currentTime;
      const dsp = this._djDsp;
      dsp.low.gain.setValueAtTime(fx.killLow ? -40 : (Number(fx.eqLow) || 0), now);
      dsp.mid.gain.setValueAtTime(fx.killMid ? -40 : (Number(fx.eqMid) || 0), now);
      dsp.high.gain.setValueAtTime(fx.killHigh ? -40 : (Number(fx.eqHigh) || 0), now);
      const fv = Number(fx.filter) || 0;
      if (Math.abs(fv) < 3) {
        dsp.flt.type = "allpass";
        dsp.flt.frequency.setValueAtTime(1000, now);
      } else if (fv < 0) {
        dsp.flt.type = "lowpass";
        const hz = 18000 * Math.pow(250 / 18000, Math.abs(fv) / 100);
        dsp.flt.frequency.setValueAtTime(Math.max(180, hz), now);
      } else {
        dsp.flt.type = "highpass";
        const hz = 40 * Math.pow(6500 / 40, fv / 100);
        dsp.flt.frequency.setValueAtTime(Math.min(7000, hz), now);
      }
      dsp.echoWet.gain.setValueAtTime(Math.max(0, Math.min(0.85, (Number(fx.echo) || 0) / 120)), now);
      dsp.revWet.gain.setValueAtTime(Math.max(0, Math.min(0.95, (Number(fx.reverb) || 0) / 105)), now);
      dsp.lfoGain.gain.setValueAtTime(fx.pan8d ? 0.85 : 0.0, now);
    }

    _syncDjAudioElement(chatId, d) {
      if (this.isMuted(chatId, "dj")) {
        this._stopDjAudio();
        return;
      }
      const cur = d.queue[d.index] || null;
      if (!cur || !cur.url) {
        this._stopDjAudio();
        return;
      }
      const inRoom = !!(NS.Sync && NS.Sync.voiceChannelId === chatId && NS.Sync.activeRoomId);
      const djMounted = !!(this._mounted && this._mounted.chatId === chatId && this._mounted.tab === "dj");
      if (!inRoom && !djMounted) {
        this._stopDjAudio();
        return;
      }

      this._djActiveChatId = chatId;
      const vol01 = (NS.Sync && NS.Sync.selfDeafened)
        ? 0
        : Math.max(0, Math.min(1, Number(this.djLocalVol ?? 75) / 100));

      // Peer's large local audio file shared over WebRTC relay (`tc-local://<trackId>`)
      if (cur.url.startsWith("tc-local://")) {
        const trackId = cur.url.slice("tc-local://".length);
        const localRec = this._djLocalFiles.get(trackId);
        if (localRec && localRec.blobUrl) {
          if (this._djInPeer) {
            try { this._djInPeer.pc && this._djInPeer.pc.close(); } catch {}
            if (this._djInPeer.audioEl) { try { this._djInPeer.audioEl.pause(); this._djInPeer.audioEl.remove(); } catch {} }
            this._djInPeer = null;
          }
          if (!this._djAudio) {
            this._djAudio = new Audio();
            this._djAudio.preload = "auto";
          }
          const key = cur.id + "|" + localRec.blobUrl;
          if (this._djCurKey !== key) {
            if (this._djHlsDestroy) { try { this._djHlsDestroy(); } catch {} this._djHlsDestroy = null; }
            if (this._djBlobCancel) { try { this._djBlobCancel(); } catch {} this._djBlobCancel = null; }
            if (this._djStallTimer) { clearTimeout(this._djStallTimer); this._djStallTimer = null; }
            this._djAudio.src = localRec.blobUrl;
            this._djCurKey = key;
            this._djAudio.onended = () => {
              const st = this.getState(chatId).dj;
              if (st.queue.length > 0 && (cur.addedByGuid === NS.Api.getMyGuid() || this._canControlDj(chatId, NS.Api.getMyGuid()))) {
                const nextIdx = st.shuffle ? Math.floor(Math.random() * st.queue.length) : ((st.index + 1) % st.queue.length);
                this._sendOp(chatId, "dj", { a: "ctrl", index: nextIdx, playing: true, t: 0 });
              }
            };
          }
          this._djAudio.volume = vol01;
          this._djAudio.muted = vol01 === 0;
          const targetT = this.calcDjPos(d);
          if (isFinite(targetT) && this._djAudio.readyState >= 1 && Math.abs((this._djAudio.currentTime || 0) - targetT) > 2.2) {
            try { this._djAudio.currentTime = targetT; } catch {}
          }
          if (d.playing) this._djAudio.play().catch(() => {});
          else this._djAudio.pause();
          return;
        }

        // Listener side: receive from uploader via WebRTC audio track
        if (this._djAudio) {
          try { this._djAudio.pause(); this._djAudio.src = ""; } catch {}
          this._djAudio = null;
          this._djCurKey = "";
        }
        if (this._djInPeer && this._djInPeer.audioEl) {
          this._djInPeer.audioEl.volume = vol01;
          this._djInPeer.audioEl.muted = vol01 === 0;
          if (d.playing) this._djInPeer.audioEl.play().catch(() => {});
          else this._djInPeer.audioEl.pause();
        }
        if (!d.playing) return;
        const needReq = !this._djInPeer ||
          this._djInPeer.trackId !== trackId ||
          this._djInPeer.fromGuid !== cur.addedByGuid ||
          (this._djInPeer.pc && this._djInPeer.pc.connectionState !== "connected" && Date.now() - (this._djInPeer.reqAt || 0) > 4000);
        if (needReq && this._rtcSend && cur.addedByGuid && cur.addedByGuid !== NS.Api.getMyGuid()) {
          if (!this._djInPeer) this._djInPeer = { pc: null, fromGuid: cur.addedByGuid, trackId, audioEl: null, reqAt: Date.now() };
          else this._djInPeer.reqAt = Date.now();
          this._rtcSend(chatId, { kind: "act", sub: "dj-rtc", t: "req", trackId, to: cur.addedByGuid }).catch(() => {});
        }
        return;
      }

      if (this._djInPeer) {
        try { this._djInPeer.pc && this._djInPeer.pc.close(); } catch {}
        if (this._djInPeer.audioEl) { try { this._djInPeer.audioEl.pause(); this._djInPeer.audioEl.remove(); } catch {} }
        this._djInPeer = null;
      }

      // Per-client URL resolution for http(s) tracks (YouTube, SoundCloud, VK, Rutube, HLS, MP3/M4A...)
      const updateDjStatus = (patch) => {
        this._djStatus = { ...(this._djStatus || {}), ...patch };
        if (this._mounted && this._mounted.chatId === chatId && this._mounted.tab === "dj" && typeof this._mounted.updateStatus === "function") {
          try { this._mounted.updateStatus(); } catch {}
        }
      };

      let rec = null;
      if (/^(https?:|search:)\/\//i.test(cur.url)) {
        const cached = this._djResolvedCache.get(cur.url);
        if (cached && cached.pending) {
          updateDjStatus({ state: "loading", provider: "", error: "" });
          return;
        }
        if (!cached) {
          if (NS.Api && typeof NS.Api.nativeMediaResolve === "function") {
            this._djResolvedCache.set(cur.url, { pending: true });
            updateDjStatus({ state: "loading", provider: "", error: "" });
            NS.Api.nativeMediaResolve(cur.url, "dj").then((nat) => {
              const directExt = /\.(mp3|ogg|wav|flac|aac|m4a|mp4|webm|m3u8)(\?|$|#)/i.test(cur.url);
              const playable = !!(nat && nat.ok && (nat.kind === "audio" || nat.kind === "video" || nat.kind === "hls" || nat.audioPlayUrl || nat.playUrl || nat.audioDirectUrl || nat.directUrl));
              if (!playable && !directExt) {
                const errCode = (nat && nat.error) || "no_audio_stream";
                this._djResolvedCache.set(cur.url, {
                  pending: false,
                  failed: true,
                  error: errCode,
                  provider: (nat && nat.provider) || ""
                });
                this.syncRoomPlayback(chatId);
                return;
              }
              const primarySrc = (nat && (nat.audioPlayUrl || nat.playUrl || nat.audioDirectUrl || nat.directUrl)) || cur.url;
              const altSrc = (nat && nat.playUrl && nat.playUrl !== primarySrc) ? nat.playUrl : "";
              const bestDirect = (nat && (nat.audioDirectUrl || nat.directUrl)) || (!isLocalUrl(cur.url) ? cur.url : "");
              const isHls = (nat && nat.kind === "hls" && (!nat.audioDirectUrl || /\.m3u8(\?|$)/i.test(nat.audioDirectUrl))) ||
                /\.m3u8(%3F|\?|$|&)/i.test(primarySrc) || /\.m3u8(\?|$)/i.test(bestDirect);
              if (nat && nat.title && (cur.autoTitle || !cur.title || cur.title === "Трек" || cur.title === cur.url || cur.title.startsWith("watch"))) {
                cur.title = nat.title;
              }
              this._djResolvedCache.set(cur.url, {
                pending: false,
                failed: false,
                src: primarySrc,
                altSrc,
                directUrl: bestDirect,
                kind: isHls ? "hls" : "audio",
                provider: (nat && nat.provider) || "",
                uaProfile: (nat && nat.uaProfile) || "",
                referer: (nat && (nat.finalUrl || nat.url)) || cur.url
              });
              this.syncRoomPlayback(chatId);
              if (this._mounted && this._mounted.chatId === chatId && this._mounted.tab === "dj" && typeof this._mounted.onSync === "function") {
                try { this._mounted.onSync(); } catch {}
              }
            }).catch(() => {
              const directExt = /\.(mp3|ogg|wav|flac|aac|m4a|mp4|webm|m3u8)(\?|$|#)/i.test(cur.url);
              this._djResolvedCache.set(cur.url, directExt
                ? { pending: false, failed: false, src: cur.url, altSrc: "", directUrl: cur.url, kind: /\.m3u8(\?|$)/i.test(cur.url) ? "hls" : "audio", provider: "", uaProfile: "", referer: cur.url }
                : { pending: false, failed: true, error: "resolve_failed", provider: "" });
              this.syncRoomPlayback(chatId);
            });
            return;
          }
          rec = { pending: false, failed: false, src: cur.url, altSrc: "", directUrl: cur.url, kind: /\.m3u8(\?|$)/i.test(cur.url) ? "hls" : "audio", provider: "", uaProfile: "", referer: cur.url };
          this._djResolvedCache.set(cur.url, rec);
        } else {
          rec = cached;
        }
      } else {
        rec = { pending: false, failed: false, src: cur.url, altSrc: "", directUrl: "", kind: "audio", provider: "Файл", uaProfile: "", referer: "" };
      }

      if (rec && rec.failed) {
        if (this._djAudio) {
          try { this._djAudio.pause(); this._djAudio.src = ""; } catch {}
        }
        this._djCurKey = `${cur.id}|__failed__`;
        updateDjStatus({ state: "error", provider: rec.provider || "", error: rec.error || "no_audio_stream" });
        return;
      }

      const useCors = !!(isLocalUrl(rec.src) || /^(data:|blob:)/i.test(rec.src));
      if (this._djAudio && !!this._djAudio.__tcCors !== useCors && this._djSrcNode) {
        try { this._djAudio.pause(); this._djAudio.src = ""; this._djAudio.remove(); } catch {}
        this._djAudio = null;
        try { this._djSrcNode.disconnect(); } catch {}
        this._djSrcNode = null;
        if (this._djDsp) { try { this._djDsp.lfo && this._djDsp.lfo.stop(); } catch {} this._djDsp = null; }
        if (this._djCtx) { try { this._djCtx.close(); } catch {} this._djCtx = null; }
      }
      if (!this._djAudio) {
        this._djAudio = document.createElement("audio");
        this._djAudio.preload = "auto";
        this._djAudio.autoplay = true;
        this._djAudio.style.display = "none";
        if (useCors) {
          this._djAudio.crossOrigin = "anonymous";
          this._djAudio.__tcCors = true;
        }
        document.body.appendChild(this._djAudio);
      }
      if (useCors) this._ensureDjDsp(this._djAudio);

      const nextKey = `${cur.id}|${rec.src}`;
      if (this._djCurKey !== nextKey) {
        if (this._djHlsDestroy) { try { this._djHlsDestroy(); } catch {} this._djHlsDestroy = null; }
        if (this._djBlobCancel) { try { this._djBlobCancel(); } catch {} this._djBlobCancel = null; }
        if (this._djStallTimer) { clearTimeout(this._djStallTimer); this._djStallTimer = null; }
        this._djCurKey = nextKey;
        this._djAudio.__tcBlobTried = false;
        this._djAudio.__tcBlobFallback = false;
        this._djAudio.__tcAltTried = false;
        const aud = this._djAudio;
        updateDjStatus({ state: d.playing ? "loading" : "paused", provider: rec.provider || "", error: "" });
        const failOver = () => {
          if (this._djCurKey !== nextKey) return;
          if (rec.altSrc && !aud.__tcAltTried) {
            aud.__tcAltTried = true;
            if (this._djHlsDestroy) { try { this._djHlsDestroy(); } catch {} this._djHlsDestroy = null; }
            aud.src = rec.altSrc;
            if (this.getState(chatId).dj.playing) aud.play().catch(() => {});
            return;
          }
          if (rec.directUrl && !aud.__tcBlobTried) {
            aud.__tcBlobTried = true;
            this._djBlobCancel = attachCdpBlobFallback(aud, rec.directUrl, rec.referer, rec.uaProfile, () => {
              if (this._djCurKey === nextKey) updateDjStatus({ state: "error", provider: rec.provider || "", error: "playback_failed" });
            });
            return;
          }
          updateDjStatus({ state: "error", provider: rec.provider || "", error: "playback_failed" });
        };
        aud.onerror = () => {
          if (!aud.__tcBlobFallback || !aud.dataset.tcBlobComplete) failOver();
        };
        aud.onloadedmetadata = () => {
          const st = this.getState(chatId).dj;
          const tNow = this.calcDjPos(st);
          if (isFinite(tNow) && tNow > 1.5 && isFinite(aud.duration) && tNow < aud.duration - 1) {
            try { aud.currentTime = tNow; } catch {}
          }
        };
        aud.oncanplay = () => {
          if (this._djStallTimer) { clearTimeout(this._djStallTimer); this._djStallTimer = null; }
          const st = this.getState(chatId).dj;
          if (st.playing && aud.paused) aud.play().catch(() => {});
        };
        aud.onplaying = () => {
          if (this._djStallTimer) { clearTimeout(this._djStallTimer); this._djStallTimer = null; }
          updateDjStatus({ state: "playing", provider: rec.provider || "", error: "" });
        };
        aud.onpause = () => {
          if (!this.getState(chatId).dj.playing) {
            updateDjStatus({ state: "paused", provider: rec.provider || "", error: "" });
          }
        };
        if (d.playing) {
          this._djStallTimer = setTimeout(() => {
            this._djStallTimer = null;
            if (this._djCurKey === nextKey && aud.readyState < 2 && this.getState(chatId).dj.playing) failOver();
          }, 11000);
        }
        aud.onended = () => {
          const st = this.getState(chatId).dj;
          if (st.queue.length > 0 && (cur.addedByGuid === NS.Api.getMyGuid() || this._canControlDj(chatId, NS.Api.getMyGuid()))) {
            const nextIdx = st.shuffle ? Math.floor(Math.random() * st.queue.length) : ((st.index + 1) % st.queue.length);
            this._sendOp(chatId, "dj", { a: "ctrl", index: nextIdx, playing: true, t: 0 });
          }
        };
        if (rec.kind === "hls") {
          this._djHlsDestroy = attachHls(aud, rec.src, failOver);
        } else {
          aud.src = rec.src;
        }
      }

      this._djAudio.volume = vol01;
      this._djAudio.muted = vol01 === 0;
      this._applyDjDsp(chatId, d);
      const targetT = this.calcDjPos(d);
      if (isFinite(targetT) && this._djAudio.readyState >= 1 && Math.abs((this._djAudio.currentTime || 0) - targetT) > 2.2) {
        try { this._djAudio.currentTime = targetT; } catch {}
      }
      if (d.playing) {
        this._djAudio.play().then(() => {
          if (this._djAudio && this._djAudio.readyState >= 2) {
            updateDjStatus({ state: "playing", provider: rec.provider || "", error: "" });
          }
        }).catch(() => {});
      } else {
        this._djAudio.pause();
        updateDjStatus({ state: "paused", provider: rec.provider || "", error: "" });
      }
    }

    _mountDj(containerEl, chatId) {
      const d = this.getState(chatId).dj;
      if (!d.fx) d.fx = this._defaultDjFx();
      let draggingSeek = false;
      const isEn = () => !!(NS.I18n && NS.I18n.lang === "en");

      const updateSeekUi = () => {
        const seekEl = containerEl.querySelector("#tc-dj-seek");
        const curEl = containerEl.querySelector("#tc-dj-cur");
        const durEl = containerEl.querySelector("#tc-dj-dur");
        if (!seekEl || !curEl || !durEl) return;
        const aud = this._djAudio;
        const dur = aud && isFinite(aud.duration) && aud.duration > 0 ? aud.duration : 0;
        if (dur > 0) {
          seekEl.max = String(Math.max(1, Math.floor(dur)));
          durEl.textContent = fmtTime(dur);
        } else {
          durEl.textContent = "--:--";
        }
        const curPos = (aud && aud.readyState >= 1 && isFinite(aud.currentTime) && (d.playing || aud.currentTime > 0))
          ? aud.currentTime
          : this.calcDjPos(d);
        if (aud && d.playing && d.fx && typeof d.fx.loopA === "number" && typeof d.fx.loopB === "number" && d.fx.loopB > d.fx.loopA + 0.3 && curPos >= d.fx.loopB) {
          try { aud.currentTime = d.fx.loopA; } catch {}
        }
        if (!draggingSeek) {
          const pClamped = Math.max(0, Math.floor(curPos));
          seekEl.value = String(pClamped);
          curEl.textContent = fmtTime(pClamped);
        }
        if (this._djAnalyser && d.playing && (!this._djStatus || this._djStatus.state !== "error")) {
          const bars = containerEl.querySelectorAll(".tc-dj-bar");
          if (bars.length) {
            const bins = new Uint8Array(this._djAnalyser.frequencyBinCount);
            this._djAnalyser.getByteFrequencyData(bins);
            let sum = 0;
            for (let k = 0; k < bins.length; k++) sum += bins[k];
            if (sum > 0) {
              bars.forEach((b, idx) => {
                const v = bins[idx % bins.length] || 0;
                b.classList.remove("anim");
                b.style.height = `${Math.max(12, Math.round((v / 255) * 100))}%`;
              });
            }
          }
        }
      };

      const describeDjStatus = (cur) => {
        if (!cur) return { text: isEn() ? "Queue is empty" : "Очередь пуста", color: "var(--tc-text-muted)", err: "" };
        const st = this._djStatus || {};
        const prov = st.provider ? ` • ${st.provider}` : "";
        if (st.state === "loading") {
          return { text: (isEn() ? "⏳ Loading audio stream…" : "⏳ Загрузка аудиопотока…") + prov, color: "#93c5fd", err: "" };
        }
        if (st.state === "error") {
          let msg = "";
          if (st.error === "soundcloud_go_drm") msg = isEn() ? "SoundCloud Go+ DRM track cannot be streamed externally" : "Трек защищён DRM (SoundCloud Go+)";
          else if (st.error === "twitch_offline") msg = isEn() ? "Twitch channel is offline" : "Канал Twitch сейчас офлайн";
          else msg = isEn()
            ? "Could not extract audio stream from this URL (use YouTube, SoundCloud, VK, Rutube, MP3/OGG/M4A/HLS or disk file)"
            : "Не удалось получить аудиопоток по ссылке (поддерживаются YouTube, SoundCloud, VK, Rutube, прямые MP3/OGG/M4A/HLS или файлы с диска)";
          return { text: (isEn() ? "⚠️ Playback unavailable" : "⚠️ Не удалось воспроизвести") + prov, color: "#f87171", err: msg };
        }
        if (d.playing) {
          return { text: (isEn() ? "▶ Playing" : "▶ Сейчас играет") + prov, color: "#4ade80", err: "" };
        }
        return { text: (isEn() ? "⏸ Paused" : "⏸ На паузе") + prov, color: "var(--tc-text-muted)", err: "" };
      };

      const updateStatusDom = () => {
        const cur = d.queue[d.index] || null;
        const info = describeDjStatus(cur);
        const stEl = containerEl.querySelector("#tc-dj-status-lbl");
        if (stEl) {
          stEl.textContent = info.text;
          stEl.style.color = info.color;
        }
        const errEl = containerEl.querySelector("#tc-dj-err-lbl");
        if (errEl) {
          errEl.textContent = info.err;
          errEl.style.display = info.err ? "" : "none";
        }
        const eqAnim = !!(cur && d.playing && (!this._djStatus || this._djStatus.state !== "error"));
        containerEl.querySelectorAll(".tc-dj-bar").forEach((bar) => bar.classList.toggle("anim", eqAnim));
      };

      const render = () => {
        const prevQ = containerEl.querySelector(".tc-dj-queue");
        const prevScroll = prevQ ? prevQ.scrollTop : 0;
        const cur = d.queue[d.index] || null;
        if (!d.fx) d.fx = this._defaultDjFx();
        const fx = d.fx;
        const canCtrl = this._canControlDj(chatId, NS.Api.getMyGuid(), NS.Sync ? NS.Sync.getChannelView(chatId) : null);
        this._syncDjAudioElement(chatId, d);
        const stInfo = describeDjStatus(cur);
        const eqAnim = !!(cur && d.playing && (!this._djStatus || this._djStatus.state !== "error"));
        const bars = Array.from({ length: 16 }, (_, i) => {
          const h = eqAnim ? (22 + ((i * 37) % 68)) : 12;
          return `<div class="tc-dj-bar ${eqAnim ? "anim" : ""}" style="height:${h}%;animation-delay:${(i % 6) * 90}ms"></div>`;
        }).join("");
        const fCue = (sec) => (typeof sec === "number" ? fmtTime(sec) : "—");

        containerEl.innerHTML = `
          <div class="tc-dj-wrap">
            <div class="tc-dj-deck">
              <div class="tc-dj-eq">${bars}</div>
              <div class="tc-dj-now">
                <div id="tc-dj-status-lbl" style="font-size:11px;font-weight:700;text-transform:uppercase;color:${stInfo.color}" data-tc-no-i18n="1">
                  ${esc(stInfo.text)}
                </div>
                <div style="font-size:16px;font-weight:800;color:#fff" class="tc-ellipsis" data-tc-no-i18n="1">${esc(cur ? cur.title : (isEn() ? "Add a track by link or from disk" : "Добавьте трек по ссылке или с диска"))}</div>
                ${cur && cur.addedByName ? `<div style="font-size:12px;color:var(--tc-text-muted)">Добавил(а): <span data-tc-no-i18n="1">${esc(cur.addedByName)}</span></div>` : ""}
                <div id="tc-dj-err-lbl" style="font-size:11px;color:#fca5a5;margin-top:2px;display:${stInfo.err ? "" : "none"}" data-tc-no-i18n="1">${esc(stInfo.err)}</div>
              </div>
              <div class="tc-dj-seek-row" style="display:flex;align-items:center;gap:8px;width:100%">
                <span id="tc-dj-cur" style="font-size:11px;color:var(--tc-text-muted);min-width:36px" data-tc-no-i18n="1">0:00</span>
                <input id="tc-dj-seek" type="range" min="0" max="300" step="1" value="${Math.round(this.calcDjPos(d))}" ${!canCtrl || !cur ? "disabled" : ""} style="flex:1;accent-color:var(--tc-blurple);cursor:${canCtrl && cur ? "pointer" : "default"}"/>
                <span id="tc-dj-dur" style="font-size:11px;color:var(--tc-text-muted);min-width:36px;text-align:right" data-tc-no-i18n="1">--:--</span>
              </div>
              <div class="tc-dj-ctrl-row">
                <button type="button" class="tc-btn tc-btn-ghost" id="tc-dj-prev" ${!canCtrl || !cur ? "disabled" : ""}>⏮</button>
                <button type="button" class="tc-btn tc-btn-primary" id="tc-dj-play" ${!canCtrl || !cur ? "disabled" : ""}>${d.playing ? "⏸ Пауза" : "▶ Играть"}</button>
                <button type="button" class="tc-btn tc-btn-ghost" id="tc-dj-next" ${!canCtrl || !cur ? "disabled" : ""}>⏭</button>
                <button type="button" class="tc-pill-btn ${d.shuffle ? "active" : ""}" id="tc-dj-shuf" ${!canCtrl ? "disabled" : ""}>🔀</button>
                <div class="tc-dj-bpm-box" title="Темп / BPM">
                  <button type="button" class="tc-dj-mini-btn" id="tc-dj-bpm-dn" ${!canCtrl ? "disabled" : ""}>-</button>
                  <span style="font-size:11px;font-weight:700;color:#fff;min-width:60px;text-align:center" data-tc-no-i18n="1">BPM ${fx.bpmPct ?? 100}%</span>
                  <button type="button" class="tc-dj-mini-btn" id="tc-dj-bpm-up" ${!canCtrl ? "disabled" : ""}>+</button>
                </div>
                <button type="button" class="tc-pill-btn ${this._djConsoleOpen ? "active" : ""}" id="tc-dj-console-tog">🎛 DJ Пульт</button>
                <div style="display:flex;align-items:center;gap:6px;margin-left:auto">
                  <span style="font-size:11px;color:var(--tc-text-muted)">Мой звук:</span>
                  <input id="tc-dj-lvol" type="range" min="0" max="100" value="${this.djLocalVol}" style="width:82px"/>
                </div>
              </div>
              ${this._djConsoleOpen ? `
                <div id="tc-dj-console" class="tc-dj-console">
                  <div class="tc-dj-console-grid">
                    <div class="tc-dj-cblock">
                      <div class="tc-dj-cblock-hdr"><span>Темп & Тональность</span><button type="button" class="tc-dj-mini-btn" id="tc-dj-bpm-rst" ${!canCtrl ? "disabled" : ""}>100%</button></div>
                      <div class="tc-dj-knob-row"><span>BPM</span><input id="tc-dj-fx-bpm" type="range" min="50" max="150" step="1" value="${fx.bpmPct ?? 100}" ${!canCtrl ? "disabled" : ""}/><span id="tc-dj-fx-bpm-val" style="min-width:34px;text-align:right" data-tc-no-i18n="1">${fx.bpmPct ?? 100}%</span></div>
                      <div style="display:flex;gap:6px;flex-wrap:wrap">
                        <button type="button" class="tc-dj-mini-btn ${fx.keyLock !== false ? "active" : ""}" id="tc-dj-fx-keylock" ${!canCtrl ? "disabled" : ""}>🔒 Key Lock</button>
                        <button type="button" class="tc-dj-mini-btn ${fx.pan8d ? "active" : ""}" id="tc-dj-fx-8d" ${!canCtrl ? "disabled" : ""}>🎧 8D Audio</button>
                      </div>
                    </div>
                    <div class="tc-dj-cblock">
                      <div class="tc-dj-cblock-hdr"><span>3-Band Эквалайзер</span></div>
                      <div class="tc-dj-knob-row"><span>Low</span><input id="tc-dj-eq-l" type="range" min="-18" max="12" step="1" value="${fx.eqLow ?? 0}" ${!canCtrl ? "disabled" : ""}/><button type="button" class="tc-dj-mini-btn danger ${fx.killLow ? "active" : ""}" id="tc-dj-kill-l" ${!canCtrl ? "disabled" : ""}>Kill</button></div>
                      <div class="tc-dj-knob-row"><span>Mid</span><input id="tc-dj-eq-m" type="range" min="-18" max="12" step="1" value="${fx.eqMid ?? 0}" ${!canCtrl ? "disabled" : ""}/><button type="button" class="tc-dj-mini-btn danger ${fx.killMid ? "active" : ""}" id="tc-dj-kill-m" ${!canCtrl ? "disabled" : ""}>Kill</button></div>
                      <div class="tc-dj-knob-row"><span>High</span><input id="tc-dj-eq-h" type="range" min="-18" max="12" step="1" value="${fx.eqHigh ?? 0}" ${!canCtrl ? "disabled" : ""}/><button type="button" class="tc-dj-mini-btn danger ${fx.killHigh ? "active" : ""}" id="tc-dj-kill-h" ${!canCtrl ? "disabled" : ""}>Kill</button></div>
                    </div>
                    <div class="tc-dj-cblock">
                      <div class="tc-dj-cblock-hdr"><span>Эффекты & Фильтр</span></div>
                      <div class="tc-dj-knob-row"><span>Filter</span><input id="tc-dj-fx-flt" type="range" min="-100" max="100" step="2" value="${fx.filter ?? 0}" ${!canCtrl ? "disabled" : ""}/><span style="min-width:30px;text-align:right;font-size:10px" data-tc-no-i18n="1">${fx.filter === 0 ? "Off" : (fx.filter < 0 ? "LPF" : "HPF")}</span></div>
                      <div class="tc-dj-knob-row"><span>Reverb</span><input id="tc-dj-fx-rev" type="range" min="0" max="100" step="2" value="${fx.reverb ?? 0}" ${!canCtrl ? "disabled" : ""}/><span style="min-width:30px;text-align:right;font-size:10px" data-tc-no-i18n="1">${fx.reverb ?? 0}%</span></div>
                      <div class="tc-dj-knob-row"><span>Echo</span><input id="tc-dj-fx-echo" type="range" min="0" max="100" step="2" value="${fx.echo ?? 0}" ${!canCtrl ? "disabled" : ""}/><span style="min-width:30px;text-align:right;font-size:10px" data-tc-no-i18n="1">${fx.echo ?? 0}%</span></div>
                    </div>
                    <div class="tc-dj-cblock">
                      <div class="tc-dj-cblock-hdr"><span>Loop A-B & Hot Cues</span><button type="button" class="tc-dj-mini-btn" id="tc-dj-loop-clr" ${!canCtrl ? "disabled" : ""}>Сброс A-B</button></div>
                      <div style="display:flex;gap:4px;flex-wrap:wrap">
                        <button type="button" class="tc-dj-mini-btn ${typeof fx.loopA === "number" ? "active" : ""}" id="tc-dj-loop-a" ${!canCtrl ? "disabled" : ""} data-tc-no-i18n="1">A: ${fCue(fx.loopA)}</button>
                        <button type="button" class="tc-dj-mini-btn ${typeof fx.loopB === "number" ? "active" : ""}" id="tc-dj-loop-b" ${!canCtrl ? "disabled" : ""} data-tc-no-i18n="1">B: ${fCue(fx.loopB)}</button>
                      </div>
                      <div style="display:flex;gap:4px;flex-wrap:wrap">
                        ${[0, 1, 2].map((ci) => `<button type="button" class="tc-dj-mini-btn ${typeof fx.cues[ci] === "number" ? "active" : ""}" data-dj-cue="${ci}" ${!canCtrl ? "disabled" : ""} title="Клик: поставить/прыгнуть • ПКМ: очистить" data-tc-no-i18n="1">Cue ${ci + 1}: ${fCue(fx.cues[ci])}</button>`).join("")}
                      </div>
                    </div>
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                    <span style="font-size:10px;font-weight:800;color:var(--tc-text-muted);text-transform:uppercase">Пресеты:</span>
                    ${[
                      { id: "flat", label: "Flat" },
                      { id: "bass", label: "Bass Boost" },
                      { id: "nightcore", label: "Nightcore" },
                      { id: "slowed", label: "Slowed+Reverb" },
                      { id: "radio", label: "Radio" },
                      { id: "club8d", label: "Club 8D" }
                    ].map((pr) => `<button type="button" class="tc-dj-mini-btn" data-dj-preset="${pr.id}" ${!canCtrl ? "disabled" : ""}>${pr.label}</button>`).join("")}
                  </div>
                </div>
              ` : ""}
              ${!canCtrl ? `<div style="font-size:11px;color:#fcd34d">Управление декой доступно только админу и модераторам (треки в очередь может добавлять каждый)</div>` : ""}
            </div>

            <div class="tc-dj-addbar">
              <input id="tc-dj-url" class="tc-input" placeholder="Ссылка на трек/плейлист (Яндекс Музыка, Spotify, SoundCloud, VK, YouTube) или название песни..." style="flex:1;height:32px;font-size:12px"/>
              <input id="tc-dj-title" class="tc-input" placeholder="Название (необязательно)" style="width:150px;height:32px;font-size:12px"/>
              <button type="button" class="tc-btn tc-btn-primary" id="tc-dj-add" style="height:32px;font-size:12px">+ Добавить</button>
              <button type="button" class="tc-btn tc-btn-ghost" id="tc-dj-file-btn" style="height:32px;font-size:12px">📁 Файл</button>
              ${canCtrl && d.queue.length > 0 ? `<button type="button" class="tc-btn tc-btn-ghost" id="tc-dj-clear" style="height:32px;font-size:12px" title="Очистить очередь">🧹</button>` : ""}
              <input id="tc-dj-file" type="file" accept="audio/*" style="display:none"/>
            </div>

            <div class="tc-dj-queue tc-scroll">
              ${d.queue.length === 0
                ? `<div style="padding:18px;text-align:center;color:var(--tc-text-muted);font-size:12px">Очередь треков пуста</div>`
                : d.queue.map((t, i) => `
                    <div class="tc-dj-qrow ${i === d.index ? "active" : ""}" data-dj-row="${i}">
                      <span style="font-size:12px;color:var(--tc-text-muted);width:22px">${i === d.index ? "🔊" : i + 1}</span>
                      <div style="flex:1;min-width:0">
                        <div style="font-size:13px;font-weight:600;color:#fff" class="tc-ellipsis" data-tc-no-i18n="1">${esc(t.title || t.url)}</div>
                        <div style="font-size:11px;color:var(--tc-text-muted)" data-tc-no-i18n="1">${esc(t.addedByName || "")}</div>
                      </div>
                      ${canCtrl ? `<button type="button" class="tc-icon-btn" data-dj-go="${i}" title="Включить">▶</button>` : ""}
                      ${canCtrl ? `<button type="button" class="tc-icon-btn" data-dj-del="${esc(t.id)}" title="Удалить">✕</button>` : ""}
                    </div>
                  `).join("")}
            </div>
          </div>
        `;
        const newQ = containerEl.querySelector(".tc-dj-queue");
        if (newQ && prevScroll > 0) newQ.scrollTop = prevScroll;

        const addTrack = async (url, title, fixedId = null) => {
          let clean = String(url || "").trim();
          if (!clean) return;
          const myN = (NS.Sync && NS.Sync.getDisplayName(chatId, NS.Api.getMyGuid())) || "Участник";
          const isDataOrLocal = /^data:audio\//i.test(clean) || clean.startsWith("tc-local://") || clean.startsWith("search://");
          const looksLikeUrl = isDataOrLocal || /^https?:\/\//i.test(clean) || clean.startsWith("//") || (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(clean) && !/\s/.test(clean));
          if (!looksLikeUrl) {
            // Plain text song search ("Artist - Title")
            const customTitle = String(title || "").trim() || clean;
            const tid = fixedId || uid();
            this._sendOp(chatId, "dj", {
              a: "add",
              autoPlay: d.queue.length === 0,
              track: { id: tid, title: customTitle, autoTitle: false, url: "search://" + encodeURIComponent(clean), addedByGuid: NS.Api.getMyGuid(), addedByName: myN }
            });
            if (urlIn) urlIn.value = "";
            if (titleIn) titleIn.value = "";
            render();
            return;
          }
          if (!isDataOrLocal && !/^https?:\/\//i.test(clean)) {
            if (clean.startsWith("//")) clean = "https:" + clean;
            else clean = "https://" + clean;
          }

          // Auto-detect playlists & music platforms (Spotify, Yandex Music, SoundCloud sets, VK Music, YouTube playlists)
          const mayBePlaylist = !isDataOrLocal && (
            /open\.spotify\.com\//i.test(clean) ||
            /music\.yandex\.|yandex\.[a-z.]+\/music/i.test(clean) ||
            /soundcloud\.com\/.+\/sets\//i.test(clean) ||
            /(?:^|\/\/)(?:m\.)?(?:vk\.com|vk\.ru)\/(?:music\/|audio)/i.test(clean) ||
            /[?&]list=[A-Za-z0-9_-]{8,}/i.test(clean)
          );
          if (mayBePlaylist && NS.Api && typeof NS.Api.nativeMediaResolvePlaylist === "function") {
            const addBtn = containerEl.querySelector("#tc-dj-add");
            if (addBtn) { addBtn.disabled = true; addBtn.textContent = "⏳..."; }
            NS.UI && NS.UI.toast && NS.UI.toast("Загружаю плейлист...", "info");
            try {
              const pl = await NS.Api.nativeMediaResolvePlaylist(clean);
              if (pl && pl.ok && Array.isArray(pl.tracks) && pl.tracks.length > 0) {
                const tracks = pl.tracks.map((tr) => ({
                  id: uid(),
                  title: tr.title || tr.searchQuery || "Трек",
                  autoTitle: false,
                  url: tr.url || ("search://" + encodeURIComponent(tr.searchQuery || tr.title || "")),
                  addedByGuid: NS.Api.getMyGuid(),
                  addedByName: myN
                }));
                // Send in batches of 35 so console message size stays compact
                const wasEmpty = d.queue.length === 0;
                for (let i = 0; i < tracks.length; i += 35) {
                  this._sendOp(chatId, "dj", {
                    a: "add_many",
                    autoPlay: wasEmpty && i === 0,
                    tracks: tracks.slice(i, i + 35)
                  });
                }
                if (urlIn) urlIn.value = "";
                if (titleIn) titleIn.value = "";
                NS.UI && NS.UI.toast && NS.UI.toast(`Добавлено ${tracks.length} трек(ов)${pl.title ? ` из «${pl.title}»` : ` (${pl.provider})`}`, "success");
                render();
                return;
              }
              NS.UI && NS.UI.toast && NS.UI.toast("Не удалось загрузить треки по ссылке — проверьте доступность плейлиста", "warn");
              return;
            } catch {
              NS.UI && NS.UI.toast && NS.UI.toast("Ошибка загрузки плейлиста", "error");
              return;
            } finally {
              if (addBtn) { addBtn.disabled = false; addBtn.textContent = "+ Добавить"; }
            }
          }

          const customTitle = String(title || "").trim();
          const guessTitle = customTitle || clean.split("/").pop().split("?")[0].slice(0, 48) || "Трек";
          const tid = fixedId || uid();
          this._sendOp(chatId, "dj", {
            a: "add",
            autoPlay: d.queue.length === 0,
            track: { id: tid, title: guessTitle, autoTitle: !customTitle, url: clean, addedByGuid: NS.Api.getMyGuid(), addedByName: myN }
          });
          if (urlIn) urlIn.value = "";
          if (titleIn) titleIn.value = "";
          render();
        };

        const urlIn = containerEl.querySelector("#tc-dj-url");
        const titleIn = containerEl.querySelector("#tc-dj-title");
        containerEl.querySelector("#tc-dj-add").onclick = () => addTrack(urlIn.value, titleIn.value);
        if (urlIn) urlIn.onkeydown = (ev) => { if (ev.key === "Enter") addTrack(urlIn.value, titleIn.value); };
        const clearBtn = containerEl.querySelector("#tc-dj-clear");
        if (clearBtn) clearBtn.onclick = () => { this._sendOp(chatId, "dj", { a: "clear" }); render(); };
        containerEl.querySelector("#tc-dj-file-btn").onclick = () => containerEl.querySelector("#tc-dj-file").click();
        containerEl.querySelector("#tc-dj-file").onchange = (e) => {
          const f = e.target.files && e.target.files[0];
          if (!f) return;
          if (f.size <= 260 * 1024) {
            const fr = new FileReader();
            fr.onload = () => addTrack(fr.result, f.name);
            fr.readAsDataURL(f);
          } else {
            const tid = uid();
            const blobUrl = URL.createObjectURL(f);
            this._djLocalFiles.set(tid, { file: f, blobUrl });
            addTrack("tc-local://" + tid, f.name, tid);
          }
          e.target.value = "";
        };

        const seekEl = containerEl.querySelector("#tc-dj-seek");
        if (seekEl) {
          seekEl.onmousedown = () => { draggingSeek = true; };
          seekEl.onpointerdown = () => { draggingSeek = true; };
          seekEl.oninput = () => {
            draggingSeek = true;
            const curEl = containerEl.querySelector("#tc-dj-cur");
            if (curEl) curEl.textContent = fmtTime(seekEl.value);
          };
          seekEl.onchange = () => {
            draggingSeek = false;
            const t = Math.max(0, parseInt(seekEl.value, 10) || 0);
            if (this._djAudio && this._djAudio.readyState >= 1) {
              try { this._djAudio.currentTime = t; } catch {}
            }
            this._sendOp(chatId, "dj", { a: "ctrl", t, playing: d.playing });
            updateSeekUi();
          };
        }

        containerEl.querySelector("#tc-dj-play").onclick = () => {
          const pos = (this._djAudio && this._djAudio.readyState >= 1 && isFinite(this._djAudio.currentTime))
            ? this._djAudio.currentTime
            : this.calcDjPos(d);
          this._sendOp(chatId, "dj", { a: "ctrl", playing: !d.playing, t: Math.max(0, pos) });
          render();
        };
        containerEl.querySelector("#tc-dj-prev").onclick = () => {
          if (!d.queue.length) return;
          const nextIdx = (d.index - 1 + d.queue.length) % d.queue.length;
          this._sendOp(chatId, "dj", { a: "ctrl", index: nextIdx, playing: true, t: 0 });
          render();
        };
        containerEl.querySelector("#tc-dj-next").onclick = () => {
          if (!d.queue.length) return;
          const nextIdx = d.shuffle ? Math.floor(Math.random() * d.queue.length) : ((d.index + 1) % d.queue.length);
          this._sendOp(chatId, "dj", { a: "ctrl", index: nextIdx, playing: true, t: 0 });
          render();
        };
        containerEl.querySelector("#tc-dj-shuf").onclick = () => {
          this._sendOp(chatId, "dj", { a: "ctrl", shuffle: !d.shuffle });
          render();
        };
        const conTog = containerEl.querySelector("#tc-dj-console-tog");
        if (conTog) {
          conTog.onclick = () => {
            this._djConsoleOpen = !this._djConsoleOpen;
            try { localStorage.setItem("tc_dj_console_open", this._djConsoleOpen ? "1" : "0"); } catch {}
            render();
          };
        }
        const sendFx = (patch, doRender = false) => {
          this._sendOp(chatId, "dj", { a: "fx", fx: patch });
          if (doRender) render();
        };
        const bpmDn = containerEl.querySelector("#tc-dj-bpm-dn");
        if (bpmDn) bpmDn.onclick = () => sendFx({ bpmPct: Math.max(50, (d.fx.bpmPct ?? 100) - 5) }, true);
        const bpmUp = containerEl.querySelector("#tc-dj-bpm-up");
        if (bpmUp) bpmUp.onclick = () => sendFx({ bpmPct: Math.min(150, (d.fx.bpmPct ?? 100) + 5) }, true);
        if (this._djConsoleOpen) {
          const bindSlider = (sel, key, liveLblSel, suffix = "") => {
            const el = containerEl.querySelector(sel);
            if (!el) return;
            el.oninput = (ev) => {
              const v = parseInt(ev.target.value, 10) || 0;
              d.fx[key] = v;
              this._applyDjDsp(chatId, d);
              if (liveLblSel) {
                const l = containerEl.querySelector(liveLblSel);
                if (l) l.textContent = String(v) + suffix;
              }
            };
            el.onchange = (ev) => sendFx({ [key]: parseInt(ev.target.value, 10) || 0 }, false);
          };
          bindSlider("#tc-dj-fx-bpm", "bpmPct", "#tc-dj-fx-bpm-val", "%");
          bindSlider("#tc-dj-eq-l", "eqLow");
          bindSlider("#tc-dj-eq-m", "eqMid");
          bindSlider("#tc-dj-eq-h", "eqHigh");
          bindSlider("#tc-dj-fx-flt", "filter");
          bindSlider("#tc-dj-fx-rev", "reverb");
          bindSlider("#tc-dj-fx-echo", "echo");
          const rstBpm = containerEl.querySelector("#tc-dj-bpm-rst");
          if (rstBpm) rstBpm.onclick = () => sendFx({ bpmPct: 100 }, true);
          const klBtn = containerEl.querySelector("#tc-dj-fx-keylock");
          if (klBtn) klBtn.onclick = () => sendFx({ keyLock: d.fx.keyLock === false }, true);
          const d8Btn = containerEl.querySelector("#tc-dj-fx-8d");
          if (d8Btn) d8Btn.onclick = () => sendFx({ pan8d: !d.fx.pan8d }, true);
          const kL = containerEl.querySelector("#tc-dj-kill-l");
          if (kL) kL.onclick = () => sendFx({ killLow: !d.fx.killLow }, true);
          const kM = containerEl.querySelector("#tc-dj-kill-m");
          if (kM) kM.onclick = () => sendFx({ killMid: !d.fx.killMid }, true);
          const kH = containerEl.querySelector("#tc-dj-kill-h");
          if (kH) kH.onclick = () => sendFx({ killHigh: !d.fx.killHigh }, true);
          const curTrackPos = () => (this._djAudio && this._djAudio.readyState >= 1 && isFinite(this._djAudio.currentTime)) ? Math.round(this._djAudio.currentTime * 10) / 10 : Math.round(this.calcDjPos(d) * 10) / 10;
          const la = containerEl.querySelector("#tc-dj-loop-a");
          if (la) la.onclick = () => sendFx({ loopA: curTrackPos() }, true);
          const lb = containerEl.querySelector("#tc-dj-loop-b");
          if (lb) lb.onclick = () => sendFx({ loopB: curTrackPos() }, true);
          const lclr = containerEl.querySelector("#tc-dj-loop-clr");
          if (lclr) lclr.onclick = () => sendFx({ loopA: null, loopB: null }, true);
          containerEl.querySelectorAll("[data-dj-cue]").forEach((cb) => {
            const ci = parseInt(cb.dataset.djCue, 10) || 0;
            cb.onclick = (ev) => {
              if (ev.shiftKey) {
                const nxt = d.fx.cues.slice(); nxt[ci] = null;
                sendFx({ cues: nxt }, true);
                return;
              }
              if (typeof d.fx.cues[ci] === "number") {
                const target = d.fx.cues[ci];
                if (this._djAudio && this._djAudio.readyState >= 1) {
                  try { this._djAudio.currentTime = target; } catch {}
                }
                this._sendOp(chatId, "dj", { a: "ctrl", t: target, playing: true });
                updateSeekUi();
              } else {
                const nxt = d.fx.cues.slice(); nxt[ci] = curTrackPos();
                sendFx({ cues: nxt }, true);
              }
            };
            cb.oncontextmenu = (ev) => {
              ev.preventDefault();
              const nxt = d.fx.cues.slice(); nxt[ci] = null;
              sendFx({ cues: nxt }, true);
            };
          });
          containerEl.querySelectorAll("[data-dj-preset]").forEach((pb) => {
            pb.onclick = () => {
              const id = pb.dataset.djPreset;
              const base = { ...this._defaultDjFx(), loopA: d.fx.loopA, loopB: d.fx.loopB, cues: d.fx.cues };
              if (id === "bass") sendFx({ ...base, eqLow: 10, eqMid: -1, eqHigh: 2 }, true);
              else if (id === "nightcore") sendFx({ ...base, bpmPct: 122, keyLock: false, eqHigh: 3 }, true);
              else if (id === "slowed") sendFx({ ...base, bpmPct: 84, keyLock: false, reverb: 62, filter: -20 }, true);
              else if (id === "radio") sendFx({ ...base, eqLow: -12, eqMid: 6, eqHigh: -8, filter: 32 }, true);
              else if (id === "club8d") sendFx({ ...base, eqLow: 6, eqHigh: 4, reverb: 35, pan8d: true }, true);
              else sendFx(base, true);
            };
          });
        }
        containerEl.querySelector("#tc-dj-lvol").oninput = (e) => {
          this.djLocalVol = parseInt(e.target.value, 10) || 0;
          try { localStorage.setItem("tc_dj_local_vol", String(this.djLocalVol)); } catch {}
          this._syncDjAudioElement(chatId, d);
        };
        if (canCtrl) {
          containerEl.querySelectorAll(".tc-dj-qrow[data-dj-row]").forEach((row) => {
            row.onclick = (ev) => {
              if (ev.target && ev.target.closest("[data-dj-del]")) return;
              const idx = parseInt(row.dataset.djRow, 10) || 0;
              this._sendOp(chatId, "dj", { a: "ctrl", index: idx, playing: true, t: 0 });
              render();
            };
          });
        }
        containerEl.querySelectorAll("[data-dj-go]").forEach((b) => {
          b.onclick = (ev) => {
            ev.stopPropagation();
            this._sendOp(chatId, "dj", { a: "ctrl", index: parseInt(b.dataset.djGo, 10) || 0, playing: true, t: 0 });
            render();
          };
        });
        containerEl.querySelectorAll("[data-dj-del]").forEach((b) => {
          b.onclick = (ev) => {
            ev.stopPropagation();
            this._sendOp(chatId, "dj", { a: "del", tid: b.dataset.djDel });
            render();
          };
        });
        updateSeekUi();
        if (isEn()) NS.I18n.translateSubtree(containerEl);
      };

      render();
      if (this._djUiTick) { clearInterval(this._djUiTick); this._djUiTick = null; }
      this._djUiTick = setInterval(() => {
        if (!containerEl.isConnected) { clearInterval(this._djUiTick); this._djUiTick = null; return; }
        updateSeekUi();
      }, 250);
      this._mounted = {
        chatId,
        tab: "dj",
        container: containerEl,
        onSync: () => render(),
        updateStatus: () => updateStatusDom(),
        cleanup: () => {
          if (this._djUiTick) { clearInterval(this._djUiTick); this._djUiTick = null; }
        }
      };
    }
  }

  NS.Activities = new ActivitiesEngine();
})();
