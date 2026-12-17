(function () {
  "use strict";

  const NS = (window.Kimerra = window.TeleCord = window.YanTrixcord = window.Kimerra || window.TeleCord || {});

  const TELEMOST_APP_VERSION = "3.9.3.10846";
  let wreq = null;

  function getWreq() {
    if (wreq) return wreq;
    const chunk = window.webpackChunk_yandex_int_messenger;
    if (!chunk || typeof chunk.push !== "function") return null;
    try {
      chunk.push([[Symbol("tc_probe")], {}, (r) => { wreq = r; }]);
    } catch {}
    return wreq;
  }

  function findExport(substrs, pred) {
    const r = getWreq();
    if (!r || !r.m) return null;
    for (const [mid, fn] of Object.entries(r.m)) {
      const s = fn.toString();
      if (!substrs.every((x) => s.includes(x))) continue;
      try {
        const exp = r(mid);
        if (!exp) continue;
        if (pred(exp)) return exp;
        for (const k of Object.keys(exp)) {
          try {
            if (exp[k] && pred(exp[k])) return exp[k];
          } catch {}
        }
      } catch {}
    }
    return null;
  }

  function findStoreViaReactFiber() {
    const appEl = document.getElementById("app");
    if (!appEl) return null;
    const rk = Object.keys(appEl).find((k) => k.startsWith("__react"));
    if (!rk) return null;
    const q = [appEl[rk]];
    let seen = 0;
    while (q.length && seen < 400) {
      const f = q.shift();
      seen++;
      if (!f || typeof f !== "object") continue;
      const p = f.memoizedProps || f.pendingProps;
      if (p && p.store && typeof p.store.getState === "function") return p.store;
      if (p && p.value && p.value.store && typeof p.value.store.getState === "function") return p.value.store;
      if (f.stateNode && f.stateNode.store && typeof f.stateNode.store.getState === "function") return f.stateNode.store;
      if (f.child) q.push(f.child);
      if (f.sibling) q.push(f.sibling);
      if (f.current) q.push(f.current);
    }
    return null;
  }

  class YandexApi {
    constructor() {
      this.store = null;
      this.apiClient = null;
      this.msgClient = null;
      this.cloudApi = null;
      this.meetingService = null;
      this.navFn = null;
      this.onlineService = null;
      this.userStatusesController = null;
      this.setStatusController = null;
      this.avatarResolver = null;
      this.appConfig = null;
      this.modalManager = null;
      this.notifBehEnum = null;
      this._mutedChatsSet = new Set();
      this._notifSyncKey = null;
      this.bridgeListeners = new Set();
      this._bridgeHooked = false;
      this._desktopAppHooked = false;
      this._onlineHooked = false;
      this._onPresenceChange = null;
      this._serverTimeOffsetMs = 0;
      const savedStatus = localStorage.getItem("tc_my_status");
      this._myManualStatus = (savedStatus === "away" || savedStatus === "dnd" || savedStatus === "online") ? savedStatus : "online";
      this.extraUsers = new Map();
      this.extraChats = new Map();
      this._subscribedOnline = new Set();
      this.blockYandexNotifications = localStorage.getItem("tc_block_ym_notif") !== "0";
      this.callState = {
        inCall: false,
        meetingUrl: null,
        participantsCount: 0,
        audioMuted: false,
        videoMuted: true
      };
      this.installNotificationBlocker();
    }

    setBlockYandexNotifications(flag) {
      this.blockYandexNotifications = !!flag;
      localStorage.setItem("tc_block_ym_notif", this.blockYandexNotifications ? "1" : "0");
      if (document.body) {
        document.body.classList.toggle("tc-block-ym-notif", this.blockYandexNotifications);
      }
      this.syncYandexUpdateBannerVisibility();
      this.syncNativeTelemostNotifPrefs(this.blockYandexNotifications);
    }

    syncNativeTelemostNotifPrefs(blocked) {
      const wantBlock = !!blocked;
      this.nativeTelemostSetNotifPrefs(wantBlock).catch(() => {});
      if (this.apiClient && typeof this.apiClient.setSettings === "function") {
        const key = String(wantBlock);
        if (this._notifSyncKey !== key) {
          this._notifSyncKey = key;
          this.apiClient.setSettings({
            notificationsEnabled: !wantBlock,
            showNotificationText: !wantBlock
          }).catch(() => {});
        }
      }
    }

    syncYandexUpdateBannerVisibility() {
      if (typeof document === "undefined") return;
      document.querySelectorAll("[data-tc-hidden-upd='1']").forEach((el) => {
        if (!this.blockYandexNotifications) el.removeAttribute("data-tc-hidden-upd");
      });
      if (!this.blockYandexNotifications) return;

      const isInsideTc = (el) => !el || (el.id && el.id.startsWith("tc-")) || !!el.closest("#tc-guild-rail, #tc-channel-sidebar, #tc-center-stage, #tc-modal-root, #tc-settings-root, #tc-popout-card, #tc-context-menu, #tc-audio-popover, #tc-select-portal, #tc-chat-tabs, #tc-update-banner, #tc-activity-host");

      document.querySelectorAll("[data-test-tag='panel_update_available'], [name='panel_update_available'], [data-test-tag='panel_notifications_disabled'], [name='panel_notifications_disabled']").forEach((el) => {
        if (!isInsideTc(el)) el.setAttribute("data-tc-hidden-upd", "1");
      });

      const btns = document.querySelectorAll("button, a, [role='button']");
      for (const b of btns) {
        if (isInsideTc(b)) continue;
        const bt = (b.textContent || "").trim();
        const isUpdBtn = /^(Обновить|Перезапустить)$/i.test(bt);
        const isNotifBtn = /^Включить в настройках$/i.test(bt);
        if (!isUpdBtn && !isNotifBtn) continue;
        let cur = b.parentElement;
        for (let hop = 0; hop < 8 && cur && cur !== document.body && cur !== document.documentElement; hop++) {
          if (isInsideTc(cur)) break;
          if (cur.classList && (cur.classList.contains("yamb-root") || cur.classList.contains("yamb-root__layout"))) break;
          if (cur.querySelector && cur.querySelector(".yamb-root__layout")) break;
          const txt = (cur.textContent || "").trim();
          const matchesBanner = isUpdBtn
            ? /Доступна новая версия/i.test(txt)
            : /Уведомления выключены|в системных настройках/i.test(txt);
          if (txt.length < 240 && matchesBanner) {
            const p = cur.parentElement;
            if (!p || p === document.body || (p.textContent || "").trim().length > 240) {
              cur.setAttribute("data-tc-hidden-upd", "1");
              break;
            }
            cur.setAttribute("data-tc-hidden-upd", "1");
          }
          cur = cur.parentElement;
        }
      }

      document.querySelectorAll(".yamb-root > *").forEach((child) => {
        if (isInsideTc(child) || (child.classList && child.classList.contains("yamb-root__layout"))) return;
        const txt = (child.textContent || "").trim();
        if (txt.length > 0 && txt.length < 240 && /Уведомления выключены|в системных настройках|Доступна новая версия/i.test(txt)) {
          child.setAttribute("data-tc-hidden-upd", "1");
        }
      });
    }

    installNotificationBlocker() {
      const injectEarlyStyle = () => {
        if (typeof document === "undefined" || document.getElementById("tc-early-hide-update")) return;
        const parent = document.head || document.documentElement;
        if (!parent) return;
        const st = document.createElement("style");
        st.id = "tc-early-hide-update";
        st.textContent =
          "body.tc-block-ym-notif [data-test-tag=\"panel_update_available\"]," +
          "body.tc-block-ym-notif [name=\"panel_update_available\"]," +
          "body.tc-block-ym-notif [data-test-tag=\"panel_notifications_disabled\"]," +
          "body.tc-block-ym-notif [name=\"panel_notifications_disabled\"]," +
          "body.tc-block-ym-notif [data-tc-hidden-upd=\"1\"]{display:none!important;height:0!important;min-height:0!important;overflow:hidden!important;}";
        parent.appendChild(st);
      };
      if (typeof document !== "undefined") {
        if (document.head || document.documentElement) injectEarlyStyle();
        else document.addEventListener("DOMContentLoaded", injectEarlyStyle, { once: true });
      }

      const startUpdObserver = () => {
        if (this._updObserver || typeof MutationObserver === "undefined") return;
        const rootTarget = document.body || document.documentElement;
        if (!rootTarget) return;
        let timer = null;
        this._updObserver = new MutationObserver(() => {
          if (!this.blockYandexNotifications || timer) return;
          timer = setTimeout(() => {
            timer = null;
            if (document.body) document.body.classList.toggle("tc-block-ym-notif", !!this.blockYandexNotifications);
            this.syncYandexUpdateBannerVisibility();
          }, 60);
        });
        this._updObserver.observe(rootTarget, { childList: true, subtree: true });
      };

      const applyCls = () => {
        injectEarlyStyle();
        if (document.body) document.body.classList.toggle("tc-block-ym-notif", !!this.blockYandexNotifications);
        this.syncYandexUpdateBannerVisibility();
        startUpdObserver();
      };
      if (document.body) applyCls();
      else document.addEventListener("DOMContentLoaded", applyCls, { once: true });

      if (!this._updPollTimer) {
        this._updPollTimer = setInterval(() => {
          if (this.blockYandexNotifications) {
            if (document.body && !document.body.classList.contains("tc-block-ym-notif")) {
              document.body.classList.add("tc-block-ym-notif");
            }
            this.syncYandexUpdateBannerVisibility();
          }
        }, 2500);
      }

      if (!this._notifInstalled && typeof window.Notification === "function") {
        this._notifInstalled = true;
        const OrigNotif = window.Notification;
        const self = this;
        function WrappedNotification(title, options) {
          if (self.blockYandexNotifications) {
            return {
              title: String(title || ""),
              onclick: null,
              onshow: null,
              onerror: null,
              onclose: null,
              close() {},
              addEventListener() {},
              removeEventListener() {},
              dispatchEvent() { return false; }
            };
          }
          return new OrigNotif(title, options);
        }
        try {
          Object.defineProperty(WrappedNotification, "permission", {
            get() { return self.blockYandexNotifications ? "denied" : OrigNotif.permission; },
            configurable: true
          });
        } catch {
          WrappedNotification.permission = OrigNotif.permission;
        }
        WrappedNotification.requestPermission = (...args) => {
          if (self.blockYandexNotifications) return Promise.resolve("denied");
          return OrigNotif.requestPermission
            ? OrigNotif.requestPermission.apply(OrigNotif, args)
            : Promise.resolve("denied");
        };
        try {
          WrappedNotification.prototype = OrigNotif.prototype;
          window.Notification = WrappedNotification;
        } catch {}
      }

      if (!this._swNotifPatched) {
        this._swNotifPatched = true;
        const self = this;
        try {
          if (typeof ServiceWorkerRegistration !== "undefined" &&
              ServiceWorkerRegistration.prototype &&
              typeof ServiceWorkerRegistration.prototype.showNotification === "function") {
            const origShow = ServiceWorkerRegistration.prototype.showNotification;
            ServiceWorkerRegistration.prototype.showNotification = function (...args) {
              if (self.blockYandexNotifications) return Promise.resolve();
              return origShow.apply(this, args);
            };
          }
        } catch {}
        try {
          if (typeof PushManager !== "undefined" &&
              PushManager.prototype &&
              typeof PushManager.prototype.subscribe === "function") {
            const origSub = PushManager.prototype.subscribe;
            PushManager.prototype.subscribe = function (...args) {
              if (self.blockYandexNotifications) {
                return Promise.reject(new DOMException("Notifications blocked by Kimerra", "NotAllowedError"));
              }
              return origSub.apply(this, args);
            };
          }
        } catch {}
      }

      if (!this._earlyBridgePoll) {
        const tryEarlyHook = () => {
          this.hookQtBridge();
          if (this._bridgeHooked && this._earlyBridgePoll) {
            clearInterval(this._earlyBridgePoll);
            this._earlyBridgePoll = null;
          }
        };
        tryEarlyHook();
        if (!this._bridgeHooked) {
          this._earlyBridgePoll = setInterval(tryEarlyHook, 50);
          setTimeout(() => {
            if (this._earlyBridgePoll) {
              clearInterval(this._earlyBridgePoll);
              this._earlyBridgePoll = null;
            }
          }, 15000);
        }
      }
    }

    discover() {
      if (!this.store) {
        const getter = findExport(
          ["Undefined store"],
          (v) =>
            typeof v === "function" &&
            v.length === 0 &&
            v.toString().includes("Undefined store")
        );
        if (getter) {
          try {
            const s = getter();
            if (s && typeof s.getState === "function" && typeof s.dispatch === "function") {
              this.store = s;
            }
          } catch {}
        }
        if (!this.store) this.store = findStoreViaReactFiber();
      }

      if (!this.apiClient) {
        this.apiClient = findExport(
          ['"create_chat"', '"change_chat_members"', '"set_chat_info"'],
          (v) =>
            typeof v === "object" &&
            typeof v.createChat === "function" &&
            typeof v.changeChatMembers === "function"
        );
      }

      if (!this.msgClient) {
        this.msgClient = findExport(
          ["ClearUserHistory", "convertMessageToPlain", "setPinnedMessage"],
          (v) =>
            typeof v === "object" &&
            typeof v.sendMessage === "function" &&
            typeof v.editMessage === "function"
        );
      }

      if (!this.cloudApi) {
        this.cloudApi = findExport(
          ["createConference", "getTelemostSettings"],
          (v) => typeof v === "object" && typeof v.createConference === "function"
        );
      }

      if (!this.meetingService) {
        this.meetingService = findExport(
          ["handleMeetingConnect", "handleMeetingMute", "createMeetingRequest"],
          (v) => typeof v === "object" && typeof v.joinMeeting === "function"
        );
      }

      // Exact chat navigation function (mod64160.tN containing anchorTimestamp & preserveState)
      if (!this.navFn) {
        this.navFn = findExport(
          ["Undefined history", "anchorTimestamp", "preserveState"],
          (v) =>
            typeof v === "function" &&
            v.toString().includes("anchorTimestamp") &&
            v.toString().includes("preserveState")
        );
      }

      // Online presence service (mod96802.K)
      if (!this.onlineService) {
        this.onlineService = findExport(
          ["getCurrentOnlineStatus", "getActiveSubscriptions"],
          (v) =>
            typeof v === "object" &&
            typeof v.getCurrentOnlineStatus === "function" &&
            typeof v.subscribe === "function"
        );
      }
      if (this.onlineService && !this._onlineHooked && this.onlineService.onHeartbeat && typeof this.onlineService.onHeartbeat.addListener === "function") {
        this._onlineHooked = true;
        try {
          this.onlineService.onHeartbeat.addListener(() => {
            if (typeof this._onPresenceChange === "function") this._onPresenceChange();
          });
        } catch {}
      }

      // User status subscription & setter controllers (mod24675, mod40856)
      if (!this.userStatusesController) {
        this.userStatusesController = findExport(
          ["UserStatusesSubscriptionController", "serverAndClientTimeDiff"],
          (v) =>
            typeof v === "object" &&
            typeof v.subscribe === "function" &&
            typeof v.handleUserStatus === "function"
        );
      }
      if (!this.setStatusController) {
        this.setStatusController = findExport(
          ["isSetStatusAction", "set_user_status"],
          (v) => typeof v === "object" && typeof v.setStatus === "function"
        );
      }

      // Yandex real avatar URL resolver + config singleton
      if (!this.avatarResolver) {
        this.avatarResolver = findExport(
          ["yapicAvatarUrl", "mssngrAvatarUrl", "privateAvatarUrl"],
          (v) =>
            typeof v === "function" &&
            v.toString().includes("yapicAvatarUrl") &&
            v.toString().includes("mssngrAvatarUrl")
        );
      }
      if (!this.appConfig) {
        this.appConfig = findExport(
          ["yapicAvatarUrl", "cloudApiUrl"],
          (v) =>
            typeof v === "object" &&
            typeof v.get === "function" &&
            !!v.get("yapicAvatarUrl")
        );
      }
      if (!this.modalManager) {
        this.modalManager = findExport(
          ["closeAllModals", "forceCloseAllModals", "openStatelessModal"],
          (v) =>
            typeof v === "object" &&
            typeof v.open === "function" &&
            typeof v.close === "function" &&
            typeof v.closeById === "function" &&
            typeof v.closeAllModals === "function"
        );
      }
      if (!this.notifBehEnum) {
        this.notifBehEnum = findExport(
          ["IGNORE_MUTES", "SILENT", "MUTED"],
          (v) => v && typeof v === "object" && "MUTED" in v && "SILENT" in v && "IGNORE_MUTES" in v
        );
      }
      if (this.modalManager && !this._modalManagerHooked && this.modalManager.onChange && typeof this.modalManager.onChange.addListener === "function") {
        this._modalManagerHooked = true;
        try {
          this.modalManager.onChange.addListener(() => {
            setTimeout(() => {
              this.dismissBlockedYandexModals();
              if (NS.UI && typeof NS.UI.sweepPhantomOverlays === "function") {
                NS.UI.sweepPhantomOverlays();
              }
            }, 40);
          });
        } catch {}
        setTimeout(() => this.dismissBlockedYandexModals(), 40);
      }

      this.hookQtBridge();
      if (this.apiClient && this.blockYandexNotifications && this._notifSyncKey !== "true") {
        this.syncNativeTelemostNotifPrefs(true);
      }
      return !!(this.store && this.apiClient && this.msgClient);
    }

    dismissBlockedYandexModals() {
      if (!this.blockYandexNotifications || !this.modalManager) return false;
      const list = Array.isArray(this.modalManager.modals) ? this.modalManager.modals.slice() : [];
      if (!list.length) return false;

      if (!this._modalDismissHistory) this._modalDismissHistory = new Map();
      const now = Date.now();
      const idRxA = /^(telemost_3_onboarding|new_feature|new_user|yabro_push|legal_user_migration|closed_contour_migration_onboarding|guest|merge[_-]?notice|phone[_-]?discovery|legacy[_-]?account|summarization|folders_settings_promo|service_disruption|ai_editor|pythia|survey|feedback|rate_call)/i;
      const idRxB = /onboard|whats.?new|promo|rating|feedback|survey|pythia|phone.?discovery|telemost.?3|merge.?notice|update.?available/i;
      const scopeRx = /onboard|promo|whats.?new|rating|feedback|survey|pythia|discovery/i;

      let acted = false;
      for (const m of list) {
        if (!m || !m.id) continue;
        const mid = String(m.id);
        const scope = (m.options && m.options.uiLoggerScope) ? String(m.options.uiLoggerScope) : "";
        if (!idRxA.test(mid) && !idRxB.test(mid) && !scopeRx.test(scope)) continue;

        const prev = this._modalDismissHistory.get(mid) || { count: 0, lastAt: 0 };
        if (prev.count >= 6 || (now - prev.lastAt) < 500) continue;
        this._modalDismissHistory.set(mid, { count: prev.count + 1, lastAt: now });

        if (mid === "telemost_3_onboarding" || /telemost.?3|onboard/i.test(mid)) {
          try {
            const raw = localStorage.getItem("mssngr:onboarding_stages");
            const obj = raw ? JSON.parse(raw) : {};
            if (obj && typeof obj === "object" && !obj.telemost_3) {
              obj.telemost_3 = true;
              localStorage.setItem("mssngr:onboarding_stages", JSON.stringify(obj));
            }
          } catch {}
        }

        try {
          if (m.props && typeof m.props.onDeny === "function") {
            m.props.onDeny();
          } else if (m.props && typeof m.props.onClose === "function") {
            m.props.onClose();
          }
        } catch {}

        try {
          this.modalManager.closeById(mid);
        } catch {}

        try {
          const stillThere = Array.isArray(this.modalManager.modals) && this.modalManager.modals.some((x) => x && x.id === mid);
          if (stillThere && typeof this.modalManager._closeById === "function") {
            this.modalManager._closeById(mid);
          }
        } catch {}
        acted = true;
      }
      return acted;
    }

    getState() {
      return this.store ? this.store.getState() : null;
    }

    getMyGuid() {
      const st = this.getState();
      return st ? st.authId : null;
    }

    getUser(guid) {
      const st = this.getState();
      if (!guid) return null;
      return (st && st.users && st.users[guid]) || this.extraUsers.get(guid) || null;
    }

    getAvatarUrl(userOrChat, size = "small") {
      if (!userOrChat || !userOrChat.avatar_id) return null;
      const id = String(userOrChat.avatar_id);
      if (id.startsWith("http")) return id;

      // Primary: Yandex Messenger's own avatar URL resolver (handles yapic, mssngr, dialogs, chat_avatar, public/private!)
      if (this.avatarResolver && this.appConfig) {
        try {
          const resolved = this.avatarResolver(this.appConfig, id, {
            isPublic: !!userOrChat.public,
            size
          });
          if (resolved) return resolved;
        } catch {}
      }

      // Exact fallback rules matching Yandex Messenger CDN paths
      const yapic = id.match(/^user_avatar\/yapic\/(.+)$/);
      if (yapic) return `https://avatars.mds.yandex.net/get-yapic/${yapic[1]}/islands-150`;

      const mssngr = id.match(/^user_avatar\/mssngr\/(.+)$/);
      if (mssngr) return `https://avatars.mds.yandex.net/get-messenger/${mssngr[1]}/islands-150`;

      if (id.startsWith("chat_avatar/") || id.startsWith("user_avatar/dialogs/")) {
        return `https://files.messenger.yandex.net/${id}?size=${size}`;
      }
      return `https://files.messenger.yandex.net/${id}?size=${size}`;
    }

    onPresenceChange(fn) {
      this._onPresenceChange = fn;
    }

    updateServerClockFromMessage(msg) {
      // Do not overwrite _serverTimeOffsetMs from historical fetched messages (causes presence TTL skew)
      if (!msg || !msg.__liveServerResponse) return;
      const rawTs = msg.editTimestamp || msg.timestamp;
      if (typeof rawTs === "number" && rawTs > 1e14) {
        const msgMs = Math.floor(rawTs / 1000);
        const diff = msgMs - Date.now();
        if (Math.abs(diff) < 3600000 && Math.abs(diff) > 1500) {
          this._serverTimeOffsetMs = diff;
        }
      }
    }

    getServerNowMs() {
      if (this.userStatusesController && typeof this.userStatusesController.getServerTime === "function") {
        try {
          const t = this.userStatusesController.getServerTime();
          if (typeof t === "number" && t > 1e11) return t;
        } catch {}
      }
      const st = this.getState();
      const myGuid = this.getMyGuid();
      const mySt = st && st.userStatuses && myGuid && st.userStatuses[myGuid];
      if (mySt && typeof mySt.serverCurrentTime === "number" && mySt.timestamp) {
        const diff = this.userStatusesController && typeof this.userStatusesController.serverAndClientTimeDiff === "number"
          ? -this.userStatusesController.serverAndClientTimeDiff
          : 0;
        if (diff) return Date.now() + diff;
      }
      return Date.now() + (this._serverTimeOffsetMs || 0);
    }

    subscribeOnline(guids) {
      if (!Array.isArray(guids)) return;
      const myGuid = this.getMyGuid();
      const fresh = guids.filter((g) => g && g !== myGuid && !this._subscribedOnline.has(g));
      if (fresh.length === 0) return;
      for (const g of fresh) {
        this._subscribedOnline.add(g);
        if (this.onlineService && typeof this.onlineService.subscribe === "function") {
          try {
            // Yandex UserHeartbeatService takes (guid, callback), NOT an array!
            this.onlineService.subscribe(g, () => {
              if (typeof this._onPresenceChange === "function") this._onPresenceChange();
            });
          } catch {}
        }
        if (this.userStatusesController && typeof this.userStatusesController.subscribe === "function") {
          try {
            this.userStatusesController.subscribe(g);
          } catch {}
        }
      }
    }

    getUserPresenceStatus(guid, chatId = null) {
      if (!guid) return "offline";
      const st = this.getState();
      const myGuid = this.getMyGuid();
      if (guid === myGuid) {
        if (this._myManualStatus) return this._myManualStatus;
        const mySt = st && st.userStatuses && st.userStatuses[guid];
        const av = mySt && mySt.availability;
        if (av === "busy" || av === "do_not_disturb") return "dnd";
        if (av === "away") return "away";
        return "online";
      }

      // 1) TeleCord live presence heartbeat (covers online / away / dnd across friends with TeleCord)
      const tcLive = NS.Sync && typeof NS.Sync.getMemberLiveStatus === "function"
        ? NS.Sync.getMemberLiveStatus(guid, chatId)
        : null;
      if (tcLive === "online" || tcLive === "away" || tcLive === "dnd") {
        return tcLive;
      }

      // 2) Yandex Messenger heartbeat service: getCurrentOnlineStatus returns { onlineUntil, lastSeenMs }
      let yandexOnline = false;
      if (this.onlineService && typeof this.onlineService.getCurrentOnlineStatus === "function") {
        try {
          const res = this.onlineService.getCurrentOnlineStatus(guid);
          if (res && typeof res.onlineUntil === "number" && res.onlineUntil > Date.now()) {
            yandexOnline = true;
          }
        } catch {}
      }
      if (yandexOnline) {
        const uStatus = st && st.userStatuses && st.userStatuses[guid];
        const avail = uStatus && uStatus.availability;
        if (avail === "busy" || avail === "do_not_disturb") return "dnd";
        if (avail === "away") return "away";
        return "online";
      }

      return "offline";
    }

    isConsoleChat(chat) {
      if (!chat) return false;
      if (typeof chat.description === "string" && chat.description.includes("⟪TC:CONSOLE:")) return true;
      if (NS.Sync && NS.Sync._knownConsoleChatIds && chat.chat_id && NS.Sync._knownConsoleChatIds.has(chat.chat_id)) return true;
      return false;
    }

    async sendImageToChat(chatId, blob, fileName = "whiteboard.png") {
      if (!blob || !chatId) return { ok: false, reason: "invalid_args" };
      this.navigateToChat(chatId);
      await new Promise((r) => setTimeout(r, 180));
      const mainEl = document.querySelector(".yamb-Main") || document;
      let sent = false;
      let method = "none";

      // 1. Try native msgClient upload/image helper if exposed
      try {
        if (this.msgClient && typeof this.msgClient.sendImage === "function") {
          await this.msgClient.sendImage(chatId, blob);
          return { ok: true, method: "msgClient" };
        }
      } catch {}

      const file = new File([blob], fileName, { type: blob.type || "image/png" });

      const clickSendInConfirm = async () => {
        for (let i = 0; i < 12; i++) {
          await new Promise((r) => setTimeout(r, 80));
          const btn = document.querySelector(
            "[data-test-tag='send-media-button'], [data-test-tag='upload-send'], [class*='MediaModal' i] button[type='submit'], [class*='ImagePreview' i] button[type='submit'], [role='dialog'] button[type='submit'], .yamb-compose [data-test-tag*='send']"
          );
          if (btn && !btn.disabled) {
            btn.click();
            return true;
          }
        }
        return false;
      };

      // 2. Try hidden <input type="file"> inside Yandex Messenger pane
      try {
        const fileInp = mainEl.querySelector("input[type='file']");
        if (fileInp && typeof DataTransfer === "function") {
          const dt = new DataTransfer();
          dt.items.add(file);
          fileInp.files = dt.files;
          fileInp.dispatchEvent(new Event("change", { bubbles: true }));
          method = "file_input";
          sent = await clickSendInConfirm();
          if (sent) return { ok: true, method };
          return { ok: true, method: "file_input_attached" };
        }
      } catch {}

      // 3. Try paste event on compose input
      try {
        const box = mainEl.querySelector("[contenteditable='true'], textarea");
        if (box && typeof DataTransfer === "function" && typeof ClipboardEvent === "function") {
          box.focus();
          const dt = new DataTransfer();
          dt.items.add(file);
          const ev = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt });
          box.dispatchEvent(ev);
          method = "paste";
          sent = await clickSendInConfirm();
          if (sent) return { ok: true, method };
        }
      } catch {}

      // 4. Fallback: copy PNG image into system clipboard so user can Ctrl+V immediately
      try {
        if (navigator.clipboard && typeof ClipboardItem === "function") {
          await navigator.clipboard.write([new ClipboardItem({ [blob.type || "image/png"]: blob })]);
          return { ok: true, method: "clipboard" };
        }
      } catch {}

      return { ok: sent, method };
    }

    getGroupChats() {
      const st = this.getState();
      const map = new Map();
      if (st && st.chats) {
        for (const c of Object.values(st.chats)) {
          if (c && c.chat_id) map.set(c.chat_id, c);
        }
      }
      for (const [id, c] of this.extraChats.entries()) {
        if (!map.has(id)) map.set(id, c);
      }
      return Array.from(map.values())
        .filter((c) => {
          if (!c || !c.chat_id) return false;
          if (c.chat_id.includes("_") || c.threadParentMessage) return false;
          if (c.relations && c.relations.role === 0) return false;
          return true;
        })
        .sort((a, b) => {
          const ca = st && st.conversations && st.conversations[a.chat_id];
          const cb = st && st.conversations && st.conversations[b.chat_id];
          const ta = (ca && ca.last_timestamp) || 0;
          const tb = (cb && cb.last_timestamp) || 0;
          return tb - ta;
        });
    }

    getDirectChats() {
      const st = this.getState();
      if (!st || !st.chats) return [];
      const myGuid = this.getMyGuid();
      return Object.values(st.chats)
        .filter((c) => {
          if (!c || !c.chat_id || !c.chat_id.includes("_") || c.threadParentMessage) return false;
          const partnerGuid = c.partner_guid || c.chat_id.split("_").find((x) => x !== myGuid);
          const u = partnerGuid ? this.getUser(partnerGuid) : null;
          if (u && u.is_robot) return false;
          return true;
        })
        .map((c) => {
          const partnerGuid = c.partner_guid || c.chat_id.split("_").find((x) => x !== myGuid);
          const partner = partnerGuid ? this.getUser(partnerGuid) : null;
          return { chat: c, partnerGuid, partner };
        })
        .sort((a, b) => {
          const ca = st.conversations && st.conversations[a.chat.chat_id];
          const cb = st.conversations && st.conversations[b.chat.chat_id];
          return ((cb && cb.last_timestamp) || 0) - ((ca && ca.last_timestamp) || 0);
        });
    }

    getUnreadCount(chatId) {
      const st = this.getState();
      if (!st) return 0;
      const u = st.metastore && st.metastore.unreadCounters && st.metastore.unreadCounters[chatId];
      if (typeof u === "number") return u;
      if (u && typeof u.unreadCount === "number") return u.unreadCount;
      const conv = st.conversations && st.conversations[chatId];
      if (conv && typeof conv.unread === "number") return conv.unread;
      return 0;
    }

    navigateToChat(chatId) {
      if (!chatId) return;
      const hashStr = String((typeof location !== "undefined" && location.hash) || "");
      if (this._lastNavChatId === chatId && (hashStr.includes(chatId) || hashStr.includes(encodeURIComponent(chatId)))) {
        return;
      }
      this._lastNavChatId = chatId;
      if (typeof this.navFn === "function") {
        try {
          this.navFn({ chatId, logParams: { source: "telecord_sidebar" } });
          return;
        } catch (e) {
          console.warn("[TeleCord] navFn error:", e);
        }
      }
      try {
        location.hash = "#/chats/" + encodeURIComponent(chatId);
      } catch {}
    }

    async sendSilentMessage(chatId, text) {
      if (!this.msgClient) throw new Error("msgClient unavailable");
      const messageId =
        crypto && crypto.randomUUID
          ? crypto.randomUUID()
          : "tc-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
      const msg = {
        chatId,
        messageId,
        type: "plain",
        data: { text: { message_text: text } }
      };
      if (this.notifBehEnum && !this._notifBehUnsupported) {
        const silentVal = this.notifBehEnum.SILENT !== undefined ? this.notifBehEnum.SILENT : this.notifBehEnum.MUTED;
        if (silentVal !== undefined) msg.notificationBehaviour = silentVal;
      }
      let res;
      try {
        res = await this.msgClient.sendMessage(msg, {}, 1);
      } catch (err) {
        if (msg.notificationBehaviour !== undefined) {
          if (this.notifBehEnum && msg.notificationBehaviour === this.notifBehEnum.SILENT && this.notifBehEnum.MUTED !== undefined && this.notifBehEnum.MUTED !== this.notifBehEnum.SILENT) {
            try {
              msg.notificationBehaviour = this.notifBehEnum.MUTED;
              res = await this.msgClient.sendMessage(msg, {}, 1);
            } catch {
              this._notifBehUnsupported = true;
              delete msg.notificationBehaviour;
              res = await this.msgClient.sendMessage(msg, {}, 1);
            }
          } else {
            this._notifBehUnsupported = true;
            delete msg.notificationBehaviour;
            res = await this.msgClient.sendMessage(msg, {}, 1);
          }
        } else {
          throw err;
        }
      }
      const info = res && (res.messageInfo || res.MessageInfo || res);
      return {
        chatId,
        messageId,
        timestamp: info && (info.timestamp || info.Timestamp),
        version: (info && (info.version || info.Version)) || 1,
        raw: res
      };
    }

    async editSilentMessage(chatId, existingMsg, newText) {
      if (!this.msgClient) throw new Error("msgClient unavailable");
      if (!existingMsg || !existingMsg.timestamp) {
        return this.sendSilentMessage(chatId, newText);
      }
      const msg = {
        chatId,
        messageId: existingMsg.messageId,
        timestamp: existingMsg.timestamp,
        version: existingMsg.version || 1,
        type: "plain",
        data: { text: { message_text: newText } }
      };
      const res = await this.msgClient.editMessage(msg, {});
      const info = res && (res.messageInfo || res.MessageInfo || res);
      return {
        chatId,
        messageId: existingMsg.messageId,
        timestamp: existingMsg.timestamp,
        version: (info && (info.version || info.Version)) || (existingMsg.version || 1) + 1,
        raw: res
      };
    }

    async pinMessage(chatId, timestamp) {
      if (!this.msgClient || !timestamp) return;
      try {
        await this.msgClient.setPinnedMessage(chatId, timestamp);
      } catch {}
    }

    async fetchChatHistory(chatId, limit = 200) {
      if (!this.msgClient) return null;
      try {
        const res = await this.msgClient.requestChatHistory({
          ChatId: chatId,
          Limit: limit,
          DropPersonalFields: false
        });
        return res && res.histories && res.histories[0] ? res.histories[0] : null;
      } catch {
        return null;
      }
    }

    async fetchMessage(chatId, timestamp) {
      if (!this.msgClient || !timestamp) return null;
      try {
        return await this.msgClient.requestMessage({ chatId, timestamp });
      } catch {
        return null;
      }
    }

    async fetchChatMembers(chatId) {
      if (!this.apiClient) return [];
      try {
        const res = await this.apiClient.getChatMembers({ chat_id: chatId, limit: 100 });
        const users = (res && res.users) || [];
        for (const u of users) {
          if (u && u.guid) this.extraUsers.set(u.guid, u);
        }
        this.subscribeOnline(users.map((u) => u && u.guid).filter(Boolean));
        return users;
      } catch {
        return [];
      }
    }

    async searchUsers(query) {
      const q = String(query || "").trim();
      const results = [];
      const seen = new Set();
      const addU = (u) => {
        if (!u || !u.guid || u.is_robot || seen.has(u.guid)) return;
        seen.add(u.guid);
        this.extraUsers.set(u.guid, u);
        results.push(u);
      };

      const st = this.getState();
      const lq = q.toLowerCase();
      for (const u of [...Object.values((st && st.users) || {}), ...this.extraUsers.values()]) {
        const nm = (u.display_name || u.public_name || u.nickname || "").toLowerCase();
        if (!lq || nm.includes(lq) || (u.nickname && u.nickname.toLowerCase().includes(lq))) {
          addU(u);
        }
      }

      if (q.length >= 2 && this.apiClient) {
        if (q.startsWith("@") && typeof this.apiClient.getUserByNickname === "function") {
          try {
            const u = await this.apiClient.getUserByNickname(q.slice(1));
            if (u) addU(u);
          } catch {}
        }
        if (typeof this.apiClient.suggest === "function") {
          try {
            const res = await this.apiClient.suggest({ query: q, search_type: "users_and_chats" });
            if (res && Array.isArray(res.users)) res.users.forEach(addU);
          } catch {}
        }
      }
      return results;
    }

    async openOrCreateDM(userGuid) {
      if (!this.apiClient || !userGuid) throw new Error("Недостаточно данных");
      const res = await this.apiClient.createPrivateChat(userGuid, true);
      const chat = res && res.chat ? res.chat : res;
      if (chat && chat.chat_id) {
        this.extraChats.set(chat.chat_id, chat);
        return chat;
      }
      const myGuid = this.getMyGuid();
      return { chat_id: `${myGuid}_${userGuid}` };
    }

    async startDirectCall(userGuid, video = false) {
      if (!this.apiClient) throw new Error("apiClient unavailable");
      const res = await this.apiClient.createPersonalMeeting({
        userGuid,
        callType: video ? "video" : "audio",
        supportedFeatures: ["goloom", "end_action"]
      });
      const url = res && res.meetingInfo && res.meetingInfo.meetingId;
      if (!url) throw new Error("Не удалось создать звонок");
      await this.joinTelemostRoom(url, { mic: true, camera: !!video });
      return url;
    }

    async setMyUserStatus(statusKey, text = "", emoji = "") {
      const norm = statusKey === "default" ? "online" : (statusKey === "away" || statusKey === "dnd" ? statusKey : "online");
      this._myManualStatus = norm;
      localStorage.setItem("tc_my_status", norm);

      const myGuid = this.getMyGuid();
      const availStr = norm === "away" ? "away" : norm === "dnd" ? "do_not_disturb" : "default";
      const notifStr = norm === "dnd" ? "disabled" : "default";
      const tsMicro = Math.floor(this.getServerNowMs() * 1000);
      const userStatusObj = {
        guid: myGuid,
        availability: availStr,
        notificationMode: notifStr,
        timestamp: tsMicro,
        duration: 0
      };
      if (text) userStatusObj.customStatus = { text, emoji: emoji || "" };

      // Dispatch immediately into Redux so UI & Yandex widgets reflect it without lag
      try {
        if (this.userStatusesController && typeof this.userStatusesController.handleUserStatus === "function") {
          this.userStatusesController.handleUserStatus({ ...userStatusObj, serverCurrentTime: Math.floor(tsMicro / 1000) });
        } else if (this.store) {
          this.store.dispatch({ type: "userStatuses/update", payload: { userStatus: userStatusObj, force: true } });
        }
      } catch {}

      try {
        if (this.setStatusController && typeof this.setStatusController.setStatus === "function") {
          await new Promise((resolve) => {
            try {
              this.setStatusController.setStatus(userStatusObj, () => resolve());
              setTimeout(resolve, 1200);
            } catch {
              resolve();
            }
          });
        } else if (this.msgClient && typeof this.msgClient.setUserStatus === "function") {
          await this.msgClient.setUserStatus(userStatusObj);
        }
      } catch (err) {
        console.warn("[TeleCord] Yandex setUserStatus remote sync note:", err);
      }
      return norm;
    }

    async getMediaDevices() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
      try {
        return await navigator.mediaDevices.enumerateDevices();
      } catch {
        return [];
      }
    }

    async createGroupChannel(name, description, memberGuids = []) {
      if (!this.apiClient) throw new Error("apiClient unavailable");
      const res = await this.apiClient.createChat({
        name: name.trim(),
        description: description || "",
        channel: false,
        public: true,
        is_public: false,
        permissions: {
          users: memberGuids.map((guid) => ({ guid, role: 2 })),
          groups: [],
          departments: []
        }
      });
      const chat = res && res.chat ? res.chat : res;
      if (chat && chat.chat_id) {
        const myGuid = this.getMyGuid();
        if (!chat.relations) chat.relations = { role: 2, rights: 50200542 };
        else if (!chat.relations.role || chat.relations.role < 2) chat.relations.role = 2;
        if (myGuid) {
          chat.roles = { ...(chat.roles || {}), admin: Array.from(new Set([...((chat.roles && chat.roles.admin) || []), myGuid])) };
        }
        this.extraChats.set(chat.chat_id, chat);
        await this.fetchChatHistory(chat.chat_id, 20);
      }
      return chat;
    }

    async setChatInfo(chatId, name, description, extra = {}) {
      if (!this.apiClient) throw new Error("apiClient unavailable");
      const st = this.getState();
      let chat = (st && st.chats && st.chats[chatId]) || this.extraChats.get(chatId);
      if ((!chat || (extra && extra.avatar_id !== undefined)) && typeof this.apiClient.getGroupChatInfo === "function") {
        try {
          const fresh = await this.apiClient.getGroupChatInfo({ chatId });
          if (fresh && fresh.chat_id) {
            this.extraChats.set(chatId, fresh);
            chat = fresh;
          }
        } catch {}
      }
      const payload = {
        chat_id: chatId,
        version: (chat && chat.version) || 1
      };
      if (chat) {
        if (typeof chat.name === "string") payload.name = chat.name;
        if (typeof chat.description === "string") payload.description = chat.description;
        if (typeof chat.public === "boolean") payload.public = chat.public;
        payload.channel = typeof chat.channel === "boolean" ? chat.channel : false;
      } else {
        payload.channel = false;
      }
      if (typeof name === "string") payload.name = name;
      if (typeof description === "string") payload.description = description;
      if (extra && typeof extra === "object") {
        Object.assign(payload, extra);
      }
      const updated = await this.apiClient.setChatInfo(payload);
      if (updated && updated.chat_id) {
        this.extraChats.set(chatId, updated);
        if (this.store && typeof this.store.dispatch === "function") {
          try { this.store.dispatch({ type: "chats/updateChat", payload: { chat: updated } }); } catch {}
        }
      }
      return updated;
    }

    async openNativeChatSettings(chatId) {
      if (!chatId) return;
      this.selectChat(chatId);
      const tryClickHeader = () => {
        const btn = document.querySelector(".yamb-Main .yamb-chat-bar_top [role='button'], .yamb-Main .yamb-chat-bar_top header, .yamb-Main .yamb-Header, .yamb-Main header [role='button'], .yamb-Main [data-testid*='header']");
        if (btn && typeof btn.click === "function") {
          btn.click();
          return true;
        }
        return false;
      };
      setTimeout(() => {
        const clicked = tryClickHeader();
        setTimeout(() => {
          const modalOpened = !!(
            (this.modalManager && this.modalManager.visible) ||
            document.querySelector(".yamb-overlay .yamb-modal button, .Orb-Overlay2 .Orb-Modal2-Content")
          );
          if ((!clicked || !modalOpened) && NS.UI && typeof NS.UI.setClassicMode === "function") {
            NS.UI.setClassicMode(true);
            setTimeout(() => tryClickHeader(), 260);
          }
        }, 480);
      }, 140);
    }

    _formatJoinUrl(inviteHash) {
      if (!inviteHash) return null;
      if (this.appConfig && typeof this.appConfig.get === "function") {
        try {
          const url = this.appConfig.get("joinUrl", { encodedInviteHash: encodeURIComponent(inviteHash) });
          if (url && typeof url === "string") return url;
        } catch {}
      }
      return "https://yandex.ru/chat/#/join/" + encodeURIComponent(inviteHash);
    }

    async getInviteLink(chatId, renew = false) {
      if (!this.apiClient || !chatId) return null;
      const st = this.getState();
      const chat = (st && st.chats && st.chats[chatId]) || this.extraChats.get(chatId);
      if (!renew && chat && chat.invite_hash) {
        return this._formatJoinUrl(chat.invite_hash);
      }
      let fresh = chat;
      if (typeof this.apiClient.getGroupChatInfo === "function") {
        try {
          const info = await this.apiClient.getGroupChatInfo({ chatId });
          if (info && info.chat_id) {
            this.extraChats.set(chatId, info);
            fresh = info;
          }
        } catch {}
      }
      if (!renew && fresh && fresh.invite_hash) {
        return this._formatJoinUrl(fresh.invite_hash);
      }
      if (!fresh || !fresh.invite_hash) {
        try {
          const enabled = await this.setChatInfo(chatId, undefined, undefined, { public: true });
          if (enabled && enabled.invite_hash) {
            if (!renew) return this._formatJoinUrl(enabled.invite_hash);
            fresh = enabled;
          }
        } catch (err) {
          console.warn("[TeleCord] setChatInfo public:true failed:", err);
        }
      }
      if (renew) {
        try {
          const rotated = await this.apiClient.renewInviteHash({
            chat_id: chatId,
            version: (fresh && fresh.version) || (chat && chat.version) || 1
          });
          if (rotated && rotated.chat_id) this.extraChats.set(chatId, rotated);
          if (rotated && rotated.invite_hash) {
            return this._formatJoinUrl(rotated.invite_hash);
          }
        } catch (err) {
          console.warn("[TeleCord] renewInviteHash failed:", err);
        }
      }
      return (fresh && fresh.invite_hash) ? this._formatJoinUrl(fresh.invite_hash) : null;
    }

    extractInviteHash(input) {
      const raw = String(input || "").trim();
      if (!raw) return null;
      // Reject Telemost video call room links (/j/<digits>) — those are not invite channels
      if (/telemost\.yandex\.[a-z.]+\/j\/\d+/i.test(raw)) return null;

      // Match /join#<hash>, /join/<hash>, #/join/<hash>
      const m = raw.match(/(?:\/join[\/#]|#\/join\/)([a-zA-Z0-9_-]{8,128})/i);
      if (m && m[1]) return decodeURIComponent(m[1]);

      // Match query ?invite_hash=<hash> or ?hash=<hash>
      const qm = raw.match(/[?&](?:invite_hash|hash)=([a-zA-Z0-9_-]{8,128})/i);
      if (qm && qm[1]) return decodeURIComponent(qm[1]);

      // Bare UUID or hash token (without URL slashes)
      const uuidMatch = raw.match(/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
      if (uuidMatch) return uuidMatch[1];

      if (/^[a-zA-Z0-9_-]{12,128}$/.test(raw) && !/^https?:/i.test(raw)) {
        return raw;
      }
      return null;
    }

    isValidInviteLink(input) {
      const raw = String(input || "").trim();
      if (!raw) return false;
      if (/^(?:https?:\/\/)?(?:telemost\.yandex\.[a-z.]+|yandex\.[a-z.]+\/chat|messenger\.yandex\.[a-z.]+)\/.*\/?join[\/#][a-zA-Z0-9_-]{8,128}/i.test(raw)) {
        return true;
      }
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw);
    }

    async joinByInviteInput(input) {
      if (!this.apiClient) throw new Error("Клиент API ещё не готов");
      const raw = String(input || "").trim();
      if (/telemost\.yandex\.[a-z.]+\/j\/\d+/i.test(raw)) {
        throw new Error("Это ссылка на видеозвонок, а не приглашение на канал");
      }
      const hash = this.extractInviteHash(raw);
      if (!hash) {
        throw new Error("Неверный формат ссылки или кода приглашения");
      }

      // Check if we are already in a chat with this invite_hash
      const st = this.getState();
      const allKnown = [
        ...Object.values((st && st.chats) || {}),
        ...Array.from(this.extraChats.values())
      ];
      const existing = allKnown.find((c) => c && c.invite_hash === hash);
      if (existing && existing.chat_id) {
        return existing;
      }

      try {
        const chat = await this.apiClient.joinByHash(hash);
        if (chat && chat.chat_id) this.extraChats.set(chat.chat_id, chat);
        return chat;
      } catch (err) {
        const status = (err && (err.status || (err.response && err.response.status))) || 0;
        const msg = String((err && err.message) || err || "");
        if (status === 404 || msg.includes("404")) {
          throw new Error("Канал не найден или ссылка приглашения устарела (404)");
        }
        if (status === 403 || msg.includes("403")) {
          throw new Error("Доступ к каналу ограничен (403). Попросите админа добавить вас через «Пригласить» → поиск по имени или @нику");
        }
        if (status === 409 || /already/i.test(msg)) {
          const fallback = allKnown.find((c) => c && c.invite_hash === hash);
          if (fallback) return fallback;
        }
        throw err;
      }
    }

    async _loadImageElement(srcOrFile) {
      let dataSrc = null;
      if (typeof srcOrFile === "string") {
        const clean = srcOrFile.trim();
        if (clean.startsWith("data:") || clean.startsWith("blob:")) {
          dataSrc = clean;
        } else if (/^https?:\/\//i.test(clean)) {
          const fetched = await this.nativeFetchImage(clean);
          if (!fetched || !fetched.ok || !fetched.dataUrl) {
            throw new Error("Не удалось скачать изображение по ссылке");
          }
          dataSrc = fetched.dataUrl;
        } else {
          throw new Error("Некорректный формат изображения");
        }
      } else if (srcOrFile && typeof srcOrFile.size === "number") {
        dataSrc = await new Promise((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(fr.result);
          fr.onerror = () => reject(new Error("Ошибка чтения файла"));
          fr.readAsDataURL(srcOrFile);
        });
      } else {
        throw new Error("Файл или ссылка не выбраны");
      }

      return await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("Не удалось декодировать изображение"));
        img.src = dataSrc;
      });
    }

    _drawSquareCanvas(img, size) {
      const c = document.createElement("canvas");
      c.width = size;
      c.height = size;
      const ctx = c.getContext("2d");
      const iw = img.naturalWidth || img.width || size;
      const ih = img.naturalHeight || img.height || size;
      const side = Math.min(iw, ih);
      const sx = Math.floor((iw - side) / 2);
      const sy = Math.floor((ih - side) / 2);
      ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
      return c;
    }

    async prepareAvatarDataUrl(srcOrFile, maxSize = 96, maxDataLen = 3500) {
      const img = await this._loadImageElement(srcOrFile);
      const sizes = [maxSize, Math.min(maxSize, 80), 64];
      const quals = [0.76, 0.66, 0.56, 0.44, 0.34];
      for (const sz of sizes) {
        const canvas = this._drawSquareCanvas(img, sz);
        for (const q of quals) {
          const d = canvas.toDataURL("image/jpeg", q);
          if (d.length <= maxDataLen) return d;
        }
      }
      return this._drawSquareCanvas(img, 56).toDataURL("image/jpeg", 0.32);
    }

    async prepareSquareBlob(srcOrFile, size = 256) {
      const img = await this._loadImageElement(srcOrFile);
      const canvas = this._drawSquareCanvas(img, size);
      return await new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error("Не удалось сформировать PNG/JPEG"));
        }, "image/jpeg", 0.9);
      });
    }

    async uploadChatAvatar(chatId, blob) {
      if (!this.apiClient || !chatId) throw new Error("uploadChatAvatar unavailable");
      const file = (typeof File === "function" && !(blob instanceof File))
        ? new File([blob], "avatar.jpg", { type: (blob && blob.type) || "image/jpeg" })
        : blob;

      // Primary path (matches Telemost native chat settings thunk): uploadAvatar -> setChatInfo -> Redux updateChat
      if (typeof this.apiClient.uploadAvatar === "function") {
        try {
          const up = await this.apiClient.uploadAvatar(file);
          if (up && up.avatar_id) {
            const extra = { avatar_id: up.avatar_id };
            if (up.key) extra.key = up.key;
            const updated = await this.setChatInfo(chatId, undefined, undefined, extra);
            if (updated && updated.chat_id) return updated;
          }
        } catch (err) {
          console.warn("[Kimerra] uploadAvatar primary flow failed, trying fallback:", err);
        }
      }

      if (typeof this.apiClient.uploadChatAvatar !== "function") {
        throw new Error("uploadChatAvatar unavailable");
      }
      const res = await this.apiClient.uploadChatAvatar(chatId, blob);
      let refreshed = null;
      if (typeof this.apiClient.getGroupChatInfo === "function") {
        try {
          const info = await this.apiClient.getGroupChatInfo({ chatId });
          if (info && info.chat_id) {
            this.extraChats.set(chatId, info);
            refreshed = info;
            if (this.store && typeof this.store.dispatch === "function") {
              try { this.store.dispatch({ type: "chats/updateChat", payload: { chat: info } }); } catch {}
            }
          }
        } catch {}
      }
      const st = this.getState();
      const storeChat = st && st.chats && st.chats[chatId];
      const nextAvId = (refreshed && refreshed.avatar_id) || (res && (res.avatar_id || (res.chat && res.chat.avatar_id))) || null;
      if (storeChat && nextAvId) {
        try { storeChat.avatar_id = nextAvId; } catch {}
        if (!refreshed) {
          const nextObj = { ...storeChat, avatar_id: nextAvId, version: (storeChat.version || 1) + 1 };
          this.extraChats.set(chatId, nextObj);
          if (this.store && typeof this.store.dispatch === "function") {
            try { this.store.dispatch({ type: "chats/updateChat", payload: { chat: nextObj } }); } catch {}
          }
        }
      }
      return refreshed || res;
    }

    async removeChatAvatar(chatId) {
      if (!this.apiClient || !chatId) return;
      let removed = false;
      try {
        await this.setChatInfo(chatId, undefined, undefined, { avatar_id: null });
        removed = true;
      } catch {}
      if (!removed && typeof this.apiClient.removeChatAvatar === "function") {
        try { await this.apiClient.removeChatAvatar(chatId); removed = true; } catch {}
      }
      if (!removed && typeof this.apiClient.deleteChatAvatar === "function") {
        try { await this.apiClient.deleteChatAvatar(chatId); removed = true; } catch {}
      }
      const st = this.getState();
      const storeChat = st && st.chats && st.chats[chatId];
      if (storeChat) {
        try { delete storeChat.avatar_id; } catch {}
      }
      if (typeof this.apiClient.getGroupChatInfo === "function") {
        try {
          const info = await this.apiClient.getGroupChatInfo({ chatId });
          if (info && info.chat_id) {
            this.extraChats.set(chatId, info);
            if (this.store && typeof this.store.dispatch === "function") {
              try { this.store.dispatch({ type: "chats/updateChat", payload: { chat: info } }); } catch {}
            }
            return;
          }
        } catch {}
      }
      if (storeChat) {
        const nextObj = { ...storeChat, avatar_id: null, version: (storeChat.version || 1) + 1 };
        this.extraChats.set(chatId, nextObj);
        if (this.store && typeof this.store.dispatch === "function") {
          try { this.store.dispatch({ type: "chats/updateChat", payload: { chat: nextObj } }); } catch {}
        }
      }
    }

    async deleteSilentMessage(chatId, msgInfo) {
      if (!this.msgClient || !chatId || !msgInfo || !msgInfo.timestamp) return;
      try {
        if (typeof this.msgClient.deleteMessage === "function") {
          await this.msgClient.deleteMessage({
            chatId,
            messageId: msgInfo.messageId,
            timestamp: msgInfo.timestamp
          }).catch(async () => {
            await this.msgClient.deleteMessage(chatId, msgInfo.timestamp);
          });
          return;
        }
        if (typeof this.msgClient.deleteMessages === "function") {
          await this.msgClient.deleteMessages(chatId, [msgInfo.timestamp]);
        }
      } catch {}
    }

    async addMemberToChat(chatId, userGuid) {
      if (!this.apiClient) throw new Error("apiClient unavailable");
      const st = this.getState();
      const chat = (st && st.chats && st.chats[chatId]) || this.extraChats.get(chatId);
      return this.apiClient.changeChatMembers({
        chat_id: chatId,
        version: (chat && chat.version) || 1,
        users: { add: [{ guid: userGuid, role: 2 }], remove: [] }
      });
    }

    async kickMemberFromChat(chatId, userGuid) {
      if (!this.apiClient) throw new Error("apiClient unavailable");
      const st = this.getState();
      let chat = (st && st.chats && st.chats[chatId]) || this.extraChats.get(chatId);
      if (typeof this.apiClient.getGroupChatInfo === "function") {
        try {
          const fresh = await this.apiClient.getGroupChatInfo({ chatId });
          if (fresh && fresh.chat_id) {
            this.extraChats.set(chatId, fresh);
            chat = fresh;
          }
        } catch {}
      }
      const res = await this.apiClient.changeChatMembers({
        chat_id: chatId,
        version: (chat && chat.version) || 1,
        users: { add: [], remove: [userGuid] }
      });
      if (res && res.chat && res.chat.chat_id) {
        this.extraChats.set(chatId, res.chat);
      }
      const errs = (res && Array.isArray(res.errors)) ? res.errors : [];
      return { ok: errs.length === 0, errors: errs, raw: res };
    }

    async leaveChannel(chatId) {
      if (!this.apiClient) throw new Error("apiClient unavailable");
      const st = this.getState();
      let chat = (st && st.chats && st.chats[chatId]) || this.extraChats.get(chatId);
      if (typeof this.apiClient.getGroupChatInfo === "function") {
        try {
          const fresh = await this.apiClient.getGroupChatInfo({ chatId });
          if (fresh && fresh.chat_id) chat = fresh;
        } catch {}
      }
      this.extraChats.delete(chatId);
      return this.apiClient.leaveChat(chatId, (chat && chat.version) || 1);
    }

    async muteChatNotificationsBatch(chatIds) {
      if (!this.apiClient || typeof this.apiClient.setBucket !== "function") return;
      const list = Array.isArray(chatIds) ? chatIds : [chatIds];
      const st = this.getState();
      const bucket = st && st.buckets && st.buckets.chat_mutings;
      const existingData = (bucket && bucket.data) || {};
      const toMute = [];
      for (const cid of list) {
        if (!cid || this._mutedChatsSet.has(cid)) continue;
        const cur = existingData[cid];
        if (cur && cur.mute && cur.mute_mentions) {
          this._mutedChatsSet.add(cid);
          continue;
        }
        toMute.push(cid);
      }
      if (!toMute.length) return;
      const patch = {};
      for (const cid of toMute) {
        patch[cid] = { mute: true, mute_mentions: true };
        this._mutedChatsSet.add(cid);
      }
      const ver = (bucket && typeof bucket.version === "number") ? bucket.version : 0;
      try {
        const res = await this.apiClient.setBucket("chat_mutings", patch, ver);
        if (res && res.buckets && this.store && typeof this.store.dispatch === "function") {
          try {
            // Best-effort local bucket sync; ignore if action shape differs
            if (typeof this.apiClient.getBuckets === "function") this.apiClient.getBuckets().catch(() => {});
          } catch {}
        }
      } catch {
        // Retry once with refreshed version if state bucket updated concurrently
        try {
          const st2 = this.getState();
          const b2 = st2 && st2.buckets && st2.buckets.chat_mutings;
          const v2 = (b2 && typeof b2.version === "number") ? b2.version : (ver + 1);
          await this.apiClient.setBucket("chat_mutings", patch, v2);
        } catch {
          for (const cid of toMute) this._mutedChatsSet.delete(cid);
        }
      }
    }

    async muteChatNotifications(chatId) {
      if (!chatId) return;
      return this.muteChatNotificationsBatch([chatId]);
    }

    async deleteOrDisbandChat(chatId, memberGuids = []) {
      if (!this.apiClient || !chatId) return { ok: false };
      const myGuid = this.getMyGuid();
      const st = this.getState();
      let chat = (st && st.chats && st.chats[chatId]) || this.extraChats.get(chatId);
      if (typeof this.apiClient.getGroupChatInfo === "function") {
        try {
          const fresh = await this.apiClient.getGroupChatInfo({ chatId });
          if (fresh && fresh.chat_id) chat = fresh;
        } catch {}
      }
      const ver = (chat && chat.version) || 1;
      // 1. Try native chat delete API if exposed by current Telemost client
      for (const fnName of ["deleteChat", "removeChat", "deleteGroupChat"]) {
        if (typeof this.apiClient[fnName] === "function") {
          try {
            await this.apiClient[fnName](chatId, ver);
            this.extraChats.delete(chatId);
            return { ok: true, method: fnName };
          } catch {}
          try {
            await this.apiClient[fnName]({ chat_id: chatId, chatId, version: ver });
            this.extraChats.delete(chatId);
            return { ok: true, method: fnName };
          } catch {}
        }
      }
      // 2. Revoke public invite link so no one can rejoin
      try {
        await this.setChatInfo(chatId, undefined, undefined, { public: false });
      } catch {}
      // 3. Remove all non-self members (batch first, fallback per-member)
      const others = Array.from(new Set(
        (Array.isArray(memberGuids) ? memberGuids : [])
          .concat(Array.isArray(chat && chat.members) ? chat.members : [])
          .filter((g) => g && g !== myGuid)
      ));
      if (others.length > 0 && typeof this.apiClient.changeChatMembers === "function") {
        let freshVer = ver;
        if (typeof this.apiClient.getGroupChatInfo === "function") {
          try {
            const f2 = await this.apiClient.getGroupChatInfo({ chatId });
            if (f2 && f2.version) freshVer = f2.version;
          } catch {}
        }
        try {
          const res = await this.apiClient.changeChatMembers({
            chat_id: chatId,
            version: freshVer,
            users: { add: [], remove: others }
          });
          if (res && res.chat && res.chat.version) freshVer = res.chat.version;
        } catch {
          for (const g of others) {
            await this.kickMemberFromChat(chatId, g).catch(() => {});
          }
        }
      }
      // 4. Leave the disbanded chat as admin
      try {
        await this.leaveChannel(chatId);
      } catch {}
      this.extraChats.delete(chatId);
      return { ok: true, method: "disband" };
    }

    async createRoomConference(chatId) {
      if (this.cloudApi && typeof this.cloudApi.createConference === "function") {
        try {
          const info = await this.cloudApi.createConference({}, true, TELEMOST_APP_VERSION);
          if (info && info.meetingId) {
            return { url: info.meetingId, roomId: info.roomId || null };
          }
        } catch (err) {
          console.warn("[TeleCord] cloudApi.createConference failed, trying fallback:", err);
        }
      }
      if (this.apiClient && typeof this.apiClient.createMeeting === "function") {
        const info = await this.apiClient.createMeeting({
          chatId,
          supportedFeatures: ["goloom"]
        });
        if (info && info.meetingId) {
          return { url: info.meetingId, roomId: info.roomId || null };
        }
      }
      throw new Error("Не удалось создать комнату Telemost");
    }

    hookQtBridge() {
      const self = this;
      if (!this._desktopAppHooked && typeof window.desktopAppInterface === "function" && !window.desktopAppInterface.__tcWrapped) {
        this._desktopAppHooked = true;
        const origDesk = window.desktopAppInterface;
        const wrappedDesk = function (cmd, arg) {
          try {
            if (self.blockYandexNotifications && String(cmd || "") === "BridgeMessage" && arg) {
              const obj = typeof arg === "string" ? JSON.parse(arg) : arg;
              const meth = obj && obj.data && obj.data.method ? String(obj.data.method) : "";
              if (/^(show|display|send|create|flash|open)?.*(toast|balloon|popup|notification|tray|unread)/i.test(meth) &&
                  !/(joinMeeting|focusMeeting|handleNotificationBannerAction|dismiss|hide|close|permission|settings)/i.test(meth)) {
                return;
              }
            }
          } catch {}
          return origDesk.apply(this, arguments);
        };
        wrappedDesk.__tcWrapped = true;
        try { window.desktopAppInterface = wrappedDesk; } catch {}
      }
      if (this._bridgeHooked) return;
      if (!window.bridge || !window.bridge.onMessageIncoming) return;
      this._bridgeHooked = true;
      if (typeof window.bridge.sendMessage === "function" && !window.bridge.__tcOrigSendMessage) {
        const origSend = window.bridge.sendMessage.bind(window.bridge);
        window.bridge.__tcOrigSendMessage = origSend;
        window.bridge.sendMessage = function (msg) {
          try {
            const meth = msg && msg.data && msg.data.method ? String(msg.data.method) : "";
            if (self.blockYandexNotifications && meth &&
                (/^(show|display|send|create|flash|open)?.*(toast|balloon|popup|tray)/i.test(meth) ||
                 /^(show|display|send|create|open)(notification|systemnotification|desktopnotification|alert)$/i.test(meth) ||
                 /^(notify|flashWindow|setUnreadCounter|setMeetingChatUnreadCount)$/i.test(meth)) &&
                !/(joinMeeting|focusMeeting|handleNotificationBannerAction|dismiss|hide|close|permission|settings)/i.test(meth)) {
              return;
            }
            if (meth === "handleNotificationBannerAction" && msg.data.payload &&
                msg.data.payload.preset === "update_available" && msg.data.payload.action !== "dismiss" &&
                window.__TC_NATIVE__ && window.__TC_NATIVE__.isPortable) {
              if (NS.UI && typeof NS.UI.openSettings === "function") {
                NS.UI.openSettings("updates");
                NS.UI.toast && NS.UI.toast("Используйте встроенное Zero-Trace обновление Телемоста в Kimerra", "info");
              }
              return;
            }
          } catch {}
          return origSend(msg);
        };
      }
      try {
        window.bridge.onMessageIncoming.connect((raw) => {
          try {
            const msg = typeof raw === "string" ? JSON.parse(raw) : raw;
            if (!msg || !msg.data) return;
            const { method, payload } = msg.data;
            if (method === "setNotificationBanner" && self.blockYandexNotifications && payload &&
                (payload.preset === "notifications_disabled" || payload.preset === "update_available")) {
              setTimeout(() => {
                self.sendQtBridge("handleNotificationBannerAction", {
                  preset: String(payload.preset),
                  action: "dismiss"
                }).catch(() => {});
              }, 50);
            }
            if (msg.type !== "request") return;
            if (method === "handleMeetingConnect") {
              this.callState.inCall = true;
              this.callState.meetingUrl = (payload && payload.meetingId) || this.callState.meetingUrl;
            } else if (method === "handleMeetingDisconnect") {
              this.callState.inCall = false;
              this.callState.meetingUrl = null;
              this.callState.participantsCount = 0;
            } else if (method === "handleMute" && payload) {
              if (payload.type === "audio") this.callState.audioMuted = !!payload.value;
              if (payload.type === "video") this.callState.videoMuted = !!payload.value;
            } else if (method === "handleMeetingParticipantsCountChanged" && payload) {
              this.callState.participantsCount = payload.count || 0;
            }
            for (const fn of this.bridgeListeners) {
              try { fn(method, payload, this.callState); } catch {}
            }
          } catch {}
        });
      } catch (e) {
        console.warn("[TeleCord] Qt bridge hook warning:", e);
      }
      setTimeout(() => {
        if (!self.blockYandexNotifications || typeof document === "undefined") return;
        const bodyTxt = document.body ? (document.body.innerText || "") : "";
        if (document.querySelector("[data-tc-hidden-upd='1']") ||
            /Уведомления выключены|в системных настройках|Доступна новая версия/i.test(bodyTxt)) {
          self.sendQtBridge("handleNotificationBannerAction", { preset: "notifications_disabled", action: "dismiss" }).catch(() => {});
          self.sendQtBridge("handleNotificationBannerAction", { preset: "update_available", action: "dismiss" }).catch(() => {});
        }
      }, 350);
    }

    onBridgeEvent(fn) {
      this.bridgeListeners.add(fn);
      return () => this.bridgeListeners.delete(fn);
    }

    sendQtBridge(method, payload = {}) {
      return new Promise((resolve, reject) => {
        if (!window.bridge || typeof window.bridge.sendMessage !== "function") {
          return reject(new Error("QtWebChannel bridge unavailable"));
        }
        const id = "tc-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
        let done = false;
        const timer = setTimeout(() => {
          if (!done) {
            done = true;
            try { window.bridge.onMessageIncoming.disconnect(handler); } catch {}
            resolve({ timeout: true });
          }
        }, 4000);
        const handler = (raw) => {
          try {
            const msg = typeof raw === "string" ? JSON.parse(raw) : raw;
            if (msg && msg.id === id) {
              done = true;
              clearTimeout(timer);
              try { window.bridge.onMessageIncoming.disconnect(handler); } catch {}
              resolve(msg.data || msg);
            }
          } catch {}
        };
        try {
          window.bridge.onMessageIncoming.connect(handler);
          window.bridge.sendMessage({ id, type: "request", data: { method, payload } });
        } catch (err) {
          clearTimeout(timer);
          reject(err);
        }
      });
    }

    async joinTelemostRoom(meetingUrl, opts = {}) {
      this.callState.meetingUrl = meetingUrl;
      return this.sendQtBridge("joinMeeting", {
        meetingId: meetingUrl,
        mic: opts.mic !== undefined ? !!opts.mic : true,
        camera: opts.camera !== undefined ? !!opts.camera : false,
        autoJoin: true,
        isOneOnOne: false,
        canAddMembers: true,
        addMemberOnStart: false,
        showCopyLinkButton: true
      });
    }

    focusMeeting() {
      return this.sendQtBridge("focusMeeting", {});
    }

    nativeCall(path, method = "GET", body = null, timeoutMs = 3000) {
      if (typeof window.__tcNativeSend !== "function") {
        return Promise.resolve(null);
      }
      if (!this._nativePending) {
        this._nativePending = new Map();
        window.__tcNativeRecv = (reqId, res) => {
          const entry = this._nativePending.get(reqId);
          if (entry) {
            clearTimeout(entry.timer);
            this._nativePending.delete(reqId);
            entry.resolve(res);
          }
        };
      }
      const reqId = "nr-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          this._nativePending.delete(reqId);
          resolve(null);
        }, timeoutMs);
        this._nativePending.set(reqId, { resolve, timer });
        try {
          window.__tcNativeSend(JSON.stringify({ reqId, method, path, body: body || {} }));
        } catch {
          clearTimeout(timer);
          this._nativePending.delete(reqId);
          resolve(null);
        }
      });
    }

    nativeStatus() { return this.nativeCall("/api/status", "GET"); }
    nativeSetDeafen(deafened) { return this.nativeCall("/api/deafen", "POST", { deafened: !!deafened }); }
    nativeCallAction(action) { return this.nativeCall("/api/call/action", "POST", { action }); }
    nativeDock(dockCfg) { return this.nativeCall("/api/call/dock", "POST", dockCfg); }
    nativeSetHotkeys(bindings) { return this.nativeCall("/api/hotkeys", "POST", { bindings }); }
    nativeSetHotkeysPayload(payload) { return this.nativeCall("/api/hotkeys", "POST", payload); }
    nativeOverlayConfig(cfg) { return this.nativeCall("/api/overlay/config", "POST", cfg); }
    nativeOverlayState(state) { return this.nativeCall("/api/overlay/state", "POST", state); }
    nativeOverlayInteractive(payload) { return this.nativeCall("/api/overlay/interactive", "POST", payload || {}); }
    nativeOverlayStatus() { return this.nativeCall("/api/overlay/status", "GET"); }
    nativeSetPerfBoost(enabled) { return this.nativeCall("/api/perf", "POST", { enabled: !!enabled }); }
    nativeListWindows() { return this.nativeCall("/api/windows/list", "GET"); }
    nativeStreamPreview(cfg) { return this.nativeCall("/api/preview/set", "POST", cfg); }
    nativeHdSources() { return this.nativeCall("/api/hdstream/sources", "GET", null, 8000); }
    nativeHdMonitors() { return this.nativeCall("/api/hdstream/monitors", "GET", null, 4000); }
    nativeHdStreamStart(payload) { return this.nativeCall("/api/hdstream/start", "POST", payload, 6000); }
    nativeHdSwitchSource(sourceId) { return this.nativeCall("/api/hdstream/switch-source", "POST", { sourceId: String(sourceId || "") }, 4000); }
    nativeHdStreamStop() { return this.nativeCall("/api/hdstream/stop", "POST", {}, 4000); }
    nativeHdKeyframe() { return this.nativeCall("/api/hdstream/keyframe", "POST", {}); }
    nativeHdStreamDock(cfg) { return this.nativeCall("/api/hdstream/dock", "POST", cfg); }
    nativeHdStreamStatus() { return this.nativeCall("/api/hdstream/status", "GET"); }
    nativeAudioDevices() { return this.nativeCall("/api/audio/devices", "GET"); }
    nativeSetMicVolume(deviceId, volume) { return this.nativeCall("/api/audio/set-mic-volume", "POST", { deviceId: deviceId || "", volume: Math.round(volume) }); }
    nativeSetAppVolume(volume) { return this.nativeCall("/api/audio/set-app-volume", "POST", { volume: Math.round(volume) }); }
    nativeSetDefaultAudioDevice(deviceId) { return this.nativeCall("/api/audio/set-default-device", "POST", { deviceId }); }
    nativeFetchImage(url) { return this.nativeCall("/api/fetch-image", "POST", { url }, 8000); }
    nativeMediaResolve(url, mode = "cinema") { return this.nativeCall("/api/media/resolve", "POST", { url, mode }, 22000); }
    nativeMediaResolvePlaylist(url) { return this.nativeCall("/api/media/resolve-playlist", "POST", { url }, 22000); }
    nativeMediaChunk(payload) { return this.nativeCall("/api/media/chunk", "POST", payload || {}, 15000); }
    nativeAuthReady() { return this.nativeCall("/api/auth/ready", "POST", {}); }
    nativeWindowFullscreen(enabled) { return this.nativeCall("/api/window/fullscreen", "POST", { enabled: !!enabled }); }
    nativeGameActivity() { return this.nativeCall("/api/activity/current", "GET"); }
    nativeInteractiveState(cfg) { return this.nativeCall("/api/interactive/state", "POST", cfg || {}); }
    nativeInteractiveInput(evt) { return this.nativeCall("/api/interactive/input", "POST", evt || {}, 800); }
    nativeInteractiveReleaseAll() { return this.nativeCall("/api/interactive/release-all", "POST", {}); }
    async nativeClipboardGet() {
      const res = await this.nativeCall("/api/clipboard/get", "GET");
      if (res && res.ok && typeof res.text === "string") return res.text;
      try {
        if (navigator.clipboard && navigator.clipboard.readText) {
          return await navigator.clipboard.readText();
        }
      } catch {}
      return "";
    }
    async nativeClipboardSet(text) {
      const res = await this.nativeCall("/api/clipboard/set", "POST", { text: String(text || "") }, 2000);
      if (res && res.ok) return true;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(String(text || ""));
          return true;
        }
      } catch {}
      return false;
    }
    nativeTelemostSetNotifPrefs(blocked) { return this.nativeCall("/api/telemost/set-notif-prefs", "POST", { blocked: !!blocked }); }
    nativeUiClassicMode(classic) { return this.nativeCall("/api/ui/classic-mode", "POST", { classic: !!classic }); }
    nativeUpdaterCheck() { return this.nativeCall("/api/updater/check", "GET", null, 12000); }
    nativeStatsUsers(payload) { return this.nativeCall("/api/stats/users", "POST", payload || {}, 10000); }
    nativeUpdaterInstall(downloadUrl) { return this.nativeCall("/api/updater/install", "POST", { downloadUrl }, 6000); }
    nativeUpdaterProgress() { return this.nativeCall("/api/updater/progress", "GET", null, 3000); }
    nativeTelemostUpdateCheck() { return this.nativeCall("/api/telemost/update-check", "GET", null, 14000); }
    nativeTelemostUpdateInstall(downloadUrl, sha256 = "") { return this.nativeCall("/api/telemost/update-install", "POST", { downloadUrl, sha256 }, 6000); }
    nativeTelemostUpdateProgress() { return this.nativeCall("/api/telemost/update-progress", "GET", null, 3000); }
    nativeGetSystemPrefs() { return this.nativeCall("/api/system/prefs", "GET"); }
    nativeSetSystemPrefs(prefs) { return this.nativeCall("/api/system/prefs", "POST", prefs || {}); }
    nativeOpenEmojiPicker() { return this.nativeCall("/api/ui/open-emoji-picker", "POST", {}); }
    nativeOpenExternalUrl(url) { return this.nativeCall("/api/open-url", "POST", { url }); }
    nativeRestart() { return this.nativeCall("/api/app/restart", "POST", {}); }
    nativeQuit() { return this.nativeCall("/api/app/quit", "POST", {}); }
  }

  NS.Api = new YandexApi();
})();
