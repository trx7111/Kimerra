(function () {
  "use strict";

  const NS = (window.Kimerra = window.TeleCord = window.YanTrixcord = window.Kimerra || window.TeleCord || {});

  try {
    if (NS.KIMERRA_LOGO_DATA_URL && document.head) {
      document.querySelectorAll('link[rel*="icon"]').forEach((l) => l.remove());
      const fav = document.createElement("link");
      fav.rel = "icon";
      fav.type = "image/png";
      fav.href = NS.KIMERRA_LOGO_DATA_URL;
      document.head.appendChild(fav);
    }
  } catch {}

  const svg = (paths, size = 18, viewBox = "0 0 24 24") =>
    `<svg width="${size}" height="${size}" viewBox="${viewBox}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

  const svgFill = (paths, size = 18, viewBox = "0 0 24 24") =>
    `<svg width="${size}" height="${size}" viewBox="${viewBox}" fill="currentColor" aria-hidden="true">${paths}</svg>`;

  const kimerraLogoImg = (s = 24) =>
    NS.KIMERRA_LOGO_DATA_URL
      ? `<img class="tc-kimerra-logo" src="${NS.KIMERRA_LOGO_DATA_URL}" width="${s}" height="${s}" alt="Kimerra" draggable="false"/>`
      : svgFill(`<circle cx="12" cy="12" r="10"/>`, s);

  NS.ICONS = {
    kimerraLogo: kimerraLogoImg,
    discordLogo: kimerraLogoImg,
    telemostLogo: (s = 22) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="#17191f" stroke="#2dc770" stroke-width="1.5"/><circle cx="11.2" cy="12" r="5.6" fill="none" stroke="#ffffff" stroke-width="2.1"/><circle cx="11.2" cy="12" r="2.2" fill="#ffffff"/><circle cx="18.2" cy="7.4" r="1.9" fill="#2dc770"/></svg>`,
    plus: (s = 18) => svg(`<path d="M12 5v14M5 12h14"/>`, s),
    speaker: (s = 16) => svg(`<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>`, s),
    mic: (s = 18) => svg(`<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/>`, s),
    micOff: (s = 18) => svg(`<line x1="2" y1="2" x2="22" y2="22"/><path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/><line x1="12" y1="19" x2="12" y2="22"/>`, s),
    headphones: (s = 18) => svg(`<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>`, s),
    headphonesOff: (s = 18) => svg(`<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/><line x1="2" y1="2" x2="22" y2="22"/>`, s),
    cam: (s = 18) => svg(`<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>`, s),
    camOff: (s = 18) => svg(`<path d="M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2m5.66 0H14a2 2 0 0 1 2 2v3.34l1 1L23 7v10"/><line x1="1" y1="1" x2="23" y2="23"/>`, s),
    screenShare: (s = 18) => svg(`<rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/><path d="m9 10 3-3 3 3"/><line x1="12" y1="7" x2="12" y2="14"/>`, s),
    hangup: (s = 18) => svg(`<path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91"/>`, s),
    settings: (s = 18) => svg(`<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>`, s),
    crown: (s = 13) => svgFill(`<path d="M3 18h18v2H3v-2Zm0-2L1 7l5.5 4L12 4l5.5 7L23 7l-2 9H3Z"/>`, s),
    chat: (s = 16) => svg(`<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>`, s),
    friends: (s = 16) => svg(`<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>`, s),
    chevronDown: (s = 14) => svg(`<polyline points="6 9 12 15 18 9"/>`, s),
    dock: (s = 15) => svg(`<rect x="3" y="3" width="18" height="18" rx="2"/><rect x="7" y="7" width="10" height="7" rx="1"/>`, s),
    popout: (s = 15) => svg(`<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>`, s),
    copy: (s = 14) => svg(`<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>`, s),
    invite: (s = 16) => svg(`<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/>`, s),
    signal: (s = 14) => svg(`<path d="M2 20h.01"/><path d="M7 20v-4"/><path d="M12 20v-8"/><path d="M17 20V8"/>`, s),
    classic: (s = 18) => svg(`<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/>`, s),
    close: (s = 16) => svg(`<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>`, s),
    edit: (s = 14) => svg(`<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/>`, s),
    search: (s = 15) => svg(`<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>`, s),
    more: (s = 16) => svg(`<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>`, s),
    phoneCall: (s = 16) => svg(`<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>`, s),
    sliders: (s = 16) => svg(`<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>`, s),
    keyboard: (s = 16) => svg(`<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M7 16h10"/>`, s),
    palette: (s = 16) => svg(`<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>`, s),
    bell: (s = 16) => svg(`<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>`, s),
    shield: (s = 16) => svg(`<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>`, s),
    user: (s = 16) => svg(`<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>`, s),
    check: (s = 14) => svg(`<polyline points="20 6 9 17 4 12"/>`, s),
    trash: (s = 15) => svg(`<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>`, s),
    layers: (s = 16) => svg(`<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>`, s),
    lock: (s = 15) => svg(`<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>`, s),
    unlock: (s = 15) => svg(`<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>`, s),
    info: (s = 16) => svg(`<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>`, s),
    bolt: (s = 16) => svg(`<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>`, s),
    statusOnline: (s = 12) => `<svg width="${s}" height="${s}" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="#23a55a"/></svg>`,
    statusAway: (s = 12) => `<svg width="${s}" height="${s}" viewBox="0 0 16 16" aria-hidden="true"><path d="M10.4 1.5A6.8 6.8 0 1 0 14.5 10.4 5.4 5.4 0 0 1 10.4 1.5Z" fill="#f0b232"/></svg>`,
    statusDnd: (s = 12) => `<svg width="${s}" height="${s}" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="#da373c"/><rect x="3.5" y="6.6" width="9" height="2.8" rx="1.4" fill="#1e1f22"/></svg>`,
    statusOffline: (s = 12) => `<svg width="${s}" height="${s}" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5" fill="none" stroke="#80848e" stroke-width="3"/></svg>`,
    fullscreen: (s = 16) => svg(`<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>`, s),
    fullscreenExit: (s = 16) => svg(`<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/>`, s),
    eye: (s = 16) => svg(`<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>`, s),
    eyeOff: (s = 16) => svg(`<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/>`, s),
    serverMute: (s = 15) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2 4 5.5v6.2c0 4.9 3.4 9.3 8 10.3 4.6-1 8-5.4 8-10.3V5.5L12 2Z" fill="rgba(255,71,87,0.22)" stroke="#ff4757" stroke-width="1.8"/><rect x="8.5" y="10.5" width="7" height="5.5" rx="1.2" stroke="#ff6b78" stroke-width="1.6" fill="none"/><path d="M10 10.5V8.8a2 2 0 1 1 4 0v1.7" stroke="#ff6b78" stroke-width="1.6" stroke-linecap="round"/><line x1="6" y1="18" x2="18" y2="6" stroke="#ff4757" stroke-width="1.8" stroke-linecap="round"/></svg>`,
    chevronUp: (s = 14) => svg(`<polyline points="18 15 12 9 6 15"/>`, s),
    volume: (s = 16) => svg(`<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>`, s),
    volumeOff: (s = 16) => svg(`<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>`, s),
    sparkles: (s = 15) => svg(`<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>`, s),
    tag: (s = 14) => svg(`<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/>`, s),
    bellRing: (s = 15) => svg(`<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="M4 2C2.8 3.7 2 5.7 2 8"/><path d="M22 8c0-2.3-.8-4.3-2-6"/>`, s),
    monitor: (s = 16) => svg(`<rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>`, s),
    windowIcon: (s = 16) => svg(`<rect x="3" y="4" width="18" height="16" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/>`, s),
    ban: (s = 15) => svg(`<circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>`, s),
    download: (s = 16) => svg(`<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>`, s),
    refresh: (s = 15) => svg(`<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>`, s),
    wand: (s = 15) => svg(`<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72Z"/><path d="m14 7 3 3"/><path d="M5 6v4"/><path d="M19 14v4"/><path d="M10 2v2"/><path d="M7 8H3"/><path d="M21 16h-4"/><path d="M11 3H9"/>`, s)
  };

  NS.TIP_SOUNDS = [
    { id: "bell", name: "Колокольчик", freqs: [880, 1174.66, 1318.51], stepMs: 75, wave: "sine" },
    { id: "chime", name: "Динь-Дон", freqs: [783.99, 659.25], stepMs: 130, wave: "triangle" },
    { id: "ping", name: "Дискорд-пинг", freqs: [987.77, 1318.51, 987.77], stepMs: 65, wave: "sine" },
    { id: "crystal", name: "Кристалл", freqs: [587.33, 880, 1174.66, 1760], stepMs: 55, wave: "sine" },
    { id: "arcade", name: "Ретро-сигнал", freqs: [523.25, 659.25, 1046.5], stepMs: 60, wave: "triangle" },
    { id: "soft", name: "Мягкий пок", freqs: [440, 554.37], stepMs: 80, wave: "sine" }
  ];

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.enabled = localStorage.getItem("tc_sounds") !== "0";
      const v = parseFloat(localStorage.getItem("tc_volume") || "0.75");
      this.volume = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.75;
      this.tipSound = localStorage.getItem("tc_tip_sound") || "bell";
      const tv = parseFloat(localStorage.getItem("tc_tip_volume") || "0.85");
      this.tipVolume = Number.isFinite(tv) ? Math.max(0, Math.min(1, tv)) : 0.85;
    }
    setEnabled(val) {
      this.enabled = !!val;
      localStorage.setItem("tc_sounds", this.enabled ? "1" : "0");
    }
    setVolume(val) {
      this.volume = Math.max(0, Math.min(1, Number(val) || 0));
      localStorage.setItem("tc_volume", String(this.volume));
    }
    setTipSound(id) {
      this.tipSound = NS.TIP_SOUNDS.some((s) => s.id === id) ? id : "bell";
      localStorage.setItem("tc_tip_sound", this.tipSound);
    }
    setTipVolume(val) {
      this.tipVolume = Math.max(0, Math.min(1, Number(val) || 0));
      localStorage.setItem("tc_tip_volume", String(this.tipVolume));
    }
    playTip(presetId = null, forcePlay = false) {
      if (!forcePlay && this.tipVolume <= 0.01) return;
      const p = NS.TIP_SOUNDS.find((s) => s.id === (presetId || this.tipSound)) || NS.TIP_SOUNDS[0];
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const peak = 0.14 * (forcePlay ? Math.max(0.25, this.tipVolume) : this.tipVolume);
      p.freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t = now + (idx * p.stepMs) / 1000;
        osc.type = p.wave;
        osc.frequency.setValueAtTime(f, t);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(peak, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + p.stepMs / 1000 + 0.14);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + p.stepMs / 1000 + 0.16);
      });
    }
    _ensureCtx() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }
    _tone(freqs, stepMs = 65, gainBase = 0.08, type = "sine") {
      if (!this.enabled || this.volume <= 0.01) return;
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const peak = gainBase * this.volume;
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(f, now + (idx * stepMs) / 1000);
        gain.gain.setValueAtTime(0.0001, now + (idx * stepMs) / 1000);
        gain.gain.exponentialRampToValueAtTime(peak, now + (idx * stepMs) / 1000 + 0.014);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + (idx * stepMs) / 1000 + stepMs / 1000 + 0.06);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + (idx * stepMs) / 1000);
        osc.stop(now + (idx * stepMs) / 1000 + stepMs / 1000 + 0.08);
      });
    }
    join() { this._tone([523.25, 659.25, 783.99], 62, 0.085, "triangle"); }
    leave() { this._tone([659.25, 493.88, 392.0], 62, 0.085, "triangle"); }
    mute() { this._tone([440, 349.23], 52, 0.07, "sine"); }
    unmute() { this._tone([392.0, 523.25], 52, 0.07, "sine"); }
    deafen() { this._tone([349.23, 261.63], 58, 0.075, "sine"); }
    undeafen() { this._tone([329.63, 440.0], 58, 0.075, "sine"); }
    streamStart() { this._tone([523.25, 659.25, 1046.5], 64, 0.085, "triangle"); }
    streamStop() { this._tone([783.99, 523.25], 68, 0.08, "triangle"); }
    stream() { this.streamStart(); }
    notify() { this._tone([698.46, 880.0], 70, 0.065, "sine"); }
  }

  NS.Sounds = new SoundEngine();
})();
