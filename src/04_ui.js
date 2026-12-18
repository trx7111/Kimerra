(function () {
  "use strict";

  const NS = (window.Kimerra = window.TeleCord = window.YanTrixcord = window.Kimerra || window.TeleCord || {});
  const ICONS = NS.ICONS;

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function initials(name) {
    const parts = String(name || "?").trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return (parts[0] || "?").slice(0, 2).toUpperCase();
  }

  function hashColor(seed) {
    const palette = [
      ["#5865f2", "#4752c4"],
      ["#23a55a", "#1a7d43"],
      ["#eb459e", "#b82d76"],
      ["#f0b232", "#c48b1b"],
      ["#00a8fc", "#007bb8"],
      ["#9b59b6", "#71368a"]
    ];
    let h = 0;
    const s = String(seed || "tc");
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return palette[Math.abs(h) % palette.length];
  }

  function avatarHtml(user, displayName, sizeCls = "tc-avatar-sm", extraCls = "", overrideUrl = null) {
    const url = overrideUrl || NS.Api.getAvatarUrl(user);
    const seed = (user && (user.guid || user.chat_id)) || displayName;
    const [c1, c2] = hashColor(seed);
    const ini = esc(initials(displayName));
    const inner = url
      ? `<img src="${esc(url)}" alt="" onerror="this.parentNode.textContent='${ini}'"/>`
      : ini;
    return `<div class="${sizeCls} ${extraCls}" style="background:linear-gradient(135deg,${c1},${c2})">${inner}</div>`;
  }

  function formatDuration(ms) {
    if (!ms || ms < 0) return "00:00";
    const sec = Math.floor(ms / 1000);
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }

  function darkenHex(hex, amt = 18) {
    const h = hex.replace("#", "");
    if (h.length !== 6) return hex;
    const num = parseInt(h, 16);
    const r = Math.max(0, (num >> 16) - amt);
    const g = Math.max(0, ((num >> 8) & 0xff) - amt);
    const b = Math.max(0, (num & 0xff) - amt);
    return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
  }

  const ROOM_QUICK_ICONS = ["", "🎮", "🔊", "🎧", "🔥", "⚡", "🎵", "🎬", "🏆", "💬", "🛡️", "🚀"];
  const ROOM_EMOJI_CATS = [
    {
      id: "games", icon: "🎮", label: "Игры и хайп", keys: "игр гейминг киберспорт победа кубок меч щит огонь",
      list: ["🎮","🕹️","👾","🎯","🎲","♟️","🏆","🥇","🥈","🥉","🏅","⚔️","🗡️","🛡️","🔫","🏹","💣","🧨","🔥","💥","⚡","✨","🌟","💫","👑","💎","🚀","🛸","🏎️","🏍️","⚽","🏀","🎱","🎳"]
    },
    {
      id: "faces", icon: "😀", label: "Эмоции", keys: "смайл эмоция лицо смех любовь грусть круто зло",
      list: ["😀","😃","😄","😁","😆","😅","😂","🤣","😊","😇","🙂","😉","😍","🥰","😘","😋","😛","😜","🤪","😎","🤓","🧐","🥳","🤩","😏","😒","🙄","😬","😴","🤯","🥵","🥶","😱","😭","😤","😡","🤬","😈","👿","💀","☠️","🤡","👻","👽","🤖","💩"]
    },
    {
      id: "people", icon: "👋", label: "Жесты и люди", keys: "рука жест привет лайк класс палец сердце человек",
      list: ["👋","🤚","🖐️","✋","👌","🤏","✌️","🤞","🤟","🤘","🤙","👍","👎","✊","👊","🤛","🤜","👏","🙌","🙏","💪","🧠","👀","👁️","🗣️","👤","👥","🫂","🥷","🧙","🧛","🧟","🦸","🦹","👨‍💻","👩‍💻","❤️","🧡","💛","💚","💙","💜","🖤","🤍","💔","❤️‍🔥","💯"]
    },
    {
      id: "animals", icon: "🐱", label: "Животные", keys: "кот собака зверь волк лиса дракон медведь сова орел",
      list: ["🐶","🐱","🐭","🐹","🐰","🦊","🐻","🐼","🐨","🐯","🦁","🐮","🐷","🐸","🐵","🙈","🙉","🙊","🐔","🐧","🐦","🦅","🦉","🦇","🐺","🐗","🐴","🦄","🐝","🦋","🐢","🐍","🦎","🦖","🦕","🐙","🦑","🦈","🐬","🐳","🐊","🐉","🦚","🦜","🦝","🦨","🦡"]
    },
    {
      id: "food", icon: "🍕", label: "Еда и напитки", keys: "еда пицца кофе пиво чай бургер торт фрукт",
      list: ["☕","🍵","🍺","🍻","🥂","🍷","🥃","🍸","🍹","🥤","🧋","🧃","🍕","🍔","🍟","🌭","🌮","🌯","🥪","🍣","🍤","🥟","🍜","🍝","🍰","🧁","🎂","🍩","🍪","🍫","🍿","🍦","🍎","🍓","🍒","🍑","🍍","🥑"]
    },
    {
      id: "media", icon: "🎵", label: "Музыка и медиа", keys: "музыка звук кино видео микрофон стрим камера",
      list: ["🎵","🎶","🎼","🎤","🎧","🎙️","🎚️","🎛️","🎸","🎹","🥁","🎷","🎺","🎻","🎬","📺","📻","📷","📸","📹","🎥","📽️","🎞️","📀","💿","📱","💻","🖥️","⌨️","🖱️","🖨️","🕹️","📡","🔊","🔉","🔇","🔔","🔕"]
    },
    {
      id: "nature", icon: "🌍", label: "Природа и космос", keys: "космос земля луна солнце звезда море дождь снег ночь",
      list: ["🌍","🌎","🌏","🌑","🌓","🌕","🌙","☀️","🌤️","⛅","🌧️","⛈️","🌩️","❄️","☃️","💨","🌊","🌋","🏔️","🏕️","🏖️","🏜️","🏝️","🌲","🌳","🌴","🌵","🌸","🌹","🌺","🌻","🍄","🌈","☄️","🪐","🌌"]
    },
    {
      id: "symbols", icon: "💠", label: "Знаки и предметы", keys: "символ флаг звезда ключ замок деньги предупреждение знак",
      list: ["💬","💭","🗯️","🔒","🔓","🔑","🗝️","🔨","🔧","⚙️","🧪","🧬","💊","💰","💵","💳","🎁","🎈","🎉","🎊","📌","📍","📎","✂️","✏️","📝","📚","🔮","🧿","🪬","🚩","🏁","🏴","🏳️","🏳️‍🌈","⛔","🚫","⚠️","❗","❓","♻️","⚜️","🔱","💠","🔺","🔹","🟢","🔵","🟣","🔴"]
    }
  ];

  function extractFirstGrapheme(str) {
    const raw = String(str || "").trim();
    if (!raw) return "";
    try {
      if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
        const seg = new Intl.Segmenter("ru", { granularity: "grapheme" });
        for (const item of seg.segment(raw)) {
          if (item && item.segment) return item.segment.slice(0, 16);
        }
      }
    } catch {}
    return Array.from(raw)[0] ? Array.from(raw)[0].slice(0, 16) : "";
  }

  const GAME_ICON_META = {
    cs2: { g: "🎯", c: "#f59e0b" },
    dota2: { g: "⚔️", c: "#ef4444" },
    valorant: { g: "⚡", c: "#ff4655" },
    lol: { g: "🏆", c: "#eab308" },
    gtav: { g: "🚘", c: "#22c55e" },
    rdr2: { g: "🤠", c: "#dc2626" },
    cyberpunk: { g: "🦾", c: "#facc15" },
    rust: { g: "🛢️", c: "#ea580c" },
    tarkov: { g: "🪖", c: "#a3a3a3" },
    pubg: { g: "🪂", c: "#f59e0b" },
    apex: { g: "🔺", c: "#ef4444" },
    fortnite: { g: "⛏️", c: "#38bdf8" },
    wot: { g: "🛡️", c: "#f97316" },
    warthunder: { g: "✈️", c: "#94a3b8" },
    eldenring: { g: "💍", c: "#fbbf24" },
    bg3: { g: "🐉", c: "#a855f7" },
    minecraft: { g: "🟩", c: "#4ade80" },
    roblox: { g: "🧱", c: "#e2e8f0" },
    genshin: { g: "✨", c: "#60a5fa" },
    hsr: { g: "🚄", c: "#818cf8" },
    deadlock: { g: "🔮", c: "#c084fc" },
    overwatch: { g: "🛡️", c: "#fb923c" },
    rl: { g: "⚽", c: "#3b82f6" }
  };

  function gameMonogram(name) {
    const words = String(name || "").replace(/[^A-Za-zА-Яа-я0-9\s]/g, " ").trim().split(/\s+/).filter(Boolean);
    if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
    return String(words[0] || "GM").slice(0, 2).toUpperCase();
  }

  function gameBadgeHtml(game, compact = true) {
    if (!game || (!game.n && !game.name)) return "";
    const gName = game.n || game.name;
    const gId = String(game.id || "game").toLowerCase();
    const meta = GAME_ICON_META[gId] || { g: null, c: "#60a5fa" };
    const iconHtml = (game.icon && typeof game.icon === "string" && game.icon.startsWith("data:image/"))
      ? `<img class="tc-game-icon-img" src="${esc(game.icon)}" alt="${esc(gName)}"/>`
      : (meta.g
          ? `<span class="tc-game-glyph">${meta.g}</span>`
          : `<span class="tc-game-monogram" style="background:${meta.c}">${esc(gameMonogram(gName))}</span>`);
    if (compact) {
      return `<span class="tc-game-badge" data-tc-no-i18n="1" style="--tc-game-clr:${meta.c}" title="${esc((NS.I18n && NS.I18n.lang === "en" ? "Playing " : "Играет в ") + gName)}">${iconHtml}</span>`;
    }
    return `<span class="tc-game-badge tc-game-badge-full" data-tc-no-i18n="1" style="--tc-game-clr:${meta.c}" title="${esc((NS.I18n && NS.I18n.lang === "en" ? "Playing " : "Играет в ") + gName)}">${iconHtml}<span>${esc(gName)}</span></span>`;
  }

  function statusLabel(st) {
    if (st === "online") return "В сети";
    if (st === "away") return "Отошёл";
    if (st === "dnd") return "Не беспокоить";
    return "Не в сети";
  }

  function statusBadgeHtml(st, size = 12, extraCls = "") {
    const fn =
      st === "online" ? ICONS.statusOnline :
      st === "away" ? ICONS.statusAway :
      st === "dnd" ? ICONS.statusDnd :
      ICONS.statusOffline;
    return `<span class="tc-status-badge ${esc(st || "offline")} ${extraCls}" title="${esc(statusLabel(st))}">${fn(size)}</span>`;
  }

  class TeleCordUI {
    constructor() {
      const savedMode = localStorage.getItem("tc_stage_mode_v5");
      if (savedMode === "embedded" || savedMode === "popout") {
        this.stageMode = savedMode;
      } else {
        this.stageMode = localStorage.getItem("tc_docked_v3") === "0" ? "popout" : "embedded";
      }
      this.previewHwnd = null;
      this.previewEnabled = false;
      this.chatCollapsed = localStorage.getItem("tc_chat_collapsed") === "1";
      this.theme = localStorage.getItem("tc_theme") || "dark";
      this.accent = localStorage.getItem("tc_accent") || "#5865f2";
      this.sidebarWidth = Math.max(190, Math.min(440, parseInt(localStorage.getItem("tc_sidebar_width_v2") || "270", 10) || 270));
      this.chatWidth = Math.max(220, Math.min(620, parseInt(localStorage.getItem("tc_chat_width_v2") || "270", 10) || 270));
      const rawScale = parseInt(localStorage.getItem("tc_ui_scale_v2") || "100", 10) || 100;
      this.uiScale = Math.max(75, Math.min(150, Math.round(rawScale / 5) * 5));
      this._suppressRailClickUntil = 0;
      this.sysPrefs = { gpuAccel: true, autoStart: false };
      this.gpuRestartNeeded = false;
      this.classicMode = false;
      const savedCvm = localStorage.getItem("tc_call_view_mode_v1");
      this.callViewMode = savedCvm === "telemost" ? "telemost" : "kimerra";
      this._userForcedKimerraView = false;
      this._lastVoiceRoomKey = "";
      this._intUnicodeCodes = new Set();
      let expPrefs = null;
      try { expPrefs = JSON.parse(localStorage.getItem("tc_ui_expanded_v1") || "null"); } catch {}
      this.roomsExpanded = expPrefs ? expPrefs.rooms !== false : true;
      this.membersExpanded = expPrefs ? expPrefs.members !== false : true;
      this.bannedExpanded = expPrefs ? expPrefs.banned !== false : true;
      const savedFtab = localStorage.getItem("tc_friends_tab_v1");
      this.friendsTab = (savedFtab === "all" || savedFtab === "add") ? savedFtab : "online";
      this.friendsSearch = "";
      this.modalOpen = false;
      this.settingsOpen = false;
      this.settingsTab = "account";
      this.popoutOpen = false;
      this.ctxOpen = false;
      this.audioPopoverOpen = false;
      this.selectMenuOpen = false;
      this._activeSelectEl = null;
      this.audioPopoverMode = "mic";
      this._micLevelUnsub = null;
      this.hdEnhancerOpen = false;
      this.hdVolOpen = false;
      this.hdBarCollapsed = localStorage.getItem("tc_hd_bar_collapsed") === "1";
      this._nativeFsActive = false;
      let savedActs = null;
      try { savedActs = JSON.parse(localStorage.getItem("tc_active_act_tabs_v1") || "null"); } catch {}
      this.activeActivityByChannel = (savedActs && typeof savedActs === "object" && !Array.isArray(savedActs)) ? savedActs : {};
      let savedDmTabs = null;
      try { savedDmTabs = JSON.parse(localStorage.getItem("tc_open_dm_tabs_v1") || "[]"); } catch {}
      this.openDmTabs = Array.isArray(savedDmTabs)
        ? savedDmTabs.filter((t) => t && typeof t.chatId === "string" && t.chatId && typeof t.guid === "string" && t.guid)
            .map((t) => ({ guid: t.guid, chatId: t.chatId, name: String(t.name || "") }))
        : [];
      const savedRightChat = localStorage.getItem("tc_active_right_chat_v1") || "channel";
      this.activeRightChatKey = (savedRightChat !== "channel" && this.openDmTabs.some((t) => t.chatId === savedRightChat))
        ? savedRightChat
        : "channel";
      this._lastChatTabsHtml = "";
      this.els = {};
      this._dockTimer = null;
      this._dockRaf = null;
      this._isResizing = false;
      this._chatObserver = null;
      this._scanChatDom = null;
      this._lastDockKey = "";
      this._lastPreviewKey = "";
      this._lastHdDockKey = "off";
      this._callTimerHandle = null;
      this._vuStream = null;
      this._vuRaf = null;
      this._camStream = null;
      this._pointerDown = false;
      this._pointerDownTimer = null;
      this._deferredRender = false;
      this._lastRailHtml = "";
      this._lastSidebarHtml = "";
      this._lastStageHdrHtml = "";
      this._lastActStripHtml = "";
      this._lastStageBodyHtml = "";
    }

    get docked() {
      return this.stageMode !== "popout";
    }

    installFocusTrapShield() {
      if (this._shieldInstalled) return;
      this._shieldInstalled = true;

      const selfUi = this;
      const tcOverlaySel = "#tc-modal-root, #tc-settings-root, #tc-popout-card, #tc-context-menu, #tc-audio-popover, #tc-select-portal";
      const tcAnySel = "#tc-guild-rail, #tc-channel-sidebar, #tc-center-stage, #tc-chat-tabs, " + tcOverlaySel;
      let lastYandexPointerAt = 0;

      const isTeleCordField = (el) => {
        if (!el || el.nodeType !== 1) return false;
        if (el.closest(tcOverlaySel)) return true;
        if (el.closest("#tc-center-stage, #tc-channel-sidebar") && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return true;
        return false;
      };

      // Track genuine user clicks inside Yandex right-hand chat so deliberate clicks still focus .yamb-message-editor
      for (const evName of ["mousedown", "pointerdown"]) {
        window.addEventListener(
          evName,
          (e) => {
            const t = e.target;
            if (t && t.nodeType === 1 && !t.closest(tcAnySel)) {
              lastYandexPointerAt = Date.now();
            }
          },
          true
        );
      }

      // Guard HTMLElement.prototype.focus against Yandex Messenger's global FocusScope stealer
      if (!HTMLElement.prototype.__tcFocusPatched) {
        const origFocus = HTMLElement.prototype.focus;
        HTMLElement.prototype.__tcOrigFocus = origFocus;
        HTMLElement.prototype.focus = function (opts) {
          if (this && this.nodeType === 1 && !this.closest(tcAnySel)) {
            if (selfUi.modalOpen || selfUi.settingsOpen || selfUi.popoutOpen || selfUi.ctxOpen || selfUi.audioPopoverOpen || selfUi.selectMenuOpen) {
              return;
            }
            if (isTeleCordField(document.activeElement) && Date.now() - lastYandexPointerAt > 350) {
              return;
            }
          }
          return origFocus.apply(this, arguments);
        };
        HTMLElement.prototype.__tcFocusPatched = true;
      }

      // Cancel active hotkey capture & release remote Interactive keys safely if window loses focus
      window.addEventListener("blur", () => {
        if (this._intUnicodeCodes) this._intUnicodeCodes.clear();
        if (NS.HdRtc && NS.HdRtc.viewing && NS.HdRtc.viewerCtrlGranted) {
          NS.HdRtc.releaseAllViewerKeys();
        }
        if (this._recordingHotkeyId) {
          this._recordingHotkeyId = null;
          window.__tcHotkeyCaptured = null;
          NS.Sync.setHotkeysRecording(false);
          if (this.settingsOpen) this.renderSettings();
        }
      });

      // Capture-phase mouse wheel router so scroll works reliably inside all Kimerra panels
      window.addEventListener(
        "wheel",
        (e) => {
          const t = e.target && e.target.nodeType === 1 ? e.target : null;
          if (!t || !t.closest(tcAnySel + ", #tc-audio-popover")) return;
          if (t.closest("#tc-hd-video") && NS.HdRtc && NS.HdRtc.viewing && NS.HdRtc.viewerCtrlActive && NS.HdRtc.viewerViewMode !== "native") return;

          const normDelta = (d) => (e.deltaMode === 1 ? d * 32 : e.deltaMode === 2 ? d * 300 : d);
          let cur = t;
          while (cur && cur !== document.body && cur !== document.documentElement) {
            const st = getComputedStyle(cur);
            const canY =
              Math.abs(e.deltaY) >= Math.abs(e.deltaX) &&
              cur.scrollHeight > cur.clientHeight + 1 &&
              /(auto|scroll|overlay)/.test(st.overflowY);
            if (canY) {
              cur.scrollTop += normDelta(e.deltaY);
              e.preventDefault();
              e.stopImmediatePropagation();
              return;
            }
            const canX =
              cur.scrollWidth > cur.clientWidth + 1 &&
              /(auto|scroll|overlay)/.test(st.overflowX) &&
              (Math.abs(e.deltaX) > 0 || (e.shiftKey && Math.abs(e.deltaY) > 0));
            if (canX) {
              cur.scrollLeft += normDelta(Math.abs(e.deltaX) > 0 ? e.deltaX : e.deltaY);
              e.preventDefault();
              e.stopImmediatePropagation();
              return;
            }
            if (cur.matches && cur.matches(tcAnySel + ", #tc-audio-popover") && !cur.classList.contains("tc-scroll") && !/(auto|scroll)/.test(st.overflowY)) {
              cur = cur.parentElement;
              continue;
            }
            cur = cur.parentElement;
          }
        },
        { capture: true, passive: false }
      );
    }

    mount() {
      if (document.getElementById("tc-guild-rail")) return;

      this.installFocusTrapShield();

      if (window.__TC_CSS__ && !document.getElementById("tc-styles")) {
        const st = document.createElement("style");
        st.id = "tc-styles";
        st.textContent = window.__TC_CSS__;
        document.head.appendChild(st);
      }

      const layout = document.querySelector(".yamb-root__layout");
      if (!layout) return;

      const rail = document.createElement("aside");
      rail.id = "tc-guild-rail";
      rail.className = "tc-scroll";

      const sidebar = document.createElement("aside");
      sidebar.id = "tc-channel-sidebar";

      const sidebarResizer = document.createElement("div");
      sidebarResizer.id = "tc-sidebar-resizer";
      sidebarResizer.title = "Потяните для изменения ширины панели комнат (двойной клик — сброс)";

      const stage = document.createElement("section");
      stage.id = "tc-center-stage";

      const resizer = document.createElement("div");
      resizer.id = "tc-chat-resizer";
      resizer.title = "Потяните для изменения ширины чата (двойной клик — сброс)";

      layout.appendChild(rail);
      layout.appendChild(sidebar);
      layout.appendChild(sidebarResizer);
      layout.appendChild(stage);
      layout.appendChild(resizer);

      const updBanner = document.createElement("div");
      updBanner.id = "tc-update-banner";
      document.body.appendChild(updBanner);

      const chatTabs = document.createElement("div");
      chatTabs.id = "tc-chat-tabs";
      chatTabs.className = "tc-chat-tabs tc-scroll";
      document.body.appendChild(chatTabs);

      const railTip = document.createElement("div");
      railTip.id = "tc-rail-tooltip";
      document.body.appendChild(railTip);

      const fsExit = document.createElement("button");
      fsExit.className = "tc-fs-exit-fab";
      fsExit.innerHTML = `${ICONS.fullscreenExit(14)} <span>Выйти из полного экрана (Esc)</span>`;
      fsExit.onclick = () => this.setStageMode("embedded");
      document.body.appendChild(fsExit);

      const ctx = document.createElement("div");
      ctx.id = "tc-context-menu";
      document.body.appendChild(ctx);

      const popout = document.createElement("div");
      popout.id = "tc-popout-card";
      document.body.appendChild(popout);

      const audioPop = document.createElement("div");
      audioPop.id = "tc-audio-popover";
      audioPop.addEventListener("click", (e) => e.stopPropagation());
      document.body.appendChild(audioPop);

      const modalRoot = document.createElement("div");
      modalRoot.id = "tc-modal-root";
      document.body.appendChild(modalRoot);

      const settingsRoot = document.createElement("div");
      settingsRoot.id = "tc-settings-root";
      document.body.appendChild(settingsRoot);

      const selectPortal = document.createElement("div");
      selectPortal.id = "tc-select-portal";
      selectPortal.className = "tc-select-portal";
      selectPortal.setAttribute("role", "listbox");
      document.body.appendChild(selectPortal);

      // Isolate Kimerra overlays at the bubble boundary (after targets inside Settings/Modals run!)
      for (const ovEl of [ctx, popout, audioPop, modalRoot, settingsRoot, selectPortal]) {
        for (const evName of ["mousedown", "pointerdown", "keydown", "keyup", "keypress"]) {
          ovEl.addEventListener(evName, (e) => {
            if (e.key === "Escape") return;
            e.stopPropagation();
          }, false);
        }
      }

      const toasts = document.createElement("div");
      toasts.id = "tc-toast-stack";
      document.body.appendChild(toasts);

      const joinBanners = document.createElement("div");
      joinBanners.id = "tc-join-banner-stack";
      document.body.appendChild(joinBanners);

      const pokeFlash = document.createElement("div");
      pokeFlash.id = "tc-poke-flash";
      document.body.appendChild(pokeFlash);

      const whisperHud = document.createElement("div");
      whisperHud.id = "tc-whisper-hud";
      document.body.appendChild(whisperHud);

      const intAlerts = document.createElement("div");
      intAlerts.id = "tc-int-alert-stack";
      document.body.appendChild(intAlerts);

      const intActiveBar = document.createElement("div");
      intActiveBar.id = "tc-int-active-bar";
      document.body.appendChild(intActiveBar);

      const fab = document.createElement("button");
      fab.id = "tc-classic-fab";
      fab.innerHTML = `${ICONS.kimerraLogo(18)} <span>Вернуться в Kimerra</span>`;
      fab.onclick = () => this.setClassicMode(false);
      document.body.appendChild(fab);

      this.els = { layout, rail, sidebar, sidebarResizer, stage, resizer, updBanner, chatTabs, railTip, fsExit, ctx, popout, audioPop, modalRoot, settingsRoot, selectPortal, toasts, joinBanners, pokeFlash, whisperHud, intAlerts, intActiveBar, fab };
      window.__tcOverlayAction = (act, guid) => {
        if (!NS.HdRtc) return;
        if (act === "grant") NS.HdRtc.grantController(guid);
        else if (act === "deny") NS.HdRtc.denyController(guid);
        else if (act === "revoke") NS.HdRtc.revokeController(guid);
        else if (act === "revoke_all") NS.HdRtc.revokeAllControllers();
        this.renderGlobalInteractiveAlerts();
        this.renderStage();
      };
      this.installSidebarResizer(sidebarResizer);
      this.installChatResizer(resizer);
      this.installCustomSelectPortal();

      document.addEventListener("click", (e) => {
        if (this.selectMenuOpen && !selectPortal.contains(e.target) && e.target !== this._activeSelectEl && !(this._activeSelectEl && this._activeSelectEl.contains(e.target))) {
          if (Date.now() - (this._selectOpenedAt || 0) >= 300) {
            this.closeCustomSelect();
          }
        }
        if (this.ctxOpen && !ctx.contains(e.target)) this.closeContextMenu();
        if (this.popoutOpen && !popout.contains(e.target) && !e.target.closest("[data-tc-popout]")) {
          this.closePopout();
        }
        if (this.audioPopoverOpen && !audioPop.contains(e.target) && !e.target.closest("[data-act='mic-menu'], [data-act='audio-menu']")) {
          this.closeAudioPopover();
        }
      });
      document.addEventListener("contextmenu", (e) => {
        if (this.selectMenuOpen && !selectPortal.contains(e.target) && Date.now() - (this._selectOpenedAt || 0) >= 300) {
          this.closeCustomSelect();
        }
        if (!ctx.contains(e.target) && !e.target.closest("[data-tc-ctx]")) {
          this.closeContextMenu();
        }
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          if (this.selectMenuOpen) {
            e.preventDefault();
            e.stopPropagation();
            this.closeCustomSelect(true);
            return;
          }
          if (this._recordingHotkeyId) {
            if (this._recTimeout) {
              clearTimeout(this._recTimeout);
              this._recTimeout = null;
            }
            this._recordingHotkeyId = null;
            window.__tcHotkeyCaptured = null;
            NS.Sync.setHotkeysRecording(false);
            if (this.settingsOpen) this.renderSettings();
            return;
          }
          const hadOverlay = this.ctxOpen || this.popoutOpen || this.audioPopoverOpen || this.modalOpen || this.settingsOpen;
          this.closeCustomSelect();
          this.closeContextMenu();
          this.closePopout();
          this.closeAudioPopover();
          this.closeModal();
          this.closeSettings();
          if (!this._isResizing) {
            document.querySelectorAll(".tc-drag-shield").forEach((el) => { try { el.remove(); } catch {} });
          }
          if (!hadOverlay && NS.Api && NS.Api.modalManager && NS.Api.modalManager.visible) {
            this.hideYandexOnboardingPopups();
            this.sweepPhantomOverlays();
          }
          if (!hadOverlay && this.stageMode === "fullscreen") {
            this.setStageMode("embedded");
          }
        }
      });

      this.setupChatObserver();
      this.setupPopupObserver();
      if (NS.HdRtc && typeof NS.HdRtc.onChange === "function") {
        NS.HdRtc.onChange(() => {
          this.updateHdHud();
          this.updateInteractiveHud();
          this.renderGlobalInteractiveAlerts();
        });
      }
      if (NS.Activities && typeof NS.Activities.onChange === "function") {
        NS.Activities.onChange(() => {
          this.renderStageHeader();
        });
      }

      window.addEventListener("resize", () => {
        this._positionSettingsPanel();
        this._positionChatTabs();
        this.scheduleDockSync();
      });
      const releasePointer = () => {
        if (this._pointerDownTimer) { clearTimeout(this._pointerDownTimer); this._pointerDownTimer = null; }
        this._pointerDown = false;
        if (this._deferredRender) {
          setTimeout(() => {
            if (!this._pointerDown && this._deferredRender) {
              this._deferredRender = false;
              this.render();
            }
          }, 0);
        }
      };
      window.addEventListener("pointerdown", () => {
        this._pointerDown = true;
        if (this._pointerDownTimer) clearTimeout(this._pointerDownTimer);
        this._pointerDownTimer = setTimeout(releasePointer, 4000);
      }, true);
      window.addEventListener("pointerup", releasePointer, true);
      window.addEventListener("pointercancel", releasePointer, true);
      window.addEventListener("blur", releasePointer);
      document.addEventListener("fullscreenchange", () => {
        if (!document.fullscreenElement && this.stageMode === "fullscreen") {
          this.setStageMode("embedded");
        }
      });
      if (window.ResizeObserver) {
        const ro = new ResizeObserver(() => this.scheduleDockSync());
        ro.observe(stage);
      }

      this._callTimerHandle = setInterval(() => {
        const tEl = document.getElementById("tc-live-call-timer");
        if (tEl && NS.Sync.callStartedAt) {
          tEl.textContent = formatDuration(Date.now() - NS.Sync.callStartedAt);
        }
      }, 1000);
      this._dockWatchTimer = setInterval(() => {
        if (this.docked && !this.classicMode && !this._isResizing && !this.modalOpen && !this.settingsOpen && NS.Sync && NS.Sync.activeRoomId) {
          this._syncDockNow();
        }
      }, 2000);

      document.body.classList.add("tc-initialized");
      document.title = "Kimerra — Яндекс Телемост";
      this.clampResponsiveLayout();
      window.addEventListener("resize", () => this.clampResponsiveLayout());
      this.applyThemePrefs();
      this.applyShellClasses();

      NS.Sync.onChange(() => this.render());
      this.render();
    }

    installSidebarResizer(resizer) {
      if (!resizer || resizer._bound) return;
      resizer._bound = true;
      resizer.ondblclick = () => {
        this.sidebarWidth = 270;
        localStorage.setItem("tc_sidebar_width_v2", "270");
        this.applyThemePrefs();
        const swVal = document.getElementById("tc-sidebar-w-val");
        if (swVal) swVal.textContent = "270";
        const swRng = document.getElementById("tc-sidebar-w-range");
        if (swRng) swRng.value = "270";
        this.forceSyncDockNow();
      };
      resizer.onmousedown = (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const startX = e.clientX;
        const startW = this.sidebarWidth || 270;
        const scale = this.getEffectiveZoom();
        this._isResizing = true;
        document.body.classList.add("tc-resizing-sidebar");
        const shield = document.createElement("div");
        shield.className = "tc-drag-shield";
        document.body.appendChild(shield);

        const onMove = (ev) => {
          const dx = (ev.clientX - startX) / scale;
          const next = Math.max(190, Math.min(440, Math.round(startW + dx)));
          if (next === this.sidebarWidth) return;
          this.sidebarWidth = next;
          document.documentElement.style.setProperty("--tc-sidebar-width", `${next}px`);
          if (typeof this._positionSettingsPanel === "function") this._positionSettingsPanel();
          const swVal = document.getElementById("tc-sidebar-w-val");
          if (swVal) swVal.textContent = String(next);
          const swRng = document.getElementById("tc-sidebar-w-range");
          if (swRng) swRng.value = String(next);
          this.scheduleDockSync();
        };
        const onUp = () => {
          this._isResizing = false;
          document.body.classList.remove("tc-resizing-sidebar");
          shield.remove();
          window.removeEventListener("mousemove", onMove, true);
          window.removeEventListener("mouseup", onUp, true);
          localStorage.setItem("tc_sidebar_width_v2", String(this.sidebarWidth));
          this.forceSyncDockNow();
        };
        window.addEventListener("mousemove", onMove, true);
        window.addEventListener("mouseup", onUp, true);
      };
    }

    installChatResizer(resizer) {
      if (!resizer || resizer._bound) return;
      resizer._bound = true;
      resizer.ondblclick = () => {
        this.chatWidth = 270;
        localStorage.setItem("tc_chat_width_v2", "270");
        this.applyThemePrefs();
        const cwVal = document.getElementById("tc-chat-w-val");
        if (cwVal) cwVal.textContent = "270";
        const cwRng = document.getElementById("tc-chat-w-range");
        if (cwRng) cwRng.value = "270";
        this.forceSyncDockNow();
      };
      resizer.onmousedown = (e) => {
        if (e.button !== 0 || this.chatCollapsed) return;
        e.preventDefault();
        const startX = e.clientX;
        const startW = this.chatWidth || 270;
        const scale = this.getEffectiveZoom();
        this._isResizing = true;
        document.body.classList.add("tc-resizing");
        const shield = document.createElement("div");
        shield.className = "tc-drag-shield";
        document.body.appendChild(shield);

        const onMove = (ev) => {
          const dx = (startX - ev.clientX) / scale;
          const next = Math.max(220, Math.min(620, Math.round(startW + dx)));
          if (next === this.chatWidth) return;
          this.chatWidth = next;
          document.documentElement.style.setProperty("--tc-chat-width", `${next}px`);
          const cwVal = document.getElementById("tc-chat-w-val");
          if (cwVal) cwVal.textContent = String(next);
          const cwRng = document.getElementById("tc-chat-w-range");
          if (cwRng) cwRng.value = String(next);
          this._positionChatTabs();
          this.scheduleDockSync();
        };
        const onUp = () => {
          this._isResizing = false;
          document.body.classList.remove("tc-resizing");
          shield.remove();
          window.removeEventListener("mousemove", onMove, true);
          window.removeEventListener("mouseup", onUp, true);
          localStorage.setItem("tc_chat_width_v2", String(this.chatWidth));
          this._positionChatTabs();
          this.forceSyncDockNow();
        };
        window.addEventListener("mousemove", onMove, true);
        window.addEventListener("mouseup", onUp, true);
      };
    }

    renderUpdateBanner() {
      const b = this.els.updBanner;
      if (!b) return;
      const up = NS.Sync && NS.Sync.updaterState;
      const show = !!(up && up.hasUpdate && up.showBanner !== false && !up.bannerDismissed && !this.classicMode);
      document.body.classList.toggle("tc-has-upd-banner", show);
      if (!show) {
        b.innerHTML = "";
        return;
      }
      b.innerHTML = `
        ${ICONS.kimerraLogo(18)}
        <span>Доступна новая версия <b>Kimerra v${esc(up.latestVersion || "")}</b></span>
        <button type="button" class="tc-upd-banner-btn" id="tc-ub-go">${up.installing ? "Обновляю..." : "Обновить"}</button>
        <button type="button" class="tc-upd-banner-close" id="tc-ub-x" title="Скрыть">${ICONS.close(13)}</button>
      `;
      const goBtn = b.querySelector("#tc-ub-go");
      if (goBtn) {
        goBtn.onclick = async () => {
          if (up.downloadUrl && !up.installing) {
            await NS.Sync.installUpdate();
            this.openSettings("updates");
          } else {
            this.openSettings("updates");
          }
        };
      }
      const xBtn = b.querySelector("#tc-ub-x");
      if (xBtn) xBtn.onclick = () => NS.Sync.dismissUpdateBanner();
      if (NS.I18n && NS.I18n.lang === "en") NS.I18n.translateSubtree(b);
    }

    clampResponsiveLayout() {
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 720;
      const rawZoom = 1.25 * ((this.uiScale || 100) / 100);
      const safeZoom = (vw < 1200 || vh < 680)
        ? Math.min(rawZoom, Math.max(0.85, Math.min(vw / 1200, vh / 680) * 1.15))
        : rawZoom;
      const railPx = (vw <= 1100 ? 60 : 72) * safeZoom;
      const minCenterPx = Math.min(540, Math.max(300, Math.round(vw * 0.44)));
      const availPx = Math.max(180 * safeZoom, vw - railPx - minCenterPx);
      let sw = this.sidebarWidth || 270;
      let cw = this.chatWidth || 270;
      if (!this.chatCollapsed) {
        if ((sw + cw) * safeZoom > availPx) {
          const factor = availPx / Math.max(1, (sw + cw) * safeZoom);
          sw = Math.max(170, Math.floor(sw * factor));
          cw = Math.max(170, Math.floor(cw * factor));
        }
      } else if (sw * safeZoom > availPx) {
        sw = Math.max(170, Math.floor(availPx / safeZoom));
      }
      document.documentElement.style.setProperty("--tc-sidebar-width", `${sw}px`);
      document.documentElement.style.setProperty("--tc-chat-width", `${cw}px`);
      document.documentElement.style.setProperty("--tc-ui-scale", String(Math.round(safeZoom * 1000) / 1000));
      this._positionSettingsPanel();
      this._positionChatTabs();
    }

    getEffectiveZoom() {
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 720;
      const rawZoom = 1.25 * ((this.uiScale || 100) / 100);
      if (vw < 1200 || vh < 680) {
        return Math.round(Math.min(rawZoom, Math.max(0.85, Math.min(vw / 1200, vh / 680) * 1.15)) * 1000) / 1000;
      }
      return rawZoom;
    }

    _isBcrZoomed() {
      if (typeof this._bcrZoomedCache === "boolean") return this._bcrZoomedCache;
      if (!document.body) return true;
      const d = document.createElement("div");
      d.style.cssText = "position:fixed;left:10px;top:0;width:20px;height:10px;zoom:2;pointer-events:none;visibility:hidden";
      document.body.appendChild(d);
      const w = d.getBoundingClientRect().width;
      d.remove();
      this._bcrZoomedCache = w > 30;
      return this._bcrZoomedCache;
    }

    getScreenCssRect(el) {
      if (!el) return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
      const r = el.getBoundingClientRect();
      if (this._isBcrZoomed()) {
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      }
      let z = 1;
      let cur = el;
      while (cur && cur !== document.documentElement) {
        const cz = parseFloat(getComputedStyle(cur).zoom);
        if (cz && isFinite(cz) && cz !== 1) z *= cz;
        cur = cur.parentElement;
      }
      return {
        left: r.left * z,
        top: r.top * z,
        right: r.right * z,
        bottom: r.bottom * z,
        width: r.width * z,
        height: r.height * z
      };
    }

    applyThemePrefs() {
      document.body.setAttribute("data-tc-theme", this.theme);
      document.documentElement.style.setProperty("--tc-blurple", this.accent);
      document.documentElement.style.setProperty("--tc-blurple-hover", darkenHex(this.accent, 18));
      this.clampResponsiveLayout();
    }

    _saveExpandedPrefs() {
      try {
        localStorage.setItem("tc_ui_expanded_v1", JSON.stringify({
          rooms: !!this.roomsExpanded,
          members: !!this.membersExpanded,
          banned: !!this.bannedExpanded
        }));
      } catch {}
    }

    _saveActiveActivityTabs() {
      try {
        localStorage.setItem("tc_active_act_tabs_v1", JSON.stringify(this.activeActivityByChannel || {}));
      } catch {}
    }

    _saveDmTabs() {
      try {
        localStorage.setItem("tc_open_dm_tabs_v1", JSON.stringify(this.openDmTabs || []));
        localStorage.setItem("tc_active_right_chat_v1", this.activeRightChatKey || "channel");
      } catch {}
    }

    _positionChatTabs() {
      const bar = (this.els && this.els.chatTabs) || document.getElementById("tc-chat-tabs");
      if (!bar) return;
      const show = !!(
        !this.classicMode &&
        !NS.Sync.homeMode &&
        !this.chatCollapsed &&
        this.stageMode !== "fullscreen" &&
        Array.isArray(this.openDmTabs) &&
        this.openDmTabs.length > 0
      );
      document.body.classList.toggle("tc-has-dm-tabs", show);
      if (!show) {
        bar.style.display = "none";
        return;
      }
      const mainEl = document.querySelector(".yamb-Main");
      const scale = this.getEffectiveZoom();
      const hasUpd = document.body.classList.contains("tc-has-upd-banner");
      let leftPx = 0;
      let topPx = hasUpd ? 34 : 0;
      let widthPx = Math.round((this.chatWidth || 270) * scale);
      if (mainEl) {
        const mr = this.getScreenCssRect(mainEl);
        if (mr.width > 40) {
          leftPx = mr.left;
          topPx = mr.top;
          widthPx = mr.width;
        } else {
          leftPx = Math.max(0, window.innerWidth - widthPx);
        }
      } else {
        leftPx = Math.max(0, window.innerWidth - widthPx);
      }
      bar.style.display = "flex";
      bar.style.left = `${Math.round(leftPx)}px`;
      bar.style.top = `${Math.round(topPx)}px`;
      bar.style.width = `${Math.max(120, Math.round(widthPx))}px`;
      bar.style.height = `${Math.round(34 * scale)}px`;
    }

    renderChatTabs() {
      const bar = (this.els && this.els.chatTabs) || document.getElementById("tc-chat-tabs");
      if (!bar) return;
      const show = !!(
        !this.classicMode &&
        !NS.Sync.homeMode &&
        !this.chatCollapsed &&
        this.stageMode !== "fullscreen" &&
        Array.isArray(this.openDmTabs) &&
        this.openDmTabs.length > 0
      );
      this._positionChatTabs();
      if (!show) {
        if (this._lastChatTabsHtml) {
          this._lastChatTabsHtml = "";
          bar.innerHTML = "";
        }
        return;
      }
      if (this.activeRightChatKey !== "channel" && !this.openDmTabs.some((t) => t.chatId === this.activeRightChatKey)) {
        this.activeRightChatKey = "channel";
        this._saveDmTabs();
      }
      const chId = NS.Sync.activeChannelId;
      const isEn = !!(NS.I18n && NS.I18n.lang === "en");
      const chUnread = chId ? NS.Api.getUnreadCount(chId) : 0;
      let html = `<div class="tc-chat-tabs-inner">`;
      html += `
        <button type="button" class="tc-chat-tab ${this.activeRightChatKey === "channel" ? "active" : ""}" data-chat-tab="channel" title="${isEn ? "Channel chat" : "Общий чат канала"}">
          <span class="tc-chat-tab-hash">#</span>
          <span class="tc-chat-tab-name">${isEn ? "Channel" : "Канал"}</span>
          ${chUnread > 0 && this.activeRightChatKey !== "channel" ? `<span class="tc-chat-tab-badge" data-tc-no-i18n="1">${chUnread > 99 ? "99+" : chUnread}</span>` : ""}
        </button>
      `;
      for (const tab of this.openDmTabs) {
        const liveName = (chId ? NS.Sync.getDisplayName(chId, tab.guid) : null) || tab.name || "Личка";
        const u = NS.Api.getUser(tab.guid);
        const display = (liveName && liveName !== "Участник") ? liveName : ((u && (u.display_name || u.public_name || u.nickname)) || tab.name || "Участник");
        if (display && display !== "Участник" && display !== tab.name) tab.name = display;
        const unread = NS.Api.getUnreadCount(tab.chatId);
        const dot = NS.Api.getUserPresenceStatus(tab.guid, chId);
        html += `
          <button type="button" class="tc-chat-tab ${this.activeRightChatKey === tab.chatId ? "active" : ""}" data-chat-tab="${esc(tab.chatId)}" data-dm-guid="${esc(tab.guid)}" data-tc-ctx="chat-tab" title="${esc(display)} (${isEn ? "Right-click to close" : "ПКМ — закрыть вкладку"})">
            <span class="tc-chat-tab-dot ${esc(dot)}"></span>
            <span class="tc-chat-tab-name" data-tc-no-i18n="1">${esc(display)}</span>
            ${unread > 0 && this.activeRightChatKey !== tab.chatId ? `<span class="tc-chat-tab-badge" data-tc-no-i18n="1">${unread > 99 ? "99+" : unread}</span>` : ""}
          </button>
        `;
      }
      html += `</div>`;
      if (html === this._lastChatTabsHtml && bar.childElementCount > 0) return;
      this._lastChatTabsHtml = html;
      bar.innerHTML = html;
      bar.querySelectorAll("[data-chat-tab]").forEach((btn) => {
        btn.onclick = () => this.switchRightChatTab(btn.dataset.chatTab);
        if (btn.dataset.chatTab !== "channel") {
          btn.oncontextmenu = (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const cid = btn.dataset.chatTab;
            this.showContextMenu(ev, [
              { label: "✕ Закрыть вкладку", danger: true, onClick: () => this.closeDmTab(cid) }
            ]);
          };
        }
      });
    }

    switchRightChatTab(key) {
      if (!key) return;
      if (key === "channel") {
        this.activeRightChatKey = "channel";
        this._saveDmTabs();
        if (NS.Sync.activeChannelId) {
          NS.Api.navigateToChat(NS.Sync.activeChannelId);
        }
      } else {
        const found = this.openDmTabs.find((t) => t.chatId === key);
        if (!found) return;
        this.activeRightChatKey = found.chatId;
        this._saveDmTabs();
        NS.Api.navigateToChat(found.chatId);
        NS.Api.fetchChatHistory(found.chatId, 40).catch(() => {});
      }
      this.renderChatTabs();
      this.rescanChatDom();
    }

    closeDmTab(dmChatId) {
      if (!dmChatId) return;
      this.openDmTabs = this.openDmTabs.filter((t) => t.chatId !== dmChatId);
      const wasActive = this.activeRightChatKey === dmChatId;
      if (wasActive || this.openDmTabs.length === 0) {
        this.activeRightChatKey = "channel";
        if (NS.Sync.activeChannelId && !NS.Sync.homeMode) {
          NS.Api.navigateToChat(NS.Sync.activeChannelId);
        }
      }
      this._saveDmTabs();
      this.renderChatTabs();
      this.rescanChatDom();
    }

    async openDmTabByGuid(guid, chatIdCtx = null) {
      if (!guid) return;
      if (NS.Sync.homeMode) {
        return this.openDmByGuid(guid);
      }
      try {
        const chat = await NS.Api.openOrCreateDM(guid);
        const dmChatId = chat && chat.chat_id;
        if (!dmChatId) throw new Error("Не удалось определить ID личного чата");
        const chId = chatIdCtx || NS.Sync.activeChannelId;
        const dName = NS.Sync.getDisplayName(chId, guid);
        const existing = this.openDmTabs.find((t) => t.guid === guid || t.chatId === dmChatId);
        if (existing) {
          existing.chatId = dmChatId;
          if (dName && dName !== "Участник") existing.name = dName;
        } else {
          this.openDmTabs.push({ guid, chatId: dmChatId, name: dName || "Участник" });
        }
        this.activeRightChatKey = dmChatId;
        this._saveDmTabs();
        if (this.chatCollapsed) {
          this.chatCollapsed = false;
          localStorage.setItem("tc_chat_collapsed", "0");
        }
        this.applyShellClasses();
        NS.Api.navigateToChat(dmChatId);
        NS.Api.fetchChatHistory(dmChatId, 50).catch(() => {});
        this.renderChatTabs();
        this.renderStageHeader();
        this.rescanChatDom();
      } catch (e) {
        this.toast("Не удалось открыть личный чат: " + ((e && e.message) || e), "error");
      }
    }

    _positionSettingsPanel() {
      const z = this.getEffectiveZoom();
      const stageEl = document.getElementById("tc-center-stage") || this.els?.stage;
      const sbEl = document.getElementById("tc-channel-sidebar") || this.els?.sidebar;
      let leftPx = 0;
      if (stageEl) {
        try {
          const sr = stageEl.getBoundingClientRect();
          if (sr.width > 40 && sr.left >= 100) leftPx = sr.left;
        } catch {}
      }
      if (!leftPx && sbEl) {
        try {
          const sbr = this.getScreenCssRect(sbEl);
          if (sbr.right >= 100) leftPx = sbr.right;
        } catch {}
      }
      if (!leftPx || leftPx < 100) {
        leftPx = (72 + (this.sidebarWidth || 270)) * z;
      }
      const hasUpd = document.body.classList.contains("tc-has-upd-banner");
      document.documentElement.style.setProperty("--tc-settings-left", `${Math.max(0, Math.round(leftPx))}px`);
      document.documentElement.style.setProperty("--tc-settings-top", `${hasUpd ? 34 : 0}px`);
    }

    applyShellClasses() {
      document.body.classList.toggle("tc-active", !this.classicMode);
      document.body.classList.toggle("tc-channel-mode", !this.classicMode && !NS.Sync.homeMode);
      document.body.classList.toggle("tc-chat-collapsed", this.chatCollapsed);
      const chId = NS.Sync.activeChannelId;
      const curActTab = chId ? this.getActiveActivityTab(chId) : null;
      const canFs = !this.classicMode && (!!NS.Sync.activeRoomId || curActTab === "cinema");
      const isFs = canFs && this.stageMode === "fullscreen";
      const isMediaFs = isFs && (
        curActTab === "cinema" ||
        !!NS.Sync.watchingHdStream ||
        !!(NS.Sync.selfHdStream && NS.Sync.showSelfHdInStage)
      );
      document.body.classList.toggle("tc-stage-fullscreen", isFs);
      document.body.classList.toggle("tc-media-fullscreen", isMediaFs);
      if (isFs !== !!this._nativeFsActive) {
        this._nativeFsActive = isFs;
        NS.Api.nativeWindowFullscreen(isFs).catch(() => {});
      }
      this.renderUpdateBanner();
      this._positionChatTabs();
      this.scheduleDockSync();
    }

    setClassicMode(flag) {
      this.classicMode = !!flag;
      if (this.classicMode && this.stageMode === "fullscreen") {
        this.stageMode = "embedded";
      }
      if (NS.Api && typeof NS.Api.nativeUiClassicMode === "function") {
        NS.Api.nativeUiClassicMode(this.classicMode).catch(() => {});
      }
      this.applyShellClasses();
      this.toast(
        this.classicMode
          ? "Включён классический вид Яндекс Телемоста"
          : "Возврат в интерфейс Kimerra",
        "info"
      );
    }

    toggleChat() {
      this.chatCollapsed = !this.chatCollapsed;
      localStorage.setItem("tc_chat_collapsed", this.chatCollapsed ? "1" : "0");
      this.applyShellClasses();
      this.clampResponsiveLayout();
      this.renderStageHeader();
      this.scheduleDockSync();
    }

    setStageMode(mode) {
      if (mode !== "embedded" && mode !== "fullscreen" && mode !== "popout") return;
      this.stageMode = mode;
      if (mode !== "fullscreen") {
        localStorage.setItem("tc_stage_mode_v5", mode);
        localStorage.setItem("tc_docked_v3", mode === "popout" ? "0" : "1");
      }
      if (mode === "popout" && this.previewEnabled) {
        this.previewEnabled = false;
        NS.Api.nativeStreamPreview({ enabled: false });
      }
      this.applyShellClasses();
      this.render();
      this.forceSyncDockNow();
    }

    toggleDocked() {
      this.setStageMode(this.stageMode === "popout" ? "embedded" : "popout");
    }

    toast(text, kind = "info") {
      if (!this.els.toasts) return;
      const el = document.createElement("div");
      el.className = `tc-toast ${kind}`;
      el.textContent = (NS.I18n && NS.I18n.lang === "en") ? NS.I18n.t(text) : text;
      this.els.toasts.appendChild(el);
      setTimeout(() => {
        el.style.opacity = "0";
        el.style.transition = "opacity 0.2s ease";
        setTimeout(() => el.remove(), 220);
      }, 3200);
    }

    _getOutermostYandexPortalRoot(el) {
      if (!el || el === document.body || el === document.documentElement) return null;
      const appEl = document.getElementById("app");
      let root = el;
      let cur = el.parentElement;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        if (cur.id && cur.id.startsWith("tc-")) break;
        if (appEl && (cur === appEl || cur.contains(appEl))) break;
        if (cur.classList && (cur.classList.contains("yamb-root") || cur.classList.contains("yamb-root__layout"))) break;
        if (cur.querySelector && cur.querySelector(".yamb-root__layout, #tc-guild-rail")) break;
        root = cur;
        cur = cur.parentElement;
      }
      if (!root || (root.id && root.id.startsWith("tc-"))) return null;
      if (appEl && (root === appEl || root.contains(appEl))) return null;
      if (root.querySelector && root.querySelector(".yamb-root__layout, #tc-guild-rail")) return null;
      return root;
    }

    hideYandexOnboardingPopups() {
      if (NS.Api && typeof NS.Api.dismissBlockedYandexModals === "function") {
        NS.Api.dismissBlockedYandexModals();
      }
      if (NS.Api && typeof NS.Api.syncYandexUpdateBannerVisibility === "function") {
        NS.Api.syncYandexUpdateBannerVisibility();
      }
      if (!NS.Api.blockYandexNotifications) {
        document.querySelectorAll("[data-tc-promo-hidden='1']").forEach((el) => {
          el.removeAttribute("data-tc-promo-hidden");
          el.removeAttribute("data-tc-hidden");
        });
        this.sweepPhantomOverlays();
        return;
      }

      const tcRoots = "#tc-guild-rail, #tc-channel-sidebar, #tc-center-stage, #tc-modal-root, #tc-settings-root, #tc-popout-card, #tc-context-menu, #tc-audio-popover, #tc-select-portal, #tc-chat-tabs, #tc-update-banner, #tc-activity-host";
      const isInsideTc = (el) => !el || (el.id && el.id.startsWith("tc-")) || !!el.closest(tcRoots);
      const promoChildSel = ".Orb-OnboardingModal, [data-testid*='onboarding' i], [data-testid*='phone-discovery' i], [data-testid*='legacy-account' i], [data-test-tag*='onboarding' i], [data-test-tag*='phone-discovery' i], [data-test-tag*='whats-new' i], [data-test-tag*='rating' i], [class*='whats-new' i], [class*='WhatsNew'], [class*='call-rating' i], [class*='rate-call' i]";
      const promoTextRx = /Большое обновление в\s*Телемосте|Ширину колонок можно менять|Потяните границу списка чатов|А что ещё\?|Оцените качество|Как прошёл звонок|Как прошла встреча|Установите приложение|Разрешите уведомления/i;

      const isBlockedPortal = (el) => {
        if (!el || isInsideTc(el)) return false;
        if (el.closest(".yamb-Main")) return false;
        const txt = el.textContent || "";
        const cls = String(el.className || "");
        if (el.matches && el.matches(promoChildSel)) return true;
        if (el.querySelector && el.querySelector(promoChildSel)) return true;
        if (promoTextRx.test(txt)) return true;
        if (/onboarding|whats-new|WhatsNew|promo|call-rating|rate-call/i.test(cls)) return true;
        return false;
      };

      // First try to gracefully dismiss / hide full top-level modal portals (NEVER inner cards alone)
      document.querySelectorAll(".Orb-Overlay2, .yamb-overlay, dialog[open], .ReactModalPortal").forEach((el) => {
        if (!isBlockedPortal(el)) return;
        let dismissed = false;
        if (el.tagName === "DIALOG" && typeof el.close === "function") {
          try { el.close(); dismissed = true; } catch {}
        }
        if (!el.dataset.tcDismissTried) {
          const btns = el.querySelectorAll("button, [role='button']");
          for (const b of btns) {
            const tid = (b.getAttribute("data-testid") || "").toLowerCase();
            const aria = (b.getAttribute("aria-label") || "").toLowerCase();
            const bTxt = (b.textContent || "").trim();
            const isCloseBtn =
              tid.includes("not-now") ||
              tid === "telemost-3-onboarding-close" ||
              tid === "telemost-3-onboarding-confirm" ||
              tid.endsWith("-close") ||
              !!b.closest("[data-testid$='-close-button']") ||
              /закрыть|close/i.test(aria) ||
              /^(Не сейчас|Пропустить|Закрыть|Понятно|Отлично|Позже|Skip|Not now|Close|Dismiss)$/i.test(bTxt);
            if (isCloseBtn) {
              el.dataset.tcDismissTried = "1";
              try { b.click(); dismissed = true; } catch {}
              break;
            }
          }
        }
        if (NS.Api && typeof NS.Api.dismissBlockedYandexModals === "function") {
          if (NS.Api.dismissBlockedYandexModals()) dismissed = true;
        }
        // Fallback: if still connected and visible, collapse the outermost body-level portal root
        if (el.isConnected && getComputedStyle(el).display !== "none") {
          const portalRoot = this._getOutermostYandexPortalRoot(el) || el;
          portalRoot.setAttribute("data-tc-promo-hidden", "1");
          portalRoot.setAttribute("data-tc-hidden", "1");
        }
      });

      // Also hide non-modal Yandex onboarding tooltips / floating popups not inside an overlay portal
      document.querySelectorAll(".ui-popup, .Orb-OnboardingPopover, [class*='onboarding' i], [class*='whats-new' i], [class*='WhatsNew'], [class*='call-rating' i], [class*='rate-call' i]").forEach((el) => {
        if (isInsideTc(el) || el.closest(".yamb-Main, .Orb-Overlay2, .yamb-overlay, dialog, .ReactModalPortal")) return;
        const txt = el.textContent || "";
        const cls = String(el.className || "");
        if (promoTextRx.test(txt) || /onboarding|whats-new|WhatsNew|promo|call-rating|rate-call/i.test(cls)) {
          el.setAttribute("data-tc-promo-hidden", "1");
          el.setAttribute("data-tc-hidden", "1");
        }
      });

      this.sweepPhantomOverlays();
    }

    sweepPhantomOverlays() {
      const now = Date.now();
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 720;

      // Guard 1: Kimerra's own overlays (drag shield & broken/empty modal root)
      if (!this._isResizing) {
        document.querySelectorAll(".tc-drag-shield").forEach((el) => {
          try { el.remove(); } catch {}
        });
      }
      if (this.els && this.els.modalRoot && this.els.modalRoot.classList.contains("open")) {
        if (!this.modalOpen) {
          this.closeModal();
        } else {
          const m = this.els.modalRoot.querySelector(".tc-modal");
          const mr = m ? m.getBoundingClientRect() : null;
          if (!m || !mr || mr.width < 40 || mr.height < 40) {
            this.closeModal();
          }
        }
      }

      const isElVisibleBox = (el, minSize = 40) => {
        if (!el || !el.isConnected) return false;
        const st = getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width >= minSize && r.height >= minSize;
      };

      const isBackdropCovering = (el) => {
        if (!el || !el.isConnected) return false;
        if (el.getAttribute("data-tc-promo-hidden") === "1") return false;
        if (el.getAttribute("data-exiting") === "true") return false;
        const st = getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden" || st.pointerEvents === "none") return false;
        const r = el.getBoundingClientRect();
        return r.width >= vw * 0.6 && r.height >= vh * 0.6;
      };

      // Guard 2: Orphaned .Orb-Overlay2 without visible content
      document.querySelectorAll(".Orb-Overlay2").forEach((el) => {
        if (!isBackdropCovering(el)) {
          delete el._tcOrphanSince;
          return;
        }
        const hasVisibleContent = Array.from(
          el.querySelectorAll(".Orb-Modal2-Content, [role='dialog'], button, input, textarea, img, video, canvas")
        ).some((child) => isElVisibleBox(child, 40) || (child.tagName === "BUTTON" && isElVisibleBox(child, 12)));
        if (hasVisibleContent) {
          delete el._tcOrphanSince;
          return;
        }
        el._tcOrphanSince = el._tcOrphanSince || now;
        if (now - el._tcOrphanSince >= 350) {
          if (NS.Api && NS.Api.modalManager && NS.Api.modalManager.visible) {
            NS.Api.dismissBlockedYandexModals();
            if (!document.querySelector(".yamb-overlay .yamb-modal button") && typeof NS.Api.modalManager.closeAllModals === "function") {
              try { NS.Api.modalManager.closeAllModals(); } catch {}
            }
          }
          const root = this._getOutermostYandexPortalRoot(el) || el;
          root.setAttribute("data-tc-promo-hidden", "1");
          root.setAttribute("data-tc-hidden", "1");
        }
      });

      // Check whether any active non-orphaned .Orb-Overlay2 exists on body (e.g. a legitimate Orb modal using Portal A's yamb-overlay shadow)
      const hasActiveNonOrphanedOrb = Array.from(document.querySelectorAll(".Orb-Overlay2")).some((orb) => {
        if (orb.getAttribute("data-tc-promo-hidden") === "1") return false;
        const st = getComputedStyle(orb);
        if (st.display === "none" || st.visibility === "hidden") return false;
        return Array.from(orb.querySelectorAll(".Orb-Modal2-Content")).some((c) => isElVisibleBox(c, 40));
      });

      // Guard 3: Orphaned .yamb-overlay (Portal A) without visible content and without an active Orb-Overlay2
      document.querySelectorAll(".yamb-overlay").forEach((el) => {
        if (!isBackdropCovering(el)) {
          delete el._tcOrphanSince;
          return;
        }
        const hasVisibleUi = Array.from(
          el.querySelectorAll("button, input, textarea, a, img, video, canvas, [role='button']")
        ).some((child) => !child.closest("[data-test-tag='overlay-shadow']") && isElVisibleBox(child, 8));
        const hasVisibleYambModal = Array.from(el.querySelectorAll(".yamb-modal")).some(
          (m) => isElVisibleBox(m, 40) && (m.textContent || "").trim().length > 0
        );
        if (hasVisibleUi || hasVisibleYambModal || hasActiveNonOrphanedOrb) {
          delete el._tcOrphanSince;
          return;
        }
        el._tcOrphanSince = el._tcOrphanSince || now;
        if (now - el._tcOrphanSince >= 350) {
          if (NS.Api && NS.Api.modalManager && NS.Api.modalManager.visible) {
            NS.Api.dismissBlockedYandexModals();
            try { NS.Api.modalManager.closeAllModals(); } catch {}
          }
          el.setAttribute("data-tc-promo-hidden", "1");
          el.setAttribute("data-tc-hidden", "1");
          const portalRoot = this._getOutermostYandexPortalRoot(el);
          if (portalRoot && portalRoot !== el) {
            portalRoot.setAttribute("data-tc-promo-hidden", "1");
            portalRoot.setAttribute("data-tc-hidden", "1");
          }
        }
      });

      // Guard 4: Recover stale aria-hidden / inert / pointer-events locks when NO legitimate modal is visible
      const hasLegitYambOverlay = Array.from(document.querySelectorAll(".yamb-overlay")).some((el) => {
        if (el.getAttribute("data-tc-promo-hidden") === "1") return false;
        const st = getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden") return false;
        return Array.from(el.querySelectorAll(".yamb-modal, button, img, video")).some((c) => isElVisibleBox(c, 24));
      });
      const hasLegitDialog = Array.from(document.querySelectorAll("dialog[open]")).some(
        (d) => d.getAttribute("data-tc-promo-hidden") !== "1" && isElVisibleBox(d, 40)
      );
      const hasMediaViewer = Array.from(
        document.querySelectorAll("[class*='MediaViewer' i], [class*='media-viewer' i], [class*='ImageViewer' i], [class*='image-viewer' i], [class*='Lightbox' i]")
      ).some((m) => isElVisibleBox(m, 80));

      const hasAnyLegitModal = !!(this.modalOpen || hasActiveNonOrphanedOrb || hasLegitYambOverlay || hasLegitDialog || hasMediaViewer);
      if (!hasAnyLegitModal) {
        document.querySelectorAll("#app, .yamb-root, .yamb-root__layout, #tc-guild-rail, #tc-channel-sidebar, #tc-center-stage, .yamb-Main").forEach((node) => {
          if (node.getAttribute("aria-hidden") === "true") node.removeAttribute("aria-hidden");
          if (node.hasAttribute("inert")) node.removeAttribute("inert");
        });
        if (document.body && document.body.style && document.body.style.pointerEvents === "none") {
          document.body.style.pointerEvents = "";
        }
        if (document.documentElement && document.documentElement.style && document.documentElement.style.pointerEvents === "none") {
          document.documentElement.style.pointerEvents = "";
        }
      }
    }

    setupPopupObserver() {
      if (this._popupObserver) return;
      let timer = null;
      const kick = () => {
        if (timer) return;
        timer = setTimeout(() => {
          timer = null;
          this.hideYandexOnboardingPopups();
          if (NS.Sync && NS.Sync.activeRoomId) this.forceSyncDockNow();
        }, 60);
      };
      const popupHitSel = ".ui-popup, [role='menu'], [role='dialog'], .yamb-modal, .yamb-overlay, .Orb-Overlay2, dialog, [class*='onboarding' i], [class*='whats-new' i], [class*='viewer' i], [class*='gallery' i], [class*='lightbox' i], [class*='modal' i]";
      this._popupObserver = new MutationObserver((muts) => {
        for (const m of muts) {
          const mt = m.target;
          if (mt && mt.nodeType === 1 && mt.closest && mt.closest("#tc-center-stage, #tc-channel-sidebar, #tc-guild-rail, #tc-settings-root, #tc-modal-root")) {
            continue;
          }
          const insideMain = !!(mt && mt.nodeType === 1 && mt.closest && mt.closest(".yamb-Main"));
          if (m.type === "attributes") {
            const t = mt;
            if (t && t.nodeType === 1 && !(t.id && t.id.startsWith("tc-")) &&
                (t.parentElement === document.body || (t.matches && t.matches(popupHitSel)))) {
              kick();
              return;
            }
            continue;
          }
          for (const node of [...m.addedNodes, ...m.removedNodes]) {
            if (!node || node.nodeType !== 1) continue;
            if (node.id && node.id.startsWith("tc-")) continue;
            if (insideMain && node.parentElement !== document.body) {
              if (node.matches && node.matches(popupHitSel)) {
                kick();
                return;
              }
              continue;
            }
            if (
              node.parentElement === document.body ||
              (node.matches &&
              (node.matches(popupHitSel) ||
                node.querySelector(popupHitSel)))
            ) {
              kick();
              return;
            }
          }
        }
      });
      this._popupObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class", "style", "hidden", "aria-hidden"]
      });
      if (!this._dockClickWatchBound) {
        this._dockClickWatchBound = true;
        const scheduleBurst = () => {
          if (!NS.Sync || !NS.Sync.activeRoomId) return;
          setTimeout(() => this.forceSyncDockNow(), 35);
          setTimeout(() => this.forceSyncDockNow(), 160);
        };
        window.addEventListener("click", scheduleBurst, true);
        window.addEventListener("keydown", (e) => { if (e.key === "Escape") scheduleBurst(); }, true);
      }
      if (!this._phantomSweepInterval) {
        this._phantomSweepInterval = setInterval(() => this.sweepPhantomOverlays(), 1500);
      }
      this.hideYandexOnboardingPopups();
    }

    _rectOverlapsVp(el, vpRect, minPx = 4) {
      if (!el) return false;
      const st = getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0) return false;
      const r = this.getScreenCssRect(el);
      if (r.width < 4 || r.height < 4) return false;
      const ox = Math.min(r.right, vpRect.right) - Math.max(r.left, vpRect.left);
      const oy = Math.min(r.bottom, vpRect.bottom) - Math.max(r.top, vpRect.top);
      return ox >= minPx && oy >= minPx;
    }

    hasBlockingYandexPopup(vpRect) {
      const mainEl = document.querySelector(".yamb-Main");
      const mainRect = mainEl ? this.getScreenCssRect(mainEl) : null;
      const popups = document.querySelectorAll(
        ".ui-popup, [role='menu'], [role='dialog'], .yamb-modal, [class*='MediaViewer' i], [class*='media-viewer' i], [class*='ImageViewer' i], [class*='image-viewer' i], [class*='Lightbox' i], [class*='Gallery' i], [class*='AttachmentViewer' i], .ReactModalPortal"
      );

      const pendingMarginAdjustments = [];
      const computeBoxRectAfterClamp = (node, r) => {
        if (!mainRect || mainRect.width < 120 || !node || !r) return r;
        if (r.width < 40 || r.height < 24) return r;
        const looksLikeChatMenu =
          r.width <= Math.max(mainRect.width + 80, 340) &&
          r.height < window.innerHeight * 0.85 &&
          r.right > mainRect.left - 120 &&
          r.left < mainRect.left + 4;
        if (looksLikeChatMenu) {
          const targetLeft = Math.max(mainRect.left + 4, window.innerWidth - r.width - 10);
          const dx = targetLeft - r.left;
          if (Math.abs(dx) > 2) {
            const curML = parseFloat(node.style.marginLeft || "0") || 0;
            pendingMarginAdjustments.push([node, (curML + dx) + "px"]);
            return { left: r.left + dx, right: r.right + dx, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
          }
        }
        return r;
      };

      const checkBox = (box) => {
        if (!box || box.nodeType !== 1) return false;
        const st = getComputedStyle(box);
        if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0) return false;
        if (box.getAttribute("data-tc-promo-hidden") === "1") return false;
        const r = box.getBoundingClientRect();
        if (r.width < 16 || r.height < 16) return false;

        const rAfter = computeBoxRectAfterClamp(box, r);

        const bg = st.backgroundColor || "";
        const isTransparent = !bg || bg === "transparent" || bg === "rgba(0, 0, 0, 0)";
        const isFullScreenWrap = rAfter.width > window.innerWidth * 0.65 && rAfter.height > window.innerHeight * 0.65;
        const hasLargeMedia = !!Array.from(box.querySelectorAll("img, video, canvas")).find((m) => {
          const mr = m.getBoundingClientRect();
          return mr.width >= 120 && mr.height >= 120;
        });
        if (isFullScreenWrap && (!isTransparent || hasLargeMedia)) {
          const ox = Math.min(rAfter.right, vpRect.right) - Math.max(rAfter.left, vpRect.left);
          const oy = Math.min(rAfter.bottom, vpRect.bottom) - Math.max(rAfter.top, vpRect.top);
          if (ox >= 60 && oy >= 60) return true;
        }
        if (isFullScreenWrap && isTransparent) {
          for (const child of box.querySelectorAll(":scope > *, [role='menu'], [role='dialog'], [class*='menu'], [class*='popup'], [class*='modal'], [class*='content'], [class*='viewer' i], [class*='gallery' i]")) {
            if (checkBox(child)) return true;
          }
          return false;
        }

        const ox = Math.min(rAfter.right, vpRect.right) - Math.max(rAfter.left, vpRect.left);
        const oy = Math.min(rAfter.bottom, vpRect.bottom) - Math.max(rAfter.top, vpRect.top);
        return ox >= 60 && oy >= 60;
      };

      let blocked = false;
      for (const el of popups) {
        if (el.closest("#tc-modal-root, #tc-settings-root, #tc-popout-card, #tc-context-menu, #tc-audio-popover")) continue;
        if (checkBox(el)) {
          blocked = true;
          break;
        }
      }
      for (const [node, ml] of pendingMarginAdjustments) {
        node.style.marginLeft = ml;
      }
      if (blocked) return true;

      // 9-point hit-test over the center dock viewport to catch custom Yandex React portals / chat image lightboxes
      if (typeof document.elementFromPoint === "function" && vpRect.width >= 120 && vpRect.height >= 120) {
        const xs = [0.2, 0.5, 0.8];
        const ys = [0.2, 0.5, 0.8];
        for (const fx of xs) {
          for (const fy of ys) {
            const px = Math.round(vpRect.left + 24 + (vpRect.width - 48) * fx);
            const py = Math.round(vpRect.top + 24 + (vpRect.height - 48) * fy);
            if (px < 0 || py < 0 || px >= window.innerWidth || py >= window.innerHeight) continue;
            const hit = document.elementFromPoint(px, py);
            if (!hit || hit === document.body || hit === document.documentElement) continue;
            if (hit.closest("#tc-center-stage, #tc-guild-rail, #tc-channel-sidebar, #tc-sidebar-resizer, #tc-chat-resizer, #tc-toasts, #tc-toast-stack, #tc-rail-tooltip, #tc-whisper-hud, #tc-poke-flash, #tc-int-alert-stack, #tc-int-active-bar, .tc-drag-shield, [data-tc-promo-hidden='1']")) continue;
            const inMain = hit.closest(".yamb-Main");
            if (!inMain || getComputedStyle(hit).position === "fixed") {
              return true;
            }
          }
        }
      }
      return false;
    }

    _hasAutoNativeVideoInRoom() {
      if (this._userForcedKimerraView) return false;
      if (!NS.Sync || !NS.Sync.activeRoomId || !NS.Sync.voiceChannelId) return false;
      if (NS.Sync.selfCamera || (NS.Sync.selfStreaming && NS.Sync.selfStreamMode === "telemost")) return true;
      const view = NS.Sync.getChannelView(NS.Sync.voiceChannelId);
      const occs = (view && view.presenceByRoom && view.presenceByRoom.get(NS.Sync.activeRoomId)) || [];
      return occs.some((o) => o && (o.cam || (o.stream && !o.hdStream)));
    }

    setCallViewMode(mode) {
      const m = mode === "telemost" ? "telemost" : "kimerra";
      this.callViewMode = m;
      this._userForcedKimerraView = (m === "kimerra");
      try { localStorage.setItem("tc_call_view_mode_v1", m); } catch {}
      this.renderStage();
      this.forceSyncDockNow();
    }

    forceSyncDockNow() {
      if (this._dockRaf) {
        cancelAnimationFrame(this._dockRaf);
        this._dockRaf = null;
      }
      if (this._dockTimer) {
        clearTimeout(this._dockTimer);
        this._dockTimer = null;
      }
      this._syncDockNow();
    }

    scheduleDockSync() {
      if (this._dockRaf) return;
      if (typeof requestAnimationFrame === "function") {
        this._dockRaf = requestAnimationFrame(() => {
          this._dockRaf = null;
          this._syncDockNow();
        });
      } else {
        if (this._dockTimer) clearTimeout(this._dockTimer);
        this._dockTimer = setTimeout(() => {
          this._dockTimer = null;
          this._syncDockNow();
        }, 16);
      }
    }

    _syncDockNow() {
      const vp = document.getElementById("tc-dock-viewport");
      const keepDocked = !this.classicMode && this.docked && !!NS.Sync.activeRoomId;
      const leavingCall = !!(NS.Sync && Date.now() < (NS.Sync._leavingCallUntil || 0));
      const dpr = window.devicePixelRatio || 1;
      const cropTop = Math.round(52 * dpr);
      const cropBottom = Math.round(118 * dpr);
      const cornerRadius = this.stageMode === "fullscreen" ? 0 : Math.round(12 * dpr);

      if (!keepDocked) {
        if (leavingCall && !this.classicMode) {
          const occPayload = { enabled: true, occluded: true, x: 0, y: 0, w: 400, h: 300, cropTop, cropBottom, cornerRadius, dpr };
          const key = `1:0:0:400:300:${cropTop}:${cropBottom}:${cornerRadius}`;
          if (key !== this._lastDockKey) {
            this._lastDockKey = key;
            NS.Api.nativeDock(occPayload);
          }
          if (this._lastPreviewKey !== "off") {
            this._lastPreviewKey = "off";
            NS.Api.nativeStreamPreview({ enabled: false });
          }
          return;
        }
        if (this._lastDockKey !== "off") {
          this._lastDockKey = "off";
          NS.Api.nativeDock({ enabled: false, occluded: false });
        }
        if (this._lastHdDockKey !== "off") {
          this._lastHdDockKey = "off";
          NS.Api.nativeHdStreamDock({ enabled: false, occluded: false });
        }
        if (this._lastPreviewKey !== "off") {
          this._lastPreviewKey = "off";
          NS.Api.nativeStreamPreview({ enabled: false });
        }
        return;
      }

      if (!vp) {
        const occPayload = { enabled: true, occluded: true, x: 0, y: 0, w: 400, h: 300, cropTop, cropBottom, cornerRadius, dpr };
        const key = `1:0:0:400:300:${cropTop}:${cropBottom}:${cornerRadius}`;
        if (key !== this._lastDockKey) {
          this._lastDockKey = key;
          NS.Api.nativeDock(occPayload);
        }
        if (this._lastPreviewKey !== "off") {
          this._lastPreviewKey = "off";
          NS.Api.nativeStreamPreview({ enabled: false });
        }
        return;
      }

      const r = vp.getBoundingClientRect();
      if (r.width < 120 || r.height < 120) {
        const occPayload = { enabled: true, occluded: true, x: 0, y: 0, w: 400, h: 300, cropTop, cropBottom, cornerRadius, dpr };
        const key = `1:0:0:400:300:${cropTop}:${cropBottom}:${cornerRadius}`;
        if (key !== this._lastDockKey) {
          this._lastDockKey = key;
          NS.Api.nativeDock(occPayload);
        }
        if (this._lastPreviewKey !== "off") {
          this._lastPreviewKey = "off";
          NS.Api.nativeStreamPreview({ enabled: false });
        }
        return;
      }

      const hdActiveInStage =
        !!NS.Sync.watchingHdStream ||
        (NS.Sync.selfStreamMode === "hd" && NS.Sync.showSelfHdInStage);
      const actActiveInStage = !!(!NS.Sync.homeMode && NS.Sync.activeChannelId && this.getActiveActivityTab(NS.Sync.activeChannelId));
      const kimerraStageActive = this.callViewMode === "kimerra" && !this._hasAutoNativeVideoInRoom();

      const ctxBlocking = this.ctxOpen && this._rectOverlapsVp(this.els.ctx, r, 4);
      const popoutBlocking = this.popoutOpen && this._rectOverlapsVp(this.els.popout, r, 4);
      const audioBlocking = this.audioPopoverOpen && this._rectOverlapsVp(this.els.audioPop, r, 4);
      const selectBlocking = this.selectMenuOpen && this._rectOverlapsVp(this.els.selectPortal, r, 4);
      const baseOccluded =
        !!(NS.Sync && NS.Sync._switchingRoom) ||
        this.modalOpen ||
        this.settingsOpen ||
        popoutBlocking ||
        ctxBlocking ||
        audioBlocking ||
        selectBlocking ||
        this.classicMode;
      // Skip expensive 9-point elementFromPoint layout hit-testing whenever stage is already occluded
      // by Kimerra overlays, HD streams, Activities, or Kimerra-native Call Stage View.
      const callOccluded = baseOccluded || hdActiveInStage || actActiveInStage || kimerraStageActive || this.hasBlockingYandexPopup(r);
      const occluded = baseOccluded || kimerraStageActive || (!hdActiveInStage && !actActiveInStage && callOccluded);

      const dockLeft = Math.floor(r.left * dpr);
      const dockTop = Math.floor(r.top * dpr);
      const dockW = Math.ceil(r.right * dpr) - dockLeft;
      const dockH = Math.ceil(r.bottom * dpr) - dockTop;
      const payload = {
        enabled: true,
        occluded: callOccluded,
        x: dockLeft,
        y: dockTop,
        w: dockW,
        h: dockH,
        cssX: r.left,
        cssY: r.top,
        cssW: r.width,
        cssH: r.height,
        vw: window.innerWidth || 0,
        vh: window.innerHeight || 0,
        cropTop,
        cropBottom,
        cornerRadius,
        dpr,
        dragging: !!this._isResizing
      };
      const key = `${payload.occluded ? 1 : 0}:${payload.dragging ? 1 : 0}:${payload.x}:${payload.y}:${payload.w}:${payload.h}:${payload.vw}x${payload.vh}:${payload.cropTop}:${payload.cropBottom}:${payload.cornerRadius}`;
      if (key !== this._lastDockKey) {
        this._lastDockKey = key;
        NS.Api.nativeDock(payload);
      }

      if (hdActiveInStage) {
        if (this._lastHdDockKey !== "off") {
          this._lastHdDockKey = "off";
        }
      } else if (this._lastHdDockKey !== "off") {
        this._lastHdDockKey = "off";
      }

      // Sync optional DWM self-stream PiP preview in bottom-right of viewport
      const showPrev = this.previewEnabled && !!this.previewHwnd && !occluded && !hdActiveInStage;
      if (showPrev) {
        const pw = Math.round(Math.min(280, Math.max(170, r.width * 0.28)) * dpr);
        const ph = Math.round(pw * 9 / 16);
        const px = Math.round((r.right - 12) * dpr) - pw;
        const py = Math.round((r.bottom - 12) * dpr) - ph;
        const pk = `1:${this.previewHwnd}:${px}:${py}:${pw}:${ph}`;
        if (pk !== this._lastPreviewKey) {
          this._lastPreviewKey = pk;
          NS.Api.nativeStreamPreview({ enabled: true, hwnd: String(this.previewHwnd), x: px, y: py, w: pw, h: ph });
        }
      } else if (this._lastPreviewKey !== "off") {
        this._lastPreviewKey = "off";
        NS.Api.nativeStreamPreview({ enabled: false });
      }
    }

    // ---------- Right-Side Chat Observer ----------
    setupChatObserver() {
      const mainEl = document.querySelector(".yamb-Main");
      if (!mainEl || this._chatObserver) return;

      const msgRowSel = "article.message, [data-test-tag='message-item'], .yamb-message-row";
      const hasTcMarker = (txt) =>
        !!txt && (
          txt.includes("⟪TC:") ||
          txt.includes(NS.PROTOCOL.STATE_PREFIX) ||
          txt.includes(NS.PROTOCOL.PRES_PREFIX) ||
          txt.includes(NS.PROTOCOL.CMD_PREFIX) ||
          txt.includes(NS.PROTOCOL.AVATAR_PREFIX) ||
          txt.includes(NS.PROTOCOL.MOD_PREFIX) ||
          txt.includes(NS.PROTOCOL.TIP_PREFIX) ||
          txt.includes(NS.PROTOCOL.RTC_PREFIX)
        );

      const isSafeStripToHide = (el) => {
        if (!el || el === mainEl || el.nodeType !== 1) return false;
        if (el.matches && el.matches(".yamb-chat, .yamb-conversation, .yamb-timeline, .yamb-messages, .yamb-chat-header, .yamb-compose, [data-test-tag='chat-window'], [data-test-tag*='message-list'], [data-test-tag='chat-messages'], [class*='conversation' i], [class*='timeline' i]")) {
          return false;
        }
        if (el.querySelector && el.querySelector(msgRowSel + ", textarea, [contenteditable='true'], input, .yamb-conversation, .yamb-timeline")) {
          return false;
        }
        try {
          const rc = el.getBoundingClientRect();
          if (rc && rc.height > 92) return false;
        } catch {}
        return true;
      };

      const scan = () => {
        const isChanMode = !NS.Sync.homeMode && !this.classicMode && this.activeRightChatKey === "channel";

        // 1. Only hide leaf message rows that contain protocol markers (or channel-mode call system noise)
        mainEl.querySelectorAll(msgRowSel).forEach((art) => {
          if (art.querySelector && art.querySelector(msgRowSel)) return;
          const txt = art.textContent || "";
          if (hasTcMarker(txt)) {
            if (art.getAttribute("data-tc-hidden") !== "1") {
              art.setAttribute("data-tc-hidden", "1");
            }
            if (art.hasAttribute("data-tc-hidden-mode")) art.removeAttribute("data-tc-hidden-mode");
            return;
          }
          const isGroupCallSys = txt.includes("начал(а) групповой звонок") || txt.includes("Групповой звонок завершился");
          if (isChanMode && isGroupCallSys) {
            art.setAttribute("data-tc-hidden", "1");
            art.setAttribute("data-tc-hidden-mode", "chan");
          } else if (art.getAttribute("data-tc-hidden-mode") === "chan") {
            art.removeAttribute("data-tc-hidden");
            art.removeAttribute("data-tc-hidden-mode");
          }
        });

        // 2. Hide compact pinned-message strips containing ⟪TC: markers (never containers)
        mainEl.querySelectorAll("[data-test-tag='pinned-message'], [data-test-tag*='pin'], [class*='pinned' i], .yamb-pinned-message").forEach((el) => {
          if (!isSafeStripToHide(el)) return;
          const txt = el.textContent || "";
          if (hasTcMarker(txt)) {
            el.setAttribute("data-tc-hidden", "1");
          }
        });

        // 3. Hide right-chat header group-call button and "Идёт групповой звонок" bar strictly in channel mode
        const hdr = mainEl.querySelector(".yamb-chat-header");
        if (hdr) {
          hdr.querySelectorAll(".ui-icon-button:not([data-test-tag])").forEach((b) => {
            if (isChanMode) {
              b.setAttribute("data-tc-hidden", "1");
              b.setAttribute("data-tc-hidden-mode", "chan");
            } else if (b.getAttribute("data-tc-hidden-mode") === "chan") {
              b.removeAttribute("data-tc-hidden");
              b.removeAttribute("data-tc-hidden-mode");
            }
          });
        }
        const chatWin = mainEl.querySelector("[data-test-tag='chat-window']");
        if (chatWin) {
          Array.from(chatWin.children).forEach((el) => {
            if (el.classList.contains("yamb-chat-header") || !isSafeStripToHide(el)) return;
            const txt = el.textContent || "";
            const isGroupCallBanner = txt.includes("Идёт групповой звонок") || txt.includes("Идёт звонок") || (txt.includes("Присоединиться") && txt.includes("участник"));
            if (hasTcMarker(txt)) {
              el.setAttribute("data-tc-hidden", "1");
            } else if (!this.classicMode && isGroupCallBanner) {
              el.setAttribute("data-tc-hidden", "1");
              el.setAttribute("data-tc-hidden-mode", "kimerra");
            } else if (el.getAttribute("data-tc-hidden-mode") === "kimerra" || el.getAttribute("data-tc-hidden-mode") === "chan") {
              el.removeAttribute("data-tc-hidden");
              el.removeAttribute("data-tc-hidden-mode");
            }
          });
        }
      };

      this._scanChatDom = scan;
      let scanRaf = 0;
      const scheduleScan = () => {
        if (scanRaf) return;
        if (typeof requestAnimationFrame === "function") {
          scanRaf = requestAnimationFrame(() => {
            scanRaf = 0;
            try { scan(); } catch {}
          });
        } else {
          scanRaf = setTimeout(() => {
            scanRaf = 0;
            try { scan(); } catch {}
          }, 16);
        }
      };
      this._chatObserver = new MutationObserver(() => scheduleScan());
      this._chatObserver.observe(mainEl, { childList: true, subtree: true });
      scan();
    }

    rescanChatDom() {
      if (typeof this._scanChatDom === "function") {
        try { this._scanChatDom(); } catch {}
      }
    }

    pulseAvatar(guid) {
      if (!guid) return;
      document.querySelectorAll(`[data-tc-speak-guid="${CSS.escape(guid)}"], [data-guid="${CSS.escape(guid)}"] .tc-avatar-md, [data-guid="${CSS.escape(guid)}"] .tc-avatar-sm`).forEach((el) => {
        el.removeAttribute("data-tc-tip-pulse");
        void el.offsetWidth;
        el.setAttribute("data-tc-tip-pulse", "1");
        setTimeout(() => el.removeAttribute("data-tc-tip-pulse"), 2100);
      });
    }

    roomIconHtml(room, size = 16) {
      if (room && room.icon) return `<span class="tc-room-emoji">${esc(room.icon)}</span>`;
      return ICONS.speaker(size);
    }

    updateSpeakingDom(guid, isSpeaking) {
      if (!guid) return;
      document.querySelectorAll("[data-tc-speak-guid]").forEach((el) => {
        if (el.getAttribute("data-tc-speak-guid") === guid) {
          el.classList.toggle("speaking", !!isSpeaking);
        }
      });
    }

    showRoomJoinBanner(chatId, guid, roomName) {
      const stack = (this.els && this.els.joinBanners) || document.getElementById("tc-join-banner-stack");
      if (!stack || !guid) return;
      const u = NS.Api.getUser(guid);
      const dName = NS.Sync.getDisplayName(chatId, guid);
      const avUrl = NS.Sync.getMemberAvatarUrl(chatId, guid);
      const isEn = NS.I18n && NS.I18n.lang === "en";
      const subTxt = isEn
        ? `joined «${roomName || "Room"}»`
        : `вошёл(а) в «${roomName || "Комнату"}»`;
      const card = document.createElement("div");
      card.className = "tc-join-banner";
      card.innerHTML = `
        <div class="tc-join-banner-av">
          ${avatarHtml(u, dName, "tc-avatar-sm", "", avUrl)}
          <span class="tc-join-banner-dot"></span>
        </div>
        <div class="tc-join-banner-txt">
          <div class="tc-join-banner-name" data-tc-no-i18n="1">${esc(dName)}</div>
          <div class="tc-join-banner-sub" data-tc-no-i18n="1">${esc(subTxt)}</div>
        </div>
        <span class="tc-join-banner-ico">${ICONS.speaker(14)}</span>
      `;
      while (stack.childElementCount >= 3) stack.firstElementChild.remove();
      stack.appendChild(card);
      requestAnimationFrame(() => card.classList.add("show"));
      setTimeout(() => {
        card.classList.remove("show");
        setTimeout(() => card.remove(), 260);
      }, 3200);
    }

    showPokeFlash({ fromGuid = "", senderName = "", text = "", emoji = "👉" } = {}) {
      const el = this.els.pokeFlash || document.getElementById("tc-poke-flash");
      if (!el) return;
      const prefs = (NS.Sync && NS.Sync.pokePrefs) || {};
      const pos = prefs.position || "center";
      const sz = prefs.size || "md";
      if (this._pokeTimer) {
        clearTimeout(this._pokeTimer);
        this._pokeTimer = null;
      }
      el.className = `show pos-${pos} sz-${sz}`;
      const cleanEmo = String(emoji || "👉").trim() || "👉";
      const cleanTxt = String(text || "").trim();
      const isEn = NS.I18n && NS.I18n.lang === "en";
      const subTxt = senderName ? `${senderName} ${isEn ? "poked you" : "тыкнул(а) вас"}` : (isEn ? "Poke" : "Тычка");
      el.innerHTML = `
        <div class="tc-poke-card">
          <div class="tc-poke-emo">${esc(cleanEmo)}</div>
          ${cleanTxt ? `<div class="tc-poke-txt" data-tc-no-i18n="1">${esc(cleanTxt)}</div>` : ""}
          <div class="tc-poke-from" data-tc-no-i18n="1">${esc(subTxt)}</div>
        </div>
      `;
      this._pokeTimer = setTimeout(() => {
        el.classList.remove("show");
        this._pokeTimer = null;
      }, 1200);
    }

    updateWhisperHud() {
      const el = this.els.whisperHud || document.getElementById("tc-whisper-hud");
      if (!el || !NS.Sync) return;
      const chId = NS.Sync.voiceChannelId || NS.Sync.activeChannelId;
      const outG = NS.Sync.activeWhisperGuid;
      const inArr = Array.from(NS.Sync.incomingWhispers || []);
      if (!outG && inArr.length === 0) {
        el.classList.remove("show");
        el.innerHTML = "";
        return;
      }
      const isEn = NS.I18n && NS.I18n.lang === "en";
      const parts = [];
      if (outG) {
        const nm = NS.Sync.getDisplayName(chId, outG);
        parts.push(`<span class="tc-wh-pill out">🎙 Whisper → ${esc(nm)}</span>`);
      }
      for (const ig of inArr) {
        const nm = NS.Sync.getDisplayName(chId, ig);
        parts.push(`<span class="tc-wh-pill in">🎧 ${esc(nm)} ${isEn ? "whispers to you" : "шепчет вам"}</span>`);
      }
      el.innerHTML = parts.join("");
      el.classList.add("show");
    }

    onLanguageChanged() {
      const isEn = NS.I18n && NS.I18n.lang === "en";
      if (this.els.fsExit) {
        const sp = this.els.fsExit.querySelector("span");
        if (sp) sp.textContent = isEn ? "Exit Fullscreen (Esc)" : "Выйти из полного экрана (Esc)";
      }
      if (this.els.fab) {
        const sp = this.els.fab.querySelector("span");
        if (sp) sp.textContent = isEn ? "Return to Kimerra" : "Вернуться в Kimerra";
      }
      this._lastRailHtml = "";
      this._lastSidebarHtml = "";
      this._lastStageHdrHtml = "";
      this._lastActStripHtml = "";
      this._lastStageBodyHtml = "";
      this._lastChatTabsHtml = "";
      this.render();
      if (this.settingsOpen) this.renderSettings();
      if (this.ctxOpen) this.closeContextMenu();
      if (this.popoutOpen) this.closePopout();
      const chId = NS.Sync && NS.Sync.activeChannelId;
      const curTab = chId ? this.getActiveActivityTab(chId) : null;
      const host = document.getElementById("tc-activity-host");
      if (host && curTab && NS.Activities) {
        NS.Activities.mountTab(host, chId, curTab);
        if (isEn) NS.I18n.translateSubtree(host);
      }
    }

    // ---------- Render Root ----------
    render() {
      if (!this.els.rail) return;
      if (this._pointerDown) {
        this._deferredRender = true;
        return;
      }
      const rk = (NS.Sync && NS.Sync.activeRoomId) ? `${NS.Sync.voiceChannelId || ""}:${NS.Sync.activeRoomId}` : "";
      if (rk !== this._lastVoiceRoomKey) {
        this._lastVoiceRoomKey = rk;
        this._userForcedKimerraView = false;
      }
      this.renderGlobalInteractiveAlerts();
      this.renderUpdateBanner();
      this.renderGuildRail();
      this.renderSidebar();
      this.renderStage();
      this.renderChatTabs();
      this.updateWhisperHud();
      this.scheduleDockSync();
    }

    renderGuildRail() {
      const chats = NS.Sync.getChannels();
      const isHome = NS.Sync.homeMode;
      const activeId = !isHome ? NS.Sync.activeChannelId : null;
      const inVoiceCh = NS.Sync.voiceChannelId && NS.Sync.activeRoomId ? NS.Sync.voiceChannelId : null;

      let html = `
        <div class="tc-guild-wrap ${isHome ? "active" : ""}" data-tip="Kimerra • Друзья и личные сообщения">
          <div class="tc-guild-pill"></div>
          <button class="tc-guild-btn tc-home-logo-btn" data-act="home">${ICONS.kimerraLogo(36)}</button>
        </div>
        <div class="tc-guild-sep"></div>
      `;

      for (const chat of chats) {
        const view = NS.Sync.getChannelView(chat.chat_id);
        const unread = NS.Api.getUnreadCount(chat.chat_id);
        const isActive = chat.chat_id === activeId;
        const hasVoiceUsers = Array.from(view.presenceByRoom.values()).some((arr) => arr.length > 0);
        const [c1, c2] = hashColor(chat.chat_id);
        const bgStyle = view.color && !isActive
          ? `style="background:${esc(view.color)}"`
          : !isActive
          ? `style="background:linear-gradient(135deg,${c1},${c2})"`
          : "";

        const chUrl = NS.Sync.getChannelAvatarUrl(chat.chat_id);
        const ini = esc(initials(chat.name || "Канал"));
        const inner = chUrl
          ? `<img class="tc-guild-img" src="${esc(chUrl)}" alt="" onerror="this.parentNode.textContent='${ini}'"/>`
          : ini;

        html += `
          <div class="tc-guild-wrap ${isActive ? "active" : ""} ${unread > 0 ? "unread" : ""}"
               data-tc-ctx="channel" data-chat-id="${esc(chat.chat_id)}"
               data-tip="${esc(chat.name || "Канал")}">
            <div class="tc-guild-pill"></div>
            <button class="tc-guild-btn" data-act="select-ch" data-chat-id="${esc(chat.chat_id)}" ${bgStyle}>
              ${inner}
              ${unread > 0 ? `<span class="tc-guild-badge">${unread > 99 ? "99+" : unread}</span>` : ""}
              ${(hasVoiceUsers || inVoiceCh === chat.chat_id) ? `<span class="tc-guild-voice-dot"></span>` : ""}
            </button>
          </div>
        `;
      }

      html += `
        <div class="tc-guild-wrap" data-tip="Создать или войти в канал">
          <div class="tc-guild-pill"></div>
          <button class="tc-guild-btn tc-guild-action" data-act="create-join">${ICONS.plus(22)}</button>
        </div>
        <div class="tc-rail-spacer"></div>
        <div class="tc-guild-sep"></div>
        <div class="tc-guild-wrap" data-tip="Классический вид Яндекс Телемоста">
          <div class="tc-guild-pill"></div>
          <button class="tc-guild-btn tc-guild-neutral tc-telemost-switch-btn" data-act="classic-mode">
            ${ICONS.telemostLogo(24)}
          </button>
        </div>
        <div class="tc-guild-wrap" data-tip="Настройки Kimerra">
          <div class="tc-guild-pill"></div>
          <button class="tc-guild-btn tc-guild-neutral" data-act="settings" style="position:relative">
            ${ICONS.settings(20)}
            ${NS.Sync.updaterState && NS.Sync.updaterState.hasUpdate ? `<span class="tc-upd-dot" title="Доступно обновление"></span>` : ""}
          </button>
        </div>
      `;

      const rail = this.els.rail;
      if (html === this._lastRailHtml && rail.childElementCount > 0) return;
      this._lastRailHtml = html;
      const prevScroll = rail.scrollTop;
      rail.innerHTML = html;
      rail.scrollTop = prevScroll;
      if (NS.I18n && NS.I18n.lang === "en") NS.I18n.translateSubtree(rail);

      const tipEl = this.els.railTip;
      if (tipEl) {
        tipEl.style.display = "none";
        rail.querySelectorAll("[data-tip]").forEach((wrap) => {
          wrap.addEventListener("mouseenter", () => {
            const rawTxt = wrap.getAttribute("data-tip");
            if (!rawTxt) return;
            const txt = (NS.I18n && NS.I18n.lang === "en" && !wrap.dataset.chatId) ? NS.I18n.t(rawTxt) : rawTxt;
            const r = wrap.getBoundingClientRect();
            tipEl.textContent = txt;
            tipEl.style.display = "block";
            const th = tipEl.offsetHeight || 28;
            tipEl.style.left = (r.right + 6) + "px";
            tipEl.style.top = Math.max(8, Math.round(r.top + (r.height - th) / 2)) + "px";
          });
          wrap.addEventListener("mouseleave", () => {
            tipEl.style.display = "none";
          });
        });
      }

      rail.querySelectorAll("[data-act='select-ch']").forEach((btn) => {
        btn.onclick = () => {
          if (Date.now() < this._suppressRailClickUntil) return;
          if (tipEl) tipEl.style.display = "none";
          if (this.settingsOpen) this.closeSettings();
          if (this.stageMode === "fullscreen") this.setStageMode("embedded");
          NS.Sync.setActiveChannel(btn.dataset.chatId);
        };
      });
      rail.querySelectorAll(".tc-guild-wrap[data-chat-id]").forEach((wrap) => {
        wrap.addEventListener("mousedown", (e) => {
          if (e.button !== 0) return;
          const dragId = wrap.dataset.chatId;
          if (!dragId) return;
          const startX = e.clientX;
          const startY = e.clientY;
          let dragging = false;
          let dropTargetId = null;
          let dropAfter = false;

          const clearDropMarks = () => {
            rail.querySelectorAll(".tc-guild-drop-before, .tc-guild-drop-after").forEach((el) => {
              el.classList.remove("tc-guild-drop-before", "tc-guild-drop-after");
            });
          };

          const onMove = (ev) => {
            if (!dragging) {
              if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
              dragging = true;
              wrap.classList.add("tc-guild-dragging");
              if (tipEl) tipEl.style.display = "none";
            }
            ev.preventDefault();
            clearDropMarks();
            dropTargetId = null;
            const wraps = Array.from(rail.querySelectorAll(".tc-guild-wrap[data-chat-id]"));
            for (const cand of wraps) {
              if (cand === wrap) continue;
              const cr = cand.getBoundingClientRect();
              if (ev.clientY >= cr.top - 8 && ev.clientY <= cr.bottom + 8) {
                dropTargetId = cand.dataset.chatId;
                dropAfter = ev.clientY >= cr.top + cr.height / 2;
                cand.classList.add(dropAfter ? "tc-guild-drop-after" : "tc-guild-drop-before");
                break;
              }
            }
          };

          const onUp = () => {
            window.removeEventListener("mousemove", onMove, true);
            window.removeEventListener("mouseup", onUp, true);
            wrap.classList.remove("tc-guild-dragging");
            clearDropMarks();
            if (dragging) {
              this._suppressRailClickUntil = Date.now() + 260;
              if (dropTargetId && dropTargetId !== dragId) {
                NS.Sync.reorderChannel(dragId, dropTargetId, dropAfter);
              }
            }
          };

          window.addEventListener("mousemove", onMove, true);
          window.addEventListener("mouseup", onUp, true);
        });
      });
      rail.querySelectorAll("[data-tc-ctx='channel']").forEach((wrap) => {
        wrap.oncontextmenu = (e) => {
          if (tipEl) tipEl.style.display = "none";
          e.preventDefault();
          this.openChannelContextMenu(e, wrap.dataset.chatId);
        };
      });
      const homeBtn = rail.querySelector("[data-act='home']");
      if (homeBtn) homeBtn.onclick = () => {
        if (tipEl) tipEl.style.display = "none";
        if (this.settingsOpen) this.closeSettings();
        if (this.stageMode === "fullscreen") this.setStageMode("embedded");
        NS.Sync.setHomeMode();
      };
      rail.querySelector("[data-act='create-join']").onclick = () => this.openCreateOrJoinModal();
      const clsBtn = rail.querySelector("[data-act='classic-mode']");
      if (clsBtn) clsBtn.onclick = () => {
        if (this.settingsOpen) this.closeSettings();
        this.setClassicMode(true);
      };
      rail.querySelector("[data-act='settings']").onclick = () => {
        if (this.settingsOpen) this.closeSettings();
        else this.openSettings("account");
      };
    }

    renderSidebar() {
      const isHome = NS.Sync.homeMode;
      const chId = !isHome ? NS.Sync.activeChannelId : null;
      const view = chId ? NS.Sync.getChannelView(chId) : null;
      const myGuid = NS.Api.getMyGuid();
      const me = NS.Api.getUser(myGuid);
      const myName = chId ? NS.Sync.getDisplayName(chId, myGuid) : (me && (me.display_name || me.public_name || me.nickname)) || "Вы";
      const myStatus = NS.Api.getUserPresenceStatus(myGuid, chId);

      let headerHtml = "";
      let bodyHtml = `<div class="tc-sidebar-body tc-scroll">`;

      if (isHome) {
        headerHtml = `
          <div class="tc-chan-header" data-act="home-search">
            <div class="tc-chan-header-title">${ICONS.friends(16)} <span class="tc-ellipsis">Личные чаты</span></div>
            <button class="tc-cat-add" data-act="new-dm" title="Найти человека">${ICONS.plus(14)}</button>
          </div>
        `;
        const dms = NS.Api.getDirectChats();
        bodyHtml += `
          <div>
            <div class="tc-cat-header">
              <span>Личные сообщения (${dms.length})</span>
            </div>
        `;
        if (dms.length === 0) {
          bodyHtml += `<div style="padding:10px;font-size:12px;color:var(--tc-text-muted)">Нет личных переписок. Нажмите «Добавить друга» на экране справа.</div>`;
        }
        for (const dm of dms) {
          const pName = (dm.partner && (dm.partner.display_name || dm.partner.public_name || dm.partner.nickname)) || dm.chat.name || "Собеседник";
          const dotCls = NS.Api.getUserPresenceStatus(dm.partnerGuid);
          const unread = NS.Api.getUnreadCount(dm.chat.chat_id);
          const activeDm = NS.Sync.activeDmChatId === dm.chat.chat_id;
          bodyHtml += `
            <div class="tc-member-row ${activeDm ? "active" : ""}" data-act="open-dm" data-chat-id="${esc(dm.chat.chat_id)}">
              <div class="tc-member-left">
                <div class="tc-avatar-md-wrap">
                  ${avatarHtml(dm.partner || dm.chat, pName, "tc-avatar-md")}
                  ${statusBadgeHtml(dotCls, 12)}
                </div>
                <div class="tc-member-info">
                  <div class="tc-member-name"><span>${esc(pName)}</span></div>
                  <div class="tc-member-sub">${esc(statusLabel(dotCls))}</div>
                </div>
              </div>
              ${unread > 0 ? `<span class="tc-room-count" style="background:var(--tc-red);color:#fff">${unread}</span>` : ""}
            </div>
          `;
        }
        bodyHtml += `</div>`;
      } else {
        headerHtml = `
          <div class="tc-chan-header" data-act="chan-menu">
            <div class="tc-chan-header-title">
              ${view && view.isAdmin ? `<span class="tc-admin-crown" title="Вы админ этого канала">${ICONS.crown(14)}</span>` : ""}
              <span class="tc-ellipsis">${esc((view && view.chat && view.chat.name) || "Выберите канал")}</span>
            </div>
            ${ICONS.chevronDown(16)}
          </div>
        `;

        if (view) {
          const roomCount = view.rooms.length;
          const canAddRoom = view.isAdmin && roomCount < NS.PROTOCOL.MAX_ROOMS;
          bodyHtml += `
            <div>
              <div class="tc-cat-header">
                <div class="tc-cat-label" data-act="toggle-rooms">
                  ${ICONS.chevronDown(12)}
                  <span>Голосовые комнаты (${roomCount}/${NS.PROTOCOL.MAX_ROOMS})</span>
                </div>
                ${view.isAdmin ? `
                  <button class="tc-cat-add" data-act="add-room" ${canAddRoom ? "" : "disabled"}
                          title="${canAddRoom ? "Создать комнату" : `Лимит: ${NS.PROTOCOL.MAX_ROOMS} комнат`}">
                    ${ICONS.plus(14)}
                  </button>` : ""}
              </div>
          `;

          if (this.roomsExpanded) {
            if (view.rooms.length === 0) {
              bodyHtml += `<div style="padding:8px 10px;font-size:12px;color:var(--tc-text-muted)">
                ${view.isAdmin ? `Нажмите + чтобы создать комнату (до ${NS.PROTOCOL.MAX_ROOMS} шт.)` : "Админ ещё не создал комнаты"}
              </div>`;
            }
            for (const room of view.rooms) {
              const isActiveRoom = NS.Sync.voiceChannelId === chId && NS.Sync.activeRoomId === room.id;
              const occupants = view.presenceByRoom.get(room.id) || [];
              bodyHtml += `
                <div class="tc-room-group">
                  <div class="tc-room-row ${isActiveRoom ? "active" : ""}"
                       data-act="join-room" data-room-id="${esc(room.id)}" data-tc-ctx="room">
                    <div class="tc-room-left">
                      <span class="tc-room-icon">${this.roomIconHtml(room, 16)}</span>
                      <span class="tc-room-name">${esc(room.name)}</span>
                    </div>
                    <div class="tc-room-right">
                      <div class="tc-room-hover-acts">
                        <button class="tc-room-mini-btn" data-act="copy-room" data-room-id="${esc(room.id)}" title="Копировать ссылку">${ICONS.copy(12)}</button>
                        ${view.isAdmin ? `<button class="tc-room-mini-btn" data-act="edit-room" data-room-id="${esc(room.id)}" title="Переименовать">${ICONS.edit(12)}</button>` : ""}
                      </div>
                      ${occupants.length > 0 ? `<span class="tc-room-count">${occupants.length}</span>` : ""}
                    </div>
                  </div>
                  <div class="tc-voice-users">
              `;
              for (const occ of occupants) {
                const u = NS.Api.getUser(occ.guid);
                const dName = NS.Sync.getDisplayName(chId, occ.guid);
                const isOccAdmin = occ.guid === view.adminGuid;
                const isSpeak = !!occ.speaking && !occ.muted && !occ.deafened && !occ.serverMuted;
                const avUrl = NS.Sync.getMemberAvatarUrl(chId, occ.guid);
                const chFeats = NS.Sync.getChannelFeatures(chId);
                const wBind = (chFeats.allowWhisper !== false && occ.guid !== myGuid) ? NS.Sync.getWhisperBinding(occ.guid) : null;
                const wActive = chFeats.allowWhisper !== false && NS.Sync.activeWhisperGuid === occ.guid;
                bodyHtml += `
                  <div class="tc-voice-user" data-tc-ctx="member" data-tc-popout="1" data-guid="${esc(occ.guid)}" data-room-id="${esc(room.id)}">
                    <div class="tc-voice-user-left">
                      <div class="tc-avatar-sm ${isSpeak ? "speaking" : ""}" data-tc-speak-guid="${esc(occ.guid)}" style="background:linear-gradient(135deg,${hashColor(occ.guid)[0]},${hashColor(occ.guid)[1]})">
                        ${avUrl ? `<img src="${esc(avUrl)}" alt="" onerror="this.parentNode.textContent='${esc(initials(dName))}'"/>` : esc(initials(dName))}
                      </div>
                      ${wBind ? `<span class="tc-whisper-badge ${wActive ? "active" : ""}" data-tc-no-i18n="1" title="${esc("Whisper: " + (wBind.label || ""))}">W</span>` : ""}
                      <span class="tc-voice-user-name" data-tc-no-i18n="1">${esc(dName)}</span>
                      ${gameBadgeHtml(occ.game || NS.Sync.getMemberGame(chId, occ.guid), true)}
                      ${isOccAdmin ? `<span class="tc-admin-crown" title="Админ">${ICONS.crown(11)}</span>` : ""}
                    </div>
                    <div class="tc-voice-flags">
                      ${occ.hdStream ? `<span class="tc-live-pill vdo" title="HD стрим (VDO / Kimerra)">LIVE</span>` : (occ.stream ? `<span class="tc-live-pill" title="Стандартный стрим">LIVE</span>` : "")}
                      ${occ.cam ? ICONS.cam(12) : ""}
                      ${occ.voiceFx && occ.voiceFx !== "none" ? `<span style="color:#c084fc;display:inline-flex" title="Эффект голоса: ${esc(NS.VoiceFx ? NS.VoiceFx.getEffectMeta(occ.voiceFx).name : occ.voiceFx)}">${ICONS.wand(12)}</span>` : ""}
                      ${occ.voiceProfile === "studio" || occ.voiceProfile === "voice_isolation" ? `<span style="color:#60a5fa;display:inline-flex" title="${occ.voiceProfile === "studio" ? "Студийный профиль звука" : "Изоляция голоса"}">${ICONS.sliders(11)}</span>` : ""}
                      ${occ.serverMuted ? `<span class="tc-flag-server-muted" title="Заглушён админом (серверный мьют)">${ICONS.serverMute(13)}</span>` : (occ.muted ? `<span class="tc-flag-muted">${ICONS.micOff(13)}</span>` : "")}
                      ${occ.deafened ? `<span class="tc-flag-muted">${ICONS.headphonesOff(13)}</span>` : ""}
                    </div>
                  </div>
                `;
              }
              bodyHtml += `</div></div>`;
            }
          }
          bodyHtml += `</div>`;

          const uniqMembers = Array.isArray(view.members) ? view.members : [];
          bodyHtml += `
            <div>
              <div class="tc-cat-header">
                <div class="tc-cat-label" data-act="toggle-members">
                  ${ICONS.chevronDown(12)}
                  <span>Участники (${Math.max(uniqMembers.length, view.chat?.members_count || 0)})</span>
                </div>
                <button class="tc-cat-add" data-act="invite" title="Пригласить друзей">
                  ${ICONS.invite(14)}
                </button>
              </div>
          `;
          if (this.membersExpanded) {
            const chFeatsM = NS.Sync.getChannelFeatures(chId);
            const rolesOn = chFeatsM.allowRoles !== false;
            const whisperOn = chFeatsM.allowWhisper !== false;
            for (const guid of uniqMembers) {
              const u = NS.Api.getUser(guid);
              const dName = NS.Sync.getDisplayName(chId, guid);
              const isAdm = guid === view.adminGuid;
              const role = NS.Sync.getMemberRole(chId, guid);
              const showRole = isAdm || (rolesOn && !!role.id);
              const dotCls = NS.Api.getUserPresenceStatus(guid, chId);
              const roleLabel = showRole && role.id ? role.label : "";
              const subTxt = roleLabel ? `${roleLabel} • ${statusLabel(dotCls)}` : statusLabel(dotCls);
              const isLocMuted = guid !== myGuid && NS.Sync.isUserLocallyMuted(guid);
              const avUrl = NS.Sync.getMemberAvatarUrl(chId, guid);
              const mGame = dotCls !== "offline" ? NS.Sync.getMemberGame(chId, guid) : null;
              const subDisplay = mGame ? (mGame.n || mGame.name) : subTxt;
              const wBind = (whisperOn && guid !== myGuid) ? NS.Sync.getWhisperBinding(guid) : null;
              const wActive = whisperOn && NS.Sync.activeWhisperGuid === guid;
              bodyHtml += `
                <div class="tc-member-row ${dotCls === "offline" ? "offline" : ""}" data-tc-ctx="member" data-tc-popout="1" data-guid="${esc(guid)}">
                  <div class="tc-member-left">
                    <div class="tc-avatar-md-wrap">
                      ${avatarHtml(u, dName, "tc-avatar-md", "", avUrl)}
                      ${statusBadgeHtml(dotCls, 12)}
                    </div>
                    <div class="tc-member-info">
                      <div class="tc-member-name">
                        ${wBind ? `<span class="tc-whisper-badge ${wActive ? "active" : ""}" data-tc-no-i18n="1" title="${esc("Whisper: " + (wBind.label || ""))}">W</span>` : ""}
                        <span data-tc-no-i18n="1">${esc(dName)}</span>
                        ${gameBadgeHtml(mGame, true)}
                        ${isAdm ? `<span class="tc-admin-crown" title="Администратор">${ICONS.crown(12)}</span>` : (rolesOn && role.id ? `<span class="tc-role-pill" style="color:${esc(role.color || "#5865f2")}">${esc(role.label)}</span>` : "")}
                      </div>
                      <div class="tc-member-sub ${mGame ? "playing" : ""}" ${mGame ? 'data-tc-no-i18n="1"' : ""}>${esc(subDisplay)}</div>
                    </div>
                  </div>
                  ${isLocMuted ? `<span class="tc-flag-muted" title="Заглушён локально">${ICONS.volumeOff(13)}</span>` : ""}
                </div>
              `;
            }
          }
          bodyHtml += `</div>`;

          // Admin-only Banned Members list directly below Participants
          const bannedEntries = Object.entries(view.banned || {});
          if (view.isAdmin && bannedEntries.length > 0) {
            bodyHtml += `
              <div>
                <div class="tc-cat-header">
                  <div class="tc-cat-label" data-act="toggle-banned">
                    ${ICONS.chevronDown(12)}
                    <span>Забанены (${bannedEntries.length})</span>
                  </div>
                </div>
            `;
            if (this.bannedExpanded) {
              for (const [bGuid, bInfo] of bannedEntries) {
                const u = NS.Api.getUser(bGuid);
                const bName = (bInfo && bInfo.name) || (u && (u.display_name || u.public_name || u.nickname)) || bGuid.slice(0, 8);
                bodyHtml += `
                  <div class="tc-banned-row" data-ban-guid="${esc(bGuid)}">
                    <div class="tc-banned-row-left">
                      ${avatarHtml(u, bName, "tc-avatar-sm")}
                      <span class="tc-banned-name" title="${esc(bGuid)}">${esc(bName)}</span>
                    </div>
                    <button type="button" class="tc-unban-btn" data-act="unban-member" data-guid="${esc(bGuid)}">Разбанить</button>
                  </div>
                `;
              }
            }
            bodyHtml += `</div>`;
          }
        } else {
          bodyHtml += `<div style="padding:16px;text-align:center;color:var(--tc-text-muted);font-size:13px">
            Создайте канал кнопкой <b>+</b> слева, чтобы начать общение с друзьями.
          </div>`;
        }
      }
      bodyHtml += `</div>`;

      // Active Voice Connection Panel
      let voicePanelHtml = "";
      const vChId = NS.Sync.voiceChannelId || NS.Sync.activeChannelId;
      if (NS.Sync.activeRoomId && vChId) {
        const vView = NS.Sync.getChannelView(vChId);
        const rObj = vView && vView.rooms.find((r) => r.id === NS.Sync.activeRoomId);
        const curFxId = NS.Sync.getEffectiveVoiceEffect();
        const curFxMeta = NS.VoiceFx ? NS.VoiceFx.getEffectMeta(curFxId) : null;
        const fxBadgeHtml = (curFxId !== "none" && curFxMeta) ? `
          <div class="tc-vfx-badge" title="Активный эффект голоса">
            ${ICONS.wand(12)} <span>${esc(curFxMeta.name)}</span>
            <button type="button" class="tc-vfx-clear" data-act="clear-vfx" title="Выключить эффект">×</button>
          </div>
        ` : "";
        voicePanelHtml = `
          <div class="tc-voice-panel">
            <div class="tc-voice-panel-top">
              <div class="tc-voice-status-text" data-act="goto-voice-ch" style="cursor:pointer" title="Вернуться к каналу звонка">
                <div class="tc-voice-status-title">${ICONS.signal(13)} <span>Голосовая связь</span></div>
                <div class="tc-voice-status-sub">${esc((rObj && rObj.name) || "Комната")} • ${esc((vView && vView.chat && vView.chat.name) || "")}</div>
              </div>
              <button class="tc-icon-btn danger-active" data-act="leave-room" title="Отключиться">${ICONS.hangup(16)}</button>
            </div>
            ${fxBadgeHtml}
            <div class="tc-voice-panel-actions">
              <button class="tc-vp-btn ${NS.Sync.selfCamera ? "active" : ""}" data-act="toggle-cam" title="Камера">
                ${NS.Sync.selfCamera ? ICONS.cam(14) : ICONS.camOff(14)} <span>Камера</span>
              </button>
              <button class="tc-vp-btn ${(NS.Sync.selfStreaming || !!NS.Sync.selfHdStream) ? "streaming" : ""}" data-act="toggle-stream" title="Стрим экрана">
                ${ICONS.screenShare(14)} <span>${(NS.Sync.selfStreaming || !!NS.Sync.selfHdStream) ? "В эфире" : "Стрим"}</span>
              </button>
              <button class="tc-vp-btn ${this.docked ? "active" : ""}" data-act="toggle-dock" title="Окно звонка">
                ${this.docked ? ICONS.dock(14) : ICONS.popout(14)} <span>${this.docked ? "В окне" : "Поверх"}</span>
              </button>
            </div>
          </div>
        `;
      }

      const myAvUrl = chId ? NS.Sync.getMemberAvatarUrl(chId, myGuid) : NS.Api.getAvatarUrl(me);
      const userPanelHtml = `
        <div class="tc-user-panel">
          <div class="tc-user-me" data-act="open-my-status" title="Сменить статус или открыть профиль">
            <div class="tc-avatar-md-wrap">
              ${avatarHtml(me, myName, "tc-avatar-md", "", myAvUrl)}
              ${statusBadgeHtml(myStatus, 12)}
            </div>
            <div class="tc-user-me-text">
              <div class="tc-user-me-name" style="display:flex;align-items:center;gap:4px">
                <span class="tc-ellipsis">${esc(myName)}</span>
                ${NS.Sync.selfServerMuted ? `<span class="tc-flag-server-muted" title="Заглушён сервером (админом)">${ICONS.serverMute(11)}</span>` : ""}
              </div>
              <div class="tc-user-me-sub">${NS.Sync.selfDeafened ? "Звук выкл." : NS.Sync.selfServerMuted ? "Серверный мьют" : NS.Sync.selfMuted ? "Без микро" : esc(statusLabel(myStatus))}</div>
            </div>
          </div>
          <div class="tc-user-controls">
            <div class="tc-split-btn">
              <button class="tc-icon-btn ${NS.Sync.selfMuted ? "danger-active" : ""}" data-act="toggle-mute" title="Микрофон">
                ${NS.Sync.selfMuted ? ICONS.micOff(16) : ICONS.mic(16)}
              </button>
              <button class="tc-split-arrow" data-act="mic-menu" title="Источник микрофона, профиль и эффекты">
                ${ICONS.chevronUp(11)}
              </button>
            </div>
            <div class="tc-split-btn">
              <button class="tc-icon-btn ${NS.Sync.selfDeafened ? "danger-active" : ""}" data-act="toggle-deafen" title="Отключить звук (Deafen)">
                ${NS.Sync.selfDeafened ? ICONS.headphonesOff(16) : ICONS.headphones(16)}
              </button>
              <button class="tc-split-arrow" data-act="audio-menu" title="Устройство вывода и громкость">
                ${ICONS.chevronUp(11)}
              </button>
            </div>
            <button class="tc-icon-btn" data-act="settings" title="Настройки Kimerra" style="position:relative">
              ${ICONS.settings(17)}
              ${NS.Sync.updaterState && NS.Sync.updaterState.hasUpdate ? `<span class="tc-upd-dot" style="top:3px;right:3px;width:7px;height:7px"></span>` : ""}
            </button>
          </div>
        </div>
      `;

      const sb = this.els.sidebar;
      const fullSbHtml = headerHtml + bodyHtml + voicePanelHtml + userPanelHtml;
      if (fullSbHtml === this._lastSidebarHtml && sb.childElementCount > 0) return;
      this._lastSidebarHtml = fullSbHtml;
      const oldSbBody = sb.querySelector(".tc-sidebar-body");
      const prevSbScroll = oldSbBody ? oldSbBody.scrollTop : 0;
      sb.innerHTML = fullSbHtml;
      const newSbBody = sb.querySelector(".tc-sidebar-body");
      if (newSbBody && prevSbScroll > 0) newSbBody.scrollTop = prevSbScroll;
      if (NS.I18n && NS.I18n.lang === "en") NS.I18n.translateSubtree(sb);

      // Wire sidebar events
      if (isHome) {
        const newDm = sb.querySelector("[data-act='new-dm']");
        if (newDm) newDm.onclick = (e) => { e.stopPropagation(); this.friendsTab = "add"; this.renderStage(); };
        sb.querySelectorAll("[data-act='open-dm']").forEach((el) => {
          el.onclick = () => NS.Sync.setHomeMode(el.dataset.chatId);
        });
      } else {
        const chHead = sb.querySelector("[data-act='chan-menu']");
        if (chHead && chId) chHead.onclick = (e) => this.openChannelContextMenu(e, chId);

        const togRooms = sb.querySelector("[data-act='toggle-rooms']");
        if (togRooms) togRooms.onclick = () => { this.roomsExpanded = !this.roomsExpanded; this._saveExpandedPrefs(); this.renderSidebar(); };

        const togMembers = sb.querySelector("[data-act='toggle-members']");
        if (togMembers) togMembers.onclick = () => { this.membersExpanded = !this.membersExpanded; this._saveExpandedPrefs(); this.renderSidebar(); };

        const togBanned = sb.querySelector("[data-act='toggle-banned']");
        if (togBanned) togBanned.onclick = () => { this.bannedExpanded = !this.bannedExpanded; this._saveExpandedPrefs(); this.renderSidebar(); };

        sb.querySelectorAll("[data-act='unban-member']").forEach((b) => {
          b.onclick = async (e) => {
            e.stopPropagation();
            b.disabled = true;
            try {
              await NS.Sync.unbanMember(chId, b.dataset.guid);
              this.toast("Участник разбанен — теперь он сможет войти по ссылке", "success");
            } catch (err) {
              b.disabled = false;
              this.toast((err && err.message) || "Ошибка разбана", "error");
            }
          };
        });

        const addRoomBtn = sb.querySelector("[data-act='add-room']");
        if (addRoomBtn) addRoomBtn.onclick = () => this.openCreateRoomModal(chId);

        const invBtn = sb.querySelector("[data-act='invite']");
        if (invBtn) invBtn.onclick = () => this.openInviteModal(chId);

        sb.querySelectorAll("[data-act='copy-room']").forEach((b) => {
          b.onclick = (e) => {
            e.stopPropagation();
            const r = view && view.rooms.find((x) => x.id === b.dataset.roomId);
            if (r) {
              navigator.clipboard.writeText(r.url).catch(() => {});
              this.toast("Ссылка комнаты скопирована", "success");
            }
          };
        });
        sb.querySelectorAll("[data-act='edit-room']").forEach((b) => {
          b.onclick = (e) => {
            e.stopPropagation();
            const r = view && view.rooms.find((x) => x.id === b.dataset.roomId);
            if (r) this.openRenameRoomModal(chId, r);
          };
        });

        sb.querySelectorAll("[data-act='join-room']").forEach((el) => {
          el.onclick = () => this.handleJoinRoom(chId, el.dataset.roomId);
          el.oncontextmenu = (e) => {
            e.preventDefault();
            this.openRoomContextMenu(e, chId, el.dataset.roomId);
          };
        });

        sb.querySelectorAll("[data-tc-ctx='member']").forEach((el) => {
          el.onclick = (e) => {
            if (el.dataset.tcPopout) this.openProfilePopout(e, chId, el.dataset.guid, el.dataset.roomId || null);
          };
          el.oncontextmenu = (e) => {
            e.preventDefault();
            this.openMemberContextMenu(e, chId, el.dataset.guid, el.dataset.roomId || null);
          };
        });
      }

      const gotoVoiceBtn = sb.querySelector("[data-act='goto-voice-ch']");
      if (gotoVoiceBtn && NS.Sync.voiceChannelId) {
        gotoVoiceBtn.onclick = () => NS.Sync.setActiveChannel(NS.Sync.voiceChannelId);
      }
      const leaveBtn = sb.querySelector("[data-act='leave-room']");
      if (leaveBtn) leaveBtn.onclick = () => NS.Sync.leaveRoom();
      const clearVfxBtn = sb.querySelector("[data-act='clear-vfx']");
      if (clearVfxBtn) clearVfxBtn.onclick = () => NS.Sync.setVoiceFxEnabled(false);
      const camBtn = sb.querySelector("[data-act='toggle-cam']");
      if (camBtn) camBtn.onclick = () => NS.Sync.toggleCamera();
      const strBtn = sb.querySelector("[data-act='toggle-stream']");
      if (strBtn) strBtn.onclick = () => NS.Sync.toggleStream();
      const dockBtn = sb.querySelector("[data-act='toggle-dock']");
      if (dockBtn) dockBtn.onclick = () => this.toggleDocked();

      const stBtn = sb.querySelector("[data-act='open-my-status']");
      if (stBtn) stBtn.onclick = (e) => this.openMyStatusMenu(e);
      sb.querySelector("[data-act='toggle-mute']").onclick = () => NS.Sync.toggleMute();
      sb.querySelector("[data-act='toggle-deafen']").onclick = () => NS.Sync.toggleDeafen();
      const micMenuBtn = sb.querySelector("[data-act='mic-menu']");
      if (micMenuBtn) micMenuBtn.onclick = (e) => { e.stopPropagation(); this.openAudioPopover("mic", micMenuBtn); };
      const audioMenuBtn = sb.querySelector("[data-act='audio-menu']");
      if (audioMenuBtn) audioMenuBtn.onclick = (e) => { e.stopPropagation(); this.openAudioPopover("out", audioMenuBtn); };
      sb.querySelector("[data-act='settings']").onclick = () => {
        if (this.settingsOpen) this.closeSettings();
        else this.openSettings("account");
      };
      if (NS.I18n && NS.I18n.lang === "en") NS.I18n.translateSubtree(sb);
    }

    getActiveActivityTab(chId) {
      if (!chId || NS.Sync.homeMode) return null;
      const cur = this.activeActivityByChannel[chId];
      if (!cur) return null;
      if (cur === "__streams__") return "__streams__";
      const view = NS.Sync.getChannelView(chId);
      if (view && Array.isArray(view.activities) && view.activities.includes(cur)) {
        return cur;
      }
      this.activeActivityByChannel[chId] = null;
      return null;
    }

    collectChannelStreams(chId) {
      const view = chId ? NS.Sync.getChannelView(chId) : null;
      if (!view) return [];
      const myGuid = NS.Api.getMyGuid();
      const out = [];
      const seen = new Set();
      const pushRoom = (rm) => {
        if (!rm) return;
        const occs = view.presenceByRoom.get(rm.id) || [];
        for (const occ of occs) {
          if (!occ || !occ.guid || !occ.stream || seen.has(occ.guid)) continue;
          seen.add(occ.guid);
          const isSelf = occ.guid === myGuid;
          const isHd = !!(occ.hdStream && occ.hdStream.id);
          const isInteractive = !!(occ.hdStream && occ.hdStream.engine === "interactive");
          const thumbRec = NS.Sync.streamThumbs ? NS.Sync.streamThumbs.get(occ.guid) : null;
          const resBadge = (occ.hdStream && occ.hdStream.label)
            ? String(occ.hdStream.label)
            : (isInteractive ? "INTERACTIVE" : (isHd ? "HD" : "Telemost"));
          out.push({
            occ,
            room: rm,
            isSelf,
            isHd,
            isInteractive,
            thumb: (thumbRec && thumbRec.thumb) || "",
            label: resBadge
          });
        }
      };
      if (NS.Sync.activeRoomId && NS.Sync.voiceChannelId === chId) {
        const curRm = view.rooms.find((r) => r.id === NS.Sync.activeRoomId);
        if (curRm) pushRoom(curRm);
      }
      for (const rm of view.rooms) pushRoom(rm);
      return out;
    }

    renderStageHeader() {
      const stg = this.els.stage;
      const hdr = stg.querySelector(".tc-stage-header");
      if (!hdr) return;

      const setOrRemoveStrip = (stripHtml, onBindStrip) => {
        let strip = stg.querySelector(".tc-act-strip");
        if (!stripHtml) {
          this._lastActStripHtml = "";
          if (strip) strip.remove();
          return;
        }
        if (strip && stripHtml === this._lastActStripHtml) return;
        this._lastActStripHtml = stripHtml;
        if (!strip) {
          strip = document.createElement("div");
          strip.className = "tc-act-strip";
          hdr.insertAdjacentElement("afterend", strip);
        }
        strip.innerHTML = stripHtml;
        if (onBindStrip) onBindStrip(strip);
        if (NS.I18n && NS.I18n.lang === "en") NS.I18n.translateSubtree(strip);
      };

      if (NS.Sync.homeMode) {
        const homeHdrHtml = `
          <div class="tc-stage-title">
            ${ICONS.friends(18)}
            <span>Друзья</span>
            <button class="tc-pill-btn ${this.friendsTab === "online" ? "active" : ""}" data-ftab="online">В сети</button>
            <button class="tc-pill-btn ${this.friendsTab === "all" ? "active" : ""}" data-ftab="all">Все</button>
            <button class="tc-pill-btn ${this.friendsTab === "add" ? "active" : ""}" data-ftab="add" style="background:var(--tc-green);border-color:var(--tc-green);color:#fff">Добавить друга</button>
          </div>
          <div class="tc-stage-actions">
            <button class="tc-pill-btn ${!this.chatCollapsed ? "active" : ""}" data-act="toggle-chat">
              ${ICONS.chat(14)} <span>Чат</span>
            </button>
          </div>
        `;
        setOrRemoveStrip("", null);
        if (homeHdrHtml !== this._lastStageHdrHtml || hdr.childElementCount === 0) {
          this._lastStageHdrHtml = homeHdrHtml;
          hdr.innerHTML = homeHdrHtml;
          hdr.querySelectorAll("[data-ftab]").forEach((b) => {
            b.onclick = () => {
              this.friendsTab = b.dataset.ftab;
              try { localStorage.setItem("tc_friends_tab_v1", this.friendsTab); } catch {}
              this.renderStage();
            };
          });
          hdr.querySelector("[data-act='toggle-chat']").onclick = () => this.toggleChat();
          if (NS.I18n && NS.I18n.lang === "en") NS.I18n.translateSubtree(hdr);
        }
        return;
      }

      const chId = NS.Sync.activeChannelId;
      const view = chId ? NS.Sync.getChannelView(chId) : null;
      const inThisRoom = !!(chId && NS.Sync.activeRoomId && NS.Sync.voiceChannelId === chId);
      const room = inThisRoom && view ? view.rooms.find((r) => r.id === NS.Sync.activeRoomId) : null;
      const voiceView = (!inThisRoom && NS.Sync.voiceChannelId && NS.Sync.activeRoomId) ? NS.Sync.getChannelView(NS.Sync.voiceChannelId) : null;
      const voiceRoom = voiceView ? voiceView.rooms.find((r) => r.id === NS.Sync.activeRoomId) : null;
      const liveStreamers = [];
      if (view) {
        for (const list of view.presenceByRoom.values()) {
          for (const p of list) if (p.stream) liveStreamers.push(p);
        }
      }
      const firstStreamer = liveStreamers.length > 0 ? liveStreamers[0] : null;
      const firstStreamerName = firstStreamer ? NS.Sync.getDisplayName(chId, firstStreamer.guid) : "";
      const enabledActs = (view && Array.isArray(view.activities)) ? view.activities : [];
      const curActTab = this.getActiveActivityTab(chId);
      const isEn = NS.I18n && NS.I18n.lang === "en";

      let actTabsHtml = "";
      const hasStreamsTab = !!(view && (enabledActs.length > 0 || liveStreamers.length > 0 || inThisRoom || view.isAdmin));
      if (hasStreamsTab) {
        actTabsHtml = `<div class="tc-act-tabs">`;
        actTabsHtml += `<button type="button" class="tc-act-tab-btn ${!curActTab ? "active" : ""}" data-act-tab="__call__" title="${room ? "Вернуться к звонку" : "Обзор комнат"}">${room ? "📞 Звонок" : "🏠 Обзор"}</button>`;
        actTabsHtml += `<button type="button" class="tc-act-tab-btn ${curActTab === "__streams__" ? "active" : ""}" data-act-tab="__streams__" title="Активные трансляции">📺 <span>Трансляции</span>${liveStreamers.length > 0 ? `<span class="tc-act-badge" data-tc-no-i18n="1">${liveStreamers.length}</span>` : ""}</button>`;
        for (const actId of enabledActs) {
          const meta = NS.Activities && NS.Activities.getCatalogItem(actId);
          if (!meta) continue;
          const muted = NS.Activities.isMuted(chId, actId);
          const lbl = isEn ? meta.nameEn : meta.name;
          const bgLive = (actId === "cinema" && NS.Activities.isCinemaPlayingInBg && NS.Activities.isCinemaPlayingInBg(chId))
            || (actId === "dj" && NS.Activities._djActiveChatId === chId && curActTab !== "dj" && NS.Activities._djAudio && !NS.Activities._djAudio.paused);
          actTabsHtml += `
            <span class="tc-act-tab-wrap ${curActTab === actId ? "active" : ""} ${muted ? "muted" : ""}">
              <button type="button" class="tc-act-tab-btn" data-act-tab="${esc(actId)}" title="${esc(lbl)}${bgLive ? " (играет в фоне)" : ""}">${meta.icon} <span data-tc-no-i18n="1">${esc(lbl)}</span>${bgLive ? `<span class="tc-act-bg-dot" title="Играет в фоне">▶</span>` : ""}</button>
              <button type="button" class="tc-act-mute-x" data-act-mute="${esc(actId)}" title="${muted ? "Включить вкладку" : "Заглушить вкладку для себя"}">${muted ? "↺" : "✕"}</button>
            </span>
          `;
        }
        if (view.isAdmin) {
          actTabsHtml += `<button type="button" class="tc-act-add-btn" data-act="manage-activities" title="Настроить дополнительные вкладки (Whiteboard, Кинотеатр, Диджей)">${ICONS.plus(13)}</button>`;
        }
        actTabsHtml += `</div>`;
      }

      const hdOverlayActiveHdr = !!(NS.Sync.watchingHdStream || (NS.Sync.selfHdStream && NS.Sync.showSelfHdInStage));
      const effCallViewMode = (this.callViewMode === "kimerra" && !this._hasAutoNativeVideoInRoom()) ? "kimerra" : "telemost";
      const hdrHtml = `
        <div class="tc-stage-title">
          ${room ? ICONS.speaker(18) : ICONS.kimerraLogo(20)}
          <span data-tc-no-i18n="1">${esc(room ? room.name : (view && view.chat && view.chat.name) || "Kimerra")}</span>
          ${room && NS.Sync.callStartedAt ? `<span id="tc-live-call-timer" class="tc-call-timer" data-tc-no-i18n="1"></span>` : ""}
          <span class="tc-stage-subtitle" data-tc-no-i18n="1">
            ${room ? esc((view && view.chat && view.chat.name) || "") : `${view ? view.rooms.length : 0}/${NS.PROTOCOL.MAX_ROOMS}`}
          </span>
          ${firstStreamer ? `<span class="tc-live-pill ${firstStreamer.hdStream ? "vdo" : ""}" data-tc-no-i18n="1">LIVE • ${esc(firstStreamerName)}</span>` : ""}
        </div>
        <div class="tc-stage-actions">
          ${voiceRoom ? `<button class="tc-pill-btn active" data-act="back-to-call" title="Вернуться к активной комнате">${ICONS.signal(13)}<span data-tc-no-i18n="1">${esc(voiceRoom.name)}</span></button>` : ""}
          ${room && !curActTab && !hdOverlayActiveHdr ? `
            <div class="tc-call-view-toggle" title="Переключить вид звонка">
              <button type="button" class="tc-seg-btn ${effCallViewMode === "kimerra" ? "active" : ""}" data-cvm="kimerra" title="Вид Kimerra">Вид Kimerra</button>
              <button type="button" class="tc-seg-btn ${effCallViewMode === "telemost" ? "active" : ""}" data-cvm="telemost" title="Видео Телемоста">Видео Телемоста</button>
            </div>` : ""}
          ${room && !curActTab ? `
            <div class="tc-seg-group" title="Формат отображения трансляции и звонка">
              <button class="tc-seg-btn ${this.stageMode === "embedded" ? "active" : ""}" data-smode="embedded" title="В центре">${ICONS.dock(13)}<span>В центре</span></button>
              <button class="tc-seg-btn ${this.stageMode === "fullscreen" ? "active" : ""}" data-smode="fullscreen" title="Весь экран">${ICONS.fullscreen(13)}<span>Весь экран</span></button>
              <button class="tc-seg-btn ${this.stageMode === "popout" ? "active" : ""}" data-smode="popout" title="Отдельное окно">${ICONS.popout(13)}<span>Окно</span></button>
            </div>` : ""}
          ${chId && this.stageMode !== "fullscreen" ? `
            <button class="tc-pill-btn" data-act="invite" title="Пригласить">
              ${ICONS.invite(14)} <span>Пригласить</span>
            </button>` : ""}
          ${this.stageMode !== "fullscreen" ? `
            <button class="tc-pill-btn ${!this.chatCollapsed ? "active" : ""}" data-act="toggle-chat" title="Чат">
              ${ICONS.chat(14)} <span>Чат</span>
            </button>` : ""}
        </div>
      `;

      if (hdrHtml !== this._lastStageHdrHtml || hdr.childElementCount === 0) {
        this._lastStageHdrHtml = hdrHtml;
        hdr.innerHTML = hdrHtml;
        const backCallBtn = hdr.querySelector("[data-act='back-to-call']");
        if (backCallBtn && NS.Sync.voiceChannelId) backCallBtn.onclick = () => NS.Sync.setActiveChannel(NS.Sync.voiceChannelId);
        hdr.querySelectorAll("[data-cvm]").forEach((b) => {
          b.onclick = () => this.setCallViewMode(b.dataset.cvm);
        });
        hdr.querySelectorAll("[data-smode]").forEach((b) => {
          b.onclick = () => this.setStageMode(b.dataset.smode);
        });
        const invBtn = hdr.querySelector("[data-act='invite']");
        if (invBtn) invBtn.onclick = () => this.openInviteModal(chId);
        const chBtn = hdr.querySelector("[data-act='toggle-chat']");
        if (chBtn) chBtn.onclick = () => this.toggleChat();
        if (NS.I18n && NS.I18n.lang === "en") NS.I18n.translateSubtree(hdr);
      }
      const timerEl = hdr.querySelector("#tc-live-call-timer");
      if (timerEl && NS.Sync.callStartedAt) {
        timerEl.textContent = formatDuration(Date.now() - NS.Sync.callStartedAt);
      }

      setOrRemoveStrip(actTabsHtml, (strip) => {
        strip.querySelectorAll("[data-act-tab]").forEach((b) => {
          b.onclick = () => {
            const t = b.dataset.actTab;
            this.activeActivityByChannel[chId] = (t === "__call__") ? null : t;
            this._saveActiveActivityTabs();
            this.renderStage();
            this.forceSyncDockNow();
          };
        });
        strip.querySelectorAll("[data-act-mute]").forEach((b) => {
          b.onclick = (ev) => {
            ev.stopPropagation();
            if (NS.Activities) NS.Activities.toggleMute(chId, b.dataset.actMute);
            this.renderStage();
          };
        });
        const mngActsBtn = strip.querySelector("[data-act='manage-activities']");
        if (mngActsBtn) mngActsBtn.onclick = () => this.openManageActivitiesModal(chId);
      });
    }

    updateStreamsGalleryThumbs() {
      const gal = document.getElementById("tc-streams-gallery");
      if (!gal || !NS.Sync.streamThumbs) return;
      gal.querySelectorAll("img[data-stream-thumb-guid]").forEach((img) => {
        const rec = NS.Sync.streamThumbs.get(img.dataset.streamThumbGuid);
        if (rec && rec.thumb && img.src !== rec.thumb) {
          img.src = rec.thumb;
          img.style.display = "block";
          const ph = img.parentElement && img.parentElement.querySelector(".tc-stream-thumb-ph");
          if (ph) ph.style.display = "none";
        }
      });
    }

    renderStreamsGallery(stg, chId, view) {
      const streams = this.collectChannelStreams(chId);
      const isEn = !!(NS.I18n && NS.I18n.lang === "en");
      let cardsHtml = "";
      if (streams.length === 0) {
        cardsHtml = `
          <div class="tc-streams-empty">
            <div style="font-size:40px">📺</div>
            <div style="font-size:16px;font-weight:700;color:#fff">${isEn ? "No active streams right now" : "Сейчас никто не стримит"}</div>
            <div style="font-size:12.5px;color:var(--tc-text-muted);max-width:380px">${isEn
              ? "When someone in this channel starts screen sharing, a live preview card will appear here."
              : "Как только кто-то из участников запустит трансляцию экрана, здесь появится карточка с превью."}</div>
            ${NS.Sync.activeRoomId && NS.Sync.voiceChannelId === chId ? `<button type="button" class="tc-btn tc-btn-primary" data-act="gallery-start-stream">${ICONS.screenShare(15)} <span>Начать стрим</span></button>` : ""}
          </div>
        `;
      } else {
        cardsHtml = streams.map((s) => {
          const u = NS.Api.getUser(s.occ.guid);
          const dName = NS.Sync.getDisplayName(chId, s.occ.guid);
          const customAv = NS.Sync.getMemberAvatarUrl(chId, s.occ.guid);
          const watchingPeer = !s.isSelf && !!(NS.Sync.watchingHdStream && NS.Sync.watchingHdStream.streamerGuid === s.occ.guid);
          const showLiveVid = (s.isSelf && NS.Sync.selfStreamMode === "hd" && NS.HdRtc && NS.HdRtc.localStream) ||
            (watchingPeer && NS.HdRtc && NS.HdRtc.remoteStream);
          return `
            <div class="tc-stream-card" data-stream-card-guid="${esc(s.occ.guid)}" data-stream-room-id="${esc(s.room.id)}">
              <div class="tc-stream-card-preview">
                ${showLiveVid
                  ? `<video class="tc-stream-card-video" data-card-vid-guid="${esc(s.occ.guid)}" autoplay playsinline muted></video>`
                  : `<img data-stream-thumb-guid="${esc(s.occ.guid)}" src="${s.thumb ? esc(s.thumb) : ""}" style="${s.thumb ? "display:block" : "display:none"}" alt=""/>
                     <div class="tc-stream-thumb-ph" style="${s.thumb ? "display:none" : "display:flex;flex-direction:column;align-items:center;gap:6px;color:var(--tc-text-muted)"}">
                       ${avatarHtml(u, dName, "tc-avatar-lg", "", customAv)}
                       <span style="font-size:11px" data-tc-no-i18n="1">${esc(s.room.name)}</span>
                     </div>`}
                <div class="tc-stream-card-badges">
                  <span class="tc-stream-res-pill" data-tc-no-i18n="1">${esc(s.label)}</span>
                  <span class="tc-stream-live-pill">В ЭФИРЕ</span>
                </div>
                <div class="tc-stream-card-cta"><span>Смотреть трансляцию</span></div>
              </div>
              <div class="tc-stream-card-foot">
                ${avatarHtml(u, dName, "tc-avatar-sm", "", customAv)}
                <div style="flex:1;min-width:0">
                  <div style="font-size:13px;font-weight:700;color:#fff" class="tc-ellipsis" data-tc-no-i18n="1">${esc(dName)}</div>
                  <div style="font-size:11px;color:var(--tc-text-muted)" class="tc-ellipsis" data-tc-no-i18n="1">${esc(s.room.name)}${s.isSelf ? (isEn ? " • You" : " • Вы") : ""}</div>
                </div>
              </div>
            </div>
          `;
        }).join("");
      }

      this._lastStageHdrHtml = "";
      this._lastActStripHtml = "";
      this._lastStageBodyHtml = "";
      stg.innerHTML = `<div class="tc-stage-header"></div><div class="tc-stage-body"><div id="tc-streams-gallery" class="tc-streams-gallery tc-scroll">${cardsHtml}</div></div>`;
      this.renderStageHeader();

      if (NS.HdRtc) {
        stg.querySelectorAll("video[data-card-vid-guid]").forEach((v) => {
          const g = v.dataset.cardVidGuid;
          const st = g === NS.Api.getMyGuid() ? NS.HdRtc.localStream : NS.HdRtc.remoteStream;
          if (st && v.srcObject !== st) {
            v.srcObject = st;
            v.play().catch(() => {});
          }
        });
      }

      const startBtn = stg.querySelector("[data-act='gallery-start-stream']");
      if (startBtn) startBtn.onclick = () => this.openStreamPickerModal();

      stg.querySelectorAll("[data-stream-card-guid]").forEach((card) => {
        card.onclick = async () => {
          const g = card.dataset.streamCardGuid;
          const roomId = card.dataset.streamRoomId;
          const s = streams.find((x) => x.occ.guid === g);
          if (!s) return;
          this.activeActivityByChannel[chId] = null;
          this._saveActiveActivityTabs();
          if (NS.Sync.voiceChannelId !== chId || NS.Sync.activeRoomId !== roomId) {
            await this.handleJoinRoom(chId, roomId);
          }
          if (s.isSelf) {
            if (NS.Sync.selfStreamMode === "hd") NS.Sync.showSelfHdInStage = true;
          } else if (s.isHd && s.occ.hdStream) {
            await NS.Sync.watchHdStream(g, s.occ.hdStream).catch((err) => {
              this.toast((err && err.message) || "Не удалось открыть стрим", "error");
            });
          }
          this.renderStage();
          this.forceSyncDockNow();
        };
      });

      if (isEn) NS.I18n.translateSubtree(stg);
      this.forceSyncDockNow();
    }

    renderStage() {
      const stg = this.els.stage;
      let bodyHtml = "";

      if (NS.Sync.homeMode) {
        if (this.friendsTab === "add") {
          bodyHtml = `
            <div class="tc-lobby tc-scroll">
              <div class="tc-lobby-hero">
                <div>
                  <h2>Добавить друга или найти контакт</h2>
                  <p>Введите имя или @никнейм пользователя в Яндекс Мессенджере / Телемосте.</p>
                </div>
              </div>
              <div style="display:flex;gap:8px">
                <input id="tc-friend-add-in" class="tc-input" placeholder="Например: @username или имя..." value="${esc(this.friendsSearch)}"/>
                <button id="tc-friend-add-btn" class="tc-btn tc-btn-primary">Найти</button>
              </div>
              <div id="tc-friend-search-res" style="display:flex;flex-direction:column;gap:4px"></div>
            </div>
          `;
        } else {
          const dms = NS.Api.getDirectChats();
          const st = NS.Api.getState();
          const myGuid = NS.Api.getMyGuid();
          const peopleMap = new Map();
          for (const d of dms) {
            if (d.partnerGuid && d.partner) peopleMap.set(d.partnerGuid, d.partner);
          }
          for (const u of [...Object.values((st && st.users) || {}), ...NS.Api.extraUsers.values()]) {
            if (u && u.guid && u.guid !== myGuid && !u.is_robot) peopleMap.set(u.guid, u);
          }
          let people = Array.from(peopleMap.values());
          if (this.friendsTab === "online") {
            people = people.filter((u) => NS.Api.getUserPresenceStatus(u.guid) !== "offline");
          }
          if (this.friendsSearch.trim()) {
            const lq = this.friendsSearch.trim().toLowerCase();
            people = people.filter((u) => (u.display_name || u.nickname || "").toLowerCase().includes(lq));
          }

          bodyHtml = `
            <div class="tc-lobby tc-scroll">
              <input id="tc-friends-filter" class="tc-input" placeholder="Поиск друзей..." value="${esc(this.friendsSearch)}"/>
              <div style="font-size:12px;font-weight:700;text-transform:uppercase;color:var(--tc-text-muted)">
                ${this.friendsTab === "online" ? "В сети" : "Все контакты"} — ${people.length}
              </div>
              <div>
                ${people.length === 0
                  ? `<div style="padding:20px;text-align:center;color:var(--tc-text-muted)">Никого не найдено. Перейдите во вкладку «Добавить друга» или создайте канал слева.</div>`
                  : people.map((u) => {
                          const nm = u.display_name || u.public_name || u.nickname || u.guid;
                      const dot = NS.Api.getUserPresenceStatus(u.guid);
                      return `
                        <div class="tc-friend-row">
                          <div class="tc-member-left">
                            <div class="tc-avatar-md-wrap">
                              ${avatarHtml(u, nm, "tc-avatar-md")}
                              ${statusBadgeHtml(dot, 12)}
                            </div>
                            <div class="tc-member-info">
                              <div class="tc-member-name"><span>${esc(nm)}</span></div>
                              <div class="tc-member-sub">${u.nickname ? "@" + esc(u.nickname) + " • " : ""}${esc(statusLabel(dot))}</div>
                            </div>
                          </div>
                          <div class="tc-friend-acts">
                            <button class="tc-icon-btn" data-act="dm-msg" data-guid="${esc(u.guid)}" title="Написать сообщение">${ICONS.chat(16)}</button>
                            <button class="tc-icon-btn" data-act="dm-call" data-guid="${esc(u.guid)}" title="Позвонить">${ICONS.phoneCall(16)}</button>
                          </div>
                        </div>
                      `;
                    }).join("")}
              </div>
            </div>
          `;
        }

        this._lastStageBodyHtml = "";
        this._lastStageHdrHtml = "";
        this._lastActStripHtml = "";
        stg.innerHTML = `<div class="tc-stage-header"></div><div class="tc-stage-body">${bodyHtml}</div>`;
        this.renderStageHeader();
        if (NS.I18n && NS.I18n.lang === "en") NS.I18n.translateSubtree(stg);

        const filt = stg.querySelector("#tc-friends-filter");
        if (filt) filt.oninput = () => { this.friendsSearch = filt.value; this.renderStage(); const f2 = stg.querySelector("#tc-friends-filter"); if (f2) { f2.focus(); f2.selectionStart = f2.selectionEnd = f2.value.length; } };

        const addIn = stg.querySelector("#tc-friend-add-in");
        const addBtn = stg.querySelector("#tc-friend-add-btn");
        if (addIn && addBtn) {
          const runSearch = async () => {
            this.friendsSearch = addIn.value;
            const resBox = stg.querySelector("#tc-friend-search-res");
            resBox.innerHTML = `<div style="color:var(--tc-text-muted);padding:8px">Поиск...</div>`;
            const found = await NS.Api.searchUsers(addIn.value);
            resBox.innerHTML = found.length
              ? found.map((u) => {
                  const nm = u.display_name || u.public_name || u.nickname || u.guid;
                  return `
                    <div class="tc-friend-row">
                      <div class="tc-member-left">${avatarHtml(u, nm, "tc-avatar-md")}<div><div class="tc-member-name">${esc(nm)}</div><div class="tc-member-sub">${u.nickname ? "@" + esc(u.nickname) : ""}</div></div></div>
                      <div class="tc-friend-acts">
                        <button class="tc-btn tc-btn-primary" style="height:30px;font-size:12px" data-act="dm-msg" data-guid="${esc(u.guid)}">Написать</button>
                        <button class="tc-btn tc-btn-success" style="height:30px;font-size:12px" data-act="dm-call" data-guid="${esc(u.guid)}">Позвонить</button>
                      </div>
                    </div>
                  `;
                }).join("")
              : `<div style="color:var(--tc-text-muted);padding:8px">Пользователи не найдены</div>`;
            resBox.querySelectorAll("[data-act='dm-msg']").forEach((b) => (b.onclick = () => this.openDmByGuid(b.dataset.guid)));
            resBox.querySelectorAll("[data-act='dm-call']").forEach((b) => (b.onclick = () => this.callUserByGuid(b.dataset.guid)));
          };
          addBtn.onclick = runSearch;
          addIn.onkeydown = (e) => { if (e.key === "Enter") runSearch(); };
        }
        stg.querySelectorAll("[data-act='dm-msg']").forEach((b) => (b.onclick = () => this.openDmByGuid(b.dataset.guid)));
        stg.querySelectorAll("[data-act='dm-call']").forEach((b) => (b.onclick = () => this.callUserByGuid(b.dataset.guid)));
        return;
      }

      // Channel Mode
      const chId = NS.Sync.activeChannelId;
      const view = chId ? NS.Sync.getChannelView(chId) : null;
      const curActTab = view ? this.getActiveActivityTab(chId) : null;
      if (curActTab === "__streams__") {
        this._lastStageBodyHtml = "";
        if (NS.Activities) NS.Activities.unmount();
        this.renderStreamsGallery(stg, chId, view);
        return;
      }
      if (curActTab && NS.Activities) {
        this._lastStageBodyHtml = "";
        const existingHost = stg.querySelector("#tc-activity-host");
        if (existingHost && existingHost.dataset.actCh === chId && existingHost.dataset.actTab === curActTab) {
          this.renderStageHeader();
          return;
        }
        this._lastStageHdrHtml = "";
        this._lastActStripHtml = "";
        stg.innerHTML = `<div class="tc-stage-header"></div><div class="tc-stage-body"><div id="tc-activity-host" data-act-ch="${esc(chId)}" data-act-tab="${esc(curActTab)}"></div></div>`;
        this.renderStageHeader();
        NS.Activities.mountTab(stg.querySelector("#tc-activity-host"), chId, curActTab);
        if (NS.I18n && NS.I18n.lang === "en") NS.I18n.translateSubtree(stg);
        this.forceSyncDockNow();
        return;
      }
      if (NS.Activities) NS.Activities.unmount();
      const inThisChannel = chId && NS.Sync.activeRoomId && NS.Sync.voiceChannelId === chId;
      const activeRoom = inThisChannel && view ? view.rooms.find((r) => r.id === NS.Sync.activeRoomId) : null;

      if (activeRoom) {
        const occupants = view.presenceByRoom.get(activeRoom.id) || [];
        const hasStreamer = occupants.some((o) => o.stream);
        const myGuid = NS.Api.getMyGuid();
        const peerHdStreamer = occupants.find((o) => o.guid !== myGuid && o.hdStream && o.hdStream.id);
        const isWatchingPeerHd = !!(NS.Sync.watchingHdStream && peerHdStreamer && NS.Sync.watchingHdStream.id === peerHdStreamer.hdStream.id);
        const isSelfHd = !!NS.Sync.selfHdStream;
        const activeHdObj = isSelfHd ? NS.Sync.selfHdStream : (isWatchingPeerHd ? NS.Sync.watchingHdStream : null);
        const isInteractiveStream = !!(activeHdObj && activeHdObj.engine === "interactive");
        const hdOverlayActive = !!(NS.Sync.watchingHdStream || (isSelfHd && NS.Sync.showSelfHdInStage));
        const hdStreamKey = isSelfHd
          ? ((isInteractiveStream ? "int:" : "self:") + (NS.Sync.selfHdStream?.id || ""))
          : ((isInteractiveStream ? "intview:" : "view:") + (NS.Sync.watchingHdStream?.id || ""));

        let hdBannerHtml = "";
        if (isSelfHd) {
          const intMeta = isInteractiveStream ? (NS.Sync.selfHdStream.interactive || {}) : null;
          const reqGuids = isInteractiveStream && NS.HdRtc ? Array.from(NS.HdRtc.pendingCtrlRequests || []) : [];
          const grantGuids = isInteractiveStream && NS.HdRtc ? Array.from(NS.HdRtc.grantedControllers || []) : [];
          hdBannerHtml = `
            <div class="tc-hd-banner">
              <div class="tc-hd-banner-left" style="flex-wrap:wrap;gap:8px">
                <span class="tc-live-pill vdo">${isInteractiveStream ? "INTERACTIVE" : "LIVE"}</span>
                <span>Вы ведёте стрим (${esc(NS.Sync.selfHdStream.label || "2K 60 FPS")})</span>
                ${isInteractiveStream ? `
                  <select id="tc-int-host-mode" class="tc-input" style="height:24px;font-size:11px;padding:0 6px;width:auto" title="Режим доступа к управлению">
                    <option value="request" ${(intMeta.accessMode || "request") === "request" ? "selected" : ""}>Доступ: По запросу</option>
                    <option value="open" ${intMeta.accessMode === "open" ? "selected" : ""}>Доступ: Сразу с управлением</option>
                    <option value="view_only" ${intMeta.accessMode === "view_only" ? "selected" : ""}>Доступ: Только просмотр</option>
                  </select>
                ` : ""}
                ${reqGuids.map((g) => `<span class="tc-int-req-chip">🖱️ ${esc(NS.Sync.getDisplayName(chId, g))} просит доступ <button class="tc-btn tc-btn-success" style="height:20px;padding:0 6px;font-size:10px" data-act="int-grant" data-guid="${esc(g)}">Дать</button><button class="tc-btn tc-btn-danger" style="height:20px;padding:0 6px;font-size:10px" data-act="int-deny" data-guid="${esc(g)}">Нет</button></span>`).join("")}
                ${grantGuids.length ? `<span class="tc-int-req-chip" style="border-color:rgba(88,101,242,0.5);background:rgba(88,101,242,0.2);color:#c7d2fe">Управляет: ${grantGuids.map((g) => esc(NS.Sync.getDisplayName(chId, g))).join(", ")}</span>` : ""}
              </div>
              <div class="tc-hd-banner-acts">
                ${isInteractiveStream && (grantGuids.length || reqGuids.length) ? `<button class="tc-btn tc-btn-danger" style="height:26px;padding:0 9px;font-size:11px" data-act="int-revoke-all">Отозвать доступ</button>` : ""}
                <button class="tc-btn tc-btn-ghost" style="height:26px;padding:0 10px;font-size:12px" data-act="toggle-self-hd">
                  ${NS.Sync.showSelfHdInStage ? "Скрыть своё окно" : "Показать своё окно"}
                </button>
                <button class="tc-btn tc-btn-danger" style="height:26px;padding:0 10px;font-size:12px" data-act="stop-hd">Остановить</button>
              </div>
            </div>
          `;
        } else if (peerHdStreamer) {
          const pName = NS.Sync.getDisplayName(chId, peerHdStreamer.guid);
          const peerIsInt = peerHdStreamer.hdStream.engine === "interactive";
          const ctrlGranted = !!(isWatchingPeerHd && NS.HdRtc && NS.HdRtc.viewerCtrlGranted);
          const ctrlActive = !!(ctrlGranted && NS.HdRtc && NS.HdRtc.viewerCtrlActive);
          const ctrlMode = (NS.HdRtc && NS.HdRtc.viewerCtrlAccessMode) || (peerHdStreamer.hdStream.interactive && peerHdStreamer.hdStream.interactive.accessMode) || "request";
          hdBannerHtml = `
            <div class="tc-hd-banner">
              <div class="tc-hd-banner-left">
                <span class="tc-live-pill vdo">${peerIsInt ? "INTERACTIVE" : "LIVE"}</span>
                <span>${esc(pName)} ведёт трансляцию (${esc(peerHdStreamer.hdStream.label || "HD")})</span>
              </div>
              <div class="tc-hd-banner-acts">
                ${isWatchingPeerHd && peerIsInt ? (
                  ctrlGranted
                    ? `<button class="tc-btn ${ctrlActive ? "tc-btn-primary" : "tc-btn-ghost"}" style="height:26px;padding:0 10px;font-size:12px" data-act="int-toggle-ctrl">${ctrlActive ? "🖱️ Управление: ВКЛ" : "⏸️ Управление: ПАУЗА"}</button>`
                    : ctrlMode === "view_only"
                    ? `<span style="font-size:11px;color:var(--tc-text-muted)">Только просмотр</span>`
                    : `<button class="tc-btn tc-btn-primary" style="height:26px;padding:0 10px;font-size:12px" data-act="int-req-ctrl" ${NS.HdRtc && NS.HdRtc.viewerCtrlRequested ? "disabled" : ""}>${NS.HdRtc && NS.HdRtc.viewerCtrlRequested ? "⏳ Запрос отправлен" : "🖱️ Запросить управление"}</button>`
                ) : ""}
                ${isWatchingPeerHd
                  ? `<button class="tc-btn tc-btn-ghost" style="height:26px;padding:0 10px;font-size:12px" data-act="unwatch-hd">Свернуть</button>`
                  : `<button class="tc-btn tc-btn-primary" style="height:26px;padding:0 10px;font-size:12px" data-act="watch-hd" data-hd-guid="${esc(peerHdStreamer.guid)}">Смотреть</button>`}
              </div>
            </div>
          `;
        }

        let switcherHtml = `<div class="tc-room-switcher">`;
        for (const rm of view.rooms) {
          const isCur = rm.id === activeRoom.id;
          const cnt = (view.presenceByRoom.get(rm.id) || []).length;
          switcherHtml += `
            <button class="tc-switch-pill ${isCur ? "active" : ""}" data-act="join-room" data-room-id="${esc(rm.id)}">
              ${this.roomIconHtml(rm, 12)} <span>${esc(rm.name)}</span>${cnt > 0 ? ` (${cnt})` : ""}
            </button>
          `;
        }
        switcherHtml += `</div>`;

        let gridHtml = `<div class="tc-stage-grid" data-count="${occupants.length}">`;
        for (const occ of occupants) {
          const u = NS.Api.getUser(occ.guid);
          const dName = NS.Sync.getDisplayName(chId, occ.guid);
          const customAv = NS.Sync.getMemberAvatarUrl(chId, occ.guid);
          const isAdm = occ.guid === view.adminGuid;
          const isSpeak = !!occ.speaking && !occ.muted && !occ.deafened && !occ.serverMuted;
          gridHtml += `
            <div class="tc-stage-tile ${isSpeak ? "speaking" : ""} ${occ.stream ? "streaming" : ""}"
                 data-tc-ctx="member" data-tc-popout="1" data-tc-speak-guid="${esc(occ.guid)}" data-guid="${esc(occ.guid)}" data-room-id="${esc(activeRoom.id)}">
              ${avatarHtml(u, dName, "tc-avatar-lg", "", customAv)}
              <div class="tc-tile-footer">
                <span class="tc-tile-name">${isAdm ? "👑 " : ""}${esc(dName)}</span>
                <div class="tc-voice-flags">
                  ${occ.stream ? (occ.hdStream ? `<span class="tc-live-pill vdo">LIVE</span>` : `<span class="tc-live-pill">LIVE</span>`) : ""}
                  ${occ.voiceFx && occ.voiceFx !== "none" ? `<span style="color:#c084fc;display:inline-flex" title="Эффект голоса: ${esc(NS.VoiceFx ? NS.VoiceFx.getEffectMeta(occ.voiceFx).name : occ.voiceFx)}">${ICONS.wand(13)}</span>` : ""}
                  ${occ.serverMuted ? `<span class="tc-flag-server-muted" title="Заглушён админом">${ICONS.serverMute(14)}</span>` : (occ.muted ? `<span class="tc-flag-muted">${ICONS.micOff(14)}</span>` : "")}
                  ${occ.deafened ? `<span class="tc-flag-muted">${ICONS.headphonesOff(14)}</span>` : ""}
                </div>
              </div>
            </div>
          `;
        }
        gridHtml += `</div>`;

        const hdP = (NS.HdRtc && NS.HdRtc.prefs) || { sharpness: 0, brightness: 0, contrast: 0, saturation: 0, streamVolume: 100, showStats: true };
        const signedStr = (v) => (v > 0 ? `+${v}` : String(v || 0));
        const stVolPct = NS.HdRtc && NS.HdRtc.viewerMuted ? 0 : Math.round(Number(hdP.streamVolume ?? 100));

        const buildRdBarHtml = () => {
          if (!(isWatchingPeerHd && isInteractiveStream && NS.HdRtc)) return "";
          const granted = !!NS.HdRtc.viewerCtrlGranted;
          const active = !!(granted && NS.HdRtc.viewerCtrlActive);
          const mode = NS.HdRtc.viewerCtrlAccessMode || "request";
          const mons = Array.isArray(NS.HdRtc.hostMonitors) ? NS.HdRtc.hostMonitors : [];
          const actSrc = (NS.HdRtc.viewingInfo && NS.HdRtc.viewingInfo.activeSourceId) || "mon:0";
          const vm = NS.HdRtc.viewerViewMode || "contain";
          const vsc = Number(NS.HdRtc.viewerScalePct || 100);
          return `
            <div id="tc-rd-bar" class="tc-rd-bar">
              <div class="tc-rd-group">
                ${granted
                  ? `<button type="button" class="tc-rd-btn" data-act="int-toggle-ctrl">${active ? "🖱️ Вкл (Shift+Esc)" : "⏸️ Пауза"}</button>`
                  : (mode === "view_only"
                    ? `<span style="font-size:11px;color:#949ba4;padding:0 4px">Только просмотр</span>`
                    : `<button type="button" class="tc-rd-btn" data-act="int-req-ctrl" ${NS.HdRtc.viewerCtrlRequested ? "disabled" : ""}>${NS.HdRtc.viewerCtrlRequested ? "⏳ Запрос..." : "🖱️ Запросить доступ"}</button>`)}
                ${active ? `
                  <button type="button" class="tc-rd-btn" data-rd-combo="alt_tab" title="Отправить Alt+Tab">Alt+Tab</button>
                  <button type="button" class="tc-rd-btn" data-rd-combo="win" title="Отправить клавишу Win">Win</button>
                  <button type="button" class="tc-rd-btn" data-rd-combo="win_d" title="Свернуть окна (Win+D)">Win+D</button>
                  <button type="button" class="tc-rd-btn" data-rd-combo="ctrl_shift_esc" title="Диспетчер задач (Windows блокирует Ctrl+Alt+Del)">Ctrl+Shift+Esc</button>
                  <button type="button" class="tc-rd-btn" data-rd-combo="prtsc" title="Снимок экрана">PrtSc</button>
                  <button type="button" class="tc-rd-btn" data-rd-combo="alt_f4" title="Закрыть окно (Alt+F4)">Alt+F4</button>
                  <button type="button" class="tc-rd-btn" data-act="int-rel-all" title="Отпустить все зажатые клавиши">Отпустить клавиши</button>
                ` : ""}
              </div>
              <div class="tc-rd-group">
                ${granted && NS.HdRtc.viewerCtrlAllowClip ? `
                  <button type="button" id="tc-rd-clip-send" class="tc-rd-btn" title="Отправить свой буфер обмена на хост">📋 В хост</button>
                  <button type="button" id="tc-rd-clip-get" class="tc-rd-btn" title="Получить буфер обмена с хоста">📥 С хоста</button>
                ` : ""}
                ${granted && mons.length > 1 ? `
                  <select id="tc-rd-mon" class="tc-rd-sel" title="Выбор монитора хоста">
                    ${mons.map((m) => `<option value="${esc(m.id)}" ${m.id === actSrc ? "selected" : ""}>${esc(m.name || m.id)}</option>`).join("")}
                  </select>
                ` : ""}
                <select id="tc-rd-vmode" class="tc-rd-sel" title="Режим масштабирования экрана">
                  <option value="contain" ${vm === "contain" ? "selected" : ""}>Вписать</option>
                  <option value="fill" ${vm === "fill" ? "selected" : ""}>Растянуть</option>
                  <option value="native" ${vm === "native" ? "selected" : ""}>1:1</option>
                </select>
                ${vm === "native" ? `
                  <select id="tc-rd-scale" class="tc-rd-sel" title="Масштаб 1:1">
                    ${[75, 100, 125, 150].map((s) => `<option value="${s}" ${vsc === s ? "selected" : ""}>${s}%</option>`).join("")}
                  </select>
                ` : ""}
              </div>
            </div>
          `;
        };
        const rdBarHtml = buildRdBarHtml();

        // Zero-flicker incremental patch when #tc-hd-player already renders this exact stream
        const existingHdPlayer = stg.querySelector("#tc-hd-player");
        if (hdOverlayActive && existingHdPlayer && existingHdPlayer.dataset.hdStreamKey === hdStreamKey) {
          this.renderStageHeader();
          const swEl = stg.querySelector(".tc-room-switcher");
          if (swEl) {
            swEl.outerHTML = switcherHtml;
            stg.querySelectorAll("[data-act='join-room']").forEach((b) => {
              b.onclick = () => this.handleJoinRoom(chId, b.dataset.roomId);
            });
          }
          const bnEl = stg.querySelector(".tc-hd-banner");
          if (hdBannerHtml) {
            if (bnEl) bnEl.outerHTML = hdBannerHtml;
          } else if (bnEl) {
            bnEl.remove();
          }
          const curRdBar = existingHdPlayer.querySelector("#tc-rd-bar");
          if (rdBarHtml) {
            if (curRdBar) {
              if (curRdBar.outerHTML !== rdBarHtml) curRdBar.outerHTML = rdBarHtml;
            } else {
              const topOv = existingHdPlayer.querySelector(".tc-hd-overlay-top");
              if (topOv) topOv.insertAdjacentHTML("afterend", rdBarHtml);
            }
          } else if (curRdBar) {
            curRdBar.remove();
          }
          const rebindActAll = (sel, fn) => {
            stg.querySelectorAll(sel).forEach((btn) => { btn.onclick = fn; });
          };
          rebindActAll("[data-act='unwatch-hd']", async () => { await NS.Sync.stopWatchingHdStream(true); this.toast("HD-просмотр свёрнут", "info"); });
          rebindActAll("[data-act='toggle-self-hd']", () => { NS.Sync.showSelfHdInStage = !NS.Sync.showSelfHdInStage; this.renderStage(); this.forceSyncDockNow(); });
          rebindActAll("[data-act='stop-hd']", async () => { await NS.Sync.stopStream(); this.toast("Стрим остановлен", "info"); });

          const mBtn = stg.querySelector("[data-act='toggle-mute']");
          if (mBtn) {
            const isM = !!(NS.Sync.selfMuted || NS.Sync.selfServerMuted);
            mBtn.classList.toggle("muted", isM);
            mBtn.innerHTML = isM ? ICONS.micOff(20) : ICONS.mic(20);
          }
          const dBtn = stg.querySelector("[data-act='toggle-deafen']");
          if (dBtn) {
            dBtn.classList.toggle("muted", !!NS.Sync.selfDeafened);
            dBtn.innerHTML = NS.Sync.selfDeafened ? ICONS.headphonesOff(20) : ICONS.headphones(20);
          }
          const cBtn = stg.querySelector("[data-act='toggle-cam']");
          if (cBtn) {
            cBtn.classList.toggle("active-accent", !!NS.Sync.selfCamera);
            cBtn.innerHTML = NS.Sync.selfCamera ? ICONS.cam(20) : ICONS.camOff(20);
          }
          const sBtn = stg.querySelector("[data-act='toggle-stream']");
          if (sBtn) sBtn.classList.toggle("stream-active", !!(NS.Sync.selfStreaming || NS.Sync.selfHdStream));
          const popBtn = stg.querySelector("[data-act='popout-btn']");
          if (popBtn) popBtn.classList.toggle("active", this.stageMode === "popout");
          const fsBtnEl = stg.querySelector(".tc-dockbar-right [data-act='fs-btn']");
          if (fsBtnEl) fsBtnEl.classList.toggle("active", this.stageMode === "fullscreen");
          stg.querySelectorAll("#tc-hd-player [data-act='fs-btn']").forEach((hbFs) => {
            hbFs.classList.toggle("active", this.stageMode === "fullscreen");
            hbFs.innerHTML = this.stageMode === "fullscreen" ? ICONS.fullscreenExit(15) : ICONS.fullscreen(15);
          });
          stg.querySelectorAll("[data-act='hd-mute']").forEach((hmBtn) => {
            if (NS.HdRtc) hmBtn.innerHTML = NS.HdRtc.viewerMuted ? ICONS.volumeOff(15) : ICONS.volume(15);
          });

          const curVid = stg.querySelector("#tc-hd-video");
          if (curVid && NS.HdRtc) {
            NS.HdRtc.attachVideoElement(curVid);
            this.applyHdVisualFilters();
            this.updateHdHud();
          }
          this._bindInteractivePlayerEvents(stg, chId);
          this.updateInteractiveHud();
          return;
        }

        const ctrlActiveCls = (isWatchingPeerHd && isInteractiveStream && NS.HdRtc && NS.HdRtc.viewerCtrlGranted && NS.HdRtc.viewerCtrlActive) ? "ctrl-active" : "";
        const vmNativeCls = (isWatchingPeerHd && isInteractiveStream && NS.HdRtc && NS.HdRtc.viewerViewMode === "native") ? "vm-native" : "";
        const hdPlayerHtml = `
          <div id="tc-hd-player" class="tc-hd-player ${ctrlActiveCls} ${vmNativeCls} ${this.hdBarCollapsed ? "bar-collapsed" : ""}" data-hd-stream-key="${esc(hdStreamKey)}" tabindex="0">
            <svg width="0" height="0" style="position:absolute">
              <defs>
                <filter id="tc-hd-sharpen">
                  <feConvolveMatrix id="tc-hd-conv" order="3" preserveAlpha="true" kernelMatrix="0 0 0 0 1 0 0 0 0"/>
                </filter>
              </defs>
            </svg>
            <video id="tc-hd-video" autoplay playsinline muted></video>
            <div id="tc-remote-cursors"></div>
            <div class="tc-hd-overlay-top" style="${hdP.showStats ? "" : "display:none"}">
              <span class="tc-live-pill vdo">${isInteractiveStream ? "INTERACTIVE" : "LIVE"}</span>
              <span id="tc-hd-stats" class="tc-hd-stats-pill">Запуск потока...</span>
            </div>
            ${rdBarHtml}
            <div class="tc-hd-vol-pop ${this.hdVolOpen && !this.hdBarCollapsed ? "open" : ""}" id="tc-hd-vol-pop">
              <div style="display:flex;align-items:center;justify-content:space-between;font-weight:700;color:#fff;font-size:12px">
                <span>Громкость стрима</span>
                <span id="tc-hd-vol-pop-val">${stVolPct}%</span>
              </div>
              <div style="display:flex;align-items:center;gap:8px">
                <button class="tc-mini-ctl-btn" data-act="hd-mute" title="Выкл./вкл. звук стрима">${NS.HdRtc && NS.HdRtc.viewerMuted ? ICONS.volumeOff(15) : ICONS.volume(15)}</button>
                <input id="tc-hd-vol-pop-rng" type="range" min="0" max="200" step="5" value="${stVolPct}" style="flex:1" title="Громкость стрима (0–200%)"/>
              </div>
            </div>
            <div class="tc-hd-enh-pop ${this.hdEnhancerOpen && !this.hdBarCollapsed ? "open" : ""}" id="tc-hd-enh-pop">
              <div style="font-weight:700;color:#fff;font-size:12px">Улучшайзер и громкость стрима</div>
              <div>
                <div style="display:flex;justify-content:space-between;font-size:11px"><span>Резкость</span><span id="tc-enh-s-val">${hdP.sharpness ?? 0}%</span></div>
                <input id="tc-enh-s" type="range" min="0" max="100" value="${hdP.sharpness ?? 0}" style="width:100%"/>
              </div>
              <div>
                <div style="display:flex;justify-content:space-between;font-size:11px"><span>Яркость</span><span id="tc-enh-b-val">${signedStr(hdP.brightness ?? 0)}</span></div>
                <input id="tc-enh-b" type="range" min="-100" max="100" value="${hdP.brightness ?? 0}" style="width:100%"/>
              </div>
              <div>
                <div style="display:flex;justify-content:space-between;font-size:11px"><span>Контрастность</span><span id="tc-enh-c-val">${signedStr(hdP.contrast ?? 0)}</span></div>
                <input id="tc-enh-c" type="range" min="-100" max="100" value="${hdP.contrast ?? 0}" style="width:100%"/>
              </div>
              <div>
                <div style="display:flex;justify-content:space-between;font-size:11px"><span>Насыщенность</span><span id="tc-enh-sat-val">${signedStr(hdP.saturation ?? 0)}</span></div>
                <input id="tc-enh-sat" type="range" min="-100" max="100" value="${hdP.saturation ?? 0}" style="width:100%"/>
              </div>
              <div style="border-top:1px solid var(--tc-border);padding-top:6px">
                <div style="display:flex;justify-content:space-between;font-size:11px"><span>Громкость стрима</span><span id="tc-enh-v-val">${stVolPct}%</span></div>
                <input id="tc-enh-vol" type="range" min="0" max="200" step="5" value="${stVolPct}" style="width:100%"/>
              </div>
              <button id="tc-enh-reset" class="tc-btn tc-btn-ghost" style="height:26px;font-size:11px">Сбросить фильтры</button>
            </div>
            <button type="button" id="tc-hd-bar-expand" class="tc-hd-bar-expand" data-act="hd-bar-toggle" title="Развернуть панель стрима">▲ Панель</button>
            <div class="tc-hd-overlay-bot">
              <div style="display:flex;align-items:center;gap:8px">
                ${isWatchingPeerHd ? `
                  <button class="tc-mini-ctl-btn" data-act="hd-mute" title="Звук стрима">${NS.HdRtc && NS.HdRtc.viewerMuted ? ICONS.volumeOff(15) : ICONS.volume(15)}</button>
                  <input id="tc-hd-pvol" type="range" min="0" max="200" step="5" value="${stVolPct}" style="width:92px" title="Громкость стрима (0–200%)"/>
                  <span id="tc-hd-pvol-lbl" style="font-size:11px;color:#d1d5db;min-width:34px">${stVolPct}%</span>
                ` : `<span style="font-size:11px;color:#b5bac1">Локальное превью без эха</span>`}
              </div>
              <div style="display:flex;align-items:center;gap:6px">
                <button class="tc-mini-ctl-btn ${this.hdVolOpen ? "active" : ""}" data-act="hd-vol-btn" title="Громкость стрима (0–200%)">${NS.HdRtc && NS.HdRtc.viewerMuted ? ICONS.volumeOff(15) : ICONS.volume(15)}</button>
                <button class="tc-mini-ctl-btn ${this.hdEnhancerOpen ? "active" : ""}" data-act="hd-enh-btn" title="Улучшайзер (резкость, яркость, контраст, цвет, громкость)">${ICONS.sparkles(15)}</button>
                <button class="tc-mini-ctl-btn ${this.stageMode === "fullscreen" ? "active" : ""}" data-act="fs-btn" title="${this.stageMode === "fullscreen" ? "Выйти из полного экрана (Esc)" : "На весь экран монитора"}">${this.stageMode === "fullscreen" ? ICONS.fullscreenExit(15) : ICONS.fullscreen(15)}</button>
                <button type="button" class="tc-btn tc-btn-ghost" style="height:26px;padding:0 9px;font-size:11px" data-act="hd-bar-toggle" title="Скрыть нижнюю панель">▼ Скрыть</button>
                <button class="tc-btn tc-btn-danger" style="height:26px;padding:0 10px;font-size:11px" data-act="${isSelfHd ? "stop-hd" : "unwatch-hd"}">${isSelfHd ? "Стоп" : "Закрыть"}</button>
              </div>
            </div>
          </div>
        `;

        bodyHtml = `
          <div class="tc-call-stage">
            ${switcherHtml}
            ${hdBannerHtml}
            <div id="tc-dock-viewport">
              ${hdOverlayActive
                ? hdPlayerHtml
                : ((!this.docked || (this.callViewMode === "kimerra" && !this._hasAutoNativeVideoInRoom()))
                    ? gridHtml
                    : `<div class="tc-dock-hint">
                         ${NS.Api.callState.inCall || NS.Sync.liveCallOpen
                           ? (hasStreamer ? "Стрим и видео транслируются в окне Telemost" : "Вы в голосовой комнате. Видео и демонстрация экрана отображаются здесь.")
                           : "Подключение к комнате Яндекс Телемоста..."}
                       </div>`)}
            </div>
            <div class="tc-call-dockbar">
              <div class="tc-dockbar-spacer"></div>
              <div class="tc-dockbar-center">
                <button class="tc-ctl-btn ${NS.Sync.selfMuted || NS.Sync.selfServerMuted ? "muted" : ""}" data-act="toggle-mute" title="Микрофон">
                  ${NS.Sync.selfMuted || NS.Sync.selfServerMuted ? ICONS.micOff(20) : ICONS.mic(20)}
                </button>
                <button class="tc-ctl-btn ${NS.Sync.selfCamera ? "active-accent" : ""}" data-act="toggle-cam" title="Камера">
                  ${NS.Sync.selfCamera ? ICONS.cam(20) : ICONS.camOff(20)}
                </button>
                <button class="tc-ctl-btn ${(NS.Sync.selfStreaming || !!NS.Sync.selfHdStream) ? "stream-active" : ""}" data-act="toggle-stream" title="Стрим (Демонстрация экрана)">
                  ${ICONS.screenShare(20)}
                </button>
                <button class="tc-ctl-btn ${NS.Sync.selfDeafened ? "muted" : ""}" data-act="toggle-deafen" title="Отключить звук (Deafen)">
                  ${NS.Sync.selfDeafened ? ICONS.headphonesOff(20) : ICONS.headphones(20)}
                </button>
                <button class="tc-ctl-btn" data-act="call-menu" title="Настройки звонка Телемост (фон, запись)">
                  ${ICONS.more(20)}
                </button>
                <button class="tc-ctl-btn hangup" data-act="leave-room" title="Отключиться от комнаты">
                  ${ICONS.hangup(22)}
                </button>
              </div>
              <div class="tc-dockbar-right">
                ${this.docked ? `
                  <button class="tc-mini-ctl-btn ${this.previewEnabled ? "active" : ""}" data-act="self-preview" title="Превью своего стрима / окна в реальном времени (60 FPS)">
                    ${this.previewEnabled ? ICONS.eye(16) : ICONS.eyeOff(16)}
                  </button>` : ""}
                <button class="tc-mini-ctl-btn ${this.stageMode === "popout" ? "active" : ""}" data-act="popout-btn" title="${this.stageMode === "popout" ? "Вернуть в центр" : "Открыть в отдельном окне"}">
                  ${this.stageMode === "popout" ? ICONS.dock(16) : ICONS.popout(16)}
                </button>
                <button class="tc-mini-ctl-btn ${this.stageMode === "fullscreen" ? "active" : ""}" data-act="fs-btn" title="${this.stageMode === "fullscreen" ? "Выйти из полного экрана (Esc)" : "На весь экран"}">
                  ${this.stageMode === "fullscreen" ? ICONS.fullscreenExit(16) : ICONS.fullscreen(16)}
                </button>
              </div>
            </div>
          </div>
        `;
      } else if (view) {
        const canCreate = view.isAdmin && view.rooms.length < NS.PROTOCOL.MAX_ROOMS;
        let cardsHtml = "";
        for (const r of view.rooms) {
          const occs = view.presenceByRoom.get(r.id) || [];
          const hasLive = occs.some((o) => o.stream);
          const hasHdLive = occs.some((o) => !!o.hdStream);
          cardsHtml += `
            <div class="tc-room-card" data-tc-ctx="room" data-room-id="${esc(r.id)}">
              <div class="tc-room-card-head">
                <div class="tc-room-card-title">${this.roomIconHtml(r, 18)}<span>${esc(r.name)}</span></div>
                ${hasHdLive ? `<span class="tc-live-pill vdo">LIVE</span>` : (hasLive ? `<span class="tc-live-pill">LIVE</span>` : `<span class="tc-room-count">${occs.length} в звонке</span>`)}
              </div>
              <div class="tc-room-card-users">
                ${occs.length === 0
                  ? `<span style="font-size:12px;color:var(--tc-text-muted)">Комната свободна</span>`
                  : occs.map((o) => {
                      const u = NS.Api.getUser(o.guid);
                      const dn = NS.Sync.getDisplayName(chId, o.guid);
                      return `<span class="tc-mini-chip">${avatarHtml(u, dn, "tc-avatar-sm", "", NS.Sync.getMemberAvatarUrl(chId, o.guid))}<span>${esc(dn)}</span></span>`;
                    }).join("")}
              </div>
              <button class="tc-btn ${hasLive ? "tc-btn-danger" : "tc-btn-success"}" data-act="join-room" data-room-id="${esc(r.id)}">
                ${hasLive ? "Смотреть стрим" : "Войти в комнату"}
              </button>
            </div>
          `;
        }

        bodyHtml = `
          <div class="tc-lobby tc-scroll">
            <div class="tc-lobby-hero">
              <div>
                <h2>${esc(view.chat?.name || "Канал")}</h2>
                <p>${view.isAdmin
                    ? "Вы администратор этого канала. Создавайте до 3 комнат, управляйте участниками и запускайте стримы."
                    : "Выберите голосовую комнату слева или внизу, чтобы присоединиться к звонку или стриму."}
                </p>
              </div>
              <div class="tc-hero-btns">
                ${canCreate ? `<button class="tc-btn tc-btn-primary" data-act="add-room">${ICONS.plus(16)} Создать комнату (${view.rooms.length}/${NS.PROTOCOL.MAX_ROOMS})</button>` : ""}
                <button class="tc-btn tc-btn-ghost" data-act="invite">${ICONS.invite(16)} Пригласить</button>
              </div>
            </div>
            <div class="tc-rooms-grid">${cardsHtml}</div>
          </div>
        `;
      } else {
        bodyHtml = `
          <div class="tc-lobby tc-scroll">
            <div class="tc-lobby-hero">
              <div>
                <h2>Добро пожаловать в Kimerra</h2>
                <p>Discord-оболочка поверх Яндекс Телемоста. Создайте свой канал или вступите по приглашению.</p>
              </div>
              <div class="tc-hero-btns">
                <button class="tc-btn tc-btn-primary" data-act="create-join">${ICONS.plus(16)} Создать / Войти</button>
              </div>
            </div>
          </div>
        `;
      }

      const existingBody = stg.querySelector(".tc-stage-body");
      if (existingBody && bodyHtml === this._lastStageBodyHtml) {
        this.renderStageHeader();
        return;
      }
      this._lastStageBodyHtml = bodyHtml;
      if (!stg.querySelector(".tc-stage-header") || !existingBody) {
        this._lastStageHdrHtml = "";
        this._lastActStripHtml = "";
        stg.innerHTML = `<div class="tc-stage-header"></div><div class="tc-stage-body">${bodyHtml}</div>`;
      } else {
        existingBody.innerHTML = bodyHtml;
      }
      this.renderStageHeader();

      stg.querySelectorAll("[data-act='join-room']").forEach((b) => {
        b.onclick = () => this.handleJoinRoom(chId, b.dataset.roomId);
      });
      stg.querySelectorAll("[data-tc-ctx='room']").forEach((el) => {
        el.oncontextmenu = (e) => { e.preventDefault(); this.openRoomContextMenu(e, chId, el.dataset.roomId); };
      });
      stg.querySelectorAll("[data-tc-ctx='member']").forEach((el) => {
        el.onclick = (e) => {
          if (el.dataset.tcPopout) this.openProfilePopout(e, chId, el.dataset.guid, el.dataset.roomId || null);
        };
        el.oncontextmenu = (e) => { e.preventDefault(); this.openMemberContextMenu(e, chId, el.dataset.guid, el.dataset.roomId || null); };
      });

      const addBtn = stg.querySelector("[data-act='add-room']");
      if (addBtn) addBtn.onclick = () => this.openCreateRoomModal(chId);
      const invBtn = stg.querySelector("[data-act='invite']");
      if (invBtn) invBtn.onclick = () => this.openInviteModal(chId);
      const cjBtn = stg.querySelector("[data-act='create-join']");
      if (cjBtn) cjBtn.onclick = () => this.openCreateOrJoinModal();

      const mBtn = stg.querySelector("[data-act='toggle-mute']");
      if (mBtn) mBtn.onclick = () => NS.Sync.toggleMute();
      const dBtn = stg.querySelector("[data-act='toggle-deafen']");
      if (dBtn) dBtn.onclick = () => NS.Sync.toggleDeafen();
      const cBtn = stg.querySelector("[data-act='toggle-cam']");
      if (cBtn) cBtn.onclick = () => NS.Sync.toggleCamera();
      const sBtn = stg.querySelector("[data-act='toggle-stream']");
      if (sBtn) sBtn.onclick = () => NS.Sync.toggleStream();
      const lBtn = stg.querySelector("[data-act='leave-room']");
      if (lBtn) lBtn.onclick = () => NS.Sync.leaveRoom();
      const menuBtn = stg.querySelector("[data-act='call-menu']");
      if (menuBtn) menuBtn.onclick = () => NS.Api.nativeCallAction("open_menu");
      const prevBtn = stg.querySelector("[data-act='self-preview']");
      if (prevBtn) prevBtn.onclick = (e) => this.openPreviewWindowMenu(e);
      const popoutBtn = stg.querySelector("[data-act='popout-btn']");
      if (popoutBtn) popoutBtn.onclick = () => this.toggleDocked();
      stg.querySelectorAll("[data-act='fs-btn']").forEach((fsBtn) => {
        fsBtn.onclick = () => this.setStageMode(this.stageMode === "fullscreen" ? "embedded" : "fullscreen");
      });

      const watchHdBtn = stg.querySelector("[data-act='watch-hd']");
      if (watchHdBtn) {
        watchHdBtn.onclick = async () => {
          const guid = watchHdBtn.dataset.hdGuid;
          const v = chId ? NS.Sync.getChannelView(chId) : null;
          let targetHd = null;
          if (v && NS.Sync.activeRoomId) {
            const occs = v.presenceByRoom.get(NS.Sync.activeRoomId) || [];
            const found = occs.find((o) => o.guid === guid && o.hdStream);
            if (found) targetHd = found.hdStream;
          }
          if (!targetHd) return this.toast("HD-поток не найден", "warn");
          try {
            await NS.Sync.watchHdStream(guid, targetHd);
            this.toast("Подключение к HD-стриму...", "info");
          } catch (err) {
            this.toast((err && err.message) || "Ошибка HD-стрима", "error");
          }
        };
      }
      stg.querySelectorAll("[data-act='unwatch-hd']").forEach((btn) => {
        btn.onclick = async () => {
          await NS.Sync.stopWatchingHdStream(true);
          this.toast("HD-просмотр свёрнут", "info");
        };
      });
      stg.querySelectorAll("[data-act='toggle-self-hd']").forEach((btn) => {
        btn.onclick = () => {
          NS.Sync.showSelfHdInStage = !NS.Sync.showSelfHdInStage;
          this.renderStage();
          this.forceSyncDockNow();
        };
      });
      stg.querySelectorAll("[data-act='stop-hd']").forEach((btn) => {
        btn.onclick = async () => {
          await NS.Sync.stopStream();
          this.toast("Стрим остановлен", "info");
        };
      });
      stg.querySelectorAll("[data-act='hd-bar-toggle']").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          this.hdBarCollapsed = !this.hdBarCollapsed;
          localStorage.setItem("tc_hd_bar_collapsed", this.hdBarCollapsed ? "1" : "0");
          const pl = stg.querySelector("#tc-hd-player");
          if (pl) pl.classList.toggle("bar-collapsed", this.hdBarCollapsed);
          if (this.hdBarCollapsed) {
            this.hdEnhancerOpen = false;
            this.hdVolOpen = false;
            const ep = stg.querySelector("#tc-hd-enh-pop");
            const vp = stg.querySelector("#tc-hd-vol-pop");
            if (ep) ep.classList.remove("open");
            if (vp) vp.classList.remove("open");
            stg.querySelectorAll("[data-act='hd-enh-btn'], [data-act='hd-vol-btn']").forEach((b) => b.classList.remove("active"));
          }
        };
      });

      const hdVid = stg.querySelector("#tc-hd-video");
      if (hdVid && NS.HdRtc) {
        NS.HdRtc.attachVideoElement(hdVid);
        hdVid.ondblclick = () => {
          if (NS.HdRtc.viewing && NS.HdRtc.viewingInfo?.engine === "interactive" && NS.HdRtc.viewerCtrlGranted && NS.HdRtc.viewerCtrlActive) return;
          this.setStageMode(this.stageMode === "fullscreen" ? "embedded" : "fullscreen");
        };
        this.applyHdVisualFilters();
        this.updateHdHud();
      }
      this._bindInteractivePlayerEvents(stg, chId);
      this.updateInteractiveHud();
      const enhBtn = stg.querySelector("[data-act='hd-enh-btn']");
      const volBtn = stg.querySelector("[data-act='hd-vol-btn']");
      if (volBtn) {
        volBtn.onclick = () => {
          this.hdVolOpen = !this.hdVolOpen;
          if (this.hdVolOpen) this.hdEnhancerOpen = false;
          const vpop = stg.querySelector("#tc-hd-vol-pop");
          const epop = stg.querySelector("#tc-hd-enh-pop");
          if (vpop) vpop.classList.toggle("open", this.hdVolOpen);
          if (epop) epop.classList.toggle("open", this.hdEnhancerOpen);
          volBtn.classList.toggle("active", this.hdVolOpen);
          if (enhBtn) enhBtn.classList.toggle("active", this.hdEnhancerOpen);
        };
      }
      if (enhBtn) {
        enhBtn.onclick = () => {
          this.hdEnhancerOpen = !this.hdEnhancerOpen;
          if (this.hdEnhancerOpen) this.hdVolOpen = false;
          const pop = stg.querySelector("#tc-hd-enh-pop");
          const vpop = stg.querySelector("#tc-hd-vol-pop");
          if (pop) pop.classList.toggle("open", this.hdEnhancerOpen);
          if (vpop) vpop.classList.toggle("open", this.hdVolOpen);
          enhBtn.classList.toggle("active", this.hdEnhancerOpen);
          if (volBtn) volBtn.classList.toggle("active", this.hdVolOpen);
        };
      }
      const enhS = stg.querySelector("#tc-enh-s");
      const enhB = stg.querySelector("#tc-enh-b");
      const enhC = stg.querySelector("#tc-enh-c");
      const enhSat = stg.querySelector("#tc-enh-sat");
      const enhVol = stg.querySelector("#tc-enh-vol");
      const bindEnh = (inp, key, lblId, suffix = "", signed = false) => {
        if (!inp || !NS.HdRtc) return;
        inp.oninput = () => {
          const val = parseInt(inp.value, 10) || 0;
          NS.HdRtc.updatePrefs({ [key]: val });
          const lbl = stg.querySelector(lblId);
          if (lbl) lbl.textContent = (signed && val > 0 ? `+${val}` : String(val)) + suffix;
          this.applyHdVisualFilters();
        };
      };
      bindEnh(enhS, "sharpness", "#tc-enh-s-val", "%", false);
      bindEnh(enhB, "brightness", "#tc-enh-b-val", "", true);
      bindEnh(enhC, "contrast", "#tc-enh-c-val", "", true);
      bindEnh(enhSat, "saturation", "#tc-enh-sat-val", "", true);

      const hdPvol = stg.querySelector("#tc-hd-pvol");
      const hdPvolLbl = stg.querySelector("#tc-hd-pvol-lbl");
      const volPopRng = stg.querySelector("#tc-hd-vol-pop-rng");
      const volPopVal = stg.querySelector("#tc-hd-vol-pop-val");
      const syncStreamVolUi = (v) => {
        if (enhVol) enhVol.value = v;
        const lVol = stg.querySelector("#tc-enh-v-val");
        if (lVol) lVol.textContent = v + "%";
        if (hdPvol) hdPvol.value = v;
        if (hdPvolLbl) hdPvolLbl.textContent = v + "%";
        if (volPopRng) volPopRng.value = v;
        if (volPopVal) volPopVal.textContent = v + "%";
        if (NS.HdRtc) {
          NS.HdRtc.viewerMuted = (v === 0);
          NS.HdRtc.setViewerMasterVolume(v / 100);
        }
        stg.querySelectorAll("[data-act='hd-mute'], [data-act='hd-vol-btn']").forEach((b) => {
          if (NS.HdRtc) b.innerHTML = NS.HdRtc.viewerMuted ? ICONS.volumeOff(15) : ICONS.volume(15);
        });
      };
      if (enhVol) {
        enhVol.oninput = () => syncStreamVolUi(parseInt(enhVol.value, 10) || 0);
        enhVol.ondblclick = () => syncStreamVolUi(100);
      }
      if (hdPvol) {
        hdPvol.oninput = () => syncStreamVolUi(parseInt(hdPvol.value, 10) || 0);
        hdPvol.ondblclick = () => syncStreamVolUi(100);
      }
      if (volPopRng) {
        volPopRng.oninput = () => syncStreamVolUi(parseInt(volPopRng.value, 10) || 0);
        volPopRng.ondblclick = () => syncStreamVolUi(100);
      }

      const enhRst = stg.querySelector("#tc-enh-reset");
      if (enhRst && NS.HdRtc) {
        enhRst.onclick = () => {
          NS.HdRtc.updatePrefs({ sharpness: 0, brightness: 0, contrast: 0, saturation: 0 });
          if (enhS) enhS.value = 0;
          if (enhB) enhB.value = 0;
          if (enhC) enhC.value = 0;
          if (enhSat) enhSat.value = 0;
          const l1 = stg.querySelector("#tc-enh-s-val"); if (l1) l1.textContent = "0%";
          const l2 = stg.querySelector("#tc-enh-b-val"); if (l2) l2.textContent = "0";
          const l3 = stg.querySelector("#tc-enh-c-val"); if (l3) l3.textContent = "0";
          const l4 = stg.querySelector("#tc-enh-sat-val"); if (l4) l4.textContent = "0";
          this.applyHdVisualFilters();
        };
      }
      stg.querySelectorAll("[data-act='hd-mute']").forEach((hdMuteBtn) => {
        if (!NS.HdRtc) return;
        hdMuteBtn.onclick = () => {
          const nextMuted = !NS.HdRtc.viewerMuted;
          NS.HdRtc.viewerMuted = nextMuted;
          NS.HdRtc.setViewerMasterVolume(nextMuted ? 0 : (Number(NS.HdRtc.prefs.streamVolume ?? 100) / 100));
          this.renderStage();
        };
      });
      if (NS.I18n && NS.I18n.lang === "en") NS.I18n.translateSubtree(stg);
    }

    applyHdVisualFilters() {
      const vid = document.getElementById("tc-hd-video");
      if (!vid || !NS.HdRtc) return;
      const p = NS.HdRtc.prefs || {};
      const sharp = Math.max(0, Math.min(100, Number(p.sharpness ?? 0)));
      const bright = Math.max(-100, Math.min(100, Number(p.brightness ?? 0)));
      const cont = Math.max(-100, Math.min(100, Number(p.contrast ?? 0)));
      const sat = Math.max(-100, Math.min(100, Number(p.saturation ?? 0)));
      const conv = document.getElementById("tc-hd-conv");
      if (conv) {
        const k = (sharp / 100) * 1.4;
        const side = (-k / 4).toFixed(3);
        const center = (1 + k).toFixed(3);
        conv.setAttribute("kernelMatrix", `0 ${side} 0 ${side} ${center} ${side} 0 ${side} 0`);
      }
      if (sharp === 0 && bright === 0 && cont === 0 && sat === 0) {
        vid.style.filter = "";
        return;
      }
      const parts = [];
      if (sharp > 0) parts.push("url(#tc-hd-sharpen)");
      if (bright !== 0) parts.push(`brightness(${Math.round(100 + bright * 0.75)}%)`);
      if (cont !== 0) parts.push(`contrast(${Math.round(100 + cont * 0.75)}%)`);
      if (sat !== 0) parts.push(`saturate(${Math.round(100 + sat)}%)`);
      vid.style.filter = parts.join(" ");
    }

    updateHdHud() {
      const el = document.getElementById("tc-hd-stats");
      if (!el || !NS.HdRtc) return;
      const s = NS.HdRtc.stats || {};
      const parts = [];
      if (s.width && s.height) parts.push(`${s.width}×${s.height}`);
      if (s.fps) parts.push(`${s.fps} FPS`);
      if (s.mbps) parts.push(`${s.mbps} Мбит/с`);
      if (s.rttMs) parts.push(`${s.rttMs} мс`);
      if (s.codec) parts.push(s.codec);
      if (s.mode) parts.push(s.mode);
      el.textContent = parts.length ? parts.join(" • ") : "Подключение P2P...";
    }

    renderGlobalInteractiveAlerts() {
      const alertBox = this.els.intAlerts || document.getElementById("tc-int-alert-stack");
      const activeBox = this.els.intActiveBar || document.getElementById("tc-int-active-bar");
      if (!alertBox || !activeBox) return;
      const isIntHost = !!(NS.HdRtc && NS.HdRtc.streaming && NS.HdRtc.streamInfo && NS.HdRtc.streamInfo.engine === "interactive");
      if (!isIntHost) {
        alertBox.classList.remove("show");
        alertBox.innerHTML = "";
        activeBox.classList.remove("show");
        activeBox.innerHTML = "";
        return;
      }
      const chId = (NS.HdRtc && NS.HdRtc.chatId) || (NS.Sync && (NS.Sync.voiceChannelId || NS.Sync.activeChannelId));
      const reqs = Array.from(NS.HdRtc.pendingCtrlRequests || []);
      if (reqs.length) {
        const html = reqs.map((g) => {
          const nm = (NS.Sync && chId) ? NS.Sync.getDisplayName(chId, g) : String(g).slice(0, 8);
          return `
            <div class="tc-int-alert-card">
              <div style="font-size:12px;font-weight:700">🖱️ <span data-tc-no-i18n="1">${esc(nm)}</span> — <span>Запрос на управление экраном</span></div>
              <div style="display:flex;gap:6px;justify-content:flex-end">
                <button type="button" class="tc-btn tc-btn-success" style="height:24px;padding:0 10px;font-size:11px" data-act="int-grant" data-guid="${esc(g)}">Дать доступ</button>
                <button type="button" class="tc-btn tc-btn-danger" style="height:24px;padding:0 10px;font-size:11px" data-act="int-deny" data-guid="${esc(g)}">Отклонить</button>
              </div>
            </div>
          `;
        }).join("");
        if (alertBox.innerHTML !== html) {
          alertBox.innerHTML = html;
          alertBox.querySelectorAll("[data-act='int-grant']").forEach((b) => {
            b.onclick = () => { NS.HdRtc.grantController(b.dataset.guid); this.renderGlobalInteractiveAlerts(); this.renderStage(); };
          });
          alertBox.querySelectorAll("[data-act='int-deny']").forEach((b) => {
            b.onclick = () => { NS.HdRtc.denyController(b.dataset.guid); this.renderGlobalInteractiveAlerts(); this.renderStage(); };
          });
          if (NS.I18n && NS.I18n.lang === "en") NS.I18n.translateSubtree(alertBox);
        }
        alertBox.classList.add("show");
      } else {
        alertBox.classList.remove("show");
        alertBox.innerHTML = "";
      }

      const ctrls = Array.from(NS.HdRtc.grantedControllers || []);
      if (ctrls.length) {
        const now = Date.now();
        const barHtml = `
          <span style="font-weight:700;color:#c7d2fe">Управляют экраном:</span>
          ${ctrls.map((g) => {
            const nm = (NS.Sync && chId) ? NS.Sync.getDisplayName(chId, g) : String(g).slice(0, 8);
            const isAct = (now - (NS.HdRtc.controllerActivity.get(g) || 0)) < 3500;
            return `
              <span class="tc-int-ctrl-chip">
                <span class="tc-int-ctrl-dot ${isAct ? "active" : ""}"></span>
                <span data-tc-no-i18n="1">${esc(nm)}</span>
                <button type="button" style="background:none;border:none;color:#fca5a5;cursor:pointer;font-weight:800;padding:0 2px" data-act="int-revoke-one" data-guid="${esc(g)}" title="Отозвать доступ">×</button>
              </span>
            `;
          }).join("")}
          <button type="button" class="tc-btn tc-btn-danger" style="height:22px;padding:0 9px;font-size:11px" data-act="int-revoke-all">Отозвать всех</button>
        `;
        if (activeBox.innerHTML !== barHtml) {
          activeBox.innerHTML = barHtml;
          activeBox.querySelectorAll("[data-act='int-revoke-one']").forEach((b) => {
            b.onclick = () => { NS.HdRtc.revokeController(b.dataset.guid); this.renderGlobalInteractiveAlerts(); this.renderStage(); };
          });
          const revAll = activeBox.querySelector("[data-act='int-revoke-all']");
          if (revAll) {
            revAll.onclick = () => { NS.HdRtc.revokeAllControllers(); this.renderGlobalInteractiveAlerts(); this.renderStage(); };
          }
          if (NS.I18n && NS.I18n.lang === "en") NS.I18n.translateSubtree(activeBox);
        }
        activeBox.classList.add("show");
      } else {
        activeBox.classList.remove("show");
        activeBox.innerHTML = "";
      }
    }

    _bindInteractivePlayerEvents(stg, chId) {
      if (!stg || !NS.HdRtc) return;
      const hostModeSel = stg.querySelector("#tc-int-host-mode");
      if (hostModeSel) {
        hostModeSel.onchange = () => NS.HdRtc.setInteractiveAccessMode(hostModeSel.value);
      }
      stg.querySelectorAll("[data-act='int-grant']").forEach((b) => {
        b.onclick = () => {
          NS.HdRtc.grantController(b.dataset.guid);
          this.renderStage();
        };
      });
      stg.querySelectorAll("[data-act='int-deny']").forEach((b) => {
        b.onclick = () => {
          NS.HdRtc.denyController(b.dataset.guid);
          this.renderStage();
        };
      });
      stg.querySelectorAll("[data-act='int-revoke-all']").forEach((b) => {
        b.onclick = () => {
          NS.HdRtc.revokeAllControllers();
          this.toast("Удалённый доступ отозван", "info");
          this.renderStage();
        };
      });
      stg.querySelectorAll("[data-act='int-req-ctrl']").forEach((b) => {
        b.onclick = () => {
          if (NS.HdRtc.requestControl()) {
            this.toast("Запрос на управление отправлен стримеру", "info");
            this.renderStage();
          } else {
            this.toast("Канал управления ещё подключается...", "warn");
          }
        };
      });
      stg.querySelectorAll("[data-act='int-toggle-ctrl']").forEach((b) => {
        b.onclick = () => {
          const active = NS.HdRtc.toggleViewerControlActive();
          this.toast(active ? "Управление экраном включено (Shift+Esc — пауза)" : "Управление на паузе", "info");
          this.renderStage();
        };
      });
      stg.querySelectorAll("[data-rd-combo]").forEach((b) => {
        b.onclick = () => {
          NS.HdRtc.sendInteractiveCombo(b.dataset.rdCombo);
        };
      });
      const relAllBtn = stg.querySelector("[data-act='int-rel-all']");
      if (relAllBtn) {
        relAllBtn.onclick = () => {
          NS.HdRtc.releaseAllViewerKeys();
          this.toast("Залипшие клавиши отпущены", "info");
        };
      }
      const clipSendBtn = stg.querySelector("#tc-rd-clip-send");
      if (clipSendBtn) {
        clipSendBtn.onclick = async () => {
          const txt = await NS.Api.nativeClipboardGet();
          if (txt && NS.HdRtc.sendClipboardToHost(txt)) {
            this.toast("Буфер обмена отправлен на хост", "success");
          } else {
            this.toast("Буфер обмена пуст или недоступен", "warn");
          }
        };
      }
      const clipGetBtn = stg.querySelector("#tc-rd-clip-get");
      if (clipGetBtn) {
        clipGetBtn.onclick = () => {
          NS.HdRtc.requestHostClipboard();
        };
      }
      const rdMonSel = stg.querySelector("#tc-rd-mon");
      if (rdMonSel) {
        rdMonSel.onchange = () => NS.HdRtc.switchHostMonitor(rdMonSel.value);
      }
      const rdVmode = stg.querySelector("#tc-rd-vmode");
      if (rdVmode) {
        rdVmode.onchange = () => {
          NS.HdRtc.setViewerViewMode(rdVmode.value);
          this.renderStage();
        };
      }
      const rdScale = stg.querySelector("#tc-rd-scale");
      if (rdScale) {
        rdScale.onchange = () => {
          NS.HdRtc.setViewerScalePct(rdScale.value);
          this.updateInteractiveHud();
        };
      }

      if (!this._intKeyBound) {
        this._intKeyBound = true;
        const isViewerCtrlActive = () => !!(
          NS.HdRtc &&
          NS.HdRtc.viewing &&
          NS.HdRtc.viewingInfo &&
          NS.HdRtc.viewingInfo.engine === "interactive" &&
          NS.HdRtc.viewerCtrlGranted &&
          NS.HdRtc.viewerCtrlActive &&
          NS.HdRtc.viewerCtrlAllowKb &&
          !this.modalOpen &&
          !this.settingsOpen &&
          !this.ctxOpen
        );
        const isTypingField = (el) => !!(el && el.nodeType === 1 && el.closest && el.closest("input, textarea, select, [contenteditable='true']"));
        window.addEventListener("keydown", (e) => {
          if (!isViewerCtrlActive() || isTypingField(document.activeElement) || isTypingField(e.target)) return;
          if (e.key === "Escape" && e.shiftKey) {
            e.preventDefault();
            e.stopImmediatePropagation();
            NS.HdRtc.toggleViewerControlActive(false);
            this.toast("Управление на паузе", "info");
            this.renderStage();
            return;
          }
          e.preventDefault();
          e.stopImmediatePropagation();
          if (!e.ctrlKey && !e.altKey && !e.metaKey && e.key && e.key.length === 1 && e.key.charCodeAt(0) > 127) {
            if (e.code) this._intUnicodeCodes.add(e.code);
            NS.HdRtc.sendInteractiveUnicode(e.key);
            return;
          }
          NS.HdRtc.sendInteractiveInput({ t: "keydown", vk: e.keyCode || 0 });
        }, true);
        window.addEventListener("keyup", (e) => {
          if (!isViewerCtrlActive() || isTypingField(document.activeElement) || isTypingField(e.target)) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          if (e.code && this._intUnicodeCodes.has(e.code)) {
            this._intUnicodeCodes.delete(e.code);
            return;
          }
          NS.HdRtc.sendInteractiveInput({ t: "keyup", vk: e.keyCode || 0 });
        }, true);
      }

      const playerEl = stg.querySelector("#tc-hd-player");
      const vidEl = stg.querySelector("#tc-hd-video");
      if (!playerEl || !vidEl || playerEl._intBound) return;
      playerEl._intBound = true;

      let lastMoveAt = 0;
      const isCtrlReady = () => !!(
        NS.HdRtc &&
        NS.HdRtc.viewing &&
        NS.HdRtc.viewingInfo &&
        NS.HdRtc.viewingInfo.engine === "interactive" &&
        NS.HdRtc.viewerCtrlGranted &&
        NS.HdRtc.viewerCtrlActive
      );

      vidEl.addEventListener("pointermove", (e) => {
        if (!isCtrlReady()) return;
        const now = Date.now();
        if (now - lastMoveAt < 8) return;
        lastMoveAt = now;
        const pt = NS.HdRtc.mapVideoClientToNorm(vidEl, e.clientX, e.clientY);
        if (pt) NS.HdRtc.sendInteractiveInput({ t: "move", nx: pt.nx, ny: pt.ny });
      });

      vidEl.addEventListener("pointerdown", (e) => {
        if (!isCtrlReady()) return;
        e.preventDefault();
        e.stopPropagation();
        try { playerEl.focus(); } catch {}
        const pt = NS.HdRtc.mapVideoClientToNorm(vidEl, e.clientX, e.clientY);
        if (pt) NS.HdRtc.sendInteractiveInput({ t: "down", nx: pt.nx, ny: pt.ny, btn: e.button });
      });

      vidEl.addEventListener("pointerup", (e) => {
        if (!isCtrlReady()) return;
        e.preventDefault();
        const pt = NS.HdRtc.mapVideoClientToNorm(vidEl, e.clientX, e.clientY);
        if (pt) NS.HdRtc.sendInteractiveInput({ t: "up", nx: pt.nx, ny: pt.ny, btn: e.button });
      });

      vidEl.addEventListener("contextmenu", (e) => {
        if (isCtrlReady()) e.preventDefault();
      });

      vidEl.addEventListener("wheel", (e) => {
        if (!isCtrlReady()) return;
        e.preventDefault();
        const pt = NS.HdRtc.mapVideoClientToNorm(vidEl, e.clientX, e.clientY);
        if (pt) NS.HdRtc.sendInteractiveInput({ t: "wheel", nx: pt.nx, ny: pt.ny, dy: Math.round(e.deltaY || 0) });
      }, { passive: false });
    }

    updateInteractiveHud() {
      this.renderGlobalInteractiveAlerts();
      const playerEl = document.getElementById("tc-hd-player");
      if (!playerEl || !NS.HdRtc) return;
      const isViewerInt = !!(NS.HdRtc.viewing && NS.HdRtc.viewingInfo && NS.HdRtc.viewingInfo.engine === "interactive");
      playerEl.classList.toggle("ctrl-active", !!(isViewerInt && NS.HdRtc.viewerCtrlGranted && NS.HdRtc.viewerCtrlActive));
      const vm = isViewerInt ? (NS.HdRtc.viewerViewMode || "contain") : "contain";
      playerEl.classList.toggle("vm-native", vm === "native");
      const vid = document.getElementById("tc-hd-video");
      if (vid) {
        if (vm === "fill") {
          vid.style.objectFit = "fill";
          vid.style.width = "100%";
          vid.style.height = "100%";
        } else if (vm === "native") {
          vid.style.objectFit = "none";
          const sc = Number(NS.HdRtc.viewerScalePct || 100);
          const vw = vid.videoWidth || 0;
          const vh = vid.videoHeight || 0;
          vid.style.width = vw > 0 ? Math.round((vw * sc) / 100) + "px" : "auto";
          vid.style.height = vh > 0 ? Math.round((vh * sc) / 100) + "px" : "auto";
        } else {
          vid.style.objectFit = "contain";
          vid.style.width = "100%";
          vid.style.height = "100%";
        }
      }

      const curBox = document.getElementById("tc-remote-cursors");
      if (curBox && NS.HdRtc.streaming && NS.HdRtc.streamInfo && NS.HdRtc.streamInfo.engine === "interactive") {
        const chId = NS.HdRtc.chatId || (NS.Sync && (NS.Sync.voiceChannelId || NS.Sync.activeChannelId));
        const now = Date.now();
        let html = "";
        for (const [g, c] of NS.HdRtc.remoteCursors.entries()) {
          if (!c || now - c.at > 4000) continue;
          const leftPct = (c.nx * 100).toFixed(2);
          const topPct = (c.ny * 100).toFixed(2);
          const nm = (NS.Sync && chId) ? NS.Sync.getDisplayName(chId, g) : String(g).slice(0, 8);
          html += `<div class="tc-remote-cursor" style="left:${leftPct}%;top:${topPct}%" data-rc-guid="${esc(g)}"><span class="tc-remote-cursor-label" data-tc-no-i18n="1">${esc(String(nm).slice(0, 14))}</span></div>`;
        }
        if (vid && curBox.innerHTML !== html) curBox.innerHTML = html;
      }
    }

    async openDmByGuid(guid) {
      try {
        const chat = await NS.Api.openOrCreateDM(guid);
        NS.Sync.setHomeMode(chat.chat_id);
        this.chatCollapsed = false;
        this.applyShellClasses();
      } catch (e) {
        this.toast("Не удалось открыть чат: " + (e.message || e), "error");
      }
    }

    async callUserByGuid(guid) {
      try {
        await NS.Api.startDirectCall(guid, false);
        this.toast("Звонок запущен", "success");
      } catch (e) {
        this.toast("Ошибка звонка: " + (e.message || e), "error");
      }
    }

    async handleJoinRoom(chatId, roomId) {
      try {
        this._userForcedKimerraView = false;
        await NS.Sync.joinRoom(chatId, roomId);
      } catch (err) {
        this.toast("Ошибка входа: " + (err.message || err), "error");
      }
    }

    // ---------- Profile Popout Card ----------
    openProfilePopout(e, chatId, targetGuid, currentRoomId) {
      if (e && e.stopPropagation) e.stopPropagation();
      const pop = this.els.popout;
      const view = chatId ? NS.Sync.getChannelView(chatId) : null;
      const u = NS.Api.getUser(targetGuid);
      const dName = NS.Sync.getDisplayName(chatId, targetGuid);
      const isAdm = view && view.adminGuid === targetGuid;
      const chFeats = chatId ? NS.Sync.getChannelFeatures(chatId) : { allowTips: true, allowRoles: true };
      const role = chatId ? NS.Sync.getMemberRole(chatId, targetGuid) : { type: "member", id: null, label: "Участник", color: null };
      const myGuid = NS.Api.getMyGuid();
      const canMod = view && chatId ? NS.Sync.canModerateTarget(chatId, myGuid, targetGuid) : false;
      const dot = NS.Api.getUserPresenceStatus(targetGuid, chatId);
      const [c1, c2] = hashColor(targetGuid);

      pop.innerHTML = `
        <div class="tc-popout-banner" style="background:linear-gradient(135deg,${c1},${c2})"></div>
        <div class="tc-popout-body">
          <div class="tc-popout-avatar-wrap">
            ${avatarHtml(u, dName, "tc-avatar-lg", "", NS.Sync.getMemberAvatarUrl(chatId, targetGuid))}
            ${statusBadgeHtml(dot, 16)}
          </div>
          <div class="tc-popout-name">
            <span>${esc(dName)}</span>
            ${isAdm ? `<span class="tc-admin-crown" title="Администратор">${ICONS.crown(14)}</span>` : (chFeats.allowRoles !== false && role.id ? `<span class="tc-role-pill" style="color:${esc(role.color || "#5865f2")}">${esc(role.label)}</span>` : "")}
          </div>
          <div class="tc-popout-sub">
            ${u && u.nickname ? "@" + esc(u.nickname) + " • " : ""}${esc(statusLabel(dot))}
          </div>
          ${(() => {
            const pGame = dot !== "offline" ? NS.Sync.getMemberGame(chatId, targetGuid) : null;
            return pGame ? `<div class="tc-popout-game">${gameBadgeHtml(pGame, false)}</div>` : "";
          })()}
          <div class="tc-popout-actions">
            ${targetGuid !== myGuid ? `
              <div style="display:flex;gap:6px">
                <button class="tc-btn tc-btn-primary" style="flex:1;height:30px;font-size:12px" data-pop="dm">Написать</button>
                <button class="tc-btn tc-btn-success" style="flex:1;height:30px;font-size:12px" data-pop="call">Позвонить</button>
                ${chFeats.allowTips !== false ? `<button class="tc-btn tc-btn-ghost" style="width:36px;padding:0;height:30px" data-pop="tip" title="Типнуть участника">${ICONS.bellRing(14)}</button>` : ""}
              </div>` : ""}
            ${canMod ? `
              <button class="tc-btn tc-btn-ghost" style="height:30px;font-size:12px" data-pop="nick">Изменить ник на канале</button>
              <button class="tc-btn tc-btn-ghost" style="height:30px;font-size:12px" data-pop="avatar">Изменить аватар на канале</button>
              ${targetGuid !== myGuid ? `
                <div style="display:flex;gap:6px">
                  <button class="tc-btn tc-btn-ghost" style="flex:1;height:30px;font-size:12px" data-pop="mute">${view.serverMuted && view.serverMuted[targetGuid] ? "Размьютить" : "Мьют"}</button>
                  ${view && view.isAdmin ? `<button class="tc-btn tc-btn-danger" style="flex:1;height:30px;font-size:12px" data-pop="kick">Кикнуть</button>` : ""}
                </div>` : ""}` : ""}
          </div>
        </div>
      `;

      pop.style.display = "block";
      const z = this.getEffectiveZoom();
      const pw = (pop.offsetWidth || 300) * z;
      const ph = (pop.offsetHeight || 260) * z;
      const vp = document.getElementById("tc-dock-viewport");
      const vpRect = vp ? vp.getBoundingClientRect() : null;
      let maxScreenX = window.innerWidth - pw - 10;
      if (vpRect && this.docked && NS.Sync.activeRoomId && e.clientX < vpRect.left + 20 && vpRect.left >= pw + 16) {
        maxScreenX = vpRect.left - pw - 8;
      }
      const screenX = Math.max(10, Math.min(e.clientX + 10, maxScreenX));
      const screenY = Math.max(10, Math.min(e.clientY - 20, window.innerHeight - ph - 12));
      pop.style.left = Math.round(screenX / z) + "px";
      pop.style.top = Math.round(screenY / z) + "px";
      this.popoutOpen = true;
      if (NS.I18n && NS.I18n.lang === "en") NS.I18n.translateSubtree(pop);
      this.forceSyncDockNow();

      const dmB = pop.querySelector("[data-pop='dm']");
      if (dmB) dmB.onclick = () => {
        this.closePopout();
        if (!NS.Sync.homeMode) this.openDmTabByGuid(targetGuid, chatId);
        else this.openDmByGuid(targetGuid);
      };
      const calB = pop.querySelector("[data-pop='call']");
      if (calB) calB.onclick = () => { this.closePopout(); this.callUserByGuid(targetGuid); };
      const tipB = pop.querySelector("[data-pop='tip']");
      if (tipB) tipB.onclick = async () => {
        this.closePopout();
        try {
          await NS.Sync.sendTip(chatId, targetGuid);
          this.toast(`🔔 Вы типнули ${dName}`, "success");
        } catch (err) { this.toast(err.message || "Нельзя типнуть", "warn"); }
      };
      const nickB = pop.querySelector("[data-pop='nick']");
      if (nickB) nickB.onclick = () => { this.closePopout(); this.openNicknameModal(chatId, targetGuid); };
      const avB = pop.querySelector("[data-pop='avatar']");
      if (avB) avB.onclick = () => { this.closePopout(); this.openMemberAvatarModal(chatId, targetGuid); };
      const muteB = pop.querySelector("[data-pop='mute']");
      if (muteB) muteB.onclick = async () => {
        const isMutedSrv = !!(view && view.serverMuted && view.serverMuted[targetGuid]);
        this.closePopout();
        await NS.Sync.sendModerationCommand(chatId, targetGuid, isMutedSrv ? "unmute" : "mute");
        this.toast(isMutedSrv ? "Размьют отправлен" : "Мьют отправлен", "success");
      };
      const kickB = pop.querySelector("[data-pop='kick']");
      if (kickB) kickB.onclick = async () => { this.closePopout(); await NS.Sync.sendModerationCommand(chatId, targetGuid, "kick"); this.toast("Участник кикнут", "warn"); };
    }

    async openMyStatusMenu(e) {
      const items = [
        { labelHeader: "Статус в сети" },
        { label: "●  В сети", onClick: async () => { await NS.Sync.setMyStatus("online"); this.toast("Статус: В сети", "success"); } },
        { label: "◐  Отошёл", onClick: async () => { await NS.Sync.setMyStatus("away"); this.toast("Статус: Отошёл", "info"); } },
        { label: "⛔  Не беспокоить", onClick: async () => { await NS.Sync.setMyStatus("dnd"); this.toast("Статус: Не беспокоить", "warn"); } },
        { sep: true },
        { label: "Настройки профиля", onClick: () => this.openSettings("account") }
      ];
      this.showContextMenu(e, items);
    }

    async openPreviewWindowMenu(e) {
      if (this.previewEnabled) {
        this.previewEnabled = false;
        this.previewHwnd = null;
        this._lastPreviewKey = "off";
        await NS.Api.nativeStreamPreview({ enabled: false });
        this.renderStage();
        this.toast("Превью окна выключено", "info");
        return;
      }
      const res = await NS.Api.nativeListWindows();
      const wins = (res && Array.isArray(res.windows)) ? res.windows : [];
      if (wins.length === 0) {
        return this.toast("Нет доступных окон для предпросмотра", "warn");
      }
      const items = [{ labelHeader: "Показать превью окна (60 FPS)" }];
      for (const w of wins.slice(0, 12)) {
        items.push({
          label: String(w.title || "Окно").slice(0, 38),
          onClick: () => {
            this.previewHwnd = w.hwnd;
            this.previewEnabled = true;
            this._lastPreviewKey = "";
            this.renderStage();
            this.forceSyncDockNow();
            this.toast("Живое превью включено", "success");
          }
        });
      }
      this.showContextMenu(e, items);
    }

    closePopout() {
      if (!this.popoutOpen) return;
      this.popoutOpen = false;
      this.els.popout.style.display = "none";
      this.forceSyncDockNow();
    }

    // ---------- Context Menus ----------
    showContextMenu(event, items) {
      if (event && event.stopPropagation) event.stopPropagation();
      const ctx = this.els.ctx;
      ctx.innerHTML = "";
      for (const item of items) {
        if (item.sep) {
          const s = document.createElement("div");
          s.className = "tc-ctx-sep";
          ctx.appendChild(s);
          continue;
        }
        if (item.labelHeader) {
          const l = document.createElement("div");
          l.className = "tc-ctx-label";
          l.textContent = item.labelHeader;
          ctx.appendChild(l);
          continue;
        }
        if (item.type === "volume") {
          const wrap = document.createElement("div");
          wrap.className = "tc-ctx-vol-wrap";
          const cur = NS.Sync.getUserVolume(item.guid);
          const shownPct = cur.muted ? 0 : cur.vol;
          wrap.innerHTML = `
            <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--tc-text-secondary)">
              <span>Громкость голоса</span>
              <span data-tc-vol-pct>${cur.muted ? "Заглушён" : shownPct + "%"}</span>
            </div>
            <div class="tc-ctx-vol-row">
              <button type="button" class="tc-ctx-vol-mute ${cur.muted ? "muted" : ""}" data-tc-vol-mute title="${cur.muted ? "Включить участника" : "Заглушить участника"}">
                ${cur.muted ? ICONS.volumeOff(14) : ICONS.volume(14)}
              </button>
              <input type="range" min="0" max="200" step="5" value="${shownPct}" data-tc-vol-slider title="От 0% до 200% (двойной клик — 100%)" style="flex:1;accent-color:var(--tc-blurple);cursor:pointer"/>
            </div>
          `;
          const slider = wrap.querySelector("[data-tc-vol-slider]");
          const mBtn = wrap.querySelector("[data-tc-vol-mute]");
          const pctEl = wrap.querySelector("[data-tc-vol-pct]");
          let lastVol = cur.vol > 0 ? cur.vol : 100;
          slider.ondblclick = (ev) => {
            ev.stopPropagation();
            lastVol = 100;
            slider.value = 100;
            pctEl.textContent = "100%";
            mBtn.classList.remove("muted");
            mBtn.innerHTML = ICONS.volume(14);
            NS.Sync.setUserVolume(item.guid, 100, false);
          };
          slider.oninput = (ev) => {
            ev.stopPropagation();
            const v = parseInt(slider.value, 10);
            if (v > 0) lastVol = v;
            const muted = v === 0;
            pctEl.textContent = muted ? "Заглушён" : v + "%";
            mBtn.classList.toggle("muted", muted);
            mBtn.innerHTML = muted ? ICONS.volumeOff(14) : ICONS.volume(14);
            NS.Sync.setUserVolume(item.guid, v > 0 ? v : lastVol, muted);
          };
          mBtn.onclick = (ev) => {
            ev.stopPropagation();
            const nowMuted = !NS.Sync.isUserLocallyMuted(item.guid);
            const targetV = nowMuted ? 0 : lastVol;
            slider.value = targetV;
            pctEl.textContent = nowMuted ? "Заглушён" : lastVol + "%";
            mBtn.classList.toggle("muted", nowMuted);
            mBtn.innerHTML = nowMuted ? ICONS.volumeOff(14) : ICONS.volume(14);
            NS.Sync.setUserVolume(item.guid, lastVol, nowMuted);
          };
          wrap.onclick = (ev) => ev.stopPropagation();
          ctx.appendChild(wrap);
          continue;
        }
        if (item.type === "whisper") {
          const wrap = document.createElement("div");
          wrap.className = "tc-ctx-whisper-wrap";
          const curW = NS.Sync.getWhisperBinding(item.guid);
          const renderWh = (recording = false) => {
            const bNow = NS.Sync.getWhisperBinding(item.guid);
            wrap.innerHTML = `
              <div style="display:flex;align-items:center;justify-content:space-between;font-size:11px;color:var(--tc-text-secondary);margin-bottom:4px">
                <span>🎙 Whisper (Рация)</span>
                ${bNow ? `<span class="tc-whisper-badge" data-tc-no-i18n="1">W</span>` : ""}
              </div>
              <div style="display:flex;align-items:center;gap:6px">
                <button type="button" class="tc-hk-keybtn ${recording ? "rec" : ""}" data-tc-wh-rec style="flex:1;height:28px;font-size:11px">
                  ${recording ? "Нажмите клавишу..." : (bNow ? esc(bNow.label || "Клавиша") : "Назначить клавишу")}
                </button>
                ${bNow ? `<button type="button" class="tc-icon-btn" data-tc-wh-clr title="Убрать Whisper" style="width:26px;height:26px">✕</button>` : ""}
              </div>
            `;
            const recBtn = wrap.querySelector("[data-tc-wh-rec]");
            const clrBtn = wrap.querySelector("[data-tc-wh-clr]");
            if (recBtn) {
              recBtn.onclick = async (ev) => {
                ev.stopPropagation();
                renderWh(true);
                const finishCap = async (cap) => {
                  window.removeEventListener("keydown", domKeyCap, true);
                  window.__tcHotkeyCaptured = null;
                  await NS.Sync.setHotkeysRecording(false).catch(() => {});
                  if (cap && cap.vk) {
                    await NS.Sync.setWhisperHotkey(item.guid, {
                      vk: cap.vk,
                      modifiers: cap.modifiers || 0,
                      label: cap.label || `VK_${cap.vk}`
                    });
                    this.toast(`Whisper для ${item.dName}: ${cap.label || ("VK_" + cap.vk)}`, "success");
                  }
                  if (ctx.contains(wrap)) renderWh(false);
                };
                const domKeyCap = (kev) => {
                  if (["Control", "Shift", "Alt", "Meta"].includes(kev.key)) return;
                  kev.preventDefault();
                  kev.stopPropagation();
                  if (kev.key === "Escape") { finishCap(null); return; }
                  const mods = (kev.altKey ? 1 : 0) | (kev.ctrlKey ? 2 : 0) | (kev.shiftKey ? 4 : 0);
                  const parts = [];
                  if (mods & 2) parts.push("Ctrl");
                  if (mods & 1) parts.push("Alt");
                  if (mods & 4) parts.push("Shift");
                  const kLabel = kev.key.length === 1 ? kev.key.toUpperCase() : kev.key;
                  parts.push(kLabel);
                  finishCap({ vk: kev.keyCode || 0, modifiers: mods, label: parts.join(" + ") });
                };
                window.__tcHotkeyCaptured = (cap) => finishCap(cap);
                window.addEventListener("keydown", domKeyCap, true);
                await NS.Sync.setHotkeysRecording(true).catch(() => {});
              };
            }
            if (clrBtn) {
              clrBtn.onclick = async (ev) => {
                ev.stopPropagation();
                await NS.Sync.clearWhisperHotkey(item.guid);
                renderWh(false);
              };
            }
          };
          renderWh(false);
          wrap.onclick = (ev) => ev.stopPropagation();
          ctx.appendChild(wrap);
          continue;
        }
        const btn = document.createElement("button");
        btn.className = "tc-ctx-item" + (item.danger ? " danger" : "");
        btn.textContent = item.label;
        if (item.disabled) {
          btn.disabled = true;
          btn.style.opacity = "0.5";
          btn.style.cursor = "not-allowed";
        }
        btn.onclick = () => {
          if (item.disabled) return;
          this.closeContextMenu();
          item.onClick && item.onClick();
        };
        ctx.appendChild(btn);
      }
      ctx.style.display = "flex";
      const z = this.getEffectiveZoom();
      const cw = (ctx.offsetWidth || 225) * z;
      const ch = (ctx.offsetHeight || 180) * z;
      const vp = document.getElementById("tc-dock-viewport");
      const vpRect = vp ? vp.getBoundingClientRect() : null;
      let maxScreenX = window.innerWidth - cw - 12;
      if (vpRect && this.docked && NS.Sync.activeRoomId && event.clientX < vpRect.left + 20 && vpRect.left >= cw + 16) {
        maxScreenX = vpRect.left - cw - 8;
      }
      const screenX = Math.max(8, Math.min(event.clientX, maxScreenX));
      const screenY = Math.max(8, Math.min(event.clientY, window.innerHeight - ch - 16));
      ctx.style.left = Math.round(screenX / z) + "px";
      ctx.style.top = Math.round(screenY / z) + "px";
      this.ctxOpen = true;
      if (NS.I18n && NS.I18n.lang === "en") NS.I18n.translateSubtree(ctx);
      this.forceSyncDockNow();
    }

    closeContextMenu() {
      if (!this.ctxOpen) return;
      this.ctxOpen = false;
      this.els.ctx.style.display = "none";
      this.forceSyncDockNow();
    }

    openChannelContextMenu(e, chatId) {
      const view = NS.Sync.getChannelView(chatId);
      const chMuted = NS.Sync.isChannelNotifsMuted(chatId);
      const items = [
        { label: "Пригласить друзей", onClick: () => this.openInviteModal(chatId) },
        {
          label: "Копировать ссылку-приглашение",
          onClick: async () => {
            const link = await NS.Api.getInviteLink(chatId);
            if (link) {
              navigator.clipboard.writeText(link).catch(() => {});
              this.toast("Ссылка скопирована", "success");
            } else {
              this.toast("Не удалось получить ссылку (нужны права админа)", "warn");
            }
          }
        },
        {
          label: chMuted ? "🔔 Включить звуки канала (у себя)" : "🔕 Отключить звуки канала (у себя)",
          onClick: () => {
            const nowMuted = NS.Sync.toggleChannelNotifsMuted(chatId);
            this.toast(nowMuted ? "Звуки уведомлений этого канала отключены у вас" : "Звуки уведомлений этого канала включены", "info");
          }
        }
      ];
      if (view.isAdmin) {
        items.push({ sep: true });
        if (view.rooms.length < NS.PROTOCOL.MAX_ROOMS) {
          items.push({ label: `Создать комнату (${view.rooms.length}/${NS.PROTOCOL.MAX_ROOMS})`, onClick: () => this.openCreateRoomModal(chatId) });
        }
        items.push({ label: "Настройки канала", onClick: () => this.openChannelSettingsModal(chatId) });
      }
      items.push({ sep: true });
      items.push({
        label: "Покинуть канал",
        danger: true,
        onClick: async () => {
          await NS.Sync.leaveChannelClean(chatId);
          this.toast("Вы покинули канал", "info");
        }
      });
      if (view.isAdmin) {
        items.push({
          label: "🗑️ Удалить канал навсегда",
          danger: true,
          onClick: () => this.openDeleteChannelConfirmModal(chatId)
        });
      }
      this.showContextMenu(e, items);
    }

    openDeleteChannelConfirmModal(chatId) {
      const view = NS.Sync.getChannelView(chatId);
      if (!view || !view.isAdmin) return;
      const chName = (view.chat && view.chat.name) || "Канал";
      const roomCount = Array.isArray(view.rooms) ? view.rooms.length : 0;
      const body = `
        <div style="display:flex;flex-direction:column;gap:10px">
          <div style="font-size:14px;color:var(--tc-text-primary);line-height:1.45">
            Вы действительно хотите <strong>полностью удалить канал «${esc(chName)}»</strong>?
          </div>
          <div style="font-size:12px;color:var(--tc-text-secondary);padding:10px 12px;border-radius:8px;background:rgba(218,55,60,0.12);border:1px solid rgba(218,55,60,0.35);line-height:1.45">
            • Будут удалены все голосовые комнаты (${roomCount}), теневой чат консоли и настройки.<br/>
            • Все участники будут отключены от комнат и исключены из канала.<br/>
            • Публичная ссылка-приглашение станет недействительной.<br/>
            • Это действие нельзя отменить.
          </div>
        </div>
      `;
      const foot = `
        <button class="tc-btn tc-btn-ghost" data-m-close>Отмена</button>
        <button id="tc-del-ch-ok" class="tc-btn tc-btn-danger">🗑️ Удалить навсегда</button>
      `;
      this.openModal("Удаление канала", body, foot, (root) => {
        const okBtn = root.querySelector("#tc-del-ch-ok");
        okBtn.onclick = async () => {
          okBtn.disabled = true;
          okBtn.textContent = "Удаление...";
          try {
            await NS.Sync.deleteChannelPermanently(chatId);
            this.closeModal();
            this.toast(`Канал «${chName}» полностью удалён`, "success");
          } catch (err) {
            okBtn.disabled = false;
            okBtn.textContent = "🗑️ Удалить навсегда";
            this.toast((err && err.message) || "Не удалось удалить канал", "error");
          }
        };
      });
    }

    openRoomContextMenu(e, chatId, roomId) {
      const view = NS.Sync.getChannelView(chatId);
      const room = view && view.rooms.find((r) => r.id === roomId);
      if (!room) return;
      const items = [
        { label: "Войти в комнату", onClick: () => this.handleJoinRoom(chatId, roomId) },
        {
          label: "Копировать ссылку комнаты",
          onClick: () => {
            navigator.clipboard.writeText(room.url).catch(() => {});
            this.toast("Ссылка на комнату скопирована", "success");
          }
        }
      ];
      if (view.isAdmin) {
        items.push({ sep: true });
        items.push({ label: "Переименовать комнату", onClick: () => this.openRenameRoomModal(chatId, room) });
        items.push({ label: "Изменить значок", onClick: () => this.openRoomIconModal(chatId, room) });
        items.push({
          label: "Удалить комнату",
          danger: true,
          onClick: async () => {
            await NS.Sync.deleteRoom(chatId, roomId);
            this.toast("Комната удалена", "info");
          }
        });
      }
      this.showContextMenu(e, items);
    }

    openMemberContextMenu(e, chatId, targetGuid, currentRoomId) {
      const view = NS.Sync.getChannelView(chatId);
      const myGuid = NS.Api.getMyGuid();
      const dName = NS.Sync.getDisplayName(chatId, targetGuid);
      let targetOcc = null;
      if (view && view.presenceByRoom) {
        for (const [rid, occs] of view.presenceByRoom.entries()) {
          const found = occs.find((o) => o.guid === targetGuid);
          if (found) {
            currentRoomId = currentRoomId || rid;
            targetOcc = found;
            break;
          }
        }
      }
      const isServerMuted = !!(view && view.serverMuted && view.serverMuted[targetGuid]);
      const canModTarget = NS.Sync.canModerateTarget(chatId, myGuid, targetGuid);
      const myTipBlocked = !!(view && view.tipBlocked && view.tipBlocked[myGuid]);
      const targetTipBlocked = !!(view && view.tipBlocked && view.tipBlocked[targetGuid]);
      const chFeats = NS.Sync.getChannelFeatures(chatId);

      const items = [
        { labelHeader: dName }
      ];
      if (targetGuid !== myGuid && targetOcc && (targetOcc.hdStream || targetOcc.stream)) {
        items.push({
          label: "📺 Смотреть трансляцию",
          onClick: async () => {
            try {
              if (currentRoomId && (NS.Sync.voiceChannelId !== chatId || NS.Sync.activeRoomId !== currentRoomId)) {
                await NS.Sync.joinRoom(chatId, currentRoomId);
              }
              if (this.stageMode === "popout") this.setStageMode("embedded");
              if (targetOcc.hdStream) {
                if (NS.Sync._dismissedHdIds) NS.Sync._dismissedHdIds.delete(targetOcc.hdStream.id);
                await NS.Sync.watchHdStream(targetGuid, targetOcc.hdStream);
                this.toast(`Смотрите трансляцию ${dName}`, "info");
              } else {
                if (NS.Sync.watchingHdStream) await NS.Sync.stopWatchingHdStream(false);
                if (!this.docked) {
                  this.setStageMode("embedded");
                }
                this.renderStage();
                this.forceSyncDockNow();
                NS.Api.focusMeeting();
                this.toast(`Открыт стрим ${dName}`, "info");
              }
            } catch (err) {
              this.toast((err && err.message) || "Не удалось открыть трансляцию", "error");
            }
          }
        });
      }
      if (targetGuid !== myGuid) {
        items.push({
          label: "💬 Отправить сообщение",
          onClick: () => this.openDmTabByGuid(targetGuid, chatId)
        });
      }
      items.push(
        {
          label: "Скопировать ID",
          onClick: () => {
            navigator.clipboard.writeText(targetGuid).catch(() => {});
            this.toast("GUID участника скопирован", "info");
          }
        }
      );

      if (targetGuid !== myGuid) {
        if (chFeats.allowTips !== false) {
          items.push({
            label: myTipBlocked ? "🔔 Типнуть (ограничено)" : "🔔 Типнуть",
            disabled: myTipBlocked,
            onClick: async () => {
              try {
                await NS.Sync.sendTip(chatId, targetGuid);
                this.toast(`🔔 Вы типнули ${dName}`, "success");
              } catch (err) {
                this.toast(err.message || "Нельзя типнуть", "warn");
              }
            }
          });
        }
        if (chFeats.allowPokes !== false) {
          items.push({
            label: "👉 Тыкнуть (Poke)",
            onClick: async () => {
              try {
                await NS.Sync.sendPoke(chatId, targetGuid);
                this.toast(`👉 Вы тыкнули ${dName}`, "success");
              } catch (err) {
                this.toast(err.message || "Подождите немного", "warn");
              }
            }
          });
        }
        items.push({ sep: true });
        items.push({ type: "volume", guid: targetGuid, dName });
        if (chFeats.allowWhisper !== false) {
          items.push({ type: "whisper", guid: targetGuid, dName });
        }
      }

      if (canModTarget) {
        items.push({ sep: true });
        if (view.isAdmin && chFeats.allowRoles !== false) {
          items.push({ label: "Выдать роль", onClick: () => this.openRoleAssignModal(chatId, targetGuid) });
        }
        items.push({ label: "Изменить ник на канале", onClick: () => this.openNicknameModal(chatId, targetGuid) });
        items.push({ label: "Изменить аватар на канале", onClick: () => this.openMemberAvatarModal(chatId, targetGuid) });

        if (targetGuid !== myGuid) {
          if (isServerMuted) {
            items.push({
              label: "Снять серверный мьют",
              onClick: async () => {
                await NS.Sync.sendModerationCommand(chatId, targetGuid, "unmute");
                this.toast(`Серверный мьют снят (${dName})`, "success");
              }
            });
          } else {
            items.push({
              label: "Замьютить микрофон (сервер)",
              onClick: async () => {
                await NS.Sync.sendModerationCommand(chatId, targetGuid, "mute");
                this.toast(`Участник заглушён (${dName})`, "success");
              }
            });
          }

          if (view.isAdmin) {
            if (chFeats.allowTips !== false) {
              items.push({
                label: targetTipBlocked ? "Разрешить типы" : "Ограничить типы",
                onClick: async () => {
                  await NS.Sync.setTipBlocked(chatId, targetGuid, !targetTipBlocked);
                  this.toast(targetTipBlocked ? `Типы разрешены для ${dName}` : `Типы ограничены для ${dName}`, "info");
                }
              });
            }

            const otherRooms = view.rooms.filter((r) => r.id !== currentRoomId);
            if (otherRooms.length > 0) {
              items.push({ sep: true });
              items.push({ labelHeader: "Переместить в комнату" });
              for (const r of otherRooms) {
                items.push({
                  label: `→ ${r.name}`,
                  onClick: async () => {
                    await NS.Sync.sendModerationCommand(chatId, targetGuid, "move", { roomId: r.id });
                    this.toast(`${dName} перенесён в «${r.name}»`, "success");
                  }
                });
              }
            }

            items.push({ sep: true });
            if (targetOcc) {
              items.push({
                label: "Выгнать из комнаты",
                danger: true,
                onClick: async () => {
                  await NS.Sync.sendModerationCommand(chatId, targetGuid, "room_kick");
                  this.toast(`${dName} выгнан из комнаты`, "warn");
                }
              });
            }
            items.push({
              label: "Кикнуть с канала",
              danger: true,
              onClick: async () => {
                await NS.Sync.sendModerationCommand(chatId, targetGuid, "kick");
                this.toast(`${dName} исключён с канала`, "warn");
              }
            });
            items.push({
              label: "Забанить на канале",
              danger: true,
              onClick: async () => {
                await NS.Sync.banMember(chatId, targetGuid);
                this.toast(`${dName} заблокирован на канале`, "error");
              }
            });
          }
        }
      }

      this.showContextMenu(e, items);
    }

    // ---------- Modals ----------
    openModal(title, bodyHtml, footerHtml, onBind, modalClass = "") {
      const root = this.els.modalRoot;
      root.innerHTML = `
        <div class="tc-modal ${modalClass}" role="dialog" aria-modal="true">
          <div class="tc-modal-head">
            <div class="tc-modal-title">${esc(title)}</div>
            <button class="tc-icon-btn" data-m-close>${ICONS.close(16)}</button>
          </div>
          <div class="tc-modal-body tc-scroll">${bodyHtml}</div>
          <div class="tc-modal-foot">${footerHtml}</div>
        </div>
      `;
      root.classList.add("open");
      this.modalOpen = true;
      NS.Sync.setHotkeysPaused(true);
      this.forceSyncDockNow();

      root.onclick = (e) => { if (e.target === root) this.closeModal(); };
      root.querySelectorAll("[data-m-close]").forEach((b) => (b.onclick = () => this.closeModal()));
      try {
        if (onBind) onBind(root);
      } catch (err) {
        console.error("[Kimerra] openModal onBind error:", err);
      }
      if (NS.I18n && NS.I18n.lang === "en") NS.I18n.translateSubtree(root);
    }

    installCustomSelectPortal() {
      if (this._customSelectInstalled) return;
      this._customSelectInstalled = true;
      const isKimerraSelect = (el) => {
        if (!el || el.tagName !== "SELECT" || el.disabled || el.multiple || (el.size && el.size > 1)) return false;
        return !!(
          el.classList.contains("tc-input") ||
          el.classList.contains("tc-select") ||
          (el.id && el.id.startsWith("tc-")) ||
          el.closest("#tc-guild-rail, #tc-channel-sidebar, #tc-center-stage, #tc-modal-root, #tc-settings-root, #tc-context-menu, #tc-popout-card, #tc-audio-popover, #tc-activity-host")
        );
      };
      document.addEventListener("mousedown", (e) => {
        if (e.button !== 0) return;
        const sel = e.target && e.target.closest ? e.target.closest("select") : null;
        if (!isKimerraSelect(sel)) return;
        e.preventDefault();
        e.stopPropagation();
        if (this.selectMenuOpen && this._activeSelectEl === sel) {
          this.closeCustomSelect(false);
        } else {
          this.openCustomSelect(sel);
        }
      }, true);
      document.addEventListener("keydown", (e) => {
        if (this.selectMenuOpen && this.els.selectPortal) {
          const portal = this.els.selectPortal;
          const items = Array.from(portal.querySelectorAll(".tc-select-opt:not(.disabled)"));
          if (!items.length) return;
          const curIdx = items.findIndex((x) => x.classList.contains("focused"));
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            e.stopPropagation();
            const delta = e.key === "ArrowDown" ? 1 : -1;
            const next = curIdx < 0 ? 0 : (curIdx + delta + items.length) % items.length;
            items.forEach((x, i) => x.classList.toggle("focused", i === next));
            items[next].scrollIntoView({ block: "nearest" });
            return;
          }
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            const pick = items[curIdx >= 0 ? curIdx : 0];
            if (pick) pick.click();
            return;
          }
          if (e.key === "Tab") {
            this.closeCustomSelect(false);
          }
          return;
        }
        const sel = document.activeElement;
        if (isKimerraSelect(sel) && (e.key === " " || e.key === "Enter" || e.key === "ArrowDown" || e.key === "ArrowUp")) {
          e.preventDefault();
          e.stopPropagation();
          this.openCustomSelect(sel);
        }
      }, true);
      document.addEventListener("click", (e) => {
        if (this.selectMenuOpen && Date.now() - (this._selectOpenedAt || 0) < 350 &&
            this._activeSelectEl && (e.target === this._activeSelectEl || this._activeSelectEl.contains(e.target))) {
          e.preventDefault();
          e.stopPropagation();
        }
      }, true);
      window.addEventListener("blur", () => {
        if (!this.selectMenuOpen) return;
        if (Date.now() - (this._selectOpenedAt || 0) < 600) return;
        setTimeout(() => {
          if (this.selectMenuOpen && !document.hasFocus()) {
            this.closeCustomSelect(false);
          }
        }, 180);
      });
      window.addEventListener("resize", () => {
        if (!this.selectMenuOpen) return;
        const dw = Math.abs((window.innerWidth || 0) - (this._selectLastWinW || 0));
        const dh = Math.abs((window.innerHeight || 0) - (this._selectLastWinH || 0));
        if (dw > 6 || dh > 6) this.closeCustomSelect(false);
      });
    }

    openCustomSelect(sel) {
      const portal = this.els && this.els.selectPortal;
      if (!portal || !sel || sel.tagName !== "SELECT") return;
      this._activeSelectEl = sel;
      this._selectOpenedAt = Date.now();
      this._selectLastWinW = window.innerWidth || 0;
      this._selectLastWinH = window.innerHeight || 0;
      this.selectMenuOpen = true;
      portal.innerHTML = "";
      const scale = this.getEffectiveZoom ? this.getEffectiveZoom() : 1;
      portal.style.fontSize = `${Math.round(13 * scale * 10) / 10}px`;

      const addOptionRow = (opt) => {
        const row = document.createElement("button");
        row.type = "button";
        const isSel = opt.selected || opt.value === sel.value;
        row.className = "tc-select-opt" + (isSel ? " selected focused" : "") + (opt.disabled ? " disabled" : "");
        row.disabled = !!opt.disabled;
        row.setAttribute("role", "option");
        row.setAttribute("aria-selected", isSel ? "true" : "false");
        row.innerHTML = `<span class="tc-select-opt-lbl">${esc(opt.textContent || opt.label || opt.value)}</span>${isSel ? `<span class="tc-select-opt-chk">✓</span>` : ""}`;
        row.onmouseenter = () => {
          portal.querySelectorAll(".tc-select-opt.focused").forEach((x) => x.classList.remove("focused"));
          if (!opt.disabled) row.classList.add("focused");
        };
        row.onclick = (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          if (opt.disabled) return;
          const prev = sel.value;
          sel.value = opt.value;
          this.closeCustomSelect(true);
          if (sel.value !== prev || opt.value === prev) {
            sel.dispatchEvent(new Event("input", { bubbles: true }));
            sel.dispatchEvent(new Event("change", { bubbles: true }));
          }
        };
        portal.appendChild(row);
      };

      for (const child of Array.from(sel.children)) {
        if (child.tagName === "OPTGROUP") {
          const g = document.createElement("div");
          g.className = "tc-select-grp";
          g.textContent = child.label || "";
          portal.appendChild(g);
          for (const opt of Array.from(child.children)) {
            if (opt.tagName === "OPTION") addOptionRow(opt);
          }
        } else if (child.tagName === "OPTION") {
          addOptionRow(child);
        }
      }

      const rect = sel.getBoundingClientRect();
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 720;
      portal.style.display = "flex";
      portal.style.minWidth = `${Math.max(140, Math.round(rect.width))}px`;
      portal.style.maxWidth = `${Math.min(440, vw - 16)}px`;
      portal.style.left = "0px";
      portal.style.top = "0px";

      const pr = portal.getBoundingClientRect();
      const spaceBelow = vh - rect.bottom - 10;
      const spaceAbove = rect.top - 10;
      const menuH = Math.min(pr.height || 260, 290);
      let top = rect.bottom + 4;
      if (spaceBelow < menuH && spaceAbove > spaceBelow) {
        top = Math.max(8, rect.top - menuH - 4);
      } else {
        top = Math.min(vh - menuH - 8, rect.bottom + 4);
      }
      let left = rect.left;
      const menuW = Math.max(pr.width || rect.width, rect.width);
      if (left + menuW > vw - 8) left = Math.max(8, vw - menuW - 8);
      if (left < 8) left = 8;
      portal.style.left = `${Math.round(left)}px`;
      portal.style.top = `${Math.round(Math.max(8, top))}px`;
      portal.classList.add("open");

      const selRow = portal.querySelector(".tc-select-opt.selected");
      if (selRow) setTimeout(() => { try { selRow.scrollIntoView({ block: "nearest" }); } catch {} }, 0);
      if (NS.Sync && NS.Sync.activeRoomId && !this.modalOpen && !this.settingsOpen) {
        this.forceSyncDockNow();
      }
    }

    closeCustomSelect(restoreFocus = false) {
      const prevSel = this._activeSelectEl;
      if (!this.selectMenuOpen && !prevSel) return;
      this.selectMenuOpen = false;
      this._activeSelectEl = null;
      const portal = this.els && this.els.selectPortal;
      if (portal) {
        portal.classList.remove("open");
        portal.style.display = "none";
        portal.innerHTML = "";
      }
      if (restoreFocus && prevSel && document.body.contains(prevSel)) {
        try { prevSel.focus(); } catch {}
      }
      if (NS.Sync && NS.Sync.activeRoomId && !this.modalOpen && !this.settingsOpen) {
        this.forceSyncDockNow();
      }
    }

    closeModal() {
      const hasOpenClass = !!(this.els && this.els.modalRoot && this.els.modalRoot.classList.contains("open"));
      if (!this.modalOpen && !hasOpenClass) return;
      this.closeCustomSelect(false);
      this.modalOpen = false;
      this.els.modalRoot.classList.remove("open");
      this.els.modalRoot.innerHTML = "";
      NS.Sync.setHotkeysPaused(!!this.settingsOpen);
      this.forceSyncDockNow();
    }

    openManageActivitiesModal(chId) {
      const view = NS.Sync.getChannelView(chId);
      if (!view || !view.isAdmin) return this.toast("Только администратор может настраивать вкладки", "warn");
      const catalog = NS.Activities ? NS.Activities.getCatalog() : [];
      let orderList = Array.isArray(view.activities) ? view.activities.slice() : [];

      const renderList = (box) => {
        const orderedItems = [
          ...orderList.map((id) => catalog.find((c) => c.id === id)).filter(Boolean),
          ...catalog.filter((c) => !orderList.includes(c.id))
        ];
        box.innerHTML = orderedItems.map((it) => {
          const enabled = orderList.includes(it.id);
          const idx = orderList.indexOf(it.id);
          return `
            <div class="tc-act-mng-row ${enabled ? "enabled" : ""}">
              <label style="display:flex;align-items:center;gap:10px;flex:1;cursor:pointer">
                <input type="checkbox" data-act-chk="${esc(it.id)}" ${enabled ? "checked" : ""}/>
                <span style="font-size:20px">${it.icon}</span>
                <div>
                  <div style="font-weight:700;color:#fff;font-size:13px">${esc(it.name)}</div>
                  <div style="font-size:11px;color:var(--tc-text-muted)">${esc(it.desc)}</div>
                </div>
              </label>
              ${enabled ? `
                <div style="display:flex;gap:4px">
                  <button type="button" class="tc-icon-btn" data-act-up="${esc(it.id)}" ${idx <= 0 ? "disabled" : ""} title="Выше / левее">↑</button>
                  <button type="button" class="tc-icon-btn" data-act-dn="${esc(it.id)}" ${idx >= orderList.length - 1 ? "disabled" : ""} title="Ниже / правее">↓</button>
                </div>` : ""}
            </div>
          `;
        }).join("");

        box.querySelectorAll("[data-act-chk]").forEach((chk) => {
          chk.onchange = () => {
            const id = chk.dataset.actChk;
            if (chk.checked) {
              if (!orderList.includes(id)) orderList.push(id);
            } else {
              orderList = orderList.filter((x) => x !== id);
            }
            renderList(box);
          };
        });
        box.querySelectorAll("[data-act-up]").forEach((b) => {
          b.onclick = () => {
            const idx = orderList.indexOf(b.dataset.actUp);
            if (idx > 0) {
              [orderList[idx - 1], orderList[idx]] = [orderList[idx], orderList[idx - 1]];
              renderList(box);
            }
          };
        });
        box.querySelectorAll("[data-act-dn]").forEach((b) => {
          b.onclick = () => {
            const idx = orderList.indexOf(b.dataset.actDn);
            if (idx >= 0 && idx < orderList.length - 1) {
              [orderList[idx + 1], orderList[idx]] = [orderList[idx], orderList[idx + 1]];
              renderList(box);
            }
          };
        });
      };

      const body = `
        <div style="font-size:12px;color:var(--tc-text-muted)">
          Выберите вкладки, которые появятся в верхней части центрального окна у всех участников канала, и задайте их порядок.
        </div>
        <div id="tc-act-mng-list" style="display:flex;flex-direction:column;gap:8px"></div>
      `;
      const foot = `
        <button class="tc-btn tc-btn-ghost" data-m-close>Отмена</button>
        <button id="tc-act-mng-save" class="tc-btn tc-btn-primary">Сохранить</button>
      `;
      this.openModal("Дополнительные вкладки канала", body, foot, (root) => {
        const listBox = root.querySelector("#tc-act-mng-list");
        renderList(listBox);
        root.querySelector("#tc-act-mng-save").onclick = async () => {
          const btn = root.querySelector("#tc-act-mng-save");
          btn.disabled = true;
          try {
            await NS.Sync.setChannelActivities(chId, orderList);
            this.closeModal();
            this.renderStage();
            this.toast("Вкладки канала обновлены", "success");
          } catch (err) {
            btn.disabled = false;
            this.toast((err && err.message) || "Ошибка сохранения", "error");
          }
        };
      });
    }

    openCreateOrJoinModal() {
      const body = `
        <div>
          <label class="tc-field-label">Название нового канала</label>
          <input id="tc-new-ch-name" class="tc-input" placeholder="Например: Игровая, Друзья, Работа" maxlength="48"/>
        </div>
        <div style="display:flex;justify-content:flex-end">
          <button id="tc-btn-create-ch" class="tc-btn tc-btn-primary">Создать канал</button>
        </div>
        <div style="border-top:1px solid var(--tc-border);padding-top:12px">
          <label class="tc-field-label">Или войти по ссылке / коду приглашения</label>
          <input id="tc-join-link" class="tc-input" placeholder="https://telemost.yandex.ru/join#... или хэш"/>
          <div id="tc-join-autofill-hint" class="tc-autofill-hint">Ссылка приглашения обнаружена в буфере обмена и вставлена автоматически</div>
          <div style="margin-top:8px;display:flex;justify-content:flex-end">
            <button id="tc-btn-join-ch" class="tc-btn tc-btn-success">Вступить в канал</button>
          </div>
        </div>
      `;
      this.openModal("Канал Kimerra", body, `<button class="tc-btn tc-btn-ghost" data-m-close>Закрыть</button>`, (root) => {
        const nameIn = root.querySelector("#tc-new-ch-name");
        const joinIn = root.querySelector("#tc-join-link");
        const hintEl = root.querySelector("#tc-join-autofill-hint");
        const joinBtn = root.querySelector("#tc-btn-join-ch");
        setTimeout(() => nameIn.focus(), 40);

        // Auto-detect and fill invite link from clipboard
        NS.Api.nativeClipboardGet().then((clipText) => {
          const clean = String(clipText || "").trim();
          if (clean && NS.Api.isValidInviteLink(clean) && document.body.contains(joinIn) && !joinIn.value.trim()) {
            joinIn.value = clean;
            if (hintEl) hintEl.classList.add("show");
            setTimeout(() => { if (document.body.contains(joinBtn)) joinBtn.focus(); }, 60);
          }
        }).catch(() => {});

        const createFn = async () => {
          const name = nameIn.value.trim();
          if (!name) return this.toast("Введите название канала", "warn");
          const btn = root.querySelector("#tc-btn-create-ch");
          btn.disabled = true;
          try {
            const chat = await NS.Api.createGroupChannel(name, "Канал Kimerra");
            this.closeModal();
            NS.Sync.setActiveChannel(chat.chat_id);
            await NS.Sync.ensureConsoleChat(chat.chat_id).catch(() => {});
            await NS.Sync.createRoom(chat.chat_id, "Основная");
            this.toast(`Канал «${name}» создан!`, "success");
          } catch (err) {
            btn.disabled = false;
            this.toast("Ошибка создания: " + (err.message || err), "error");
          }
        };

        root.querySelector("#tc-btn-create-ch").onclick = createFn;
        nameIn.onkeydown = (e) => { if (e.key === "Enter") createFn(); };

        joinBtn.onclick = async () => {
          const link = joinIn.value.trim();
          if (!link) return this.toast("Вставьте ссылку приглашения", "warn");
          joinBtn.disabled = true;
          try {
            await NS.Sync.joinChannelByInvite(link);
            this.closeModal();
            this.toast("Вы вступили в канал!", "success");
          } catch (err) {
            joinBtn.disabled = false;
            this.toast("Не удалось вступить: " + (err.message || err), "error");
          }
        };
      });
    }

    _mountRoomEmojiPicker(hostEl, initialEmoji, onChange) {
      if (!hostEl) return;
      let current = extractFirstGrapheme(initialEmoji);
      let drawerOpen = false;
      let activeCat = ROOM_EMOJI_CATS[0].id;
      let query = "";

      const render = () => {
        const isCustom = !!current && !ROOM_QUICK_ICONS.includes(current);
        const ql = query.trim().toLowerCase();
        let displayList = [];
        if (ql) {
          const seen = new Set();
          for (const cat of ROOM_EMOJI_CATS) {
            const catMatch = (cat.label + " " + cat.keys).toLowerCase().includes(ql);
            for (const em of cat.list) {
              if ((catMatch || em.includes(ql)) && !seen.has(em)) {
                seen.add(em);
                displayList.push(em);
              }
            }
          }
        } else {
          const found = ROOM_EMOJI_CATS.find((c) => c.id === activeCat) || ROOM_EMOJI_CATS[0];
          displayList = found.list;
        }

        hostEl.innerHTML = `
          <div class="tc-emoji-grid">
            ${ROOM_QUICK_ICONS.map((em) => `<button type="button" class="tc-emoji-pick ${em === current ? "selected" : ""}" data-em="${esc(em)}">${em || ICONS.speaker(15)}</button>`).join("")}
            <button type="button" class="tc-emoji-pick tc-emoji-plus-btn ${drawerOpen || isCustom ? "selected" : ""}" id="tc-emoji-toggle-custom" title="Открыть все эмодзи и системную панель Windows (Win + .)">
              <span>${isCustom ? esc(current) : "➕"}</span>
              <span>Свой</span>
            </button>
          </div>
          ${drawerOpen ? `
            <div class="tc-emoji-drawer" id="tc-emoji-drawer">
              <div class="tc-emoji-custom-row">
                <input id="tc-emoji-custom-in" class="tc-input" style="height:30px;font-size:13px;width:96px;text-align:center" placeholder="Сюда..." value="${esc(current)}" maxlength="16" title="Вставьте любой эмодзи вручную или через Win + ."/>
                <button type="button" id="tc-emoji-win-btn" class="tc-btn tc-btn-primary" style="height:30px;padding:0 10px;font-size:11px;white-space:nowrap" title="Открыть встроенный выбор эмодзи Windows (Win + .)">😀 Все эмодзи Windows</button>
                <input id="tc-emoji-search" class="tc-input" style="height:30px;font-size:12px;flex:1" placeholder="Поиск (огонь, кот...)" value="${esc(query)}"/>
              </div>
              <div class="tc-emoji-cat-tabs tc-scroll">
                ${ROOM_EMOJI_CATS.map((c) => `
                  <button type="button" class="tc-emoji-cat-tab ${!ql && activeCat === c.id ? "active" : ""}" data-ecat="${esc(c.id)}" title="${esc(c.label)}">${c.icon}</button>
                `).join("")}
              </div>
              <div class="tc-emoji-full-grid tc-scroll">
                ${displayList.length === 0
                  ? `<div style="grid-column:1/-1;font-size:12px;color:var(--tc-text-muted);padding:8px 0">Ничего не найдено — вставьте эмодзи через 😀 Windows (Win + .)</div>`
                  : displayList.map((em) => `<button type="button" class="tc-emoji-full-btn ${em === current ? "selected" : ""}" data-full-em="${esc(em)}">${esc(em)}</button>`).join("")}
              </div>
            </div>
          ` : ""}
        `;

        hostEl.querySelectorAll("[data-em]").forEach((b) => {
          b.onclick = () => {
            current = b.dataset.em;
            onChange && onChange(current);
            render();
          };
        });
        const togBtn = hostEl.querySelector("#tc-emoji-toggle-custom");
        if (togBtn) {
          togBtn.onclick = () => {
            drawerOpen = !drawerOpen;
            render();
          };
        }
        if (drawerOpen) {
          const customIn = hostEl.querySelector("#tc-emoji-custom-in");
          const searchIn = hostEl.querySelector("#tc-emoji-search");
          const winBtn = hostEl.querySelector("#tc-emoji-win-btn");
          if (customIn) {
            customIn.oninput = () => {
              const g = extractFirstGrapheme(customIn.value);
              current = g;
              onChange && onChange(current);
              const plusSpan = hostEl.querySelector("#tc-emoji-toggle-custom span");
              if (plusSpan) plusSpan.textContent = current || "➕";
            };
          }
          if (winBtn) {
            winBtn.onclick = () => {
              if (customIn) {
                customIn.value = "";
                customIn.focus();
              }
              NS.Api.nativeOpenEmojiPicker().catch(() => {});
            };
          }
          if (searchIn) {
            searchIn.oninput = () => {
              query = searchIn.value;
              render();
              const s2 = hostEl.querySelector("#tc-emoji-search");
              if (s2) {
                s2.focus();
                s2.selectionStart = s2.selectionEnd = s2.value.length;
              }
            };
          }
          hostEl.querySelectorAll("[data-ecat]").forEach((cb) => {
            cb.onclick = () => {
              activeCat = cb.dataset.ecat;
              query = "";
              render();
            };
          });
          hostEl.querySelectorAll("[data-full-em]").forEach((fb) => {
            fb.onclick = () => {
              current = fb.dataset.fullEm;
              onChange && onChange(current);
              render();
            };
          });
        }
      };

      render();
    }

    openCreateRoomModal(chatId) {
      const view = NS.Sync.getChannelView(chatId);
      if (view.rooms.length >= NS.PROTOCOL.MAX_ROOMS) {
        return this.toast(`Лимит: максимум ${NS.PROTOCOL.MAX_ROOMS} комнат в канале`, "warn");
      }
      let pickedIcon = "";
      const body = `
        <div>
          <label class="tc-field-label">Название комнаты (${view.rooms.length + 1}/${NS.PROTOCOL.MAX_ROOMS})</label>
          <input id="tc-room-name-in" class="tc-input" placeholder="Например: Игровая, Стрим, Чилл" maxlength="40"/>
        </div>
        <div>
          <label class="tc-field-label">Значок комнаты</label>
          <div id="tc-room-emoji-host"></div>
        </div>
      `;
      const foot = `
        <button class="tc-btn tc-btn-ghost" data-m-close>Отмена</button>
        <button id="tc-room-create-ok" class="tc-btn tc-btn-primary">Создать</button>
      `;
      this.openModal("Создать голосовую комнату", body, foot, (root) => {
        const inp = root.querySelector("#tc-room-name-in");
        inp.value = `Комната ${view.rooms.length + 1}`;
        setTimeout(() => { inp.focus(); inp.select(); }, 40);
        this._mountRoomEmojiPicker(root.querySelector("#tc-room-emoji-host"), pickedIcon, (em) => { pickedIcon = em; });
        const submit = async () => {
          try {
            await NS.Sync.createRoom(chatId, inp.value, pickedIcon);
            this.closeModal();
            this.toast("Комната создана", "success");
          } catch (err) {
            this.toast(err.message || "Ошибка создания комнаты", "error");
          }
        };
        root.querySelector("#tc-room-create-ok").onclick = submit;
        inp.onkeydown = (e) => { if (e.key === "Enter") submit(); };
      });
    }

    openRenameRoomModal(chatId, room) {
      let pickedIcon = room.icon || "";
      const body = `
        <div>
          <label class="tc-field-label">Новое название комнаты</label>
          <input id="tc-room-ren-in" class="tc-input" value="${esc(room.name)}" maxlength="40"/>
        </div>
        <div>
          <label class="tc-field-label">Значок комнаты</label>
          <div id="tc-room-emoji-host"></div>
        </div>
      `;
      const foot = `
        <button class="tc-btn tc-btn-ghost" data-m-close>Отмена</button>
        <button id="tc-room-ren-ok" class="tc-btn tc-btn-primary">Сохранить</button>
      `;
      this.openModal("Изменить комнату", body, foot, (root) => {
        const inp = root.querySelector("#tc-room-ren-in");
        setTimeout(() => { inp.focus(); inp.select(); }, 40);
        this._mountRoomEmojiPicker(root.querySelector("#tc-room-emoji-host"), pickedIcon, (em) => { pickedIcon = em; });
        const submit = async () => {
          if (!inp.value.trim()) return;
          await NS.Sync.renameRoom(chatId, room.id, inp.value, pickedIcon);
          this.closeModal();
          this.toast("Комната обновлена", "success");
        };
        root.querySelector("#tc-room-ren-ok").onclick = submit;
        inp.onkeydown = (e) => { if (e.key === "Enter") submit(); };
      });
    }

    openRoomIconModal(chatId, room) {
      let pickedIcon = room.icon || "";
      const body = `
        <div>
          <label class="tc-field-label">Выберите значок для комнаты «${esc(room.name)}»</label>
          <div id="tc-room-emoji-host"></div>
        </div>
      `;
      const foot = `
        <button class="tc-btn tc-btn-ghost" data-m-close>Отмена</button>
        <button id="tc-room-icon-ok" class="tc-btn tc-btn-primary">Сохранить</button>
      `;
      this.openModal("Значок комнаты", body, foot, (root) => {
        this._mountRoomEmojiPicker(root.querySelector("#tc-room-emoji-host"), pickedIcon, (em) => { pickedIcon = em; });
        root.querySelector("#tc-room-icon-ok").onclick = async () => {
          await NS.Sync.setRoomIcon(chatId, room.id, pickedIcon);
          this.closeModal();
          this.toast("Значок комнаты обновлён", "success");
        };
      });
    }

    openRoleAssignModal(chatId, targetGuid) {
      const dName = NS.Sync.getDisplayName(chatId, targetGuid);
      const colors = ["#23a55a", "#eb459e", "#f0b232", "#00a8fc", "#da373c", "#9b59b6"];
      let pickedColor = colors[0];
      const renderBody = (root) => {
        const view = NS.Sync.getChannelView(chatId);
        const curRid = (view.memberRoles && view.memberRoles[targetGuid]) || "";
        const customRoles = Array.isArray(view.customRoles) ? view.customRoles : [];
        const wrap = root.querySelector(".tc-modal-body");
        wrap.innerHTML = `
          <div style="font-size:13px;color:var(--tc-text-secondary)">
            Выдача роли для <strong>${esc(dName)}</strong> на канале (видна всем участникам):
          </div>
          <div style="display:flex;flex-direction:column;gap:6px">
            <button type="button" class="tc-btn ${curRid === "moder" ? "tc-btn-primary" : "tc-btn-ghost"}" style="justify-content:space-between" data-role-set="moder">
              <span><b>Модер</b> <span style="font-size:11px;opacity:0.8">• ник, аватар и мьют участников</span></span>
              ${curRid === "moder" ? "✓" : ""}
            </button>
            ${customRoles.map((cr) => `
              <div style="display:flex;gap:6px">
                <button type="button" class="tc-btn ${curRid === cr.id ? "tc-btn-primary" : "tc-btn-ghost"}" style="flex:1;justify-content:space-between" data-role-set="${esc(cr.id)}">
                  <span style="display:flex;align-items:center;gap:8px">
                    <span class="tc-role-pill" style="color:${esc(cr.color || "#23a55a")}">${esc(cr.name)}</span>
                  </span>
                  ${curRid === cr.id ? "✓" : ""}
                </button>
                <button type="button" class="tc-btn tc-btn-danger" style="width:36px;padding:0" data-role-del="${esc(cr.id)}" title="Удалить роль из списка">×</button>
              </div>
            `).join("")}
            ${curRid ? `<button type="button" class="tc-btn tc-btn-ghost" data-role-set="">Снять роль (обычный участник)</button>` : ""}
          </div>
          <div style="border-top:1px solid var(--tc-border);padding-top:12px;display:flex;flex-direction:column;gap:8px">
            <label class="tc-field-label">Своя роль (добавить в список)</label>
            <div style="display:flex;gap:6px">
              <input id="tc-cr-name" class="tc-input" placeholder="Например: VIP, Кланлидер, Стример" maxlength="24" style="flex:1"/>
              <button type="button" id="tc-cr-add" class="tc-btn tc-btn-success">Создать</button>
            </div>
            <div class="tc-accent-row">
              ${colors.map((c) => `<button type="button" class="tc-accent-swatch ${c === pickedColor ? "active" : ""}" style="background:${c}" data-cr-col="${c}"></button>`).join("")}
            </div>
          </div>
        `;
        wrap.querySelectorAll("[data-role-set]").forEach((b) => {
          b.onclick = async () => {
            await NS.Sync.assignMemberRole(chatId, targetGuid, b.dataset.roleSet || null);
            this.closeModal();
            this.toast("Роль обновлена для всех участников", "success");
          };
        });
        wrap.querySelectorAll("[data-role-del]").forEach((b) => {
          b.onclick = async () => {
            await NS.Sync.deleteCustomRole(chatId, b.dataset.roleDel);
            renderBody(root);
            this.toast("Роль удалена из списка", "info");
          };
        });
        wrap.querySelectorAll("[data-cr-col]").forEach((b) => {
          b.onclick = () => {
            pickedColor = b.dataset.crCol;
            wrap.querySelectorAll("[data-cr-col]").forEach((x) => x.classList.remove("active"));
            b.classList.add("active");
          };
        });
        wrap.querySelector("#tc-cr-add").onclick = async () => {
          const nm = wrap.querySelector("#tc-cr-name").value.trim();
          if (!nm) return this.toast("Введите название роли", "warn");
          const created = await NS.Sync.createCustomRole(chatId, nm, pickedColor);
          await NS.Sync.assignMemberRole(chatId, targetGuid, created.id);
          renderBody(root);
          this.toast(`Роль «${nm}» создана и назначена`, "success");
        };
      };
      this.openModal("Выдать роль", "<div></div>", `<button class="tc-btn tc-btn-ghost" data-m-close>Закрыть</button>`, (root) => renderBody(root));
    }

    openNicknameModal(chatId, targetGuid) {
      const view = NS.Sync.getChannelView(chatId);
      const curr = (view.nicks && view.nicks[targetGuid]) || "";
      const u = NS.Api.getUser(targetGuid);
      const baseName = (u && (u.display_name || u.nickname)) || "Участник";
      const body = `
        <div>
          <label class="tc-field-label">Никнейм для «${esc(baseName)}» на этом канале</label>
          <input id="tc-nick-in" class="tc-input" value="${esc(curr)}" placeholder="${esc(baseName)} (оставьте пустым для сброса)" maxlength="32"/>
        </div>
      `;
      const foot = `
        <button class="tc-btn tc-btn-ghost" data-m-close>Отмена</button>
        <button id="tc-nick-ok" class="tc-btn tc-btn-primary">Сохранить</button>
      `;
      this.openModal("Изменить никнейм", body, foot, (root) => {
        const inp = root.querySelector("#tc-nick-in");
        setTimeout(() => { inp.focus(); inp.select(); }, 40);
        const submit = async () => {
          await NS.Sync.setMemberNickname(chatId, targetGuid, inp.value);
          this.closeModal();
          this.toast("Никнейм обновлён для всех участников", "success");
        };
        root.querySelector("#tc-nick-ok").onclick = submit;
        inp.onkeydown = (e) => { if (e.key === "Enter") submit(); };
      });
    }

    openChannelSettingsModal(chatId) {
      const view = NS.Sync.getChannelView(chatId);
      let selectedAvatar = NS.Sync.getChannelAvatarUrl(chatId) || "";
      let avatarDirty = false;
      let pendingAvatarSrc = null;

      const renderPreview = (el, src) => {
        if (!el) return;
        el.innerHTML = src ? `<img src="${esc(src)}" alt=""/>` : esc(initials((view.chat && view.chat.name) || "K"));
      };

      const chFeats = NS.Sync.getChannelFeatures(chatId);
      const curActs = Array.isArray(view.activities) ? view.activities.slice() : [];
      const actCatalog = (NS.Activities && typeof NS.Activities.getCatalog === "function")
        ? NS.Activities.getCatalog()
        : [
            { id: "whiteboard", icon: "🎨", name: "Whiteboard" },
            { id: "cinema", icon: "🎬", name: "Кинотеатр" },
            { id: "dj", icon: "🎧", name: "Диджей" }
          ];

      const body = `
        <div>
          <label class="tc-field-label">Аватарка канала</label>
          <div style="font-size:11px;color:var(--tc-text-muted);margin:-2px 0 8px">Синхронизирована с аватаркой чата Яндекс Телемоста</div>
          <div class="tc-av-editor">
            <div class="tc-av-preview-wrap" id="tc-chs-av-prev">
              ${selectedAvatar ? `<img src="${esc(selectedAvatar)}" alt=""/>` : esc(initials((view.chat && view.chat.name) || "K"))}
            </div>
            <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:8px">
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button type="button" id="tc-chs-av-pick" class="tc-btn tc-btn-primary" style="height:30px;padding:0 12px;font-size:12px">Загрузить фото</button>
                <button type="button" id="tc-chs-av-clear" class="tc-btn tc-btn-ghost" style="height:30px;padding:0 12px;font-size:12px">Сбросить</button>
                <button type="button" id="tc-chs-open-native" class="tc-btn tc-btn-ghost" style="height:30px;padding:0 10px;font-size:12px">⚙️ Настройки чата</button>
              </div>
              <input id="tc-chs-av-file" type="file" accept="image/*" style="display:none"/>
              <input id="tc-chs-av-url" class="tc-input" style="height:32px;font-size:12px" placeholder="Или вставьте URL картинки (https://...)" value=""/>
            </div>
          </div>
        </div>
        <div>
          <label class="tc-field-label">Название канала</label>
          <input id="tc-chs-name" class="tc-input" value="${esc((view.chat && view.chat.name) || "")}" maxlength="48"/>
        </div>
        <div>
          <label class="tc-field-label">Описание</label>
          <input id="tc-chs-desc" class="tc-input" value="${esc((view.chat && view.chat.description) || "")}" maxlength="120"/>
        </div>
        ${view.isAdmin ? `
          <div class="tc-chs-section">
            <label class="tc-field-label" style="margin-bottom:6px">Глобальные возможности канала</label>
            <div class="tc-chs-toggles">
              <label class="tc-chs-toggle-row">
                <div>
                  <div class="tc-chs-toggle-title">🔔 Разрешить типы (Tips)</div>
                  <div class="tc-chs-toggle-desc">Отключение скрывает пункт «Типнуть» из меню и блокирует сигналы</div>
                </div>
                <span class="tc-switch tc-switch-blurple"><input id="tc-chs-f-tips" type="checkbox" ${chFeats.allowTips !== false ? "checked" : ""}/><span class="tc-switch-slider"></span></span>
              </label>
              <label class="tc-chs-toggle-row">
                <div>
                  <div class="tc-chs-toggle-title">👉 Разрешить тычки (Poke)</div>
                  <div class="tc-chs-toggle-desc">Всплывающие сообщения и эмодзи поверх экрана</div>
                </div>
                <span class="tc-switch tc-switch-blurple"><input id="tc-chs-f-pokes" type="checkbox" ${chFeats.allowPokes !== false ? "checked" : ""}/><span class="tc-switch-slider"></span></span>
              </label>
              <label class="tc-chs-toggle-row">
                <div>
                  <div class="tc-chs-toggle-title">🎙 Разрешить рацию (Whisper)</div>
                  <div class="tc-chs-toggle-desc">Личное голосовое обращение по клавише в комнате</div>
                </div>
                <span class="tc-switch tc-switch-blurple"><input id="tc-chs-f-whisper" type="checkbox" ${chFeats.allowWhisper !== false ? "checked" : ""}/><span class="tc-switch-slider"></span></span>
              </label>
              <label class="tc-chs-toggle-row">
                <div>
                  <div class="tc-chs-toggle-title">🏷 Разрешить роли</div>
                  <div class="tc-chs-toggle-desc">Отображение ролей и пункт «Выдать роль» в контекстном меню</div>
                </div>
                <span class="tc-switch tc-switch-blurple"><input id="tc-chs-f-roles" type="checkbox" ${chFeats.allowRoles !== false ? "checked" : ""}/><span class="tc-switch-slider"></span></span>
              </label>
              <label class="tc-chs-toggle-row">
                <div>
                  <div class="tc-chs-toggle-title">🔊 Уведомления канала</div>
                  <div class="tc-chs-toggle-desc">Звуки входа/выхода из комнаты, запуска стрима и плашки входа</div>
                </div>
                <span class="tc-switch tc-switch-blurple"><input id="tc-chs-f-notifs" type="checkbox" ${chFeats.allowNotifications !== false ? "checked" : ""}/><span class="tc-switch-slider"></span></span>
              </label>
            </div>
          </div>
          <div class="tc-chs-section">
            <label class="tc-field-label" style="margin-bottom:6px">Верхние вкладки канала</label>
            <div class="tc-chs-toggles">
              ${actCatalog.map((it) => `
                <label class="tc-chs-toggle-row">
                  <div>
                    <div class="tc-chs-toggle-title">${it.icon} ${esc(it.name)}</div>
                  </div>
                  <span class="tc-switch tc-switch-blurple"><input type="checkbox" data-chs-act="${esc(it.id)}" ${curActs.includes(it.id) ? "checked" : ""}/><span class="tc-switch-slider"></span></span>
                </label>
              `).join("")}
            </div>
          </div>
          <div style="margin-top:6px;padding-top:12px;border-top:1px solid rgba(218,55,60,0.3);display:flex;align-items:center;justify-content:space-between;gap:12px">
            <div>
              <div style="font-size:12px;font-weight:700;color:#f26b6e">Опасная зона</div>
              <div style="font-size:11px;color:var(--tc-text-muted)">Удаляет канал, все комнаты и консоль для всех участников</div>
            </div>
            <button type="button" id="tc-chs-delete-ch" class="tc-btn tc-btn-danger" style="height:30px;padding:0 12px;font-size:12px;flex-shrink:0">🗑️ Удалить канал</button>
          </div>
        ` : ""}
      `;
      const foot = `
        <button class="tc-btn tc-btn-ghost" data-m-close>Отмена</button>
        <button id="tc-chs-ok" class="tc-btn tc-btn-primary">Сохранить</button>
      `;
      this.openModal("Настройки канала", body, foot, (root) => {
        const prevEl = root.querySelector("#tc-chs-av-prev");
        const fileIn = root.querySelector("#tc-chs-av-file");
        const urlIn = root.querySelector("#tc-chs-av-url");
        const okBtn = root.querySelector("#tc-chs-ok");

        root.querySelector("#tc-chs-av-pick").onclick = () => fileIn.click();
        fileIn.onchange = async () => {
          const f = fileIn.files && fileIn.files[0];
          if (!f) return;
          try {
            const previewUrl = await NS.Api.prepareAvatarDataUrl(f, 96);
            selectedAvatar = previewUrl;
            pendingAvatarSrc = f;
            avatarDirty = true;
            urlIn.value = "";
            renderPreview(prevEl, selectedAvatar);
          } catch (err) {
            this.toast("Не удалось прочитать изображение", "error");
          }
        };
        urlIn.oninput = () => {
          const val = urlIn.value.trim();
          pendingAvatarSrc = val || null;
          avatarDirty = true;
          if (val && /^https?:\/\//i.test(val)) {
            NS.Api.nativeFetchImage(val).then((r) => {
              if (r && r.ok && r.dataUrl && urlIn.value.trim() === val) {
                selectedAvatar = r.dataUrl;
                renderPreview(prevEl, selectedAvatar);
              }
            }).catch(() => {});
          }
        };
        root.querySelector("#tc-chs-av-clear").onclick = () => {
          selectedAvatar = "";
          pendingAvatarSrc = null;
          avatarDirty = true;
          urlIn.value = "";
          fileIn.value = "";
          renderPreview(prevEl, "");
        };
        const openNatBtn = root.querySelector("#tc-chs-open-native");
        if (openNatBtn) {
          openNatBtn.onclick = () => {
            this.closeModal();
            NS.Api.openNativeChatSettings(chatId);
          };
        }

        const delChBtn = root.querySelector("#tc-chs-delete-ch");
        if (delChBtn) {
          delChBtn.onclick = () => this.openDeleteChannelConfirmModal(chatId);
        }

        okBtn.onclick = async () => {
          const name = root.querySelector("#tc-chs-name").value.trim();
          const description = root.querySelector("#tc-chs-desc").value.trim();
          okBtn.disabled = true;
          okBtn.textContent = "Сохранение...";
          try {
            await NS.Sync.updateChannelStyle(chatId, { name, description });
            if (view.isAdmin) {
              const nextFeatures = {
                allowTips: !!root.querySelector("#tc-chs-f-tips")?.checked,
                allowPokes: !!root.querySelector("#tc-chs-f-pokes")?.checked,
                allowWhisper: !!root.querySelector("#tc-chs-f-whisper")?.checked,
                allowRoles: !!root.querySelector("#tc-chs-f-roles")?.checked,
                allowNotifications: !!root.querySelector("#tc-chs-f-notifs")?.checked
              };
              const checkedSet = new Set();
              root.querySelectorAll("[data-chs-act]").forEach((el) => {
                if (el.checked && el.dataset.chsAct) checkedSet.add(el.dataset.chsAct);
              });
              const prevActs = Array.isArray(view.activities) ? view.activities : [];
              const nextActs = prevActs.filter((id) => checkedSet.has(id));
              for (const id of checkedSet) {
                if (!nextActs.includes(id)) nextActs.push(id);
              }
              await NS.Sync.setChannelFeatures(chatId, nextFeatures, nextActs);
            }
            if (avatarDirty) {
              const avSrc = pendingAvatarSrc || (urlIn.value.trim() || null);
              await NS.Sync.setChannelAvatar(chatId, avSrc);
            }
            this.closeModal();
            this.render();
            this.toast("Настройки канала сохранены", "success");
          } catch (err) {
            okBtn.disabled = false;
            okBtn.textContent = "Сохранить";
            this.toast((err && err.message) || "Ошибка сохранения настроек", "error");
          }
        };
      });
    }

    openMemberAvatarModal(chatId, targetGuid) {
      const view = NS.Sync.getChannelView(chatId);
      const u = NS.Api.getUser(targetGuid);
      const dName = NS.Sync.getDisplayName(chatId, targetGuid);
      let currentUrl = NS.Sync.getMemberAvatarUrl(chatId, targetGuid) || "";
      let pendingSrc = null;
      let dirty = false;

      const renderPrev = (el, url) => {
        if (!el) return;
        if (url) {
          el.innerHTML = `<img src="${esc(url)}" alt=""/>`;
        } else {
          el.innerHTML = avatarHtml(u, dName, "tc-avatar-lg");
        }
      };

      const body = `
        <div style="font-size:13px;color:var(--tc-text-secondary)">
          Аватарка для участника <strong>${esc(dName)}</strong> на канале (видна всем с Kimerra).
        </div>
        <div class="tc-av-editor">
          <div class="tc-av-preview-wrap" id="tc-mav-prev"></div>
          <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:8px">
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button type="button" id="tc-mav-pick" class="tc-btn tc-btn-primary" style="height:30px;padding:0 12px;font-size:12px">Выбрать файл</button>
              <button type="button" id="tc-mav-reset" class="tc-btn tc-btn-ghost" style="height:30px;padding:0 12px;font-size:12px">Сбросить</button>
            </div>
            <input id="tc-mav-file" type="file" accept="image/*" style="display:none"/>
            <input id="tc-mav-url" class="tc-input" style="height:32px;font-size:12px" placeholder="Или вставьте ссылку на фото (https://...)" value=""/>
          </div>
        </div>
      `;
      const foot = `
        <button class="tc-btn tc-btn-ghost" data-m-close>Отмена</button>
        <button id="tc-mav-ok" class="tc-btn tc-btn-primary">Сохранить для всех</button>
      `;
      this.openModal("Аватарка участника", body, foot, (root) => {
        const prevEl = root.querySelector("#tc-mav-prev");
        const fileIn = root.querySelector("#tc-mav-file");
        const urlIn = root.querySelector("#tc-mav-url");
        const okBtn = root.querySelector("#tc-mav-ok");
        renderPrev(prevEl, currentUrl);

        root.querySelector("#tc-mav-pick").onclick = () => fileIn.click();
        fileIn.onchange = async () => {
          const f = fileIn.files && fileIn.files[0];
          if (!f) return;
          try {
            const previewUrl = await NS.Api.prepareAvatarDataUrl(f, 96);
            pendingSrc = previewUrl;
            dirty = true;
            urlIn.value = "";
            renderPrev(prevEl, previewUrl);
          } catch (err) {
            this.toast("Не удалось обработать изображение", "error");
          }
        };
        urlIn.oninput = () => {
          const val = urlIn.value.trim();
          pendingSrc = val || null;
          dirty = true;
          if (val && /^https?:\/\//i.test(val)) {
            NS.Api.nativeFetchImage(val).then((r) => {
              if (r && r.ok && r.dataUrl && urlIn.value.trim() === val) {
                renderPrev(prevEl, r.dataUrl);
              }
            }).catch(() => {});
          }
        };
        root.querySelector("#tc-mav-reset").onclick = async () => {
          okBtn.disabled = true;
          try {
            await NS.Sync.setMemberAvatar(chatId, targetGuid, null);
            this.closeModal();
            this.toast("Аватарка участника сброшена", "info");
          } catch (err) {
            okBtn.disabled = false;
            this.toast((err && err.message) || "Ошибка сброса", "error");
          }
        };
        okBtn.onclick = async () => {
          if (!dirty && !urlIn.value.trim()) {
            this.closeModal();
            return;
          }
          okBtn.disabled = true;
          okBtn.textContent = "Применяю...";
          try {
            const src = pendingSrc || (urlIn.value.trim() || null);
            await NS.Sync.setMemberAvatar(chatId, targetGuid, src);
            this.closeModal();
            this.toast("Аватарка участника обновлена для всех", "success");
          } catch (err) {
            okBtn.disabled = false;
            okBtn.textContent = "Сохранить для всех";
            this.toast((err && err.message) || "Ошибка загрузки аватарки", "error");
          }
        };
      });
    }

    async openStreamPickerModal() {
      const prefs = (NS.HdRtc && NS.HdRtc.prefs) || {
        streamMode: "hd", sourceId: "", preset: "qhd60", fps: 60, bitrate: 15000, codec: "H264", meshcast: false, contentHint: "motion", audio: true, showCursor: true,
        interactiveAccess: "request", interactiveQuality: "balanced", interactiveKeyboard: true, interactiveBlockDangerous: true, interactiveShowCursor: true, interactiveClipboard: false
      };
      const hdP = (NS.HdRtc && typeof NS.HdRtc.getEnginePrefs === "function") ? NS.HdRtc.getEnginePrefs("hd") : prefs;
      const intP = (NS.HdRtc && typeof NS.HdRtc.getEnginePrefs === "function") ? NS.HdRtc.getEnginePrefs("interactive") : prefs;
      const defEng = prefs.defaultEngine || prefs.streamMode || "hd";
      let activeMode = defEng === "telemost" ? "telemost" : (defEng === "interactive" ? "interactive" : "hd");
      let sources = [];
      try {
        const res = await NS.Api.nativeHdSources();
        if (res && Array.isArray(res.sources)) sources = res.sources;
      } catch {}
      let selectedSourceId = (prefs.sourceId && sources.some((s) => s.id === prefs.sourceId))
        ? prefs.sourceId
        : (sources[0]?.id || "mon:0");

      const saveLive = (patch) => {
        if (NS.HdRtc) NS.HdRtc.updatePrefs(patch);
      };

      const codecCur = (hdP.codec && hdP.codec !== "auto") ? hdP.codec : "H264";
      const defBr = Math.max(4000, Math.min(80000, parseInt(hdP.bitrate, 10) || 15000));
      const intAcc = intP.accessMode || prefs.interactiveAccess || "request";
      const intQual = intP.quality || prefs.interactiveQuality || "balanced";
      const intKb = intP.allowKeyboard !== false;
      const intSafe = intP.blockDangerousKeys !== false;
      const intRCurs = intP.showRemoteCursor !== false;
      const intClip = !!intP.allowClipboard;
      const intAud = intP.audio !== false;

      const renderSrcGrid = (gridId) => `
        <div id="${gridId}" class="tc-src-grid-3 tc-scroll">
          ${sources.length === 0
            ? `<div style="grid-column:1/-1;font-size:12px;color:var(--tc-text-muted)">Основной экран будет выбран автоматически</div>`
            : sources.slice(0, 9).map((s) => `
                <button type="button" class="tc-src-card ${s.id === selectedSourceId ? "selected" : ""}" data-src-id="${esc(s.id)}">
                  ${s.thumb ? `<img class="tc-src-thumb" src="${esc(s.thumb)}" alt=""/>` : `<div class="tc-src-thumb"></div>`}
                  <div class="tc-src-name">${s.kind === "monitor" ? "🖥️" : "▭"} ${esc(s.name)}</div>
                </button>
              `).join("")}
        </div>
      `;

      const body = `
        <div class="tc-stream-mode-tabs">
          <button type="button" class="tc-stream-mode-tab ${activeMode === "hd" ? "active" : ""}" data-st-mode="hd">
            <span style="display:flex;align-items:center;gap:7px">
              <span>Kimerra HD / 2K 60 FPS</span>
              <span class="tc-live-pill vdo">PRO</span>
            </span>
            <span class="tc-help-tip" title="Высокобитрейтный захват экрана (DXGI CBR) до 2K 60 FPS с Pro Audio Stereo и живым превью прямо внутри окна Kimerra.">?</span>
          </button>
          <button type="button" class="tc-stream-mode-tab ${activeMode === "interactive" ? "active" : ""}" data-st-mode="interactive">
            <span style="display:flex;align-items:center;gap:7px">
              <span>Kimerra Interactive</span>
              <span class="tc-live-pill vdo">CTRL</span>
            </span>
            <span class="tc-help-tip" title="Интерактивный стрим на базе архитектуры RustDesk: зрители могут кликать и управлять экраном прямо внутри трансляции (по запросу или сразу).">?</span>
          </button>
          <button type="button" class="tc-stream-mode-tab ${activeMode === "telemost" ? "active" : ""}" data-st-mode="telemost">
            <span style="display:flex;align-items:center;gap:7px">
              <span>Телемост (Стандарт)</span>
              <span class="tc-live-pill">LIVE</span>
            </span>
            <span class="tc-help-tip" title="Встроенная демонстрация экрана самого Яндекс Телемоста. Видна всем, включая участников в браузере без Kimerra (ограничена сервером до 30 FPS).">?</span>
          </button>
        </div>

        <div id="tc-st-hd-pane" style="display:${activeMode === "hd" ? "flex" : "none"};flex-direction:column;gap:10px">
          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px">
              <label class="tc-field-label" style="margin:0">Выберите экран или окно</label>
              <span class="tc-help-tip" title="Выберите монитор или конкретное окно приложения для трансляции">?</span>
            </div>
            ${renderSrcGrid("tc-st-src-grid")}
          </div>

          <div style="display:grid;grid-template-columns:1.2fr 0.7fr 0.9fr 1.1fr;gap:8px">
            <div>
              <label class="tc-field-label">Разрешение</label>
              <select id="tc-st-preset" class="tc-input" style="height:32px;font-size:12px;padding:0 8px">
                <option value="hd60" ${hdP.preset === "hd60" ? "selected" : ""}>HD 720p</option>
                <option value="fhd60" ${hdP.preset === "fhd60" ? "selected" : ""}>FullHD 1080p</option>
                <option value="qhd60" ${hdP.preset === "qhd60" || !hdP.preset ? "selected" : ""}>2K 1440p</option>
                <option value="native60" ${hdP.preset === "native60" ? "selected" : ""}>Нативное (Макс. качество)</option>
              </select>
            </div>
            <div>
              <label class="tc-field-label">FPS</label>
              <select id="tc-st-fps" class="tc-input" style="height:32px;font-size:12px;padding:0 8px">
                <option value="60" ${Number(hdP.fps) !== 30 ? "selected" : ""}>60</option>
                <option value="30" ${Number(hdP.fps) === 30 ? "selected" : ""}>30</option>
              </select>
            </div>
            <div>
              <label class="tc-field-label">Кодек</label>
              <select id="tc-st-codec" class="tc-input" style="height:32px;font-size:12px;padding:0 8px">
                <option value="H264" ${codecCur === "H264" ? "selected" : ""}>H.264</option>
                <option value="VP9" ${codecCur === "VP9" ? "selected" : ""}>VP9</option>
                <option value="AV1" ${codecCur === "AV1" ? "selected" : ""}>AV1</option>
                <option value="auto" ${hdP.codec === "auto" ? "selected" : ""}>Авто</option>
              </select>
            </div>
            <div>
              <label class="tc-field-label">Режим <span class="tc-help-tip" title="Плавность сохраняет 60 FPS в играх; Чёткость сохраняет резкость мелкого текста и кода">?</span></label>
              <select id="tc-st-hint" class="tc-input" style="height:32px;font-size:12px;padding:0 8px">
                <option value="motion" ${hdP.contentHint !== "detail" ? "selected" : ""}>Плавность (Игры)</option>
                <option value="detail" ${hdP.contentHint === "detail" ? "selected" : ""}>Чёткость (Текст)</option>
              </select>
            </div>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;padding-top:2px">
            <div style="flex:1;min-width:190px">
              <label class="tc-field-label" style="margin-bottom:3px">Битрейт: <span id="tc-st-br-lbl">${Math.round(defBr / 1000)}</span> Мбит/с</label>
              <input id="tc-st-br" type="range" min="4000" max="80000" step="1000" value="${defBr}" style="width:100%"/>
            </div>
            <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--tc-text-primary);cursor:pointer;white-space:nowrap">
              <input id="tc-st-audio" type="checkbox" ${hdP.audio !== false ? "checked" : ""}/>
              <span>Звук (Pro Stereo)</span>
            </label>
            <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--tc-text-primary);cursor:pointer;white-space:nowrap">
              <input id="tc-st-cursor" type="checkbox" ${hdP.showCursor !== false ? "checked" : ""}/>
              <span>Курсор</span>
            </label>
          </div>
        </div>

        <div id="tc-st-int-pane" style="display:${activeMode === "interactive" ? "flex" : "none"};flex-direction:column;gap:10px">
          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px">
              <label class="tc-field-label" style="margin:0">Выберите экран или окно для управления</label>
              <span class="tc-help-tip" title="Зритель сможет нажимать и взаимодействовать в границах выбранного экрана или окна">?</span>
            </div>
            ${renderSrcGrid("tc-int-src-grid")}
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
            <div>
              <label class="tc-field-label">Режим доступа при старте</label>
              <select id="tc-int-access" class="tc-input" style="height:34px;font-size:12px;padding:0 8px">
                <option value="request" ${intAcc === "request" ? "selected" : ""}>По запросу (рекомендуется)</option>
                <option value="open" ${intAcc === "open" ? "selected" : ""}>Сразу с управлением</option>
                <option value="view_only" ${intAcc === "view_only" ? "selected" : ""}>Только просмотр</option>
              </select>
            </div>
            <div>
              <label class="tc-field-label">Качество и задержка</label>
              <select id="tc-int-quality" class="tc-input" style="height:34px;font-size:12px;padding:0 8px">
                <option value="native" ${intQual === "native" ? "selected" : ""}>Нативное (Макс. качество • VBR до 50+ Мбит/с)</option>
                <option value="best" ${intQual === "best" ? "selected" : ""}>Лучшее (2K • 22 Мбит/с • Чёткость)</option>
                <option value="balanced" ${intQual === "balanced" ? "selected" : ""}>Баланс (FullHD • 14 Мбит/с • 60 FPS)</option>
                <option value="low_latency" ${intQual === "low_latency" ? "selected" : ""}>Минимальная задержка (720p • 60 FPS)</option>
              </select>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;padding-top:2px">
            <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--tc-text-primary);cursor:pointer">
              <input id="tc-int-kb" type="checkbox" ${intKb ? "checked" : ""}/>
              <span>Разрешить ввод с клавиатуры</span>
            </label>
            <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--tc-text-primary);cursor:pointer">
              <input id="tc-int-safekeys" type="checkbox" ${intSafe ? "checked" : ""}/>
              <span>Блок опасных (Alt+F4 / Win+R)</span>
            </label>
            <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--tc-text-primary);cursor:pointer">
              <input id="tc-int-rcursor" type="checkbox" ${intRCurs ? "checked" : ""}/>
              <span>Показывать курсор зрителя</span>
            </label>
            <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--tc-text-primary);cursor:pointer">
              <input id="tc-int-clip" type="checkbox" ${intClip ? "checked" : ""}/>
              <span>Общий буфер обмена</span>
            </label>
            <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--tc-text-primary);cursor:pointer">
              <input id="tc-int-audio" type="checkbox" ${intAud ? "checked" : ""}/>
              <span>Звук системы</span>
            </label>
          </div>
        </div>

        <div id="tc-st-tm-pane" style="display:${activeMode === "telemost" ? "flex" : "none"};flex-direction:column;gap:8px;padding:10px 12px;border-radius:8px;background:rgba(0,0,0,0.22);border:1px solid var(--tc-border)">
          <div style="font-size:13px;color:var(--tc-text-primary);font-weight:600">
            Будет открыт стандартный выбор экрана Яндекс Телемоста.
          </div>
          <div style="font-size:12px;color:var(--tc-text-muted)">
            Подходит, если в комнате есть зрители в обычном браузере. Рядом с вашим ником загорится красный значок LIVE.
          </div>
        </div>
      `;
      const foot = `
        <button class="tc-btn tc-btn-ghost" data-m-close>Отмена</button>
        <button id="tc-st-launch" class="tc-btn tc-btn-primary">Запустить стрим</button>
      `;
      this.openModal("Демонстрация экрана", body, foot, (root) => {
        const launchBtn = root.querySelector("#tc-st-launch");
        const hdPane = root.querySelector("#tc-st-hd-pane");
        const intPane = root.querySelector("#tc-st-int-pane");
        const tmPane = root.querySelector("#tc-st-tm-pane");

        const presetIn = root.querySelector("#tc-st-preset");
        const fpsIn = root.querySelector("#tc-st-fps");
        const codecIn = root.querySelector("#tc-st-codec");
        const hintIn = root.querySelector("#tc-st-hint");
        const brIn = root.querySelector("#tc-st-br");
        const brLbl = root.querySelector("#tc-st-br-lbl");
        const audioIn = root.querySelector("#tc-st-audio");
        const cursorIn = root.querySelector("#tc-st-cursor");

        const intAccIn = root.querySelector("#tc-int-access");
        const intQualIn = root.querySelector("#tc-int-quality");
        const intKbIn = root.querySelector("#tc-int-kb");
        const intSafeIn = root.querySelector("#tc-int-safekeys");
        const intRCursIn = root.querySelector("#tc-int-rcursor");
        const intClipIn = root.querySelector("#tc-int-clip");
        const intAudIn = root.querySelector("#tc-int-audio");

        root.querySelectorAll("[data-st-mode]").forEach((tab) => {
          tab.onclick = () => {
            activeMode = tab.dataset.stMode === "telemost" ? "telemost" : (tab.dataset.stMode === "interactive" ? "interactive" : "hd");
            root.querySelectorAll("[data-st-mode]").forEach((t) => t.classList.toggle("active", t === tab));
            hdPane.style.display = activeMode === "hd" ? "flex" : "none";
            intPane.style.display = activeMode === "interactive" ? "flex" : "none";
            tmPane.style.display = activeMode === "telemost" ? "flex" : "none";
            saveLive({ streamMode: activeMode });
          };
        });

        root.querySelectorAll("[data-src-id]").forEach((card) => {
          card.onclick = () => {
            selectedSourceId = card.dataset.srcId;
            root.querySelectorAll("[data-src-id]").forEach((c) => c.classList.toggle("selected", c.dataset.srcId === selectedSourceId));
            saveLive({ sourceId: selectedSourceId });
          };
        });

        presetIn.onchange = () => {
          const v = presetIn.value;
          const isNat = v === "native60";
          if (isNat && parseInt(brIn.value, 10) < 40000) {
            brIn.value = "50000";
            if (brLbl) brLbl.textContent = "50";
          }
          if (NS.HdRtc && typeof NS.HdRtc.updateEnginePrefs === "function") {
            NS.HdRtc.updateEnginePrefs("hd", { preset: v, qualityMode: isNat ? "native" : "balanced", nativeQuality: isNat, bitrate: parseInt(brIn.value, 10) || 15000 });
          } else {
            saveLive({ preset: v });
          }
        };
        fpsIn.onchange = () => NS.HdRtc && NS.HdRtc.updateEnginePrefs ? NS.HdRtc.updateEnginePrefs("hd", { fps: parseInt(fpsIn.value, 10) || 60 }) : saveLive({ fps: parseInt(fpsIn.value, 10) || 60 });
        codecIn.onchange = () => NS.HdRtc && NS.HdRtc.updateEnginePrefs ? NS.HdRtc.updateEnginePrefs("hd", { codec: codecIn.value }) : saveLive({ codec: codecIn.value });
        hintIn.onchange = () => NS.HdRtc && NS.HdRtc.updateEnginePrefs ? NS.HdRtc.updateEnginePrefs("hd", { contentHint: hintIn.value }) : saveLive({ contentHint: hintIn.value });
        audioIn.onchange = () => NS.HdRtc && NS.HdRtc.updateEnginePrefs ? NS.HdRtc.updateEnginePrefs("hd", { audio: !!audioIn.checked }) : saveLive({ audio: !!audioIn.checked });
        cursorIn.onchange = () => NS.HdRtc && NS.HdRtc.updateEnginePrefs ? NS.HdRtc.updateEnginePrefs("hd", { showCursor: !!cursorIn.checked }) : saveLive({ showCursor: !!cursorIn.checked });
        brIn.oninput = () => {
          const v = parseInt(brIn.value, 10) || 15000;
          if (brLbl) brLbl.textContent = String(Math.round(v / 1000));
          if (NS.HdRtc && NS.HdRtc.updateEnginePrefs) NS.HdRtc.updateEnginePrefs("hd", { bitrate: v });
          else saveLive({ bitrate: v });
        };

        const saveIntLive = (p) => (NS.HdRtc && NS.HdRtc.updateEnginePrefs) ? NS.HdRtc.updateEnginePrefs("interactive", p) : saveLive(p);
        intAccIn.onchange = () => saveIntLive({ accessMode: intAccIn.value });
        intQualIn.onchange = () => {
          const q = intQualIn.value;
          saveIntLive({ quality: q, nativeQuality: q === "native", qualityMode: q === "native" ? "native" : "balanced" });
        };
        intKbIn.onchange = () => saveIntLive({ allowKeyboard: !!intKbIn.checked });
        intSafeIn.onchange = () => saveIntLive({ blockDangerousKeys: !!intSafeIn.checked });
        intRCursIn.onchange = () => saveIntLive({ showRemoteCursor: !!intRCursIn.checked });
        intClipIn.onchange = () => saveIntLive({ allowClipboard: !!intClipIn.checked });
        intAudIn.onchange = () => saveIntLive({ audio: !!intAudIn.checked });

        launchBtn.onclick = async () => {
          if (activeMode === "telemost") {
            saveLive({ streamMode: "telemost" });
            this.closeModal();
            try {
              await NS.Sync.startTelemostStream();
            } catch (err) {
              this.toast("Ошибка запуска стрима Телемоста", "error");
            }
            return;
          }
          if (activeMode === "interactive") {
            const qVal = intQualIn.value;
            const payload = {
              streamMode: "interactive",
              engine: "interactive",
              interactive: true,
              sourceId: selectedSourceId,
              interactiveAccess: intAccIn.value,
              interactiveQuality: qVal,
              qualityMode: qVal === "native" ? "native" : "balanced",
              nativeQuality: qVal === "native",
              interactiveKeyboard: !!intKbIn.checked,
              interactiveBlockDangerous: !!intSafeIn.checked,
              interactiveShowCursor: !!intRCursIn.checked,
              interactiveClipboard: !!intClipIn.checked,
              audio: !!intAudIn.checked,
              showCursor: true
            };
            saveLive({ streamMode: "interactive" });
            launchBtn.disabled = true;
            launchBtn.textContent = "Запуск Interactive...";
            try {
              await NS.Sync.startHdStream(payload);
              this.closeModal();
              this.toast("Kimerra Interactive запущен!", "success");
            } catch (err) {
              launchBtn.disabled = false;
              launchBtn.textContent = "Запустить стрим";
              this.toast((err && err.message) || "Ошибка запуска Interactive", "error");
            }
            return;
          }
          const prVal = presetIn.value;
          const payload = {
            streamMode: "hd",
            engine: "dxgi",
            sourceId: selectedSourceId,
            preset: prVal,
            qualityMode: prVal === "native60" ? "native" : "balanced",
            nativeQuality: prVal === "native60",
            fps: parseInt(fpsIn.value, 10) || 60,
            codec: codecIn.value,
            vdoCodec: String(codecIn.value === "auto" ? "h264" : (codecIn.value || "h264")).toLowerCase(),
            bitrate: parseInt(brIn.value, 10) || 15000,
            contentHint: hintIn.value,
            audio: !!audioIn.checked,
            showCursor: !!cursorIn.checked,
            meshcast: false
          };
          saveLive({ streamMode: "hd" });
          launchBtn.disabled = true;
          launchBtn.textContent = "Запуск...";
          try {
            await NS.Sync.startHdStream(payload);
            this.closeModal();
            this.toast(`Стрим (${payload.fps} FPS) запущен!`, "success");
          } catch (err) {
            launchBtn.disabled = false;
            launchBtn.textContent = "Запустить стрим";
            this.toast((err && err.message) || "Ошибка запуска стрима", "error");
          }
        };
      }, "tc-modal-wide");
    }

    async openAudioPopover(mode, anchorEl) {
      if (this.audioPopoverOpen && this.audioPopoverMode === mode) {
        this.closeAudioPopover();
        return;
      }
      this.audioPopoverMode = mode;
      const pop = this.els.audioPop;
      if (!pop) return;

      if (this._micLevelUnsub) {
        this._micLevelUnsub();
        this._micLevelUnsub = null;
      }

      let devRes = { ok: false, inputs: [], outputs: [], defaultInput: "", defaultOutput: "", appVolume: 100 };
      try { devRes = (await NS.Api.nativeAudioDevices()) || devRes; } catch {}

      const ap = NS.Sync.audioPrefs;
      const activeIn = ap.inputDeviceId || devRes.defaultInput;
      const activeOut = ap.outputDeviceId || devRes.defaultOutput;

      if (mode === "mic") {
        const inputs = Array.isArray(devRes.inputs) ? devRes.inputs : [];
        const profs = [
          { id: "standard", label: "Стандартный", tip: "Стандартное шумоподавление и эхоподавление Телемоста" },
          { id: "voice_isolation", label: "Изоляция\nголоса", tip: "Фильтрация фонового шума, клавиатуры и интеллектуальный Noise Gate" },
          { id: "studio", label: "Студия", tip: "Тёплый студийный тембр 48 кГц без обрезки частот, 128 кбит/с Opus" },
          { id: "always_on", label: "Постоянный\nзвук", tip: "Без порога срабатывания — голос передаётся непрерывно" }
        ];
        const vfxEnabled = NS.Sync.isVoiceFxEnabled();
        const curFxId = NS.Sync.getEffectiveVoiceEffect();
        const curFxMeta = (vfxEnabled && curFxId !== "none" && NS.VoiceFx) ? NS.VoiceFx.getEffectMeta(curFxId) : null;
        pop.innerHTML = `
          <div>
            <div class="tc-ap-title">Устройство ввода (Микрофон)</div>
            <div class="tc-ap-dev-list tc-scroll">
              ${inputs.length === 0
                ? `<div style="font-size:12px;color:var(--tc-text-muted)">Устройства не найдены</div>`
                : inputs.map((d) => `
                    <button type="button" class="tc-ap-dev-btn ${d.id === activeIn || (!ap.inputDeviceId && d.isDefault) ? "active" : ""}" data-in-dev="${esc(d.id)}">
                      <span>${esc(d.name)}</span>
                      <span>${d.id === activeIn || (!ap.inputDeviceId && d.isDefault) ? "✓" : ""}</span>
                    </button>
                  `).join("")}
            </div>
          </div>
          <div>
            <div class="tc-ap-title">Голосовой профиль</div>
            <div class="tc-ap-profile-grid">
              ${profs.map((p) => `
                <button type="button" class="tc-ap-prof-btn ${ap.voiceProfile === p.id ? "active" : ""}" data-vprof="${p.id}" title="${esc(p.tip)}">
                  ${esc(p.label).replace("\n", "<br>")}
                </button>
              `).join("")}
            </div>
          </div>
          <div>
            <button type="button" id="tc-ap-open-vfx" class="tc-vfx-quick-link" title="Открыть глобальные настройки эффектов голоса">
              <span style="display:flex;align-items:center;gap:6px">✨ <span>Эффекты голоса</span></span>
              <span style="font-size:11px;padding:1px 7px;border-radius:999px;background:${curFxMeta ? "rgba(35,165,90,0.28)" : "rgba(255,255,255,0.08)"};color:${curFxMeta ? "#86efac" : "var(--tc-text-muted)"}">${esc(curFxMeta ? curFxMeta.name : "Выкл.")}</span>
            </button>
          </div>
          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px">
              <div class="tc-ap-title" style="margin:0">Саундпад</div>
              <div style="display:flex;gap:5px">
                <button type="button" id="tc-ap-sp-stop" class="tc-btn tc-btn-danger" style="height:20px;padding:0 7px;font-size:10px">Стоп</button>
                <button type="button" id="tc-ap-sp-cfg" class="tc-btn tc-btn-ghost" style="height:20px;padding:0 7px;font-size:10px">+ Свой</button>
              </div>
            </div>
            <div class="tc-soundpad-grid">
              ${(NS.VoiceFx ? NS.VoiceFx.getSoundpadClips() : []).slice(0, 8).map((sp) => `
                <button type="button" class="tc-sp-btn ${NS.VoiceFx && NS.VoiceFx.activeSoundpadId === sp.id ? "playing" : ""}" data-sp-play="${esc(sp.id)}" title="${esc(sp.name)}">
                  <span>${esc(sp.icon || "🔊")}</span>
                  <span class="tc-ellipsis">${esc(sp.name)}</span>
                </button>
              `).join("")}
            </div>
          </div>
          <div>
            <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;color:var(--tc-text-muted);margin-bottom:5px">
              <span>ГРОМКОСТЬ МИКРОФОНА</span>
              <span id="tc-ap-micv-lbl" style="color:#fff">${ap.micVolume || 100}%</span>
            </div>
            <input id="tc-ap-micv" type="range" min="0" max="200" step="5" value="${ap.micVolume || 100}" style="width:100%;accent-color:var(--tc-blurple)"/>
            <div style="font-size:10px;color:var(--tc-text-muted);margin-top:2px">&gt;100% — только с DSP-профилем или эффектами</div>
          </div>
          <div>
            <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;color:var(--tc-text-muted);margin-bottom:5px">
              <span>ПРЕДЕЛ ЧУВСТВИТЕЛЬНОСТИ</span>
              <span id="tc-ap-vad-lbl" style="color:${(ap.voiceProfile === "standard" || ap.voiceProfile === "always_on") ? "var(--tc-text-muted)" : "#fff"}">${ap.voiceProfile === "standard" ? "Откл. (Стандарт)" : (ap.voiceProfile === "always_on" ? "Откл. (Постоянный)" : ((ap.vadThreshold ?? 22) + "%"))}</span>
            </div>
            <div class="tc-vad-wrap ${(ap.voiceProfile === "standard" || ap.voiceProfile === "always_on") ? "tc-vad-disabled" : ""}" title="${ap.voiceProfile === "standard" ? "В стандартном режиме работает встроенный микрофон Яндекс Телемоста без порога Kimerra" : "Оранжевый — тише порога, зелёный — голос передаётся"}">
              <div class="tc-vad-fill" id="tc-ap-vad-fill"></div>
              <input id="tc-ap-vad-rng" class="tc-vad-range" type="range" min="0" max="90" step="1" value="${ap.vadThreshold ?? 22}" ${(ap.voiceProfile === "standard" || ap.voiceProfile === "always_on") ? "disabled" : ""}/>
            </div>
          </div>
        `;
      } else {
        const outputs = Array.isArray(devRes.outputs) ? devRes.outputs : [];
        pop.innerHTML = `
          <div>
            <div class="tc-ap-title">Устройство вывода (Наушники / Динамики)</div>
            <div class="tc-ap-dev-list tc-scroll">
              ${outputs.length === 0
                ? `<div style="font-size:12px;color:var(--tc-text-muted)">Устройства не найдены</div>`
                : outputs.map((d) => `
                    <button type="button" class="tc-ap-dev-btn ${d.id === activeOut || (!ap.outputDeviceId && d.isDefault) ? "active" : ""}" data-out-dev="${esc(d.id)}">
                      <span>${esc(d.name)}</span>
                      <span>${d.id === activeOut || (!ap.outputDeviceId && d.isDefault) ? "✓" : ""}</span>
                    </button>
                  `).join("")}
            </div>
          </div>
          <div>
            <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;color:var(--tc-text-muted);margin-bottom:5px">
              <span>ГРОМКОСТЬ ЗВОНКА</span>
              <span id="tc-ap-callv-lbl" style="color:#fff">${ap.callVolume ?? 100}%</span>
            </div>
            <input id="tc-ap-callv" type="range" min="0" max="100" step="2" value="${ap.callVolume ?? 100}" style="width:100%;accent-color:var(--tc-blurple)"/>
          </div>
          <div>
            <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;color:var(--tc-text-muted);margin-bottom:5px">
              <span>ЗВУКИ И ТИПЫ</span>
              <span id="tc-ap-tipv-lbl" style="color:#fff">${Math.round(NS.Sounds.tipVolume * 100)}%</span>
            </div>
            <input id="tc-ap-tipv" type="range" min="0" max="1" step="0.05" value="${NS.Sounds.tipVolume}" style="width:100%;accent-color:var(--tc-blurple)"/>
          </div>
          <button type="button" id="tc-ap-more" class="tc-btn tc-btn-ghost" style="height:28px;font-size:12px">Все настройки звука</button>
        `;
      }

      pop.style.display = "flex";
      const z = this.getEffectiveZoom();
      const rect = anchorEl ? this.getScreenCssRect(anchorEl) : { left: 84, top: window.innerHeight - 56 };
      const aw = (pop.offsetWidth || 310) * z;
      const screenX = Math.max(8, Math.min(rect.left - 40, window.innerWidth - aw - 12));
      const screenBottom = Math.max(58, window.innerHeight - rect.top + 8);
      pop.style.left = Math.round(screenX / z) + "px";
      pop.style.bottom = Math.round(screenBottom / z) + "px";
      pop.style.top = "auto";
      this.audioPopoverOpen = true;
      if (NS.I18n && NS.I18n.lang === "en") NS.I18n.translateSubtree(pop);
      this.forceSyncDockNow();

      // Wire events
      pop.querySelectorAll("[data-in-dev]").forEach((b) => {
        b.onclick = async () => {
          await NS.Sync.setInputDevice(b.dataset.inDev);
          pop.querySelectorAll("[data-in-dev]").forEach((x) => {
            const act = x === b;
            x.classList.toggle("active", act);
            x.lastElementChild.textContent = act ? "✓" : "";
          });
          this.toast("Микрофон переключён", "success");
        };
      });
      pop.querySelectorAll("[data-vprof]").forEach((b) => {
        b.onclick = async () => {
          const nextProf = b.dataset.vprof;
          await NS.Sync.setVoiceProfile(nextProf);
          pop.querySelectorAll("[data-vprof]").forEach((x) => x.classList.toggle("active", x === b));
          const isDis = nextProf === "standard" || nextProf === "always_on";
          const vRng = pop.querySelector("#tc-ap-vad-rng");
          const vWrap = pop.querySelector(".tc-vad-wrap");
          const vLbl = pop.querySelector("#tc-ap-vad-lbl");
          if (vRng) vRng.disabled = isDis;
          if (vWrap) vWrap.classList.toggle("tc-vad-disabled", isDis);
          if (vLbl) {
            vLbl.style.color = isDis ? "var(--tc-text-muted)" : "#fff";
            vLbl.textContent = nextProf === "standard"
              ? "Откл. (Стандарт)"
              : (nextProf === "always_on" ? "Откл. (Постоянный)" : ((NS.Sync.audioPrefs.vadThreshold ?? 22) + "%"));
          }
          this.toast(`Профиль: ${b.textContent.replace(/\s+/g, " ").trim()}`, "info");
        };
      });
      const openVfxBtn = pop.querySelector("#tc-ap-open-vfx");
      if (openVfxBtn) {
        openVfxBtn.onclick = () => {
          this.closeAudioPopover();
          this.openSettings("voice");
        };
      }
      pop.querySelectorAll("[data-sp-play]").forEach((spb) => {
        spb.onclick = async () => {
          try {
            await NS.Sync.playSoundpadClip(spb.dataset.spPlay);
          } catch (err) {
            this.toast((err && err.message) || "Ошибка воспроизведения звука", "error");
          }
        };
      });
      const apSpStop = pop.querySelector("#tc-ap-sp-stop");
      if (apSpStop && NS.VoiceFx) {
        apSpStop.onclick = () => NS.VoiceFx.stopSoundpad(true);
      }
      const apSpCfg = pop.querySelector("#tc-ap-sp-cfg");
      if (apSpCfg) {
        apSpCfg.onclick = () => {
          this.closeAudioPopover();
          this.openSettings("voice");
        };
      }
      const micV = pop.querySelector("#tc-ap-micv");
      if (micV) {
        micV.oninput = () => {
          const val = parseInt(micV.value, 10);
          pop.querySelector("#tc-ap-micv-lbl").textContent = val + "%";
          NS.Sync.setMicVolume(val);
        };
      }
      const vadRng = pop.querySelector("#tc-ap-vad-rng");
      const vadFill = pop.querySelector("#tc-ap-vad-fill");
      if (vadRng) {
        vadRng.oninput = () => {
          const val = parseInt(vadRng.value, 10);
          pop.querySelector("#tc-ap-vad-lbl").textContent = val + "%";
          NS.Sync.setVadThreshold(val);
        };
        if (!NS.Sync.activeRoomId) {
          NS.Sync.startMicVad(true);
        }
        this._micLevelUnsub = NS.Sync.onMicLevel((lvl) => {
          if (!vadFill) return;
          vadFill.style.width = lvl + "%";
          const th = Number(NS.Sync.audioPrefs.vadThreshold ?? 22);
          vadFill.classList.toggle("hot", lvl >= th || NS.Sync.audioPrefs.voiceProfile === "always_on");
        });
      }

      pop.querySelectorAll("[data-out-dev]").forEach((b) => {
        b.onclick = async () => {
          await NS.Sync.setOutputDevice(b.dataset.outDev);
          pop.querySelectorAll("[data-out-dev]").forEach((x) => {
            const act = x === b;
            x.classList.toggle("active", act);
            x.lastElementChild.textContent = act ? "✓" : "";
          });
          this.toast("Устройство вывода переключено", "success");
        };
      });
      const callV = pop.querySelector("#tc-ap-callv");
      if (callV) {
        callV.oninput = () => {
          const val = parseInt(callV.value, 10);
          pop.querySelector("#tc-ap-callv-lbl").textContent = val + "%";
          NS.Sync.setCallVolume(val);
        };
      }
      const tipV = pop.querySelector("#tc-ap-tipv");
      if (tipV) {
        tipV.oninput = () => {
          const val = parseFloat(tipV.value);
          pop.querySelector("#tc-ap-tipv-lbl").textContent = Math.round(val * 100) + "%";
          NS.Sounds.setTipVolume(val);
        };
      }
      const moreBtn = pop.querySelector("#tc-ap-more");
      if (moreBtn) {
        moreBtn.onclick = () => { this.closeAudioPopover(); this.openSettings("voice"); };
      }
    }

    closeAudioPopover() {
      if (!this.audioPopoverOpen) return;
      this.audioPopoverOpen = false;
      if (this._micLevelUnsub) {
        this._micLevelUnsub();
        this._micLevelUnsub = null;
      }
      if (!NS.Sync.activeRoomId && NS.Sync._vadPreviewOnly) {
        NS.Sync.stopMicVad();
      }
      if (this.els.audioPop) this.els.audioPop.style.display = "none";
      this.forceSyncDockNow();
    }

    async openInviteModal(chatId) {
      const view = NS.Sync.getChannelView(chatId);
      const existing = new Set(view.members || []);

      const body = `
        <div>
          <label class="tc-field-label">Ссылка-приглашение на канал</label>
          <div style="display:flex;gap:8px">
            <input id="tc-inv-url" class="tc-input" readonly value="Загрузка..."/>
            <button id="tc-inv-copy" class="tc-btn tc-btn-primary">Копировать</button>
            ${view.isAdmin ? `<button id="tc-inv-renew" class="tc-btn tc-btn-ghost" title="Перевыпустить ссылку">Обновить</button>` : ""}
          </div>
        </div>
        <div>
          <label class="tc-field-label">Найти и добавить пользователя (@ник или имя)</label>
          <input id="tc-inv-search" class="tc-input" placeholder="Введите имя или @никнейм..." style="margin-bottom:8px"/>
          <div id="tc-inv-list" class="tc-contact-list tc-scroll"></div>
        </div>
      `;
      this.openModal("Пригласить друзей в канал", body, `<button class="tc-btn tc-btn-ghost" data-m-close>Готово</button>`, async (root) => {
        const urlIn = root.querySelector("#tc-inv-url");
        const copyBtn = root.querySelector("#tc-inv-copy");
        const renewBtn = root.querySelector("#tc-inv-renew");
        const searchIn = root.querySelector("#tc-inv-search");
        const listEl = root.querySelector("#tc-inv-list");

        const renderList = async (q = "") => {
          const found = (await NS.Api.searchUsers(q)).filter((u) => !existing.has(u.guid)).slice(0, 20);
          listEl.innerHTML = found.length
            ? found.map((u) => {
                const nm = u.display_name || u.public_name || u.nickname || u.guid;
                return `
                  <div class="tc-contact-item">
                    <div class="tc-member-left">${avatarHtml(u, nm, "tc-avatar-sm")}<span>${esc(nm)}</span></div>
                    <button class="tc-btn tc-btn-success" style="height:28px;font-size:12px" data-add-guid="${esc(u.guid)}">Добавить</button>
                  </div>
                `;
              }).join("")
            : `<div style="padding:8px;color:var(--tc-text-muted)">Никого не найдено — отправьте ссылку выше</div>`;

          listEl.querySelectorAll("[data-add-guid]").forEach((b) => {
            b.onclick = async () => {
              b.disabled = true;
              try {
                await NS.Api.addMemberToChat(chatId, b.dataset.addGuid);
                b.textContent = "Добавлен";
                this.toast("Участник добавлен", "success");
              } catch {
                b.disabled = false;
                this.toast("Не удалось добавить (отправьте ссылку)", "warn");
              }
            };
          });
        };

        renderList("");
        let t = null;
        searchIn.oninput = () => { clearTimeout(t); t = setTimeout(() => renderList(searchIn.value), 220); };

        let currentLink = await NS.Api.getInviteLink(chatId, false);
        urlIn.value = currentLink || "Недоступно (попросите ссылку у админа)";
        copyBtn.onclick = () => {
          if (!currentLink) return;
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(currentLink).catch(() => {});
          }
          try { urlIn.select(); document.execCommand("copy"); } catch {}
          this.toast("Ссылка скопирована!", "success");
        };
        if (renewBtn) {
          renewBtn.onclick = async () => {
            renewBtn.disabled = true;
            try {
              const fresh = await NS.Api.getInviteLink(chatId, true);
              if (fresh) {
                currentLink = fresh;
                urlIn.value = fresh;
                this.toast("Ссылка-приглашение обновлена", "success");
              } else {
                this.toast("Не удалось обновить ссылку", "warn");
              }
            } finally {
              renewBtn.disabled = false;
            }
          };
        }
      });
    }

    // ---------- TeamSpeak-Style Side-Docked Settings Panel ----------
    openSettings(tab = "account") {
      this.settingsTab = tab;
      this.settingsOpen = true;
      this._positionSettingsPanel();
      this.els.settingsRoot.classList.add("open");
      this.forceSyncDockNow();
      this.renderSettings();
    }

    closeSettings() {
      if (!this.settingsOpen) return;
      this.closeCustomSelect(false);
      this.stopMicVuTest();
      this.stopCamPreview();
      if (this._recTimeout) {
        clearTimeout(this._recTimeout);
        this._recTimeout = null;
      }
      NS.Sync.setHotkeysPaused(!!this.modalOpen);
      NS.Sync.setHotkeysRecording(false);
      this._recordingHotkeyId = null;
      window.__tcHotkeyCaptured = null;
      const oc = NS.Sync.getOverlayConfig();
      if (oc.preview || !oc.locked) {
        NS.Sync.updateOverlayConfig({ preview: false, locked: true });
      }
      this.settingsOpen = false;
      this.els.settingsRoot.classList.remove("open");
      this.els.settingsRoot.innerHTML = "";
      this.forceSyncDockNow();
    }

    syncUpdateProgressInPlace() {
      if (!this.settingsOpen || this.settingsTab !== "updates") return;
      const root = this.els && this.els.settingsRoot;
      if (!root) return;
      const fmtBytes = (p) => {
        if (!p || !p.downloadedBytes) return "";
        const dlMb = (p.downloadedBytes / (1024 * 1024)).toFixed(1);
        if (p.totalBytes > 0) return `${dlMb} / ${(p.totalBytes / (1024 * 1024)).toFixed(1)} МБ • `;
        return `${dlMb} МБ • `;
      };
      const up = NS.Sync.updaterState || {};
      if (up.installing && up.progress) {
        const pr = up.progress;
        const pct = Math.max(0, Math.min(100, Number(pr.percent) || 0));
        const bar = root.querySelector("#tc-upd-prog-bar");
        const pctEl = root.querySelector("#tc-upd-prog-pct");
        const lblEl = root.querySelector("#tc-upd-prog-lbl");
        if (!bar) { this.renderSettings(); return; }
        bar.style.width = `${pct}%`;
        if (pctEl) pctEl.textContent = `${fmtBytes(pr)}${pct}%`;
        if (lblEl) {
          lblEl.textContent = pr.detail || (pr.state === "preparing" ? "Перенос профиля и встроенного Телемоста..." : pr.state === "applying" ? "Применение обновления и перезапуск..." : "Скачивание обновления с GitHub...");
        }
      }
      const tm = NS.Sync.tmUpdaterState || {};
      if (tm.installing && tm.progress) {
        const pr = tm.progress;
        const pct = Math.max(0, Math.min(100, Number(pr.percent) || 0));
        const bar = root.querySelector("#tc-tmupd-prog-bar");
        const pctEl = root.querySelector("#tc-tmupd-prog-pct");
        const lblEl = root.querySelector("#tc-tmupd-prog-lbl");
        if (!bar) { this.renderSettings(); return; }
        bar.style.width = `${pct}%`;
        if (pctEl) pctEl.textContent = `${fmtBytes(pr)}${pct}%`;
        if (lblEl) {
          lblEl.textContent = pr.detail || (pr.state === "verifying" ? "Проверка SHA-256..." : pr.state === "extracting" ? "Распаковка MSI в песочницу (без следов)..." : pr.state === "packing" ? "Переупаковка KimerraPortable.exe..." : pr.state === "applying" ? "Применение обновления и перезапуск..." : "Скачивание обновления Телемоста...");
        }
      }
    }

    stopMicVuTest() {
      if (this._vuRaf) cancelAnimationFrame(this._vuRaf);
      this._vuRaf = null;
      if (this._vuStream) {
        this._vuStream.getTracks().forEach((t) => t.stop());
        this._vuStream = null;
      }
    }

    stopCamPreview() {
      if (this._camStream) {
        this._camStream.getTracks().forEach((t) => t.stop());
        this._camStream = null;
      }
    }

    async renderSettings() {
      const root = this.els.settingsRoot;
      const myGuid = NS.Api.getMyGuid();
      const me = NS.Api.getUser(myGuid);
      const myName = (me && (me.display_name || me.public_name || me.nickname)) || "Пользователь";
      const myStatus = NS.Api.getUserPresenceStatus(myGuid);

      const navItems = [
        { header: "Пользователь" },
        { id: "account", label: "Мой аккаунт", icon: ICONS.user(16) },
        { header: "Приложение" },
        { id: "voice", label: "Голос и видео", icon: ICONS.sliders(16) },
        { id: "hdstream", label: "Стримы", icon: ICONS.monitor(16) },
        { id: "hotkeys", label: "Горячие клавиши", icon: ICONS.keyboard(16) },
        { id: "overlay", label: "Игровой оверлей", icon: ICONS.layers(16) },
        { id: "appearance", label: "Внешний вид", icon: ICONS.palette(16) },
        { id: "sounds", label: "Звуки и уведомления", icon: ICONS.bell(16) },
        { id: "system", label: "Система", icon: ICONS.bolt(16) },
        { id: "updates", label: "Обновления" + (NS.Sync.updaterState?.hasUpdate ? " •" : ""), icon: ICONS.download(16) },
        { id: "about", label: "О Kimerra", icon: ICONS.shield(16) }
      ];

      NS.Sync.setHotkeysPaused(true);
      if (this.settingsTab !== "hotkeys") {
        if (this._recTimeout) {
          clearTimeout(this._recTimeout);
          this._recTimeout = null;
        }
        NS.Sync.setHotkeysRecording(false);
        this._recordingHotkeyId = null;
        window.__tcHotkeyCaptured = null;
      }
      const ovlPre = NS.Sync.getOverlayConfig();
      if (this.settingsTab === "overlay" && !ovlPre.preview) {
        NS.Sync._overlayCfg.preview = true;
        NS.Api.nativeOverlayConfig(NS.Sync._overlayCfg);
        NS.Sync.syncOverlayState(true);
      } else if (this.settingsTab !== "overlay" && (ovlPre.preview || !ovlPre.locked)) {
        NS.Sync._overlayCfg.preview = false;
        NS.Sync._overlayCfg.locked = true;
        NS.Api.nativeOverlayConfig(NS.Sync._overlayCfg);
        NS.Sync.syncOverlayState(true);
      }

      let navHtml = `<div class="tc-settings-nav tc-scroll"><div class="tc-settings-nav-inner">
        <div class="tc-settings-nav-head">${ICONS.settings(16)}<span>Настройки</span></div>`;
      for (const it of navItems) {
        if (it.header) {
          navHtml += `<div class="tc-settings-nav-title">${esc(it.header)}</div>`;
        } else {
          navHtml += `<button class="tc-snav-btn ${this.settingsTab === it.id ? "active" : ""}" data-stab="${it.id}">${it.icon}<span>${esc(it.label)}</span></button>`;
        }
      }
      navHtml += `</div></div>`;

      try {
      let paneHtml = `<div class="tc-settings-content tc-scroll"><div class="tc-settings-pane">`;

      if (this.settingsTab === "account") {
        const gAct = NS.Sync.showGameActivity !== false;
        const curG = NS.Sync.currentGame;
        paneHtml += `
          <h2>Мой аккаунт и статус</h2>
          <div class="tc-settings-card">
            <div style="display:flex;align-items:center;gap:14px">
              <div class="tc-avatar-md-wrap" style="width:64px;height:64px">
                ${avatarHtml(me, myName, "tc-avatar-lg")}
                ${statusBadgeHtml(myStatus, 16)}
              </div>
              <div>
                <div style="font-size:18px;font-weight:700">${esc(myName)}</div>
                <div style="font-size:12px;color:var(--tc-text-muted)">${me && me.nickname ? "@" + esc(me.nickname) + " • " : ""}Статус: ${esc(statusLabel(myStatus))}</div>
              </div>
            </div>
            <div style="border-top:1px solid var(--tc-border);padding-top:12px;display:flex;gap:8px;flex-wrap:wrap">
              <button class="tc-btn ${myStatus === "online" ? "tc-btn-success" : "tc-btn-ghost"}" data-set-st="online">${ICONS.statusOnline(13)} <span>В сети</span></button>
              <button class="tc-btn ${myStatus === "away" ? "tc-btn-primary" : "tc-btn-ghost"}" data-set-st="away">${ICONS.statusAway(13)} <span>Отошёл</span></button>
              <button class="tc-btn ${myStatus === "dnd" ? "tc-btn-danger" : "tc-btn-ghost"}" data-set-st="dnd">${ICONS.statusDnd(13)} <span>Не беспокоить</span></button>
            </div>
            <div style="border-top:1px solid var(--tc-border);padding-top:12px" class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Язык интерфейса</div>
                <div class="tc-setting-row-desc">Переключает язык всех меню и кнопок Kimerra моментально</div>
              </div>
              <div style="display:flex;gap:6px">
                <button type="button" class="tc-btn ${(!NS.I18n || NS.I18n.lang !== "en") ? "tc-btn-primary" : "tc-btn-ghost"}" style="height:28px;padding:0 10px;font-size:12px" data-lang-pick="ru">Русский</button>
                <button type="button" class="tc-btn ${(NS.I18n && NS.I18n.lang === "en") ? "tc-btn-primary" : "tc-btn-ghost"}" style="height:28px;padding:0 10px;font-size:12px" data-lang-pick="en">English</button>
              </div>
            </div>
            <div style="border-top:1px solid var(--tc-border);padding-top:12px" class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Показывать текущую игру рядом с ником</div>
                <div class="tc-setting-row-desc">${gAct
                  ? (curG && curG.name ? `Сейчас в игре: ${gameBadgeHtml(curG, false)}` : "Автоопределение запущенной игры включено (сейчас игра не запущена)")
                  : "Скрыто — другие участники не видят, во что вы играете"}</div>
              </div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-show-game-activity" type="checkbox" ${gAct ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
          </div>
        `;
      } else if (this.settingsTab === "voice") {
        const [natAudio, devices] = await Promise.all([
          NS.Api.nativeAudioDevices ? NS.Api.nativeAudioDevices().catch(() => null) : Promise.resolve(null),
          NS.Api.getMediaDevices()
        ]);
        const dedupMedia = (kind, fallbackPrefix) => {
          const seen = new Set();
          const out = [];
          for (const d of devices) {
            if (d.kind !== kind || !d.deviceId || d.deviceId === "default" || d.deviceId === "communications") continue;
            const rawLbl = String(d.label || "").replace(/^(?:По умолчанию|Default|Связь|Communications)\s*-\s*/i, "").trim();
            const label = rawLbl || `${fallbackPrefix} ${out.length + 1}`;
            const key = label.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({ id: d.deviceId, name: label, isDefault: false });
          }
          return out;
        };
        const micOpts = (natAudio && natAudio.ok && Array.isArray(natAudio.inputs) && natAudio.inputs.length)
          ? natAudio.inputs
          : dedupMedia("audioinput", "Микрофон");
        const spkOpts = (natAudio && natAudio.ok && Array.isArray(natAudio.outputs) && natAudio.outputs.length)
          ? natAudio.outputs
          : dedupMedia("audiooutput", "Динамики");
        const selectedMicId = (NS.Sync.audioPrefs.inputDeviceId && micOpts.some((d) => d.id === NS.Sync.audioPrefs.inputDeviceId))
          ? NS.Sync.audioPrefs.inputDeviceId
          : ((micOpts.find((d) => d.isDefault) || micOpts[0] || {}).id || "");
        const selectedSpkId = (NS.Sync.audioPrefs.outputDeviceId && spkOpts.some((d) => d.id === NS.Sync.audioPrefs.outputDeviceId))
          ? NS.Sync.audioPrefs.outputDeviceId
          : ((spkOpts.find((d) => d.isDefault) || spkOpts[0] || {}).id || "");
        const cams = devices.filter((d) => d.kind === "videoinput");
        const joinMuted = localStorage.getItem("tc_join_muted") === "1";

        paneHtml += `
          <h2>Голос и видео</h2>
          <div class="tc-settings-card">
            <div>
              <label class="tc-field-label">Устройство ввода (Микрофон)</label>
              <select id="tc-sel-mic" class="tc-input">
                ${micOpts.map((d) => `<option value="${esc(d.id)}" ${d.id === selectedMicId ? "selected" : ""}>${esc(d.name)}</option>`).join("") || `<option value="">По умолчанию</option>`}
              </select>
            </div>
            <div>
              <label class="tc-field-label">Устройство вывода (Динамики / Наушники)</label>
              <select id="tc-sel-spk" class="tc-input">
                ${spkOpts.map((d) => `<option value="${esc(d.id)}" ${d.id === selectedSpkId ? "selected" : ""}>${esc(d.name)}</option>`).join("") || `<option value="">По умолчанию</option>`}
              </select>
            </div>
            <div>
              <label class="tc-field-label">Проверка микрофона</label>
              <div style="display:flex;align-items:center;gap:10px">
                <button id="tc-mic-test-btn" class="tc-btn tc-btn-primary">${this._vuStream ? "Остановить" : "Проверить"}</button>
                <div class="tc-vu-track" style="flex:1"><div id="tc-vu-bar" class="tc-vu-fill"></div></div>
              </div>
            </div>
          </div>
          <div class="tc-settings-card">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
              <div style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:14px;color:var(--tc-text-primary)">
                ${ICONS.wand(16)} <span>Профили и эффекты голоса (слышно всем в комнате)</span>
              </div>
              <span class="tc-wasm-badge">Signalsmith Stretch WASM</span>
            </div>
            <div>
              <label class="tc-field-label">Голосовой профиль</label>
              <div class="tc-ap-profile-grid">
                ${[
                  { id: "standard", label: "Стандартный", tip: "Обычная фильтрация Телемоста" },
                  { id: "voice_isolation", label: "Изоляция голоса", tip: "Срезает фон, клавиатуру и включает плавный Noise Gate" },
                  { id: "studio", label: "Студия", tip: "Чистый студийный тембр 48 кГц без обрезки голоса (128 кбит/с)" },
                  { id: "always_on", label: "Постоянный звук", tip: "Постоянная передача без порога чувствительности" }
                ].map((p) => `
                  <button type="button" class="tc-ap-prof-btn ${NS.Sync.audioPrefs.voiceProfile === p.id ? "active" : ""}" data-set-vprof="${p.id}" title="${esc(p.tip)}">
                    ${esc(p.label)}
                  </button>
                `).join("")}
              </div>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Включить эффекты голоса</div>
                <div class="tc-setting-row-desc">По умолчанию выключено. При выключенных эффектах и профиле «Стандартный» микрофон работает полностью нативно через Телемост.</div>
              </div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-set-vfx-enabled" type="checkbox" ${NS.Sync.isVoiceFxEnabled() ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
            <div id="tc-set-vfx-body" class="${NS.Sync.isVoiceFxEnabled() ? "" : "tc-vfx-disabled"}" style="display:flex;flex-direction:column;gap:12px">
              <div>
                <label class="tc-field-label">Эффекты</label>
                <div class="tc-vfx-dd" id="tc-set-vfx-dd">
                  <button type="button" class="tc-vfx-dd-btn" id="tc-set-vfx-btn">
                    <span id="tc-set-vfx-lbl">${esc((NS.VoiceFx && NS.VoiceFx.getEffectMeta(NS.Sync.audioPrefs.voiceEffect || "none")?.name) || "Без эффекта")}</span>
                    ${ICONS.chevronDown(13)}
                  </button>
                  <div class="tc-vfx-dd-list tc-scroll" id="tc-set-vfx-list">
                    ${(NS.VoiceFx ? NS.VoiceFx.getEffectsList() : [{ id: "none", name: "Без эффекта" }]).map((ef) => `
                      <button type="button" class="tc-vfx-dd-item ${(NS.Sync.audioPrefs.voiceEffect || "none") === ef.id ? "active" : ""}" data-set-vfx-opt="${esc(ef.id)}">
                        <span>${esc(ef.name)}</span>
                        <span>${(NS.Sync.audioPrefs.voiceEffect || "none") === ef.id ? "✓" : ""}</span>
                      </button>
                    `).join("")}
                  </div>
                </div>
              </div>
              <div class="tc-setting-row">
                <div class="tc-setting-row-text">
                  <div class="tc-setting-row-title">Прослушать свой голос (тест профиля и эффекта)</div>
                  <div class="tc-setting-row-desc">Выводит обработанный голос вам в наушники для проверки</div>
                </div>
                <label class="tc-switch tc-switch-blurple"><input id="tc-set-vfx-mon" type="checkbox" ${NS.VoiceFx && NS.VoiceFx.selfMonitor ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
              </div>
            </div>
          </div>
          <div class="tc-settings-card">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
              <div>
                <div style="font-weight:700;font-size:14px;color:var(--tc-text-primary)">Саундпад (встроенный • слышно в комнате)</div>
                <div style="font-size:12px;color:var(--tc-text-muted)">При запуске автоматически обходит шумодав Телемоста и возвращается к норме после окончания звука</div>
              </div>
              <div style="display:flex;gap:8px">
                <button type="button" id="tc-sp-add-btn" class="tc-btn tc-btn-primary" style="height:30px;padding:0 12px;font-size:12px">+ Загрузить MP3 / WAV</button>
                <button type="button" id="tc-sp-stop-btn" class="tc-btn tc-btn-danger" style="height:30px;padding:0 12px;font-size:12px">Стоп</button>
                <input id="tc-sp-file-in" type="file" accept="audio/*" style="display:none"/>
              </div>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text"><div class="tc-setting-row-title">Громкость саундпада (<span id="tc-sp-vol-lbl">${NS.VoiceFx ? NS.VoiceFx.soundpadVolume : 100}%</span>)</div></div>
              <input id="tc-sp-vol-rng" type="range" min="0" max="200" step="5" value="${NS.VoiceFx ? NS.VoiceFx.soundpadVolume : 100}"/>
            </div>
            <div class="tc-sp-settings-grid">
              ${(NS.VoiceFx ? NS.VoiceFx.getSoundpadClips() : []).map((sp) => `
                <div class="tc-sp-card">
                  <button type="button" class="tc-sp-card-play" data-set-sp-play="${esc(sp.id)}">
                    <span>${esc(sp.icon || "🔊")}</span>
                    <span>${esc(sp.name)}</span>
                  </button>
                  ${!sp.builtin ? `<button type="button" class="tc-icon-btn" style="width:24px;height:24px" data-set-sp-del="${esc(sp.id)}" title="Удалить">×</button>` : ""}
                </div>
              `).join("")}
            </div>
          </div>
          <div class="tc-settings-card">
            <div>
              <label class="tc-field-label">Камера</label>
              <select id="tc-sel-cam" class="tc-input">
                ${cams.map((d, i) => `<option value="${esc(d.deviceId)}">${esc(d.label || `Камера ${i + 1}`)}</option>`).join("") || `<option>Камера не найдена</option>`}
              </select>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between">
              <button id="tc-cam-test-btn" class="tc-btn tc-btn-ghost">${this._camStream ? "Выключить превью" : "Проверить камеру"}</button>
              <video id="tc-cam-preview" autoplay muted playsinline style="width:180px;height:102px;border-radius:8px;background:#111;object-fit:cover;display:${this._camStream ? "block" : "none"}"></video>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Входить в комнату с выключенным микрофоном</div>
                <div class="tc-setting-row-desc">Полезно для больших каналов</div>
              </div>
              <label class="tc-switch"><input id="tc-join-muted" type="checkbox" ${joinMuted ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
          </div>
          <div class="tc-settings-card">
            <div style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:14px;color:var(--tc-text-primary)">
              ${ICONS.bolt(16)} <span>Качество связи и оптимизация стрима</span>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Высокий приоритет процесса и таймер 1 мс</div>
                <div class="tc-setting-row-desc">Стабилизирует FPS и снижает лаги звука/стрима в играх</div>
              </div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-perf-boost" type="checkbox" ${localStorage.getItem("tc_perf_boost") !== "0" ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
            <div class="tc-info-banner">
              ${ICONS.info(18)}
              <div>
                <div><b>Параметры трансляции Telemost:</b> GPU-растеризация и Zero-Copy WebEngine включены.</div>
                <div style="color:var(--tc-text-muted);font-size:12px;margin-top:2px">Нативный стрим в Яндекс Телемосте ограничен сервером Goloom (VP8, до 2 Мбит/с, 30 FPS — лимит SFU Яндекса).</div>
              </div>
            </div>
          </div>
        `;
      } else if (this.settingsTab === "hotkeys") {
        const hkActions = [
          { action: "toggle_mic", label: "Вкл./выкл. микрофон", desc: "Включает или выключает ваш микрофон." },
          { action: "push_to_talk", label: "Рация (Push-to-Talk)", desc: "Держите клавишу зажатой, чтобы говорить в комнате." },
          { action: "push_to_mute", label: "Заглушить на удержание (Push-to-Mute)", desc: "Временно выключает микрофон при удержании клавиши." },
          { action: "toggle_deafen", label: "Вкл./выкл. звук (Deafen)", desc: "Отключает или включает весь входящий звук Телемоста." },
          { action: "toggle_cam", label: "Вкл./выкл. камеру", desc: "Переключает трансляцию вашей веб-камеры." },
          { action: "toggle_stream", label: "Начать / остановить стрим", desc: "Запускает или останавливает демонстрацию экрана." },
          { action: "toggle_overlay", label: "Активировать оверлей участников", desc: "Показывает или скрывает игровой оверлей поверх окон." },
          { action: "toggle_overlay_lock", label: "Закрепить / перетащить оверлей", desc: "Разблокирует или фиксирует позицию оверлея на экране." },
          { action: "toggle_chat", label: "Свернуть / развернуть чат канала", desc: "Скрывает или раскрывает правую боковую панель чата." },
          { action: "toggle_window", label: "Показать / свернуть окно Kimerra", desc: "Быстрое переключение окна поверх или из полноэкранной игры." },
          { action: "leave_call", label: "Отключиться от комнаты", desc: "Мгновенно завершает текущий звонок." }
        ];
        const curHks = NS.Sync.getHotkeys();
        paneHtml += `
          <div class="tc-hk-head">
            <div>
              <h2>Пользовательские горячие клавиши</h2>
              <div style="font-size:13px;color:var(--tc-text-muted);margin-top:4px">
                Глобальные сочетания клавиш и кнопок мыши (включая Mouse 4/5 и отдельные клавиши вроде «=»), работают в любых играх и программах.
              </div>
            </div>
            <button id="tc-hk-add" class="tc-btn tc-btn-primary" style="white-space:nowrap">${ICONS.plus(15)} Добавить горячие клавиши</button>
          </div>
          <div class="tc-info-banner">
            ${ICONS.info(18)}
            <span>Когда открыта эта страница, горячие клавиши отключены.</span>
          </div>
          <div class="tc-hk-list">
            ${curHks.length === 0
              ? `<div class="tc-settings-card" style="text-align:center;color:var(--tc-text-muted)">Нет назначенных клавиш. Нажмите «+ Добавить горячие клавиши».</div>`
              : curHks.map((hk) => {
                  const meta = hkActions.find((a) => a.action === hk.action) || hkActions[0];
                  const isRec = this._recordingHotkeyId === hk.id;
                  return `
                    <div class="tc-hk-row" data-hk-row="${esc(hk.id)}">
                      <div class="tc-hk-col-act">
                        <label class="tc-field-label">Действие горячих клавиш</label>
                        <select class="tc-input tc-hk-select" data-hk-act="${esc(hk.id)}">
                          ${hkActions.map((a) => `<option value="${esc(a.action)}" ${a.action === hk.action ? "selected" : ""}>${esc(a.label)}</option>`).join("")}
                        </select>
                        <div class="tc-hk-desc">${esc(meta.desc)}</div>
                      </div>
                      <div class="tc-hk-col-key">
                        <label class="tc-field-label">Горячие клавиши</label>
                        <div class="tc-hk-box ${isRec ? "recording" : ""}">
                          <span class="tc-hk-keytext">${isRec ? "Нажмите клавишу / кнопку мыши..." : esc(hk.label || "Горячие клавиши не назначены")}</span>
                          <button type="button" class="tc-hk-rec-btn" data-hk-rec="${esc(hk.id)}">
                            ${isRec ? "Отмена (Esc)" : hk.vk ? "Изменить гор..." : "Установить гор..."}
                          </button>
                        </div>
                      </div>
                      <div class="tc-hk-col-ctrls">
                        <button type="button" class="tc-icon-trash" data-hk-del="${esc(hk.id)}" title="Удалить">${ICONS.trash(16)}</button>
                        <label class="tc-switch tc-switch-blurple" title="Включить / отключить сочетание">
                          <input type="checkbox" data-hk-en="${esc(hk.id)}" ${hk.enabled !== false ? "checked" : ""}/>
                          <span class="tc-switch-slider"></span>
                        </label>
                      </div>
                    </div>
                  `;
                }).join("")}
          </div>
        `;
      } else if (this.settingsTab === "overlay") {
        const ovl = NS.Sync.getOverlayConfig();
        const corners = [
          { id: "top-left", label: "Сверху слева" },
          { id: "top-right", label: "Сверху справа" },
          { id: "bottom-left", label: "Снизу слева" },
          { id: "bottom-right", label: "Снизу справа" }
        ];
        paneHtml += `
          <h2>Игровой оверлей участников</h2>
          <div class="tc-settings-card">
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Включить оверлей поверх окон и игр</div>
                <div class="tc-setting-row-desc">Отображает список участников комнаты, статусы микрофона и стрима поверх других программ (не мешает кликам)</div>
              </div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-ovl-en" type="checkbox" ${ovl.enabled ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Показывать только во время голосового звонка</div>
                <div class="tc-setting-row-desc">Когда открыта эта вкладка настроек, всегда активен живой предпросмотр</div>
              </div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-ovl-call" type="checkbox" ${ovl.onlyInCall ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Расположение и перетаскивание мышью</div>
                <div class="tc-setting-row-desc">${ovl.locked ? "Выберите угол экрана или разблокируйте для перетаскивания в любое место" : "Перетащите оверлей мышью в нужное место, затем закрепите"}</div>
              </div>
              <button id="tc-ovl-lock" class="tc-btn ${ovl.locked ? "tc-btn-ghost" : "tc-btn-primary"}">
                ${ovl.locked ? ICONS.unlock(15) : ICONS.lock(15)}
                <span>${ovl.locked ? "Переместить мышью" : "Закрепить позицию"}</span>
              </button>
            </div>
            <div class="tc-corner-grid">
              ${corners.map((c) => `<button type="button" class="tc-corner-btn ${ovl.corner === c.id ? "active" : ""}" data-ovl-corner="${c.id}">${esc(c.label)}</button>`).join("")}
            </div>
          </div>
          <div class="tc-settings-card">
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Стиль оверлея</div>
                <div class="tc-setting-row-desc">Оформление плашки участников поверх игр и окон</div>
              </div>
              <select id="tc-ovl-style" class="tc-input" style="width:200px">
                <option value="glass" ${(ovl.style || "glass") === "glass" ? "selected" : ""}>Стекло</option>
                <option value="pill" ${ovl.style === "pill" ? "selected" : ""}>Капсулы</option>
                <option value="minimal" ${ovl.style === "minimal" ? "selected" : ""}>Минимализм</option>
                <option value="card" ${ovl.style === "card" ? "selected" : ""}>Карточка</option>
              </select>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Режим отображения участников</div>
                <div class="tc-setting-row-desc">Кто показывается в списке поверх экрана</div>
              </div>
              <select id="tc-ovl-mode" class="tc-input" style="width:200px">
                <option value="all" ${ovl.displayMode === "all" ? "selected" : ""}>Все участники</option>
                <option value="speaking" ${ovl.displayMode === "speaking" ? "selected" : ""}>Только с микро / LIVE</option>
                <option value="compact" ${ovl.displayMode === "compact" ? "selected" : ""}>Компактный список</option>
              </select>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Размер аватарок</div>
              </div>
              <select id="tc-ovl-size" class="tc-input" style="width:200px">
                <option value="sm" ${ovl.avatarSize === "sm" ? "selected" : ""}>Маленький</option>
                <option value="md" ${ovl.avatarSize === "md" ? "selected" : ""}>Средний</option>
                <option value="lg" ${ovl.avatarSize === "lg" ? "selected" : ""}>Крупный</option>
              </select>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Прозрачность оверлея (${ovl.opacity}%)</div>
              </div>
              <input id="tc-ovl-opacity" type="range" min="30" max="100" step="5" value="${ovl.opacity}"/>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Фон-подложка и рамка</div>
                <div class="tc-setting-row-desc">Тёмная плашка за каждым участником (по умолчанию отключено для чистого вида)</div>
              </div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-ovl-bg" type="checkbox" ${ovl.showBackground ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Заголовок комнаты сверху</div>
                <div class="tc-setting-row-desc">Показывать название комнаты над списком участников</div>
              </div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-ovl-hdr" type="checkbox" ${ovl.showHeader ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Индикаторы статуса (В сети / Отошёл / DND)</div>
              </div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-ovl-sdot" type="checkbox" ${ovl.showStatusDot !== false ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Уведомляющие значки (стрим, камера, микрофон, звук)</div>
              </div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-ovl-icons" type="checkbox" ${ovl.showIcons !== false ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Показывать роли рядом с ником</div>
              </div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-ovl-role" type="checkbox" ${ovl.showRoleTag ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
          </div>
        `;
      } else if (this.settingsTab === "appearance") {
        const themes = [
          { id: "dark", name: "Тёмная (Discord)", bg: "#313338" },
          { id: "onyx", name: "Onyx (AMOLED)", bg: "#111216" },
          { id: "midnight", name: "Midnight", bg: "#202840" },
          { id: "graphite", name: "Graphite", bg: "#2a2a2a" }
        ];
        const accents = ["#5865f2", "#7289da", "#23a55a", "#eb459e", "#f0b232", "#00a8fc"];
        paneHtml += `
          <h2>Внешний вид и макет</h2>
          <div class="tc-settings-card">
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Язык интерфейса</div>
                <div class="tc-setting-row-desc">Русский / English — применяется ко всему интерфейсу моментально</div>
              </div>
              <select id="tc-lang-select" class="tc-input" style="width:160px">
                <option value="ru" ${(!NS.I18n || NS.I18n.lang !== "en") ? "selected" : ""}>Русский</option>
                <option value="en" ${(NS.I18n && NS.I18n.lang === "en") ? "selected" : ""}>English</option>
              </select>
            </div>
            <div class="tc-field-label">Тема оформления</div>
            <div class="tc-theme-grid">
              ${themes.map((t) => `<div class="tc-theme-card ${this.theme === t.id ? "active" : ""}" style="background:${t.bg}" data-theme-pick="${t.id}">${esc(t.name)}</div>`).join("")}
            </div>
            <div class="tc-field-label" style="margin-top:8px">Акцентный цвет</div>
            <div class="tc-accent-row">
              ${accents.map((c) => `<button class="tc-accent-swatch ${this.accent === c ? "active" : ""}" style="background:${c}" data-accent-pick="${c}"></button>`).join("")}
            </div>
          </div>
          <div class="tc-settings-card">
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Масштаб интерфейса (<span id="tc-ui-scale-val">${this.uiScale}%</span>)</div>
                <div class="tc-setting-row-desc">Уменьшает или увеличивает элементы и шрифты Kimerra (двойной клик — сброс на 100%)</div>
              </div>
              <input id="tc-ui-scale-range" type="range" min="75" max="150" step="5" value="${this.uiScale}"/>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              ${[75, 90, 100, 115, 125, 150].map((sc) => `<button type="button" class="tc-btn ${this.uiScale === sc ? "tc-btn-primary" : "tc-btn-ghost"}" style="height:28px;padding:0 10px;font-size:12px" data-scale-pick="${sc}">${sc}%</button>`).join("")}
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Ширина панели комнат (<span id="tc-sidebar-w-val">${this.sidebarWidth}</span> px)</div>
                <div class="tc-setting-row-desc">Тяните границу левой панели мышью или настройте ползунком (190–440 px)</div>
              </div>
              <input id="tc-sidebar-w-range" type="range" min="190" max="440" step="5" value="${this.sidebarWidth}"/>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Ширина правого чата (<span id="tc-chat-w-val">${this.chatWidth}</span> px)</div>
                <div class="tc-setting-row-desc">Тяните границу чата мышью или настройте ползунком (220–620 px)</div>
              </div>
              <input id="tc-chat-w-range" type="range" min="220" max="620" step="5" value="${this.chatWidth}"/>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Встраивать окно звонка внутрь Kimerra</div>
                <div class="tc-setting-row-desc">Если выключено — окно звонка открывается поверх</div>
              </div>
              <label class="tc-switch"><input id="tc-set-dock" type="checkbox" ${this.docked ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
          </div>
        `;
      } else if (this.settingsTab === "hdstream") {
        const hpAll = (NS.HdRtc && NS.HdRtc.prefs) || {};
        const defEng = hpAll.defaultEngine || hpAll.streamMode || "hd";
        const hdCfg = (NS.HdRtc && NS.HdRtc.getEnginePrefs) ? NS.HdRtc.getEnginePrefs("hd") : hpAll;
        const intCfg = (NS.HdRtc && NS.HdRtc.getEnginePrefs) ? NS.HdRtc.getEnginePrefs("interactive") : hpAll;
        const vwCfg = (NS.HdRtc && NS.HdRtc.getEnginePrefs) ? NS.HdRtc.getEnginePrefs("viewer") : hpAll;
        const nwCfg = (NS.HdRtc && NS.HdRtc.getEnginePrefs) ? NS.HdRtc.getEnginePrefs("network") : hpAll;
        paneHtml += `
          <h2>Настройки стримов</h2>
          <div class="tc-settings-card">
            <div style="font-weight:700;font-size:14px;color:#fff">Режим по умолчанию</div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Какой движок открывать при нажатии «Стрим»</div>
                <div class="tc-setting-row-desc">Каждый тип стрима имеет независимые настройки ниже</div>
              </div>
              <select id="tc-hdset-mode" class="tc-input" style="width:240px">
                <option value="hd" ${defEng !== "telemost" && defEng !== "interactive" ? "selected" : ""}>Kimerra HD / 2K–4K 60 FPS</option>
                <option value="interactive" ${defEng === "interactive" ? "selected" : ""}>Kimerra Interactive (RustDesk)</option>
                <option value="telemost" ${defEng === "telemost" ? "selected" : ""}>Телемост (Стандарт)</option>
              </select>
            </div>
          </div>

          <div class="tc-settings-card">
            <div style="font-weight:700;font-size:14px;color:#fff">Kimerra HD (DXGI + Pro Audio)</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
              <div>
                <label class="tc-field-label">Разрешение</label>
                <select id="tc-hdset-preset" class="tc-input">
                  <option value="hd60" ${hdCfg.preset === "hd60" ? "selected" : ""}>HD 720p</option>
                  <option value="fhd60" ${hdCfg.preset === "fhd60" ? "selected" : ""}>FullHD 1080p</option>
                  <option value="qhd60" ${hdCfg.preset === "qhd60" || !hdCfg.preset ? "selected" : ""}>2K 1440p</option>
                  <option value="native60" ${hdCfg.preset === "native60" ? "selected" : ""}>Нативное (Макс. качество)</option>
                </select>
              </div>
              <div>
                <label class="tc-field-label">FPS и кодек</label>
                <div style="display:flex;gap:8px">
                  <select id="tc-hdset-fps" class="tc-input" style="width:100px">
                    <option value="60" ${Number(hdCfg.fps) !== 30 ? "selected" : ""}>60 FPS</option>
                    <option value="30" ${Number(hdCfg.fps) === 30 ? "selected" : ""}>30 FPS</option>
                  </select>
                  <select id="tc-hdset-codec" class="tc-input" style="flex:1">
                    <option value="auto" ${hdCfg.codec === "auto" ? "selected" : ""}>Авто</option>
                    <option value="H264" ${hdCfg.codec === "H264" ? "selected" : ""}>H.264 (GPU)</option>
                    <option value="VP9" ${hdCfg.codec === "VP9" ? "selected" : ""}>VP9</option>
                    <option value="AV1" ${hdCfg.codec === "AV1" ? "selected" : ""}>AV1</option>
                  </select>
                </div>
              </div>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Битрейт видео: <span id="tc-hdset-br-v">${Math.round((hdCfg.bitrate || 15000) / 1000)}</span> Мбит/с</div>
                <div class="tc-setting-row-desc">${hdCfg.preset === "native60" ? "В режиме «Нативное» используется PeakConstrained VBR с качеством 95 (до 80 Мбит/с)" : "Для 1080p60 оптимально 12–16 Мбит/с, для 2K60 — 18–25 Мбит/с, для Нативного — 40–80 Мбит/с"}</div>
              </div>
              <input id="tc-hdset-br" type="range" min="4000" max="80000" step="1000" value="${hdCfg.bitrate || 15000}"/>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Оптимизация потока</div>
              </div>
              <select id="tc-hdset-hint" class="tc-input" style="width:200px">
                <option value="motion" ${hdCfg.contentHint === "motion" ? "selected" : ""}>Плавность (Игры)</option>
                <option value="detail" ${hdCfg.contentHint === "detail" ? "selected" : ""}>Чёткость (Текст/Код)</option>
              </select>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text"><div class="tc-setting-row-title">Захватывать курсор мыши</div></div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-hdset-cursor" type="checkbox" ${hdCfg.showCursor !== false ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text"><div class="tc-setting-row-title">Передавать стереозвук системы и игр</div></div>
              <div style="display:flex;align-items:center;gap:10px">
                <select id="tc-hdset-abr" class="tc-input" style="width:120px;height:32px;font-size:12px">
                  <option value="128" ${hdCfg.audioBitrate === 128 ? "selected" : ""}>128 kbps</option>
                  <option value="192" ${hdCfg.audioBitrate === 192 ? "selected" : ""}>192 kbps</option>
                  <option value="256" ${hdCfg.audioBitrate === 256 || !hdCfg.audioBitrate ? "selected" : ""}>256 kbps</option>
                  <option value="320" ${hdCfg.audioBitrate === 320 ? "selected" : ""}>320 kbps</option>
                </select>
                <label class="tc-switch tc-switch-blurple"><input id="tc-hdset-audio" type="checkbox" ${hdCfg.audio !== false ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
              </div>
            </div>
          </div>

          <div class="tc-settings-card">
            <div style="font-weight:700;font-size:14px;color:#fff">Kimerra Interactive (RustDesk — управление ПК)</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
              <div>
                <label class="tc-field-label">Доступ по умолчанию</label>
                <select id="tc-intset-acc" class="tc-input">
                  <option value="request" ${(intCfg.accessMode || "request") === "request" ? "selected" : ""}>По запросу</option>
                  <option value="open" ${intCfg.accessMode === "open" ? "selected" : ""}>Сразу с управлением</option>
                  <option value="view_only" ${intCfg.accessMode === "view_only" ? "selected" : ""}>Только просмотр</option>
                </select>
              </div>
              <div>
                <label class="tc-field-label">Качество</label>
                <select id="tc-intset-qual" class="tc-input">
                  <option value="native" ${intCfg.quality === "native" ? "selected" : ""}>Нативное (Макс. качество)</option>
                  <option value="best" ${intCfg.quality === "best" ? "selected" : ""}>Лучшее (2K • 22 Мбит/с)</option>
                  <option value="balanced" ${(intCfg.quality || "balanced") === "balanced" ? "selected" : ""}>Баланс (FullHD • 14 Мбит/с)</option>
                  <option value="low_latency" ${intCfg.quality === "low_latency" ? "selected" : ""}>Мин. задержка (720p)</option>
                </select>
              </div>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;padding-top:4px">
              <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--tc-text-primary);cursor:pointer">
                <input id="tc-intset-kb" type="checkbox" ${intCfg.allowKeyboard !== false ? "checked" : ""}/>
                <span>Клавиатура зрителей</span>
              </label>
              <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--tc-text-primary);cursor:pointer">
                <input id="tc-intset-safe" type="checkbox" ${intCfg.blockDangerousKeys !== false ? "checked" : ""}/>
                <span>Блок опасных (Alt+F4 / Win+R)</span>
              </label>
              <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--tc-text-primary);cursor:pointer">
                <input id="tc-intset-cur" type="checkbox" ${intCfg.showRemoteCursor !== false ? "checked" : ""}/>
                <span>Курсор зрителей</span>
              </label>
              <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--tc-text-primary);cursor:pointer">
                <input id="tc-intset-clip" type="checkbox" ${intCfg.allowClipboard ? "checked" : ""}/>
                <span>Общий буфер обмена</span>
              </label>
              <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--tc-text-primary);cursor:pointer">
                <input id="tc-intset-aud" type="checkbox" ${intCfg.audio !== false ? "checked" : ""}/>
                <span>Звук системы</span>
              </label>
            </div>
          </div>

          <div class="tc-settings-card">
            <div style="font-weight:700;font-size:14px;color:#fff">Телемост (Стандарт)</div>
            <div class="tc-info-banner">
              ${ICONS.info(18)}
              <div>Стандартная демонстрация экрана работает через сервер Яндекса Goloom (до 30 FPS / 2 Мбит/с) и видна даже участникам в обычном браузере без Kimerra.</div>
            </div>
          </div>

          <div class="tc-settings-card">
            <div style="font-weight:700;font-size:14px;color:#fff">Просмотр и сеть</div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text"><div class="tc-setting-row-title">Резкость картинки (<span id="tc-hdset-sh-v">${vwCfg.sharpness ?? 0}</span>%)</div></div>
              <input id="tc-hdset-sh" type="range" min="0" max="100" value="${vwCfg.sharpness ?? 0}"/>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text"><div class="tc-setting-row-title">Яркость (<span id="tc-hdset-brt-v">${(vwCfg.brightness ?? 0) > 0 ? "+" + vwCfg.brightness : (vwCfg.brightness ?? 0)}</span>)</div></div>
              <input id="tc-hdset-brt" type="range" min="-100" max="100" value="${vwCfg.brightness ?? 0}"/>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text"><div class="tc-setting-row-title">Контрастность (<span id="tc-hdset-ct-v">${(vwCfg.contrast ?? 0) > 0 ? "+" + vwCfg.contrast : (vwCfg.contrast ?? 0)}</span>)</div></div>
              <input id="tc-hdset-ct" type="range" min="-100" max="100" value="${vwCfg.contrast ?? 0}"/>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text"><div class="tc-setting-row-title">Насыщенность цветов (<span id="tc-hdset-sat-v">${(vwCfg.saturation ?? 0) > 0 ? "+" + vwCfg.saturation : (vwCfg.saturation ?? 0)}</span>)</div></div>
              <input id="tc-hdset-sat" type="range" min="-100" max="100" value="${vwCfg.saturation ?? 0}"/>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text"><div class="tc-setting-row-title">Громкость просмотра стрима (<span id="tc-hdset-svol-v">${vwCfg.streamVolume ?? 100}</span>%)</div></div>
              <input id="tc-hdset-svol" type="range" min="0" max="200" step="5" value="${vwCfg.streamVolume ?? 100}"/>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text"><div class="tc-setting-row-title">Показывать телеметрию потока (FPS, Мбит/с, мс)</div></div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-hdset-stats" type="checkbox" ${vwCfg.showStats !== false ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
            <div style="border-top:1px solid var(--tc-border);padding-top:10px;font-weight:700;font-size:13px;color:#fff">Свой TURN-сервер (опционально для жёсткого NAT)</div>
            <input id="tc-hdset-turn" class="tc-input" placeholder="turn:example.com:3478 (оставьте пустым для авто P2P)" value="${esc(nwCfg.customTurnUrl || "")}"/>
            <div style="display:flex;gap:8px">
              <input id="tc-hdset-turnu" class="tc-input" placeholder="Логин TURN" value="${esc(nwCfg.customTurnUser || "")}"/>
              <input id="tc-hdset-turnp" class="tc-input" type="password" placeholder="Пароль TURN" value="${esc(nwCfg.customTurnPass || "")}"/>
            </div>
          </div>
        `;
      } else if (this.settingsTab === "sounds") {
        const curTip = NS.Sounds.tipSound || "bell";
        paneHtml += `
          <h2>Звуки и уведомления</h2>
          <div class="tc-settings-card">
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Звуковые эффекты Discord</div>
                <div class="tc-setting-row-desc">Вход, выход, мьют, deafen, запуск стрима</div>
              </div>
              <label class="tc-switch"><input id="tc-set-sounds" type="checkbox" ${NS.Sounds.enabled ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Громкость эффектов (<span id="tc-snd-vol-v">${Math.round(NS.Sounds.volume * 100)}</span>%)</div>
              </div>
              <input id="tc-vol-range" type="range" min="0" max="1" step="0.05" value="${NS.Sounds.volume}"/>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="tc-btn tc-btn-ghost" data-snd="join">Тест: Вход</button>
              <button class="tc-btn tc-btn-ghost" data-snd="leave">Тест: Выход</button>
              <button class="tc-btn tc-btn-ghost" data-snd="mute">Тест: Мьют</button>
              <button class="tc-btn tc-btn-ghost" data-snd="stream">Тест: Стрим</button>
            </div>
          </div>

          <div class="tc-settings-card">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
              <div>
                <div class="tc-setting-row-title">Звук «Типнуть» (Tip)</div>
                <div class="tc-setting-row-desc">Этот звук прозвучит у вас, когда другой участник нажмёт ПКМ → «Типнуть»</div>
              </div>
              <button id="tc-tip-preview" class="tc-btn tc-btn-primary" style="height:30px;padding:0 12px;font-size:12px">Прослушать</button>
            </div>
            <div class="tc-tip-grid">
              ${(NS.TIP_SOUNDS || []).map((t) => `
                <button type="button" class="tc-tip-chip ${t.id === curTip ? "selected" : ""}" data-tip-pick="${esc(t.id)}">${esc(t.name)}</button>
              `).join("")}
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Громкость Типов (${Math.round(NS.Sounds.tipVolume * 100)}%)</div>
              </div>
              <input id="tc-tip-vol-range" type="range" min="0" max="1" step="0.05" value="${NS.Sounds.tipVolume}"/>
            </div>
          </div>

          <div class="tc-settings-card">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
              <div>
                <div class="tc-setting-row-title">Тычки (Poke — без звука)</div>
                <div class="tc-setting-row-desc">Выводит на экран сообщение/эмодзи без звукового сигнала (ПКМ по участнику → «Тыкнуть»)</div>
              </div>
              <button id="tc-poke-test" class="tc-btn tc-btn-primary" style="height:30px;padding:0 12px;font-size:12px">Проверить</button>
            </div>
            <div style="display:grid;grid-template-columns:1fr 90px;gap:8px">
              <div>
                <label class="tc-field-label">Мой текст для исходящих тычек</label>
                <input id="tc-poke-text" class="tc-input" maxlength="64" placeholder="Например: Алло, проснись!" value="${esc(NS.Sync.pokePrefs?.text || "")}"/>
              </div>
              <div>
                <label class="tc-field-label">Эмодзи</label>
                <input id="tc-poke-emoji" class="tc-input" maxlength="8" value="${esc(NS.Sync.pokePrefs?.emoji || "👉")}" style="text-align:center;font-size:16px"/>
              </div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              ${["👉", "👋", "⚡", "👀", "❤️", "🔥", "🔔", "🗿"].map((em) => `<button type="button" class="tc-btn tc-btn-ghost" data-poke-emo="${em}" style="height:28px;padding:0 9px;font-size:15px">${em}</button>`).join("")}
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <div>
                <label class="tc-field-label">Размер входящей тычки</label>
                <select id="tc-poke-size" class="tc-input">
                  <option value="sm" ${(NS.Sync.pokePrefs?.size === "sm") ? "selected" : ""}>Маленький</option>
                  <option value="md" ${(!NS.Sync.pokePrefs?.size || NS.Sync.pokePrefs?.size === "md") ? "selected" : ""}>Средний</option>
                  <option value="lg" ${(NS.Sync.pokePrefs?.size === "lg") ? "selected" : ""}>Крупный</option>
                </select>
              </div>
              <div>
                <label class="tc-field-label">Расположение на экране</label>
                <select id="tc-poke-pos" class="tc-input">
                  <option value="center" ${(!NS.Sync.pokePrefs?.position || NS.Sync.pokePrefs?.position === "center") ? "selected" : ""}>По центру (по умолчанию)</option>
                  <option value="top" ${NS.Sync.pokePrefs?.position === "top" ? "selected" : ""}>Сверху по центру</option>
                  <option value="bottom" ${NS.Sync.pokePrefs?.position === "bottom" ? "selected" : ""}>Снизу по центру</option>
                  <option value="top-left" ${NS.Sync.pokePrefs?.position === "top-left" ? "selected" : ""}>Сверху слева</option>
                  <option value="top-right" ${NS.Sync.pokePrefs?.position === "top-right" ? "selected" : ""}>Сверху справа</option>
                  <option value="bottom-left" ${NS.Sync.pokePrefs?.position === "bottom-left" ? "selected" : ""}>Снизу слева</option>
                  <option value="bottom-right" ${NS.Sync.pokePrefs?.position === "bottom-right" ? "selected" : ""}>Снизу справа</option>
                </select>
              </div>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Запретить принимать входящие тычки</div>
                <div class="tc-setting-row-desc">Полностью блокирует всплывающие тычки от других участников</div>
              </div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-poke-block" type="checkbox" ${NS.Sync.pokePrefs?.blockIncoming ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
          </div>

          <div class="tc-settings-card">
            <div style="font-weight:700;font-size:14px;color:#fff">Уведомления</div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Уведомления и подсказки от Яндекс Телемоста</div>
                <div class="tc-setting-row-desc">Системные уведомления, всплывашки и обучающие карточки Телемоста (по умолчанию выключено)</div>
              </div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-block-ym-notif" type="checkbox" ${!NS.Api.blockYandexNotifications ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Показывать уведомление об обновлении Kimerra сверху</div>
                <div class="tc-setting-row-desc">Верхняя полоса при выходе новой версии Kimerra на GitHub</div>
              </div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-kimerra-upd-notif" type="checkbox" ${(NS.Sync.updaterState?.showBanner !== false) ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
          </div>
          ${(() => {
            const chs = NS.Sync.getChannels();
            if (!chs.length) return "";
            return `
              <div class="tc-settings-card">
                <div style="font-weight:700;font-size:14px;color:#fff">Звуки уведомлений по каналам (только у вас)</div>
                <div style="font-size:12px;color:var(--tc-text-muted);margin-top:-4px">Вы можете отключить звуки входа/выхода, стримов и плашек входа для конкретных каналов</div>
                ${chs.map((c) => {
                  const muted = NS.Sync.isChannelNotifsMuted(c.chat_id);
                  const globOff = NS.Sync.getChannelFeatures(c.chat_id).allowNotifications === false;
                  return `
                    <div class="tc-setting-row">
                      <div class="tc-setting-row-text">
                        <div class="tc-setting-row-title" data-tc-no-i18n="1">${esc(c.name || "Канал")}</div>
                        <div class="tc-setting-row-desc">${globOff ? "Отключено глобально администратором канала" : (muted ? "Заглушено для вас" : "Звуки и плашки включены")}</div>
                      </div>
                      <label class="tc-switch tc-switch-blurple"><input type="checkbox" data-ch-notif-toggle="${esc(c.chat_id)}" ${!muted ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
                    </div>
                  `;
                }).join("")}
              </div>
            `;
          })()}
        `;
      } else if (this.settingsTab === "system") {
        const sys = (await NS.Api.nativeGetSystemPrefs().catch(() => null)) || { ok: true, gpuAccel: true, autoStart: false };
        paneHtml += `
          <h2>Система и производительность</h2>
          <div class="tc-settings-card">
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Аппаратное ускорение GPU</div>
                <div class="tc-setting-row-desc">Использует видеокарту для плавного видео, стримов и интерфейса (рекомендуется)</div>
              </div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-sys-gpu" type="checkbox" ${sys.gpuAccel !== false ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
            ${this.gpuRestartNeeded ? `
              <div class="tc-info-banner" style="justify-content:space-between;align-items:center">
                <div style="display:flex;align-items:center;gap:10px">
                  ${ICONS.info(18)}
                  <span>Чтобы применить изменение аппаратного ускорения GPU, перезапустите Kimerra.</span>
                </div>
                <button id="tc-sys-restart" class="tc-btn tc-btn-primary" style="height:30px;padding:0 12px;font-size:12px">Перезапустить Kimerra</button>
              </div>
            ` : ""}
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Запускать Kimerra при запуске ПК</div>
                <div class="tc-setting-row-desc">Автозапуск вместе с Windows (по умолчанию выключено)</div>
              </div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-sys-autostart" type="checkbox" ${sys.autoStart ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Высокий приоритет процесса и таймер 1 мс</div>
                <div class="tc-setting-row-desc">Стабилизирует FPS и снижает лаги звука/стрима в играх</div>
              </div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-sys-perf" type="checkbox" ${localStorage.getItem("tc_perf_boost") !== "0" ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
          </div>
        `;
      } else if (this.settingsTab === "updates") {
        const up = NS.Sync.updaterState || {};
        const pr = up.progress || {};
        const pct = Math.max(0, Math.min(100, pr.percent || 0));
        const modeLabel = up.isPortable ? "Portable (Единый файл KimerraPortable.exe)" : "Патч (Kimerra.exe)";
        const sizeMb = up.assetSize ? (up.assetSize / (1024 * 1024)).toFixed(1) + " МБ" : "";
        const tm = NS.Sync.tmUpdaterState || {};
        const tmPr = tm.progress || {};
        const tmPct = Math.max(0, Math.min(100, tmPr.percent || 0));
        const tmSizeMb = tm.size ? (tm.size / (1024 * 1024)).toFixed(1) + " МБ" : "";
        const tmStageLabel = tmPr.detail
          || (tmPr.state === "verifying" ? "Проверка SHA-256..."
            : tmPr.state === "extracting" || tmPr.state === "unpacking" ? "Распаковка MSI в песочницу (без следов)..."
            : tmPr.state === "packing" ? "Переупаковка KimerraPortable.exe..."
            : tmPr.state === "applying" ? "Применение обновления и перезапуск..."
            : "Скачивание обновления Телемоста...");
        const upStageLabel = pr.detail
          || (pr.state === "preparing" ? "Перенос профиля и встроенного Телемоста..."
            : pr.state === "applying" ? "Применение обновления и перезапуск..."
            : "Скачивание обновления с GitHub...");
        const fmtProgBytes = (p) => {
          if (!p || !p.downloadedBytes) return "";
          const dlMb = (p.downloadedBytes / (1024 * 1024)).toFixed(1);
          if (p.totalBytes > 0) return `${dlMb} / ${(p.totalBytes / (1024 * 1024)).toFixed(1)} МБ • `;
          return `${dlMb} МБ • `;
        };
        if (!tm.checked && !tm.checking && !tm.installing) {
          NS.Sync.checkTelemostUpdate(true).catch(() => {});
        }
        paneHtml += `
          <h2>Обновления Kimerra</h2>
          <div class="tc-settings-card">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
              <div>
                <div style="font-size:15px;font-weight:700;color:#fff">Текущая версия: v${esc(up.currentVersion || "1.2.1")}</div>
                <div style="font-size:12px;color:var(--tc-text-muted);margin-top:2px">Режим: ${esc(modeLabel)}</div>
                <div style="font-size:12px;color:var(--tc-text-muted);margin-top:2px">Репозиторий: <a href="${esc(up.releaseUrl || "https://github.com/trx7111/Kimerra/releases")}" target="_blank" style="color:#8ea1e1">github.com/trx7111/Kimerra</a></div>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button id="tc-upd-check" class="tc-btn tc-btn-ghost" ${up.checking || up.installing ? "disabled" : ""}>
                  ${ICONS.refresh(14)} <span>${up.checking ? "Проверка..." : "Проверить обновления"}</span>
                </button>
                ${up.hasUpdate && up.downloadUrl ? `
                  <button id="tc-upd-install" class="tc-btn tc-btn-success" ${up.installing ? "disabled" : ""}>
                    ${ICONS.download(14)} <span>${up.installing ? "Обновляю..." : `Обновить до v${esc(up.latestVersion)} ${sizeMb ? "(" + esc(sizeMb) + ")" : ""}`}</span>
                  </button>
                ` : ""}
              </div>
            </div>
            ${up.checked ? `
              <div class="tc-info-banner" style="border-color:${up.hasUpdate ? "rgba(35,165,90,0.5)" : (up.error ? "rgba(218,55,60,0.4)" : "var(--tc-border)")}">
                ${ICONS.info(17)}
                <div>
                  ${up.error
                    ? `<div style="color:#f87171">${esc(up.error)}</div>`
                    : up.hasUpdate
                    ? `<div style="color:#4ade80;font-weight:700">Доступна новая версия Kimerra v${esc(up.latestVersion)}!</div>`
                    : `<div style="color:#4ade80">У вас установлена последняя версия (v${esc(up.latestVersion || up.currentVersion)}).</div>`}
                  ${up.changelog ? `<pre style="margin:6px 0 0;white-space:pre-wrap;font-family:inherit;font-size:12px;color:var(--tc-text-secondary)">${esc(up.changelog.slice(0, 600))}</pre>` : ""}
                </div>
              </div>
            ` : ""}
            ${up.installing ? `
              <div style="display:flex;flex-direction:column;gap:6px">
                <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--tc-text-secondary)">
                  <span id="tc-upd-prog-lbl">${esc(upStageLabel)}</span>
                  <span id="tc-upd-prog-pct">${esc(fmtProgBytes(pr))}${pct}%</span>
                </div>
                <div class="tc-upd-progress"><div id="tc-upd-prog-bar" class="tc-upd-progress-bar" style="width:${pct}%"></div></div>
              </div>
            ` : ""}
          </div>
          <div class="tc-settings-card">
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Автоматически проверять обновления при запуске</div>
                <div class="tc-setting-row-desc">Уведомляет при выходе новой версии на GitHub</div>
              </div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-upd-autochk" type="checkbox" ${up.autoCheck !== false ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
            <div class="tc-setting-row">
              <div class="tc-setting-row-text">
                <div class="tc-setting-row-title">Автоматически скачивать и устанавливать обновления</div>
                <div class="tc-setting-row-desc">Автообновление при обнаружении нового релиза</div>
              </div>
              <label class="tc-switch tc-switch-blurple"><input id="tc-upd-autoinst" type="checkbox" ${up.autoInstall ? "checked" : ""}/><span class="tc-switch-slider"></span></label>
            </div>
            ${up.isPortable ? `
              <div class="tc-info-banner">
                ${ICONS.shield(18)}
                <div>
                  <div><b>Портативный режим (Единый файл KimerraPortable.exe):</b> при обновлении Kimerra с GitHub загружается только компактная часть самой оболочки (~2 МБ через HTTP Range), а ваш аккаунт и встроенный Телемост переносятся внутри одного .exe без лишних файлов на ПК.</div>
                  <div style="color:var(--tc-text-muted);font-size:12px;margin-top:2px">Если сам Яндекс Телемост обновляется, Kimerra встраивает новый runtime обратно в единый KimerraPortable.exe и удаляет все временные/системные следы.</div>
                </div>
              </div>
            ` : ""}
          </div>
          <div class="tc-settings-card">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
              <div>
                <div style="font-size:15px;font-weight:700;color:#fff">${up.isPortable ? "Встроенный Яндекс Телемост (Zero-Trace)" : "Яндекс Телемост (Базовый клиент)"}</div>
                <div style="font-size:12px;color:var(--tc-text-muted);margin-top:2px">
                  ${up.isPortable ? "Встроенная версия:" : "Установленная версия:"} <b>${esc(tm.currentVersion || "проверяется...")}</b>${tm.latestVersion ? ` • Актуальная на сервере Яндекса: <b>${esc(tm.latestVersion)}</b>` : ""}
                </div>
                <div style="font-size:12px;color:var(--tc-text-muted);margin-top:2px">
                  ${up.isPortable
                    ? "Обновление скачивается и вшивается внутрь единого KimerraPortable.exe — после обновления на диске не остаётся лишних файлов"
                    : "Обновление скачивается с официального сервера Яндекса и устанавливается в штатном режиме Яндекс Телемоста"}
                </div>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button id="tc-tmupd-check" class="tc-btn tc-btn-ghost" ${tm.checking || tm.installing ? "disabled" : ""}>
                  ${ICONS.refresh(14)} <span>${tm.checking ? "Проверка..." : "Проверить Телемост"}</span>
                </button>
                ${tm.hasUpdate && tm.downloadUrl ? `
                  <button id="tc-tmupd-install" class="tc-btn tc-btn-success" ${tm.installing ? "disabled" : ""}>
                    ${ICONS.download(14)} <span>${tm.installing ? "Обновляю..." : `Обновить Телемост до ${esc(tm.latestVersion)} ${tmSizeMb ? "(" + esc(tmSizeMb) + ")" : ""}`}</span>
                  </button>
                ` : ""}
              </div>
            </div>
            ${tm.checked || tm.error ? `
              <div class="tc-info-banner" style="border-color:${tm.hasUpdate ? "rgba(35,165,90,0.5)" : (tm.error ? "rgba(218,55,60,0.4)" : "var(--tc-border)")}">
                ${ICONS.info(17)}
                <div>
                  ${tm.error
                    ? `<div style="color:#f87171">${esc(tm.error)}</div>`
                    : tm.hasUpdate
                    ? `<div style="color:#4ade80;font-weight:700">Доступна новая версия Яндекс Телемоста ${esc(tm.latestVersion)}!</div>`
                    : `<div style="color:#4ade80">${up.isPortable ? "Встроенный" : "Установленный"} Яндекс Телемост актуален (${esc(tm.latestVersion || tm.currentVersion || "ок")}).</div>`}
                </div>
              </div>
            ` : ""}
            ${tm.installing ? `
              <div style="display:flex;flex-direction:column;gap:6px">
                <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--tc-text-secondary)">
                  <span id="tc-tmupd-prog-lbl">${esc(tmStageLabel)}</span>
                  <span id="tc-tmupd-prog-pct">${esc(fmtProgBytes(tmPr))}${tmPct}%</span>
                </div>
                <div class="tc-upd-progress"><div id="tc-tmupd-prog-bar" class="tc-upd-progress-bar" style="width:${tmPct}%"></div></div>
              </div>
            ` : ""}
          </div>
        `;
      } else if (this.settingsTab === "about") {
        const st = await NS.Api.nativeStatus();
        if (!NS.Sync.uniqueUsersState.ok && !NS.Sync.uniqueUsersState.loading) {
          NS.Sync.fetchUniqueUsersCount(false).catch(() => {});
        }
        const uStats = NS.Sync.uniqueUsersState || {};
        const countLabel = uStats.loading
          ? "Загрузка..."
          : (uStats.ok && typeof uStats.totalUsers === "number")
          ? `${uStats.totalUsers.toLocaleString("ru-RU")} уник. чел.`
          : "Нет связи со счётчиком";
        paneHtml += `
          <h2>О Kimerra</h2>
          <div class="tc-settings-card">
            <div class="tc-about-hero">
              ${ICONS.kimerraLogo(64)}
              <div>
                <div style="font-size:20px;font-weight:800;color:#fff">Kimerra v${esc((window.__TC_NATIVE__ && window.__TC_NATIVE__.version) || "1.2.1")}</div>
                <div style="font-size:13px;color:var(--tc-text-secondary);margin-top:3px">
                  ${(window.__TC_NATIVE__ && window.__TC_NATIVE__.isPortable) ? "KimerraPortable.exe (Zero-Trace автономная редакция)" : "Kimerra.exe (Патч-лаунчер для Яндекс Телемоста)"}
                </div>
              </div>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-top:6px">
              <div>
                <div style="font-size:13px;font-weight:700;color:#fff">Пользователей Kimerra</div>
                <div style="font-size:12px;color:var(--tc-text-muted);margin-top:2px">Анонимный счётчик установок (защищён от накрутки перезаходами и сменой аккаунта)</div>
              </div>
              <div style="display:flex;align-items:center;gap:8px">
                <span id="tc-about-users-count" class="tc-stats-badge">${ICONS.friends(16)} <span>${esc(countLabel)}</span></span>
                <button id="tc-about-refresh-stats" class="tc-btn tc-btn-ghost" style="height:34px;padding:0 10px" title="Обновить счётчик">${ICONS.refresh(14)}</button>
              </div>
            </div>
            <div class="tc-info-banner">
              ${ICONS.shield(18)}
              <div>
                <div><b>Приватность и хранение данных:</b> Kimerra не собирает и не отправляет ваши личные данные.</div>
                <div style="color:var(--tc-text-muted);font-size:12px;margin-top:2px">Все каналы, комнаты, роли, баны, аватарки и сообщения хранятся исключительно на серверах Яндекс Телемоста — при переустановке ПК или смене устройства всё сохраняется автоматически.</div>
              </div>
            </div>
            <div style="font-size:11px;color:var(--tc-text-muted);font-family:monospace">
              store=${!!NS.Api.store} api=${!!NS.Api.apiClient} msg=${!!NS.Api.msgClient} online=${!!NS.Api.onlineService} native=${!!(st && st.ok)} tray=${esc((st && st.trayMode) || "none")} portable=${!!(window.__TC_NATIVE__ && window.__TC_NATIVE__.isPortable)}
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button id="tc-set-classic" class="tc-btn tc-btn-ghost">Переключиться в классический Телемост</button>
              <button id="tc-set-quit" class="tc-btn tc-btn-danger">Выйти из Kimerra</button>
            </div>
          </div>
        `;
      }

      paneHtml += `</div></div>`;

      root.innerHTML = `
        ${navHtml}
        ${paneHtml}
        <button class="tc-esc-close" data-s-close title="Закрыть настройки (Esc)">
          <span class="tc-esc-circle">${ICONS.close(16)}</span>
          <span style="font-size:11px;font-weight:700">ESC</span>
        </button>
      `;

      root.querySelectorAll("[data-stab]").forEach((b) => {
        b.onclick = () => {
          this.stopMicVuTest();
          this.stopCamPreview();
          this.settingsTab = b.dataset.stab;
          this.renderSettings();
        };
      });
      root.querySelector("[data-s-close]").onclick = () => this.closeSettings();

      // Bind tab-specific handlers
      root.querySelectorAll("[data-set-st]").forEach((b) => {
        b.onclick = async () => {
          try {
            const nextSt = await NS.Sync.setMyStatus(b.dataset.setSt);
            this.toast(`Статус обновлён: ${statusLabel(nextSt)}`, "success");
            this.renderSettings();
          } catch { this.toast("Не удалось сменить статус", "warn"); }
        };
      });

      const gameActChk = root.querySelector("#tc-show-game-activity");
      if (gameActChk) {
        gameActChk.onchange = async () => {
          await NS.Sync.setShowGameActivity(gameActChk.checked);
          this.renderSettings();
        };
      }

      const selMic = root.querySelector("#tc-sel-mic");
      if (selMic) {
        selMic.onchange = async () => {
          await NS.Sync.setInputDevice(selMic.value || "");
          this.toast("Микрофон переключён", "success");
        };
      }
      const selSpk = root.querySelector("#tc-sel-spk");
      if (selSpk) {
        selSpk.onchange = async () => {
          await NS.Sync.setOutputDevice(selSpk.value || "");
          this.toast("Устройство вывода переключено", "success");
        };
      }

      root.querySelectorAll("[data-set-vprof]").forEach((b) => {
        b.onclick = async () => {
          await NS.Sync.setVoiceProfile(b.dataset.setVprof);
          root.querySelectorAll("[data-set-vprof]").forEach((x) => x.classList.toggle("active", x === b));
          this.toast(`Профиль: ${b.textContent.trim()}`, "info");
        };
      });
      const setVfxEnabledChk = root.querySelector("#tc-set-vfx-enabled");
      if (setVfxEnabledChk) {
        setVfxEnabledChk.onchange = async () => {
          await NS.Sync.setVoiceFxEnabled(setVfxEnabledChk.checked);
          this.renderSettings();
        };
      }
      const setVfxDd = root.querySelector("#tc-set-vfx-dd");
      const setVfxBtn = root.querySelector("#tc-set-vfx-btn");
      const setVfxLbl = root.querySelector("#tc-set-vfx-lbl");
      if (setVfxDd && setVfxBtn) {
        setVfxBtn.onclick = () => setVfxDd.classList.toggle("open");
        root.querySelectorAll("[data-set-vfx-opt]").forEach((optBtn) => {
          optBtn.onclick = async () => {
            const chosenId = optBtn.dataset.setVfxOpt;
            await NS.Sync.setVoiceEffect(chosenId);
            const meta = NS.VoiceFx && NS.VoiceFx.getEffectMeta(chosenId);
            if (setVfxLbl) setVfxLbl.textContent = meta ? meta.name : chosenId;
            root.querySelectorAll("[data-set-vfx-opt]").forEach((x) => {
              const act = x === optBtn;
              x.classList.toggle("active", act);
              if (x.lastElementChild) x.lastElementChild.textContent = act ? "✓" : "";
            });
            setVfxDd.classList.remove("open");
            this.toast(chosenId === "none" ? "Эффекты голоса выключены" : `Эффект: ${meta ? meta.name : chosenId}`, "success");
          };
        });
      }
      const setVfxMon = root.querySelector("#tc-set-vfx-mon");
      if (setVfxMon && NS.VoiceFx) {
        setVfxMon.onchange = async () => {
          await NS.VoiceFx.setSelfMonitor(setVfxMon.checked);
        };
      }
      const spAddBtn = root.querySelector("#tc-sp-add-btn");
      const spFileIn = root.querySelector("#tc-sp-file-in");
      if (spAddBtn && spFileIn && NS.VoiceFx) {
        spAddBtn.onclick = () => spFileIn.click();
        spFileIn.onchange = async () => {
          const f = spFileIn.files && spFileIn.files[0];
          if (!f) return;
          try {
            await NS.VoiceFx.addCustomSoundpadClip(f);
            this.toast("Звук добавлен в саундпад", "success");
            this.renderSettings();
          } catch (err) {
            this.toast((err && err.message) || "Не удалось загрузить аудиофайл", "error");
          }
        };
      }
      const spStopBtn = root.querySelector("#tc-sp-stop-btn");
      if (spStopBtn && NS.VoiceFx) spStopBtn.onclick = () => NS.VoiceFx.stopSoundpad(true);
      const spVolRng = root.querySelector("#tc-sp-vol-rng");
      const spVolLbl = root.querySelector("#tc-sp-vol-lbl");
      if (spVolRng && NS.VoiceFx) {
        spVolRng.oninput = () => {
          NS.VoiceFx.setSoundpadVolume(spVolRng.value);
          if (spVolLbl) spVolLbl.textContent = spVolRng.value + "%";
        };
      }
      root.querySelectorAll("[data-set-sp-play]").forEach((pb) => {
        pb.onclick = async () => {
          try {
            await NS.Sync.playSoundpadClip(pb.dataset.setSpPlay);
          } catch (err) {
            this.toast((err && err.message) || "Ошибка воспроизведения", "error");
          }
        };
      });
      root.querySelectorAll("[data-set-sp-del]").forEach((db) => {
        db.onclick = async () => {
          if (NS.VoiceFx) await NS.VoiceFx.removeCustomSoundpadClip(db.dataset.setSpDel);
          this.renderSettings();
        };
      });

      const micBtn = root.querySelector("#tc-mic-test-btn");
      if (micBtn) {
        micBtn.onclick = async () => {
          if (this._vuStream) {
            this.stopMicVuTest();
            this.renderSettings();
            return;
          }
          try {
            const devId = root.querySelector("#tc-sel-mic")?.value || "";
            if (devId && devId !== NS.Sync.audioPrefs.inputDeviceId) {
              await NS.Sync.setInputDevice(devId);
            }
            const audioConstraint = NS.Sync._resolveChromiumMicConstraint
              ? await NS.Sync._resolveChromiumMicConstraint("standard")
              : true;
            this._vuStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint });
            const ac = new (window.AudioContext || window.webkitAudioContext)();
            const src = ac.createMediaStreamSource(this._vuStream);
            const an = ac.createAnalyser();
            an.fftSize = 256;
            src.connect(an);
            const data = new Uint8Array(an.frequencyBinCount);
            const bar = root.querySelector("#tc-vu-bar");
            const loop = () => {
              if (!this._vuStream) { ac.close().catch(() => {}); return; }
              an.getByteFrequencyData(data);
              let sum = 0;
              for (let i = 0; i < data.length; i++) sum += data[i];
              const pct = Math.min(100, Math.round((sum / data.length / 128) * 100));
              if (bar) bar.style.width = pct + "%";
              this._vuRaf = requestAnimationFrame(loop);
            };
            micBtn.textContent = "Остановить";
            loop();
          } catch { this.toast("Нет доступа к микрофону", "error"); }
        };
      }

      const camBtn = root.querySelector("#tc-cam-test-btn");
      if (camBtn) {
        const vid = root.querySelector("#tc-cam-preview");
        if (this._camStream && vid) vid.srcObject = this._camStream;
        camBtn.onclick = async () => {
          if (this._camStream) {
            this.stopCamPreview();
            this.renderSettings();
            return;
          }
          try {
            const devId = root.querySelector("#tc-sel-cam")?.value;
            this._camStream = await navigator.mediaDevices.getUserMedia({ video: devId ? { deviceId: devId } : true });
            this.renderSettings();
          } catch { this.toast("Не удалось запустить камеру", "error"); }
        };
      }

      const jm = root.querySelector("#tc-join-muted");
      if (jm) jm.onchange = (e) => localStorage.setItem("tc_join_muted", e.target.checked ? "1" : "0");

      const pb = root.querySelector("#tc-perf-boost");
      if (pb) pb.onchange = async (e) => {
        const en = e.target.checked;
        localStorage.setItem("tc_perf_boost", en ? "1" : "0");
        await NS.Api.nativeSetPerfBoost(en);
        this.toast(en ? "Приоритет процесса повышен" : "Обычный приоритет процесса", "info");
      };

      const hkAdd = root.querySelector("#tc-hk-add");
      if (hkAdd) {
        hkAdd.onclick = () => {
          NS.Sync.addHotkey("toggle_mic");
          this.renderSettings();
        };
      }
      root.querySelectorAll("[data-hk-act]").forEach((sel) => {
        sel.onchange = async () => {
          await NS.Sync.updateHotkey(sel.dataset.hkAct, { action: sel.value });
          this.renderSettings();
        };
      });
      root.querySelectorAll("[data-hk-del]").forEach((btn) => {
        btn.onclick = async () => {
          if (this._recordingHotkeyId === btn.dataset.hkDel) {
            this._recordingHotkeyId = null;
            await NS.Sync.setHotkeysRecording(false);
          }
          await NS.Sync.removeHotkey(btn.dataset.hkDel);
          this.renderSettings();
        };
      });
      root.querySelectorAll("[data-hk-en]").forEach((chk) => {
        chk.onchange = async () => {
          await NS.Sync.updateHotkey(chk.dataset.hkEn, { enabled: chk.checked });
        };
      });
      root.querySelectorAll("[data-hk-rec]").forEach((btn) => {
        btn.onclick = async () => {
          const hkId = btn.dataset.hkRec;
          if (this._recTimeout) {
            clearTimeout(this._recTimeout);
            this._recTimeout = null;
          }
          if (this._recordingHotkeyId === hkId) {
            this._recordingHotkeyId = null;
            window.__tcHotkeyCaptured = null;
            await NS.Sync.setHotkeysRecording(false);
            this.renderSettings();
            return;
          }
          this._recordingHotkeyId = hkId;
          window.__tcHotkeyCaptured = async (cap) => {
            if (this._recTimeout) {
              clearTimeout(this._recTimeout);
              this._recTimeout = null;
            }
            window.__tcHotkeyCaptured = null;
            this._recordingHotkeyId = null;
            if (cap && cap.vk) {
              await NS.Sync.updateHotkey(hkId, {
                modifiers: cap.modifiers || 0,
                vk: cap.vk,
                label: cap.label || `VK_${cap.vk}`
              });
              this.toast(`Назначено: ${cap.label}`, "success");
            }
            this.renderSettings();
          };
          this._recTimeout = setTimeout(async () => {
            this._recTimeout = null;
            if (this._recordingHotkeyId === hkId) {
              this._recordingHotkeyId = null;
              window.__tcHotkeyCaptured = null;
              await NS.Sync.setHotkeysRecording(false).catch(() => {});
              if (this.settingsOpen) this.renderSettings();
            }
          }, 15000);
          await NS.Sync.setHotkeysRecording(true);
          this.renderSettings();
        };
      });

      const ovlEn = root.querySelector("#tc-ovl-en");
      if (ovlEn) ovlEn.onchange = async () => { await NS.Sync.updateOverlayConfig({ enabled: ovlEn.checked }); this.renderSettings(); };
      const ovlCall = root.querySelector("#tc-ovl-call");
      if (ovlCall) ovlCall.onchange = async () => { await NS.Sync.updateOverlayConfig({ onlyInCall: ovlCall.checked }); };
      const ovlLock = root.querySelector("#tc-ovl-lock");
      if (ovlLock) ovlLock.onclick = async () => {
        const cur = NS.Sync.getOverlayConfig();
        await NS.Sync.updateOverlayConfig({ locked: !cur.locked });
        this.renderSettings();
      };
      root.querySelectorAll("[data-ovl-corner]").forEach((b) => {
        b.onclick = async () => {
          await NS.Sync.updateOverlayConfig({ corner: b.dataset.ovlCorner, customX: -1, customY: -1 });
          this.renderSettings();
        };
      });
      const ovlStyle = root.querySelector("#tc-ovl-style");
      if (ovlStyle) ovlStyle.onchange = () => NS.Sync.updateOverlayConfig({ style: ovlStyle.value });
      const ovlMode = root.querySelector("#tc-ovl-mode");
      if (ovlMode) ovlMode.onchange = () => NS.Sync.updateOverlayConfig({ displayMode: ovlMode.value });
      const ovlSize = root.querySelector("#tc-ovl-size");
      if (ovlSize) ovlSize.onchange = () => NS.Sync.updateOverlayConfig({ avatarSize: ovlSize.value });
      const ovlOp = root.querySelector("#tc-ovl-opacity");
      if (ovlOp) ovlOp.oninput = async () => {
        await NS.Sync.updateOverlayConfig({ opacity: parseInt(ovlOp.value, 10) });
        const lbl = ovlOp.closest(".tc-setting-row")?.querySelector(".tc-setting-row-title");
        if (lbl) lbl.textContent = `Прозрачность оверлея (${ovlOp.value}%)`;
      };
      const ovlBg = root.querySelector("#tc-ovl-bg");
      if (ovlBg) ovlBg.onchange = () => NS.Sync.updateOverlayConfig({ showBackground: ovlBg.checked });
      const ovlHdr = root.querySelector("#tc-ovl-hdr");
      if (ovlHdr) ovlHdr.onchange = () => NS.Sync.updateOverlayConfig({ showHeader: ovlHdr.checked });
      const ovlSdot = root.querySelector("#tc-ovl-sdot");
      if (ovlSdot) ovlSdot.onchange = () => NS.Sync.updateOverlayConfig({ showStatusDot: ovlSdot.checked });
      const ovlIcons = root.querySelector("#tc-ovl-icons");
      if (ovlIcons) ovlIcons.onchange = () => NS.Sync.updateOverlayConfig({ showIcons: ovlIcons.checked });
      const ovlRole = root.querySelector("#tc-ovl-role");
      if (ovlRole) ovlRole.onchange = () => NS.Sync.updateOverlayConfig({ showRoleTag: ovlRole.checked });

      const updChk = root.querySelector("#tc-upd-check");
      if (updChk) updChk.onclick = async () => {
        await NS.Sync.checkForUpdates(false);
        this.renderSettings();
      };
      const updInst = root.querySelector("#tc-upd-install");
      if (updInst) updInst.onclick = async () => {
        await NS.Sync.installUpdate();
        this.renderSettings();
      };
      const tmUpdChk = root.querySelector("#tc-tmupd-check");
      if (tmUpdChk) tmUpdChk.onclick = async () => {
        await NS.Sync.checkTelemostUpdate(false);
        this.renderSettings();
      };
      const tmUpdInst = root.querySelector("#tc-tmupd-install");
      if (tmUpdInst) tmUpdInst.onclick = async () => {
        await NS.Sync.installTelemostUpdate();
        this.renderSettings();
      };
      const updAutoChk = root.querySelector("#tc-upd-autochk");
      if (updAutoChk) updAutoChk.onchange = () => NS.Sync.setUpdaterPref("autoCheck", updAutoChk.checked);
      const updAutoInst = root.querySelector("#tc-upd-autoinst");
      if (updAutoInst) updAutoInst.onchange = () => NS.Sync.setUpdaterPref("autoInstall", updAutoInst.checked);

      root.querySelectorAll("[data-lang-pick]").forEach((btn) => {
        btn.onclick = () => NS.I18n && NS.I18n.setLang(btn.dataset.langPick);
      });
      const langSel = root.querySelector("#tc-lang-select");
      if (langSel) langSel.onchange = () => NS.I18n && NS.I18n.setLang(langSel.value);

      root.querySelectorAll("[data-theme-pick]").forEach((el) => {
        el.onclick = () => {
          this.theme = el.dataset.themePick;
          localStorage.setItem("tc_theme", this.theme);
          this.applyThemePrefs();
          this.renderSettings();
        };
      });
      root.querySelectorAll("[data-accent-pick]").forEach((el) => {
        el.onclick = () => {
          this.accent = el.dataset.accentPick;
          localStorage.setItem("tc_accent", this.accent);
          this.applyThemePrefs();
          this.renderSettings();
        };
      });

      const scaleRng = root.querySelector("#tc-ui-scale-range");
      const applyUiScale = (val) => {
        const raw = parseInt(val, 10) || 100;
        this.uiScale = Math.max(75, Math.min(150, Math.round(raw / 5) * 5));
        localStorage.setItem("tc_ui_scale_v2", String(this.uiScale));
        if (scaleRng) scaleRng.value = String(this.uiScale);
        const sVal = root.querySelector("#tc-ui-scale-val");
        if (sVal) sVal.textContent = `${this.uiScale}%`;
        root.querySelectorAll("[data-scale-pick]").forEach((btn) => {
          const active = parseInt(btn.dataset.scalePick, 10) === this.uiScale;
          btn.classList.toggle("tc-btn-primary", active);
          btn.classList.toggle("tc-btn-ghost", !active);
        });
        this.applyThemePrefs();
        this.forceSyncDockNow();
      };
      if (scaleRng) {
        scaleRng.oninput = (e) => applyUiScale(e.target.value);
        scaleRng.ondblclick = () => applyUiScale(100);
      }
      root.querySelectorAll("[data-scale-pick]").forEach((btn) => {
        btn.onclick = () => applyUiScale(btn.dataset.scalePick);
      });

      const sw = root.querySelector("#tc-sidebar-w-range");
      if (sw) sw.oninput = (e) => {
        this.sidebarWidth = parseInt(e.target.value, 10);
        localStorage.setItem("tc_sidebar_width_v2", String(this.sidebarWidth));
        const valEl = root.querySelector("#tc-sidebar-w-val");
        if (valEl) valEl.textContent = String(this.sidebarWidth);
        this.applyThemePrefs();
        this.forceSyncDockNow();
      };

      const cw = root.querySelector("#tc-chat-w-range");
      if (cw) cw.oninput = (e) => {
        this.chatWidth = parseInt(e.target.value, 10);
        localStorage.setItem("tc_chat_width_v2", String(this.chatWidth));
        const valEl = root.querySelector("#tc-chat-w-val");
        if (valEl) valEl.textContent = String(this.chatWidth);
        this.applyThemePrefs();
        this.forceSyncDockNow();
      };

      const sd = root.querySelector("#tc-set-dock");
      if (sd) sd.onchange = (e) => {
        this.setStageMode(e.target.checked ? "embedded" : "popout");
      };

      const ss = root.querySelector("#tc-set-sounds");
      if (ss) ss.onchange = (e) => NS.Sounds.setEnabled(e.target.checked);

      const vr = root.querySelector("#tc-vol-range");
      if (vr) vr.oninput = (e) => {
        NS.Sounds.setVolume(e.target.value);
        const lbl = root.querySelector("#tc-snd-vol-v");
        if (lbl) lbl.textContent = String(Math.round(NS.Sounds.volume * 100));
      };

      const blkYm = root.querySelector("#tc-block-ym-notif");
      if (blkYm) blkYm.onchange = (e) => {
        NS.Api.setBlockYandexNotifications(!e.target.checked);
        this.hideYandexOnboardingPopups();
        this.toast(e.target.checked ? "Уведомления Яндекс Телемоста включены" : "Уведомления и подсказки Яндекс Телемоста скрыты", "info");
      };
      const kUpdNotif = root.querySelector("#tc-kimerra-upd-notif");
      if (kUpdNotif) kUpdNotif.onchange = (e) => {
        NS.Sync.setUpdaterPref("showBanner", e.target.checked);
        this.renderUpdateBanner();
      };
      root.querySelectorAll("[data-ch-notif-toggle]").forEach((el) => {
        el.onchange = () => {
          NS.Sync.toggleChannelNotifsMuted(el.dataset.chNotifToggle, !el.checked);
          this.renderSettings();
        };
      });

      const sysGpu = root.querySelector("#tc-sys-gpu");
      if (sysGpu) sysGpu.onchange = async (e) => {
        await NS.Api.nativeSetSystemPrefs({ gpuAccel: e.target.checked });
        this.gpuRestartNeeded = true;
        this.renderSettings();
      };
      const sysRestart = root.querySelector("#tc-sys-restart");
      if (sysRestart) sysRestart.onclick = () => NS.Api.nativeRestart();
      const sysAuto = root.querySelector("#tc-sys-autostart");
      if (sysAuto) sysAuto.onchange = async (e) => {
        await NS.Api.nativeSetSystemPrefs({ autoStart: e.target.checked });
        this.toast(e.target.checked ? "Автозапуск с Windows включён" : "Автозапуск с Windows отключён", "info");
      };
      const sysPerf = root.querySelector("#tc-sys-perf");
      if (sysPerf) sysPerf.onchange = async (e) => {
        const en = e.target.checked;
        localStorage.setItem("tc_perf_boost", en ? "1" : "0");
        await NS.Api.nativeSetPerfBoost(en);
        this.toast(en ? "Приоритет процесса повышен" : "Обычный приоритет процесса", "info");
      };

      root.querySelectorAll("[data-snd]").forEach((b) => {
        b.onclick = () => NS.Sounds[b.dataset.snd] && NS.Sounds[b.dataset.snd]();
      });

      root.querySelectorAll("[data-tip-pick]").forEach((b) => {
        b.onclick = () => {
          NS.Sounds.setTipSound(b.dataset.tipPick);
          NS.Sounds.playTip(b.dataset.tipPick, true);
          root.querySelectorAll("[data-tip-pick]").forEach((x) => x.classList.toggle("selected", x === b));
        };
      });
      const tipPrevBtn = root.querySelector("#tc-tip-preview");
      if (tipPrevBtn) tipPrevBtn.onclick = () => NS.Sounds.playTip(null, true);
      const tipVolR = root.querySelector("#tc-tip-vol-range");
      if (tipVolR) tipVolR.oninput = (e) => {
        NS.Sounds.setTipVolume(e.target.value);
        const ttl = tipVolR.closest(".tc-setting-row")?.querySelector(".tc-setting-row-title");
        if (ttl) ttl.textContent = `Громкость Типов (${Math.round(parseFloat(e.target.value) * 100)}%)`;
      };

      const pokeTxt = root.querySelector("#tc-poke-text");
      const pokeEmo = root.querySelector("#tc-poke-emoji");
      const pokeSz = root.querySelector("#tc-poke-size");
      const pokePos = root.querySelector("#tc-poke-pos");
      const pokeBlk = root.querySelector("#tc-poke-block");
      const pokeTest = root.querySelector("#tc-poke-test");
      if (pokeTxt) pokeTxt.oninput = () => NS.Sync.updatePokePrefs({ text: pokeTxt.value });
      if (pokeEmo) pokeEmo.oninput = () => NS.Sync.updatePokePrefs({ emoji: pokeEmo.value || "👉" });
      root.querySelectorAll("[data-poke-emo]").forEach((b) => {
        b.onclick = () => {
          if (pokeEmo) pokeEmo.value = b.dataset.pokeEmo;
          NS.Sync.updatePokePrefs({ emoji: b.dataset.pokeEmo });
        };
      });
      if (pokeSz) pokeSz.onchange = () => NS.Sync.updatePokePrefs({ size: pokeSz.value });
      if (pokePos) pokePos.onchange = () => NS.Sync.updatePokePrefs({ position: pokePos.value });
      if (pokeBlk) pokeBlk.onchange = () => NS.Sync.updatePokePrefs({ blockIncoming: !!pokeBlk.checked });
      if (pokeTest) pokeTest.onclick = () => {
        this.showPokeFlash({
          senderName: "Тест",
          text: NS.Sync.pokePrefs?.text || "Проверка тычки!",
          emoji: NS.Sync.pokePrefs?.emoji || "👉"
        });
      };

      if (NS.HdRtc) {
        const updateEng = (eng, key, val) => {
          if (typeof NS.HdRtc.updateEnginePrefs === "function") NS.HdRtc.updateEnginePrefs(eng, { [key]: val });
          else NS.HdRtc.updatePrefs({ [key]: val });
        };
        const bindEngSel = (eng, sel, key, num = false) => {
          const el = root.querySelector(sel);
          if (el) el.onchange = () => updateEng(eng, key, num ? parseInt(el.value, 10) : el.value);
        };
        const bindEngChk = (eng, sel, key) => {
          const el = root.querySelector(sel);
          if (el) el.onchange = () => updateEng(eng, key, el.checked);
        };
        const bindEngRng = (eng, sel, valSel, key, div = 1, signed = false) => {
          const el = root.querySelector(sel);
          if (el) el.oninput = () => {
            const v = parseInt(el.value, 10) || 0;
            updateEng(eng, key, v);
            const lbl = root.querySelector(valSel);
            const disp = div > 1 ? Math.round(v / div) : v;
            if (lbl) lbl.textContent = (signed && disp > 0 ? `+${disp}` : String(disp));
            this.applyHdVisualFilters();
          };
        };
        const modeSel = root.querySelector("#tc-hdset-mode");
        if (modeSel) modeSel.onchange = () => NS.HdRtc.updatePrefs({ defaultEngine: modeSel.value, streamMode: modeSel.value });

        const hdPresetSel = root.querySelector("#tc-hdset-preset");
        if (hdPresetSel) {
          hdPresetSel.onchange = () => {
            const v = hdPresetSel.value;
            const isNat = v === "native60";
            updateEng("hd", "preset", v);
            if (isNat && Number(NS.HdRtc.prefs?.hd?.bitrate || 0) < 40000) {
              updateEng("hd", "bitrate", 50000);
            }
            this.renderSettings();
          };
        }
        bindEngSel("hd", "#tc-hdset-fps", "fps", true);
        bindEngSel("hd", "#tc-hdset-codec", "codec");
        bindEngSel("hd", "#tc-hdset-hint", "contentHint");
        bindEngSel("hd", "#tc-hdset-abr", "audioBitrate", true);
        bindEngChk("hd", "#tc-hdset-cursor", "showCursor");
        bindEngChk("hd", "#tc-hdset-audio", "audio");
        bindEngRng("hd", "#tc-hdset-br", "#tc-hdset-br-v", "bitrate", 1000, false);

        bindEngSel("interactive", "#tc-intset-acc", "accessMode");
        bindEngSel("interactive", "#tc-intset-qual", "quality");
        bindEngChk("interactive", "#tc-intset-kb", "allowKeyboard");
        bindEngChk("interactive", "#tc-intset-safe", "blockDangerousKeys");
        bindEngChk("interactive", "#tc-intset-cur", "showRemoteCursor");
        bindEngChk("interactive", "#tc-intset-clip", "allowClipboard");
        bindEngChk("interactive", "#tc-intset-aud", "audio");

        bindEngChk("viewer", "#tc-hdset-stats", "showStats");
        bindEngRng("viewer", "#tc-hdset-sh", "#tc-hdset-sh-v", "sharpness", 1, false);
        bindEngRng("viewer", "#tc-hdset-brt", "#tc-hdset-brt-v", "brightness", 1, true);
        bindEngRng("viewer", "#tc-hdset-ct", "#tc-hdset-ct-v", "contrast", 1, true);
        bindEngRng("viewer", "#tc-hdset-sat", "#tc-hdset-sat-v", "saturation", 1, true);
        bindEngRng("viewer", "#tc-hdset-svol", "#tc-hdset-svol-v", "streamVolume", 1, false);
        const svolEl = root.querySelector("#tc-hdset-svol");
        if (svolEl) {
          svolEl.ondblclick = () => {
            svolEl.value = 100;
            updateEng("viewer", "streamVolume", 100);
            const lbl = root.querySelector("#tc-hdset-svol-v");
            if (lbl) lbl.textContent = "100";
          };
        }
        const bindNetTxt = (sel, key) => {
          const el = root.querySelector(sel);
          if (el) el.onchange = () => updateEng("network", key, el.value.trim());
        };
        bindNetTxt("#tc-hdset-turn", "customTurnUrl");
        bindNetTxt("#tc-hdset-turnu", "customTurnUser");
        bindNetTxt("#tc-hdset-turnp", "customTurnPass");
      }

      const refStats = root.querySelector("#tc-about-refresh-stats");
      if (refStats) {
        refStats.onclick = async () => {
          await NS.Sync.fetchUniqueUsersCount(true);
          this.renderSettings();
        };
      }

      const clBtn = root.querySelector("#tc-set-classic");
      if (clBtn) clBtn.onclick = () => {
        if (!confirm("Переключиться в классический интерфейс Яндекс Телемоста?")) return;
        this.closeSettings();
        this.setClassicMode(true);
      };

      const qBtn = root.querySelector("#tc-set-quit");
      if (qBtn) qBtn.onclick = () => NS.Api.nativeQuit();
      } catch (err) {
        console.error("[Kimerra] renderSettings error:", err);
        root.innerHTML = `
          ${navHtml}
          <div class="tc-settings-content tc-scroll"><div class="tc-settings-pane">
            <h2>Ошибка отображения вкладки</h2>
            <div class="tc-info-banner" style="border-color:rgba(218,55,60,0.45)">
              ${ICONS.info(18)}
              <div>${esc((err && err.message) || String(err))}</div>
            </div>
          </div></div>
          <button class="tc-esc-close" data-s-close title="Закрыть настройки (Esc)">
            <span class="tc-esc-circle">${ICONS.close(16)}</span>
            <span style="font-size:11px;font-weight:700">ESC</span>
          </button>
        `;
        root.querySelectorAll("[data-stab]").forEach((b) => {
          b.onclick = () => {
            this.stopMicVuTest();
            this.stopCamPreview();
            this.settingsTab = b.dataset.stab;
            this.renderSettings();
          };
        });
        const escClose = root.querySelector("[data-s-close]");
        if (escClose) escClose.onclick = () => this.closeSettings();
      } finally {
        if (NS.I18n && NS.I18n.lang === "en") NS.I18n.translateSubtree(root);
      }
    }
  }

  NS.UI = new TeleCordUI();

  function isTelemostAuthenticated() {
    if (!NS.Api.discover()) return false;
    const st = NS.Api.getState();
    const layout = document.querySelector(".yamb-root__layout");
    if (!st || !st.authId || !layout) return false;
    const me = st.users && st.users[st.authId];
    if (!me || me.is_guest) return false;
    const hasIdentity = !!(me.display_name || me.public_name || me.nickname || me.uid);
    if (!hasIdentity) return false;
    const loginDom = document.querySelector("form[action*='passport'], [data-test-tag*='login'], [class*='AuthScreen'], [class*='auth-screen']");
    if (loginDom) return false;
    return true;
  }

  let _lastAuthId = null;
  let _unauthSince = 0;
  function handleAccountSwitchIfNeeded() {
    const st = NS.Api.getState();
    const authId = st && st.authId ? String(st.authId) : null;
    if (!authId) return;
    if (_lastAuthId && _lastAuthId !== authId) {
      try {
        if (NS.Sync) {
          NS.Sync.stopMicVad();
          NS.Sync.channelCache && NS.Sync.channelCache.clear();
          NS.Sync.fetchedChats && NS.Sync.fetchedChats.clear();
          NS.Sync.fetchedMessagesByChat && NS.Sync.fetchedMessagesByChat.clear();
          NS.Sync._knownConsoleChatIds && NS.Sync._knownConsoleChatIds.clear();
          NS.Sync._batchMutedConsoles && NS.Sync._batchMutedConsoles.clear();
          NS.Sync.activeChannelId = null;
        }
        if (NS.VoiceFx) NS.VoiceFx.stopAll();
        if (NS.HdRtc) NS.HdRtc.stopAll();
        if (NS.UI) {
          NS.UI.openDmTabs = [];
          NS.UI.activeRightChatKey = "channel";
          NS.UI._lastRailHtml = "";
          NS.UI._lastSidebarHtml = "";
          NS.UI._lastStageHdrHtml = "";
          NS.UI._lastStageBodyHtml = "";
          NS.UI._lastChatTabsHtml = "";
        }
        if (NS.Sync && typeof NS.Sync.refreshAll === "function") NS.Sync.refreshAll();
      } catch {}
    }
    _lastAuthId = authId;
  }

  function mountKimerraSession() {
    NS.Api.nativeAuthReady();
    handleAccountSwitchIfNeeded();
    _unauthSince = 0;
    if (!document.getElementById("tc-guild-rail")) {
      NS.Sync.init();
      NS.UI.mount();
    } else if (!NS.UI.classicMode) {
      document.body.classList.add("tc-active");
      NS.UI.render();
    }
  }

  function startAuthWatchdog() {
    if (window.__tcAuthWatchStarted) return;
    window.__tcAuthWatchStarted = true;
    setInterval(() => {
      const authNow = isTelemostAuthenticated();
      if (authNow) {
        _unauthSince = 0;
        if (!document.getElementById("tc-guild-rail") || (!document.body.classList.contains("tc-active") && !NS.UI.classicMode)) {
          mountKimerraSession();
        } else {
          handleAccountSwitchIfNeeded();
        }
      } else {
        if (!_unauthSince) _unauthSince = Date.now();
        if (Date.now() - _unauthSince >= 3000 && document.body.classList.contains("tc-active") && !NS.UI.classicMode) {
          document.body.classList.remove("tc-active");
          NS.Api.nativeDock({ enabled: false, occluded: false }).catch(() => {});
          NS.UI.forceSyncDockNow();
        }
      }
    }, 1000);
  }

  function boot() {
    if (window.__TELECORD_BOOTED__) return;
    window.__TELECORD_BOOTED__ = true;

    let attempts = 0;
    const timer = setInterval(() => {
      attempts++;
      if (isTelemostAuthenticated()) {
        clearInterval(timer);
        mountKimerraSession();
        startAuthWatchdog();
      } else if (attempts > 300) {
        clearInterval(timer);
        startAuthWatchdog();
      }
    }, 300);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
