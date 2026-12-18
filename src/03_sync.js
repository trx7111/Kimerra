(function () {
  "use strict";

  const NS = (window.Kimerra = window.TeleCord = window.YanTrixcord = window.Kimerra || window.TeleCord || {});

  const STATE_PREFIX = "⟪TC:STATE⟫";
  const PRES_PREFIX = "⟪TC:PRES⟫";
  const CMD_PREFIX = "⟪TC:CMD⟫";
  const AVATAR_PREFIX = "⟪TC:AVATAR⟫";
  const MOD_PREFIX = "⟪TC:MOD⟫";
  const TIP_PREFIX = "⟪TC:TIP⟫";
  const POKE_PREFIX = "⟪TC:POKE⟫";
  const RTC_PREFIX = "⟪TC:RTC⟫";
  const ACT_PREFIX = "⟪TC:ACT⟫";
  const GICON_PREFIX = "⟪TC:GICON⟫";
  const MAX_ROOMS = 5;
  const PRESENCE_TTL_MS = 300000;
  const HEARTBEAT_MS = 25000;
  const LIVE_POLL_MS = 1800;
  const SPEAKING_REMOTE_TTL_MS = 5500;
  const DEFAULT_CHANNEL_FEATURES = {
    allowTips: true,
    allowPokes: true,
    allowWhisper: true,
    allowRoles: true,
    allowNotifications: true
  };

  NS.PROTOCOL = { STATE_PREFIX, PRES_PREFIX, CMD_PREFIX, AVATAR_PREFIX, MOD_PREFIX, TIP_PREFIX, POKE_PREFIX, RTC_PREFIX, ACT_PREFIX, GICON_PREFIX, MAX_ROOMS, DEFAULT_CHANNEL_FEATURES };

  function safeJsonParse(str) {
    try { return JSON.parse(str); } catch { return null; }
  }

  function extractText(msg) {
    if (!msg || !msg.data || !msg.data.text) return null;
    return msg.data.text.message_text || null;
  }

  function sanitizeEmojiIcon(icon) {
    const raw = String(icon || "").trim();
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

  function isNewerMsg(a, b) {
    if (!a) return false;
    if (!b) return true;
    const va = a.version || 0;
    const vb = b.version || 0;
    if (va !== vb) return va > vb;
    const ta = a.editTimestamp || a.timestamp || 0;
    const tb = b.editTimestamp || b.timestamp || 0;
    return ta > tb;
  }

  function getMsgServerMs(msg) {
    if (!msg) return 0;
    const raw = msg.editTimestamp || msg.timestamp || 0;
    if (raw > 1e14) return Math.floor(raw / 1000);
    if (raw > 1e11) return raw;
    return 0;
  }

  function getMsgCreatedMs(msg) {
    if (!msg) return 0;
    const raw = msg.timestamp || 0;
    if (raw > 1e14) return Math.floor(raw / 1000);
    if (raw > 1e11) return raw;
    return 0;
  }

  function getCreatorAdminGuid(chat, stateMsgs, myGuid) {
    if (chat && chat.creator_guid) return chat.creator_guid;
    if (chat && chat.creator && chat.creator.guid) return chat.creator.guid;
    if (Array.isArray(stateMsgs) && stateMsgs.length > 0) {
      // Earliest state message creator wins deterministically
      const sorted = stateMsgs.slice().sort((a, b) => {
        const ta = getMsgServerMs(a.msg) || (a.msg.timestamp || 0);
        const tb = getMsgServerMs(b.msg) || (b.msg.timestamp || 0);
        return ta - tb;
      });
      const earliest = sorted[0];
      if (earliest && earliest.data && (earliest.data.creator || earliest.data.admin)) {
        return earliest.data.creator || earliest.data.admin;
      }
      if (earliest && earliest.fromGuid) return earliest.fromGuid;
    }
    if (chat && chat.roles && Array.isArray(chat.roles.admin) && chat.roles.admin[0]) {
      return chat.roles.admin[0];
    }
    if (myGuid && chat && chat.relations && chat.relations.role >= 2) {
      return myGuid;
    }
    return null;
  }

  function isChannelAdminByChat(chat, guid) {
    if (!chat || !guid) return false;
    if (chat.creator_guid) return chat.creator_guid === guid;
    if (chat.creator && chat.creator.guid) return chat.creator.guid === guid;
    if (chat.roles && Array.isArray(chat.roles.admin) && chat.roles.admin.length > 0) {
      return chat.roles.admin[0] === guid;
    }
    const myGuid = NS.Api.getMyGuid();
    if (guid === myGuid && chat.relations && chat.relations.role >= 2) {
      return true;
    }
    return false;
  }

  class SyncEngine {
    constructor() {
      this.listeners = new Set();
      this.channelCache = new Map();
      this.membersByChat = new Map();
      this.fetchedMessagesByChat = new Map();
      this.fetchedChats = new Set();
      this._latestPresenceByGuid = new Map();
      this._peerPresLive = new Map();
      this._roomStreamPeers = new Set();
      this._roomStreamSeedKey = "";
      this._roomPeersSet = new Set();
      this._roomPeersSeedKey = "";
      this.mutedChannelNotifs = safeJsonParse(localStorage.getItem("tc_muted_ch_notifs_v1") || "null") || {};
      this._vfxNativeMicMuted = false;
      this._nativeMicOpUntil = 0;
      this._tmShareOffStreak = 0;
      this._switchingRoom = false;
      this._consoleAddedMembers = new Set();
      this._lastMainPresMirroredAt = 0;
      this._lastMainPresMirroredSig = "";
      this.streamThumbs = new Map();
      this._hdThumbTimer = null;
      this._myThumbMsgByChat = new Map();
      this._peerPresRefByChat = new Map();
      this._consolePrunedChats = new Set();
      this._serverMutedByChat = new Map();
      this.homeMode = localStorage.getItem("tc_home_mode_v1") === "1";
      this.activeDmChatId = localStorage.getItem("tc_last_dm_chat_v1") || null;
      this.activeChannelId = null;
      this.voiceChannelId = null;
      this.activeRoomId = null;
      this.callStartedAt = 0;
      this.selfMuted = localStorage.getItem("tc_join_muted") === "1";
      this.selfDeafened = false;
      this.selfCamera = false;
      this.selfStreaming = false;
      try {
        const rawOrd = JSON.parse(localStorage.getItem("tc_channel_order") || "[]");
        this.channelOrder = Array.isArray(rawOrd) ? rawOrd.filter((x) => typeof x === "string") : [];
      } catch {
        this.channelOrder = [];
      }
      this.selfStreamMode = null;
      this.selfHdStream = null;
      this.watchingHdStream = null;
      this.showSelfHdInStage = true;
      this._lastLocalStreamAt = 0;
      this._hdLaunchedAt = 0;
      this._tmShareOnStreak = 0;
      this._tmShareOffStreak = 0;
      this._leavingCallUntil = 0;
      this.selfSpeaking = false;
      this.selfServerMuted = false;
      this.liveCallOpen = false;
      this.executedSeqs = new Set(
        safeJsonParse(localStorage.getItem("tc_exec_seqs") || "[]") || []
      );
      this._bootServerMs = 0;
      this._heartbeatTimer = null;
      this._livePollTimer = null;
      this._statusPollTimer = null;
      this._refreshTimer = null;
      this._pollBusy = false;
      this._lastMembersSyncAt = new Map();
      this._lastBgChannelPollAt = 0;
      this._bgChannelCursor = 0;
      this._lastChannelDigests = new Map();
      this._lastNicksDigests = new Map();
      this._lastLocalMuteAt = 0;
      this._lastPresPublishAt = 0;
      this._presDebounceTimer = null;
      this._vadStream = null;
      this._vadCtx = null;
      this._vadTimer = null;
      this._vadLastLoudAt = 0;
      this._callMissingStreak = 0;
      this._wasCallWindowOpen = false;
      this._mutedBeforeDeafen = false;
      this._hotkeysPaused = false;
      this._hotkeysRecording = false;
      this._lastOverlayStateKey = "";
      this._batchMutedConsoles = new Set();
      this._lastRefreshDigest = "";
      this._hotkeys = safeJsonParse(localStorage.getItem("tc_hotkeys_v4") || "null") || [
        { id: "hk-mic", action: "toggle_mic", modifiers: 6, vk: 77, label: "Ctrl + Shift + M", enabled: true },
        { id: "hk-deaf", action: "toggle_deafen", modifiers: 6, vk: 68, label: "Ctrl + Shift + D", enabled: true },
        { id: "hk-ovl", action: "toggle_overlay", modifiers: 6, vk: 79, label: "Ctrl + Shift + O", enabled: true },
        { id: "hk-leave", action: "leave_call", modifiers: 6, vk: 76, label: "Ctrl + Shift + L", enabled: true }
      ];
      const defOvl = {
        enabled: true,
        onlyInCall: true,
        locked: true,
        preview: false,
        corner: "top-left",
        customX: -1,
        customY: -1,
        style: "glass",
        displayMode: "all",
        avatarSize: "md",
        opacity: 95,
        showBackground: false,
        showHeader: false,
        showStatusDot: true,
        showIcons: true,
        showRoleTag: false
      };
      this._overlayCfg = Object.assign(defOvl, safeJsonParse(localStorage.getItem("tc_overlay_cfg_v8") || "null") || {});
      this._overlayCfg.preview = false;
      this._overlayCfg.locked = true;
      this.userVolumes = safeJsonParse(localStorage.getItem("tc_user_vols_v7") || "null") || {};
      const defAud = {
        inputDeviceId: localStorage.getItem("tc_mic_device_id") || "",
        outputDeviceId: "",
        voiceProfile: "standard",
        voiceEffect: localStorage.getItem("tc_vfx_id") || "none",
        micVolume: 100,
        vadThreshold: 22,
        callVolume: 100
      };
      this.audioPrefs = Object.assign(defAud, safeJsonParse(localStorage.getItem("tc_audio_prefs_v7") || "null") || {});
      this.currentMicLevel = 0;
      this._micMeterListeners = new Set();
      this._fastRtcUntil = 0;
      this._lastTipSentAt = new Map();
      this._lastPokeSentAt = new Map();
      this._banNotifiedChats = new Set();
      this._deleteNotifiedChats = new Set();
      this.deletedChannels = new Set(
        (safeJsonParse(localStorage.getItem("tc_deleted_channels_v1") || "[]") || []).filter((x) => typeof x === "string")
      );
      this._lastSubscribedOnlineKey = "";
      this._dismissedHdIds = new Set();
      this._rtcChunks = new Map();
      this._joinLeaveBusy = false;
      this._knownConsoleChatIds = new Set();
      this._consoleByMain = new Map();
      this._joinedConsoles = new Set();
      this._consoleJoinBusy = new Set();
      this._consoleCreateBusy = new Set();
      this.showGameActivity = localStorage.getItem("tc_show_game_activity") !== "0";
      this.currentGame = null;
      this.gameIconsById = new Map();
      this._publishedGameIcons = new Set();
      this.whispers = safeJsonParse(localStorage.getItem("tc_whispers_v1") || "null") || {};
      this.activeWhisperGuid = null;
      this.incomingWhispers = new Set();
      const defPoke = { text: "", emoji: "👉", size: "md", position: "center", blockIncoming: false };
      this.pokePrefs = Object.assign(defPoke, safeJsonParse(localStorage.getItem("tc_poke_prefs_v1") || "null") || {});
      this.updaterState = {
        checking: false,
        installing: false,
        checked: false,
        ok: false,
        currentVersion: (window.__TC_NATIVE__ && window.__TC_NATIVE__.version) || "1.2.1",
        latestVersion: "",
        hasUpdate: false,
        isPortable: !!(window.__TC_NATIVE__ && window.__TC_NATIVE__.isPortable),
        assetName: "",
        assetSize: 0,
        downloadUrl: "",
        releaseUrl: "https://github.com/trx7111/Kimerra/releases",
        changelog: "",
        error: "",
        progress: { state: "idle", percent: 0, downloadedBytes: 0, totalBytes: 0, error: "" },
        autoCheck: localStorage.getItem("tc_upd_autocheck") !== "0",
        autoInstall: localStorage.getItem("tc_upd_autoinstall") === "1",
        showBanner: localStorage.getItem("tc_kimerra_upd_notif") !== "0",
        bannerDismissed: false
      };
      this.tmUpdaterState = {
        checking: false,
        installing: false,
        checked: false,
        ok: false,
        isPortable: !!(window.__TC_NATIVE__ && window.__TC_NATIVE__.isPortable),
        currentVersion: "",
        latestVersion: "",
        hasUpdate: false,
        downloadUrl: "",
        sha256: "",
        size: 0,
        error: "",
        progress: { state: "idle", detail: "", percent: 0, downloadedBytes: 0, totalBytes: 0, error: "" }
      };
      this.uniqueUsersState = {
        loading: false,
        ok: false,
        totalUsers: null,
        counted: false,
        error: ""
      };
    }

    init() {
      this._bootServerMs = NS.Api.getServerNowMs();
      this.fetchUniqueUsersCount(false).catch(() => {});
      const rtcSender = async (chatId, data) => {
        this._fastRtcUntil = Math.max(this._fastRtcUntil, Date.now() + 20000);
        const raw = JSON.stringify(data);
        if ((RTC_PREFIX + raw).length <= 3200) {
          await this._sendProtocolMessage(chatId, RTC_PREFIX + raw, 25000, true);
          return;
        }
        const chunkLen = 2800;
        const total = Math.ceil(raw.length / chunkLen);
        const cid = "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        for (let i = 0; i < total; i++) {
          const pkt = { _c: 1, cid, p: i, n: total, to: data.to || "", d: raw.slice(i * chunkLen, (i + 1) * chunkLen) };
          await this._sendProtocolMessage(chatId, RTC_PREFIX + JSON.stringify(pkt), 25000, true);
        }
      };
      if (NS.HdRtc && typeof NS.HdRtc.setSignalSender === "function") {
        NS.HdRtc.setSignalSender(rtcSender);
      }
      if (NS.Activities && typeof NS.Activities.setSignalSender === "function") {
        NS.Activities.setSignalSender(rtcSender);
      }
      if (NS.VoiceFx && typeof NS.VoiceFx.setSignalSender === "function") {
        NS.VoiceFx.setSignalSender(rtcSender);
        if (typeof NS.VoiceFx.setWhisperCallback === "function") {
          NS.VoiceFx.setWhisperCallback((fromGuid, active) => {
            if (active) this.incomingWhispers.add(fromGuid);
            else this.incomingWhispers.delete(fromGuid);
            this.emit();
          });
        }
        if (typeof NS.VoiceFx.setRelayStateCallback === "function") {
          NS.VoiceFx.setRelayStateCallback((connected) => {
            if (!this.activeRoomId || Date.now() < this._nativeMicOpUntil) return;
            const vCh = this.voiceChannelId || this.activeChannelId;
            if (connected && this._shouldMuteNativeForVoiceFx()) {
              this._lastLocalMuteAt = Date.now();
              this._vfxNativeMicMuted = true;
              this._applyNativeMicMuted(true, true).catch(() => {});
            } else if (!this._shouldMuteNativeForVoiceFx() && !this.selfMuted && !this.selfDeafened && !this.isSelfServerMuted(vCh)) {
              this._lastLocalMuteAt = Date.now();
              this._vfxNativeMicMuted = false;
              this._applyNativeMicMuted(false, false).catch(() => {});
            }
          });
        }
        if (typeof NS.VoiceFx.setIncomingRelayCallback === "function") {
          NS.VoiceFx.setIncomingRelayCallback(() => {
            this._recomputeTelemostSessionVolume();
          });
        }
        if (typeof NS.VoiceFx.setSoundpadStateCallback === "function") {
          NS.VoiceFx.setSoundpadStateCallback((playing) => {
            if (playing && this.activeRoomId) {
              this._fastRtcUntil = Math.max(this._fastRtcUntil, Date.now() + 20000);
            }
            this.emit();
          });
        }
        NS.VoiceFx.profile = this.audioPrefs.voiceProfile || "standard";
        NS.VoiceFx.effectId = this.audioPrefs.voiceEffect || "none";
        NS.VoiceFx.vadThreshold = this.audioPrefs.vadThreshold ?? 22;
        NS.VoiceFx.inputDeviceId = this.audioPrefs.inputDeviceId || "";
        NS.VoiceFx.setMicVolume(this.audioPrefs.micVolume ?? 100);
      }
      this.validateAndSyncAudioDevices().catch(() => {});

      if (NS.Api.store) {
        NS.Api.store.subscribe(() => this.scheduleRefresh());
      }
      NS.Api.onPresenceChange(() => this.emit());

      // Wire Global Low-Level Hotkeys (including Push-to-Talk/Mute press & release + native overlay toggles)
      window.__tcHotkeyFired = (action, isDown = true, extra = null) => {
        if (action === "toggle_overlay" && isDown) {
          if (extra && typeof extra.enabled === "boolean") {
            this._overlayCfg.enabled = extra.enabled;
            localStorage.setItem("tc_overlay_cfg_v8", JSON.stringify({ ...this._overlayCfg, preview: false, locked: true }));
          }
          NS.UI && NS.UI.toast(this._overlayCfg.enabled ? "Игровой оверлей включён" : "Игровой оверлей выключен", "info");
          this.emit();
          return;
        }
        if (action === "toggle_overlay_lock" && isDown) {
          if (extra && typeof extra.locked === "boolean") {
            this._overlayCfg.locked = extra.locked;
          }
          NS.UI && NS.UI.toast(this._overlayCfg.locked ? "Оверлей закреплён" : "Оверлей разблокирован — перетащите мышью", "info");
          this.emit();
          return;
        }
        if (action === "push_to_talk") {
          if (!this.activeRoomId) return;
          if (isDown && this.selfMuted) this.toggleMute();
          else if (!isDown && !this.selfMuted) this.toggleMute();
          return;
        }
        if (action === "push_to_mute") {
          if (!this.activeRoomId) return;
          if (isDown && !this.selfMuted) this.toggleMute();
          else if (!isDown && this.selfMuted) this.toggleMute();
          return;
        }
        if (typeof action === "string" && action.startsWith("whisper:")) {
          const targetGuid = action.slice(8);
          if (isDown) this.startWhisper(targetGuid);
          else this.stopWhisper();
          return;
        }
        if (!isDown) return;
        if (action === "toggle_mic") this.toggleMute();
        else if (action === "toggle_deafen") this.toggleDeafen();
        else if (action === "toggle_cam") this.toggleCamera();
        else if (action === "toggle_stream") this.toggleStream();
        else if (action === "toggle_chat" && NS.UI) NS.UI.toggleChat();
        else if (action === "leave_call" && this.activeRoomId) this.leaveRoom();
      };

      this.syncHotkeysToNative();
      NS.Api.nativeOverlayConfig(this._overlayCfg);
      const perfOn = localStorage.getItem("tc_perf_boost") !== "0";
      NS.Api.nativeSetPerfBoost(perfOn);

      NS.Api.onBridgeEvent((method, payload) => {
        if (method === "handleMute" && payload) {
          if (payload.type === "audio") {
            const next = !!payload.value;
            const vCh = this.voiceChannelId || this.activeChannelId;
            if (Date.now() < this._nativeMicOpUntil) return;
            if (!next && (this.activeWhisperGuid || this._shouldMuteNativeForVoiceFx())) {
              this._lastLocalMuteAt = Date.now();
              this._applyNativeMicMuted(true, true).catch(() => {});
              return;
            }
            if (!next && this.isSelfServerMuted(vCh)) {
              this.selfMuted = true;
              this.selfSpeaking = false;
              this._lastLocalMuteAt = Date.now();
              this._applyNativeMicMuted(true).catch(() => {});
              NS.UI && NS.UI.toast && NS.UI.toast("Ваш микрофон заглушён администратором канала", "warn");
              this.emit();
              return;
            }
            if (next && (this.activeWhisperGuid || this._shouldMuteNativeForVoiceFx())) return;
            if (next !== this.selfMuted) {
              this.selfMuted = next;
              if (this.activeChannelId && this.activeRoomId) {
                this.publishPresence(this.activeChannelId);
              }
              this.emit();
            }
          } else if (payload.type === "video") {
            const next = !payload.value;
            if (next !== this.selfCamera) {
              this.selfCamera = next;
              if (this.activeChannelId && this.activeRoomId) {
                this.publishPresence(this.activeChannelId);
              }
              this.emit();
            }
          }
        } else if (method === "handleMeetingConnect") {
          if (!this.callStartedAt) this.callStartedAt = Date.now();
          const vCh = this.voiceChannelId || this.activeChannelId;
          if (vCh && this.activeRoomId) {
            this.publishPresence(vCh);
          }
          this.emit();
        } else if (method === "handleMeetingDisconnect") {
          if (this.activeRoomId) {
            const ch = this.voiceChannelId || this.activeChannelId;
            this.voiceChannelId = null;
            this.activeRoomId = null;
            this.callStartedAt = 0;
            this.selfStreaming = false;
            this.selfCamera = false;
            this.liveCallOpen = false;
            if (ch) this.publishPresence(ch, true);
            NS.Sounds.leave();
            this.emit();
          }
        }
      });

      this._heartbeatTimer = setInterval(() => {
        const vCh = this.voiceChannelId;
        if (vCh && this.activeRoomId) {
          this.publishPresence(vCh, false, false);
        }
        if (this.activeChannelId && this.activeChannelId !== vCh) {
          this.publishPresence(this.activeChannelId, true, false);
        }
      }, HEARTBEAT_MS);

      this._startLiveSyncLoop();
      this.refreshGameActivity(false).catch(() => {});
      this._gamePollTimer = setInterval(() => {
        this.refreshGameActivity(false).catch(() => {});
      }, 5000);

      this._statusPollTimer = setInterval(async () => {
        const vCh = this.voiceChannelId || this.activeChannelId;
        if (!this.activeRoomId || !vCh) return;
        const st = await NS.Api.nativeStatus();
        if (!st || !st.ok) return;
        let changed = false;
        let presDirty = false;
        if (st.callWindowOpen) {
          this._callMissingStreak = 0;
          this._wasCallWindowOpen = true;
        } else if (this._wasCallWindowOpen) {
          this._callMissingStreak++;
          if (this._callMissingStreak >= 2) {
            this.voiceChannelId = null;
            this.activeRoomId = null;
            this.callStartedAt = 0;
            this.selfCamera = false;
            this.selfStreaming = false;
            this.selfStreamMode = null;
            this.selfHdStream = null;
            this.watchingHdStream = null;
            this.selfSpeaking = false;
            this.liveCallOpen = false;
            this._wasCallWindowOpen = false;
            this._callMissingStreak = 0;
            this.stopMicVad();
            if (NS.VoiceFx) NS.VoiceFx.stopAll();
            if (NS.HdRtc) NS.HdRtc.stopAll();
            else NS.Api.nativeHdStreamStop();
            if (vCh) this.publishPresence(vCh, true, false);
            NS.Sounds.leave();
            this.emit();
            return;
          }
        }
        if (st.callWindowOpen !== this.liveCallOpen) {
          this.liveCallOpen = !!st.callWindowOpen;
          changed = true;
        }
        if (this.selfStreamMode === "hd") {
          const hdSt = await NS.Api.nativeHdStreamStatus();
          const pastGrace = Date.now() - this._hdLaunchedAt > 3500;
          if (hdSt && hdSt.ok && pastGrace && (!hdSt.active || hdSt.encoderOk === false)) {
            this._hdFailStreak = (this._hdFailStreak || 0) + 1;
            if (this._hdFailStreak >= 2) {
              this._hdFailStreak = 0;
              if (NS.HdRtc && NS.HdRtc.isStreaming()) {
                await NS.HdRtc.stopAll().catch(() => {});
              }
              this._stopHdThumbTimer();
              this.selfStreamMode = null;
              this.selfHdStream = null;
              this.selfStreaming = false;
              changed = true;
              presDirty = true;
              if (this.shouldPlayChannelNotif(vCh)) NS.Sounds.streamStop();
              const errSuffix = hdSt.lastError ? ` (${hdSt.lastError})` : "";
              NS.UI && NS.UI.toast && NS.UI.toast("Захват экрана остановлен" + errSuffix, "error");
            }
          } else {
            this._hdFailStreak = 0;
          }
        } else if (this.selfStreamMode !== "hd" && !this.watchingHdStream && typeof st.isScreenSharing === "boolean") {
          const pastJoinGrace = Date.now() - (this.callStartedAt || 0) > 3500;
          if (st.hasCallChildDialog) {
            // Never time out while Telemost's StartScreencastDialog (or other owned picker) is open
            this._tmShareOffStreak = 0;
            if (this.selfStreaming) {
              this._lastLocalStreamAt = Math.max(this._lastLocalStreamAt || 0, Date.now() - 2000);
            }
          } else if (st.isScreenSharing) {
            this._tmShareOffStreak = 0;
            if (pastJoinGrace) this._tmShareOnStreak = (this._tmShareOnStreak || 0) + 1;
            if (pastJoinGrace && this._tmShareOnStreak >= 2 && !this.selfStreaming) {
              this.selfStreaming = true;
              this.selfStreamMode = "telemost";
              changed = true;
              presDirty = true;
              if (this.shouldPlayChannelNotif(vCh)) NS.Sounds.streamStart();
            }
          } else {
            this._tmShareOnStreak = 0;
            if (this.selfStreaming && st.screencastKnown === true && Date.now() - this._lastLocalStreamAt > 15000) {
              this._tmShareOffStreak = (this._tmShareOffStreak || 0) + 1;
              if (this._tmShareOffStreak >= 5) {
                this._tmShareOffStreak = 0;
                this.selfStreaming = false;
                this.selfStreamMode = null;
                changed = true;
                presDirty = true;
                if (this.shouldPlayChannelNotif(vCh)) NS.Sounds.streamStop();
              }
            } else {
              this._tmShareOffStreak = 0;
            }
          }
        }
        if ((st.micToggleOn === 0 || st.micToggleOn === 1) && Date.now() >= this._nativeMicOpUntil) {
          const nativeMuted = st.micToggleOn === 1;
          if (this.isSelfServerMuted(vCh)) {
            if (NS.VoiceFx) NS.VoiceFx._closeOutgoingPeers();
            if (!nativeMuted) {
              this.selfMuted = true;
              this.selfSpeaking = false;
              await NS.Api.nativeCallAction("mic_mute_on");
              presDirty = true;
              changed = true;
            }
          } else if (this.activeWhisperGuid || this._shouldMuteNativeForVoiceFx()) {
            this._vfxNativeMicMuted = true;
            if (!nativeMuted) {
              await this._applyNativeMicMuted(true, true);
            }
          } else {
            this._vfxNativeMicMuted = false;
            if (Date.now() - this._lastLocalMuteAt > 2500 && nativeMuted !== this.selfMuted) {
              this.selfMuted = nativeMuted;
              changed = true;
              presDirty = true;
            }
          }
        }
        if (changed) {
          if (presDirty) this.publishPresence(vCh, false, false);
          this.emit();
        }
      }, 2000);

      setTimeout(() => {
        if (this.updaterState.autoCheck) {
          this.checkForUpdates(true).catch(() => {});
        }
      }, 4500);

      window.addEventListener("beforeunload", () => {
        this.stopMicVad();
        NS.Api.nativeStreamPreview({ enabled: false });
        NS.Api.nativeHdStreamStop();
        if (this.activeChannelId) {
          this.activeRoomId = null;
          this.selfStreaming = false;
          this.selfSpeaking = false;
          this.publishPresence(this.activeChannelId, true, true);
        }
      });

      this.refreshAll();
    }

    getHotkeys() {
      return this._hotkeys;
    }

    _saveHotkeys() {
      localStorage.setItem("tc_hotkeys_v4", JSON.stringify(this._hotkeys));
    }

    addHotkey(action = "toggle_mic") {
      const item = {
        id: "hk-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
        action,
        modifiers: 0,
        vk: 0,
        label: "",
        enabled: true
      };
      this._hotkeys.push(item);
      this._saveHotkeys();
      this.syncHotkeysToNative();
      this.emit();
      return item;
    }

    async updateHotkey(id, patch) {
      const idx = this._hotkeys.findIndex((h) => h.id === id);
      if (idx === -1) return;
      this._hotkeys[idx] = { ...this._hotkeys[idx], ...patch };
      this._saveHotkeys();
      await this.syncHotkeysToNative();
      this.emit();
    }

    async removeHotkey(id) {
      this._hotkeys = this._hotkeys.filter((h) => h.id !== id);
      this._saveHotkeys();
      await this.syncHotkeysToNative();
      this.emit();
    }

    async setHotkey(action, binding) {
      const existing = this._hotkeys.find((h) => h.action === action);
      if (existing) {
        await this.updateHotkey(existing.id, {
          modifiers: (binding && binding.modifiers) || 0,
          vk: (binding && binding.vk) || 0,
          label: (binding && binding.label) || ""
        });
      } else if (binding && binding.vk) {
        this._hotkeys.push({
          id: "hk-" + Math.random().toString(36).slice(2, 7),
          action,
          modifiers: binding.modifiers || 0,
          vk: binding.vk,
          label: binding.label || "",
          enabled: true
        });
        this._saveHotkeys();
        await this.syncHotkeysToNative();
        this.emit();
      }
    }

    async setHotkeysPaused(paused) {
      this._hotkeysPaused = !!paused;
      await this.syncHotkeysToNative();
    }

    async setHotkeysRecording(recording) {
      this._hotkeysRecording = !!recording;
      await this.syncHotkeysToNative();
    }

    async syncHotkeysToNative() {
      const whisperBindings = Object.entries(this.whispers || {})
        .filter(([, b]) => b && b.vk)
        .map(([guid, b]) => ({
          id: "whisper:" + guid,
          action: "whisper:" + guid,
          modifiers: b.modifiers || 0,
          vk: b.vk,
          enabled: true
        }));
      await NS.Api.nativeSetHotkeysPayload({
        paused: this._hotkeysPaused,
        recording: this._hotkeysRecording,
        bindings: [
          ...this._hotkeys
            .filter((h) => h.enabled !== false && h.vk)
            .map((h) => ({
              id: h.id,
              action: h.action,
              modifiers: h.modifiers || 0,
              vk: h.vk,
              enabled: true
            })),
          ...whisperBindings
        ]
      });
    }

    getWhisperBinding(guid) {
      if (!guid || !this.whispers) return null;
      const b = this.whispers[guid];
      return (b && b.vk) ? b : null;
    }

    async setWhisperHotkey(guid, binding) {
      if (!guid) return;
      if (!binding || !binding.vk) {
        return this.clearWhisperHotkey(guid);
      }
      this.whispers[guid] = {
        vk: binding.vk,
        modifiers: binding.modifiers || 0,
        label: binding.label || `VK_${binding.vk}`
      };
      try { localStorage.setItem("tc_whispers_v1", JSON.stringify(this.whispers)); } catch {}
      await this.syncHotkeysToNative();
      if (this.voiceChannelId && this.activeRoomId) {
        const view = this.channelCache.get(this.voiceChannelId);
        if (view) this._syncVoiceFxRoomPeers(this.voiceChannelId, view.presenceByRoom, view);
      }
      this.emit();
    }

    async clearWhisperHotkey(guid) {
      if (!guid || !this.whispers) return;
      if (this.activeWhisperGuid === guid) await this.stopWhisper();
      delete this.whispers[guid];
      try { localStorage.setItem("tc_whispers_v1", JSON.stringify(this.whispers)); } catch {}
      await this.syncHotkeysToNative();
      if (this.voiceChannelId && this.activeRoomId) {
        const view = this.channelCache.get(this.voiceChannelId);
        if (view) this._syncVoiceFxRoomPeers(this.voiceChannelId, view.presenceByRoom, view);
      }
      this.emit();
    }

    async startWhisper(targetGuid) {
      const vCh = this.voiceChannelId || this.activeChannelId;
      if (!this.activeRoomId || !targetGuid || this.selfDeafened || this.isSelfServerMuted(vCh)) return false;
      if (vCh && this.getChannelFeatures(vCh).allowWhisper === false) return false;
      this.activeWhisperGuid = targetGuid;
      this._lastLocalMuteAt = Date.now();
      this._fastRtcUntil = Math.max(this._fastRtcUntil, Date.now() + 15000);
      await this._applyNativeMicMuted(true).catch(() => {});
      if (NS.VoiceFx && typeof NS.VoiceFx.setWhisperActiveTarget === "function") {
        await NS.VoiceFx.setWhisperActiveTarget(targetGuid);
      }
      this.emit();
      return true;
    }

    async stopWhisper() {
      const was = this.activeWhisperGuid;
      this.activeWhisperGuid = null;
      if (NS.VoiceFx && typeof NS.VoiceFx.setWhisperActiveTarget === "function") {
        await NS.VoiceFx.setWhisperActiveTarget(null);
      }
      if (!was) return;
      this._lastLocalMuteAt = Date.now();
      const vCh = this.voiceChannelId || this.activeChannelId;
      if (this.activeRoomId && !this.selfMuted && !this.selfDeafened && !this.isSelfServerMuted(vCh) && !this._shouldMuteNativeForVoiceFx()) {
        await this._applyNativeMicMuted(false).catch(() => {});
      }
      this.emit();
    }

    getOverlayConfig() {
      return { ...this._overlayCfg };
    }

    async updateOverlayConfig(patch) {
      this._overlayCfg = { ...this._overlayCfg, ...patch };
      const persist = { ...this._overlayCfg, preview: false, locked: true };
      localStorage.setItem("tc_overlay_cfg_v8", JSON.stringify(persist));
      const res = await NS.Api.nativeOverlayConfig(this._overlayCfg);
      if (res && res.ok) {
        if (typeof res.customX === "number") this._overlayCfg.customX = res.customX;
        if (typeof res.customY === "number") this._overlayCfg.customY = res.customY;
        if (res.corner) this._overlayCfg.corner = res.corner;
      }
      this.syncOverlayState(true);
      this.emit();
      return res;
    }

    syncOverlayState(force = false) {
      const chId = this.voiceChannelId || this.activeChannelId;
      const roomId = this.activeRoomId;
      const inCall = !!(chId && roomId);
      const myGuid = NS.Api.getMyGuid();
      let roomName = "";
      let members = [];
      if (inCall) {
        const view = this.channelCache.get(chId);
        const rm = view && view.rooms && view.rooms.find((r) => r.id === roomId);
        roomName = (rm && rm.name) || "Голосовая комната";
        const occs = (view && view.presenceByRoom && view.presenceByRoom.get(roomId)) || [];
        members = occs.map((occ) => {
          const isMe = occ.guid === myGuid;
          const isMuted = isMe ? (this.selfMuted || this.isSelfServerMuted(chId)) : (!!occ.muted || !!occ.serverMuted);
          const isDeaf = isMe ? this.selfDeafened : !!occ.deafened;
          const isSpeak = isMe ? (this.selfSpeaking && !isMuted && !isDeaf) : (!!occ.speaking && !isMuted && !isDeaf);
          const role = this.getMemberRole(chId, occ.guid);
          const vfx = isMe ? this.getEffectiveVoiceEffect() : (occ.voiceFx || "none");
          return {
            guid: occ.guid,
            name: this.getDisplayName(chId, occ.guid),
            avatarUrl: this.getMemberAvatarUrl(chId, occ.guid) || "",
            status: NS.Api.getUserPresenceStatus(occ.guid, chId),
            muted: isMuted,
            serverMuted: isMe ? this.isSelfServerMuted(chId) : !!occ.serverMuted,
            deafened: isDeaf,
            camera: isMe ? !!this.selfCamera : !!occ.cam,
            streaming: isMe ? (this.selfStreaming || !!this.selfHdStream) : (!!occ.stream || !!occ.hdStream),
            hdStreaming: isMe ? !!(this.selfStreamMode === "hd" && this.selfHdStream) : !!(occ.hdStream && occ.hdStream.id),
            speaking: isSpeak,
            isAdmin: !!(view && view.adminGuid === occ.guid),
            roleName: (view && (!view.features || view.features.allowRoles !== false) && role && role.id) ? role.label : "",
            roleColor: (role && role.color) || "",
            voiceFx: vfx !== "none" ? vfx : ""
          };
        });
      }
      const payload = { inCall, roomName, members };
      const key = JSON.stringify(payload);
      if (force || key !== this._lastOverlayStateKey) {
        this._lastOverlayStateKey = key;
        NS.Api.nativeOverlayState(payload);
      }
    }

    getMemberLiveStatus(guid, chatId = null) {
      if (!guid) return null;
      const serverNow = NS.Api.getServerNowMs();
      let rec = null;
      if (chatId) {
        const v = this.channelCache.get(chatId);
        if (v && v.telecordPresence && v.telecordPresence.has(guid)) {
          rec = v.telecordPresence.get(guid);
        }
      }
      if (!rec && this._latestPresenceByGuid.has(guid)) {
        rec = this._latestPresenceByGuid.get(guid);
      }
      if (!rec) return null;
      const age = rec.msgServerMs > 0 ? (serverNow - rec.msgServerMs) : (Date.now() - (rec.ts || 0));
      if (age > PRESENCE_TTL_MS) return null;
      if (rec.online === false || rec.status === "offline") return "offline";
      if (rec.status === "away" || rec.status === "dnd" || rec.status === "online") return rec.status;
      return "online";
    }

    isSelfServerMuted(chatId = null) {
      const ch = chatId || this.voiceChannelId || this.activeChannelId;
      const myGuid = NS.Api.getMyGuid();
      if (!ch || !myGuid) return false;
      const v = this.channelCache.get(ch);
      return !!(v && v.serverMuted && v.serverMuted[myGuid]);
    }

    async setMyStatus(statusKey) {
      const norm = await NS.Api.setMyUserStatus(statusKey);
      const vCh = this.voiceChannelId;
      if (vCh && this.activeRoomId) {
        await this.publishPresence(vCh, false, false);
      }
      if (this.activeChannelId && this.activeChannelId !== vCh) {
        await this.publishPresence(this.activeChannelId, true, false);
      }
      this.emit();
      return norm;
    }

    onChange(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }

    emit() {
      this.syncOverlayState();
      for (const fn of this.listeners) {
        try { fn(); } catch (e) { console.error("[TeleCord] listener err:", e); }
      }
    }

    scheduleRefresh() {
      if (this._refreshTimer) return;
      this._refreshTimer = setTimeout(() => {
        this._refreshTimer = null;
        this.refreshAll();
      }, 180);
    }

    _upsertFetchedMessages(chatId, msgs) {
      if (!chatId || !Array.isArray(msgs) || msgs.length === 0) return;
      let map = this.fetchedMessagesByChat.get(chatId);
      if (!map) {
        map = new Map();
        this.fetchedMessagesByChat.set(chatId, map);
      }
      for (const m of msgs) {
        if (!m || !m.timestamp) continue;
        NS.Api.updateServerClockFromMessage(m);
        const norm = (m.chatId === chatId) ? m : Object.assign({}, m, { chatId });
        const prev = map.get(norm.timestamp);
        if (isNewerMsg(norm, prev)) {
          map.set(norm.timestamp, norm);
        }
      }
      // Keep fetched message cache bounded so long-running console chats never slow down parseChannel()
      if (map.size > 320) {
        const entries = Array.from(map.entries()).sort((a, b) => (b[0] || 0) - (a[0] || 0));
        const kept = new Map();
        for (let i = 0; i < entries.length; i++) {
          const [ts, m] = entries[i];
          if (i < 220) {
            kept.set(ts, m);
          } else {
            const txt = extractText(m);
            if (txt && (txt.startsWith(STATE_PREFIX) || txt.startsWith(AVATAR_PREFIX) || txt.startsWith(GICON_PREFIX))) {
              kept.set(ts, m);
            }
          }
        }
        this.fetchedMessagesByChat.set(chatId, kept);
      }
    }

    async syncChannelNow(chatId, includeMembers = false) {
      if (!chatId) return null;
      const returnedMainTs = new Set();
      const returnedConTs = new Set();
      const hist = await NS.Api.fetchChatHistory(chatId, 60);
      if (hist && Array.isArray(hist.messages)) {
        for (const m of hist.messages) if (m && m.timestamp) returnedMainTs.add(m.timestamp);
        this._upsertFetchedMessages(chatId, hist.messages);
      }
      const st = NS.Api.getState();
      const chat = (st && st.chats && st.chats[chatId]) || NS.Api.extraChats.get(chatId);
      const cachedView = this.channelCache.get(chatId);
      const conId = this._consoleByMain.get(chatId) || (cachedView && cachedView.consoleChatId) || null;
      const inCon = !!(conId && ((st && st.chats && st.chats[conId]) || NS.Api.extraChats.has(conId) || this._joinedConsoles.has(conId)));
      if (inCon) {
        const hCon = await NS.Api.fetchChatHistory(conId, 160).catch(() => null);
        if (hCon && Array.isArray(hCon.messages)) {
          for (const m of hCon.messages) if (m && m.timestamp) returnedConTs.add(m.timestamp);
          this._upsertFetchedMessages(conId, hCon.messages);
        }
      } else if (conId) {
        this.ensureConsoleChat(chatId).catch(() => {});
      }
      // Always refresh pinned ⟪TC:STATE⟫ messages AND any buried peer ⟪TC:PRES⟫ messages directly
      const pinPairs = [];
      if (chat && Array.isArray(chat.pinned_messages)) {
        for (const t of chat.pinned_messages) if (t) pinPairs.push([chatId, t]);
      }
      if (chat && chat.pinned_message_timestamp) pinPairs.push([chatId, chat.pinned_message_timestamp]);
      if (cachedView && cachedView.mainStateMsg && cachedView.mainStateMsg.timestamp) {
        pinPairs.push([chatId, cachedView.mainStateMsg.timestamp]);
      }
      if (inCon) {
        const conChat = (st && st.chats && st.chats[conId]) || NS.Api.extraChats.get(conId);
        if (conChat && Array.isArray(conChat.pinned_messages)) {
          for (const t of conChat.pinned_messages) if (t) pinPairs.push([conId, t]);
        }
        if (cachedView && cachedView.consoleStateMsg && cachedView.consoleStateMsg.timestamp) {
          pinPairs.push([conId, cachedView.consoleStateMsg.timestamp]);
        }
      }
      const peerRefs = this._peerPresRefByChat.get(chatId);
      if (peerRefs && peerRefs.size > 0) {
        let addedRefs = 0;
        const myGuid = NS.Api.getMyGuid();
        for (const [pg, ref] of peerRefs.entries()) {
          if (addedRefs >= 16) break;
          if (!ref || !ref.cid || !ref.ts || pg === myGuid) continue;
          const seenSet = (ref.cid === conId) ? returnedConTs : returnedMainTs;
          if (!seenSet.has(ref.ts)) {
            pinPairs.push([ref.cid, ref.ts]);
            addedRefs++;
          }
        }
      }
      const seenPin = new Set();
      for (const [cid, ts] of pinPairs) {
        const k = `${cid}:${ts}`;
        if (seenPin.has(k)) continue;
        seenPin.add(k);
        const pm = await NS.Api.fetchMessage(cid, ts).catch(() => null);
        if (pm) this._upsertFetchedMessages(cid, [pm]);
      }
      if (includeMembers) {
        const users = await NS.Api.fetchChatMembers(chatId);
        if (Array.isArray(users) && users.length > 0) {
          this.membersByChat.set(chatId, users.map((u) => u && u.guid).filter(Boolean));
        }
        if (NS.Api.apiClient && typeof NS.Api.apiClient.getGroupChatInfo === "function") {
          try {
            const info = await NS.Api.apiClient.getGroupChatInfo({ chatId });
            if (info && info.chat_id) NS.Api.extraChats.set(chatId, info);
          } catch {}
        }
        this._lastMembersSyncAt.set(chatId, Date.now());
      }
      const prevDigest = this._lastChannelDigests.get(chatId);
      const prevNicksDigest = this._lastNicksDigests.get(chatId);
      const view = this.parseChannel(chatId);
      const nextNicksDigest = JSON.stringify(view.nicks || {});
      if (prevNicksDigest !== undefined && prevNicksDigest !== nextNicksDigest && NS.UI && NS.UI.rescanChatDom) {
        NS.UI.rescanChatDom();
      }
      this._lastNicksDigests.set(chatId, nextNicksDigest);
      const nextDigest = this._computeViewDigest(view);
      if (nextDigest !== prevDigest) {
        this._lastChannelDigests.set(chatId, nextDigest);
        this.emit();
      } else {
        this.syncOverlayState();
      }
      return view;
    }

    getEffectiveVoiceEffect() {
      const fx = (this.audioPrefs && this.audioPrefs.voiceEffect) || "none";
      const enabled = !!(NS.VoiceFx && NS.VoiceFx.fxEnabled);
      return enabled ? fx : "none";
    }

    isVoiceFxEnabled() {
      return !!(NS.VoiceFx && NS.VoiceFx.fxEnabled);
    }

    async setVoiceFxEnabled(enabled) {
      if (!NS.VoiceFx || typeof NS.VoiceFx.setFxEnabled !== "function") return;
      const vCh = this.voiceChannelId || this.activeChannelId;
      const myGuid = NS.Api.getMyGuid();
      const view = vCh ? this.channelCache.get(vCh) : null;
      const occs = (view && this.activeRoomId && view.presenceByRoom.get(this.activeRoomId)) || [];
      const peerGuids = occs.map((o) => o.guid).filter((g) => g && g !== myGuid);
      NS.VoiceFx.effectId = this.audioPrefs.voiceEffect || "none";
      NS.VoiceFx.fxEnabled = !!enabled;
      await NS.VoiceFx.setFxEnabled(!!enabled, {
        inRoom: !!this.activeRoomId,
        canTransmit: this.isVoiceFxTransmitting(),
        chatId: vCh,
        roomId: this.activeRoomId,
        peerGuids
      });
      if (this.activeRoomId && vCh) {
        this._lastLocalMuteAt = Date.now();
        this._nativeMicOpUntil = Date.now() + 2800;
        if (this._shouldMuteNativeForVoiceFx(peerGuids)) {
          this._vfxNativeMicMuted = true;
          this._fastRtcUntil = Date.now() + 18000;
          await this._applyNativeMicMuted(true);
        } else {
          this._vfxNativeMicMuted = false;
          if (!this.selfMuted && !this.selfDeafened && !this.isSelfServerMuted(vCh)) {
            await this._applyNativeMicMuted(false);
          }
        }
        await this.publishPresence(vCh, false, false);
      }
      this.emit();
    }

    isVoiceFxTransmitting() {
      const fx = this.getEffectiveVoiceEffect();
      const prof = (this.audioPrefs && this.audioPrefs.voiceProfile) || "standard";
      const needDsp = (fx && fx !== "none") || prof === "voice_isolation" || prof === "studio";
      return !!(this.activeRoomId && needDsp && !this.selfMuted && !this.selfDeafened && !this.isSelfServerMuted());
    }

    async playSoundpadClip(clipId) {
      if (!NS.VoiceFx) return;
      const vCh = this.voiceChannelId || this.activeChannelId;
      const myGuid = NS.Api.getMyGuid();
      const view = vCh ? this.channelCache.get(vCh) : null;
      const occs = (view && this.activeRoomId && view.presenceByRoom.get(this.activeRoomId)) || [];
      const peerGuids = occs.map((o) => o.guid).filter((g) => g && g !== myGuid);
      const canTx = !!(this.activeRoomId && !this.selfDeafened && !this.isSelfServerMuted(vCh));
      await NS.VoiceFx.playSoundpad(clipId, {
        inRoom: !!this.activeRoomId,
        canTransmit: canTx,
        chatId: vCh,
        roomId: this.activeRoomId,
        peerGuids
      });
    }

    async fetchUniqueUsersCount(force = false) {
      if (this.uniqueUsersState.loading) return this.uniqueUsersState;
      this.uniqueUsersState.loading = true;
      this.uniqueUsersState.error = "";
      try {
        const storedHash = localStorage.getItem("kimerra_counted_hash") || "";
        const res = await NS.Api.nativeStatsUsers({
          alreadyClaimed: !!storedHash,
          clientHash: storedHash,
          force: !!force
        });
        this.uniqueUsersState.loading = false;
        if (res && res.ok) {
          this.uniqueUsersState.ok = true;
          this.uniqueUsersState.totalUsers = Number(res.totalUsers || 0);
          this.uniqueUsersState.counted = !!res.counted;
          if (res.installHash) {
            localStorage.setItem("kimerra_counted_hash", String(res.installHash));
          }
        } else {
          this.uniqueUsersState.ok = false;
          this.uniqueUsersState.error = (res && res.error) || "Не удалось получить статистику";
        }
      } catch (err) {
        this.uniqueUsersState.loading = false;
        this.uniqueUsersState.ok = false;
        this.uniqueUsersState.error = (err && err.message) || "Ошибка счётчика";
      }
      this.emit();
      return this.uniqueUsersState;
    }

    setUpdaterPref(key, val) {
      if (key === "autoCheck") {
        this.updaterState.autoCheck = !!val;
        localStorage.setItem("tc_upd_autocheck", val ? "1" : "0");
      } else if (key === "autoInstall") {
        this.updaterState.autoInstall = !!val;
        localStorage.setItem("tc_upd_autoinstall", val ? "1" : "0");
      } else if (key === "showBanner") {
        this.updaterState.showBanner = !!val;
        localStorage.setItem("tc_kimerra_upd_notif", val ? "1" : "0");
      }
      this.emit();
    }

    dismissUpdateBanner() {
      this.updaterState.bannerDismissed = true;
      this.emit();
    }

    async checkForUpdates(silent = false) {
      if (this.updaterState.checking) return this.updaterState;
      this.updaterState.checking = true;
      this.updaterState.error = "";
      if (!silent) this.emit();
      try {
        const res = await NS.Api.nativeUpdaterCheck();
        this.updaterState.checking = false;
        this.updaterState.checked = true;
        if (res && res.ok) {
          this.updaterState.ok = true;
          this.updaterState.currentVersion = res.currentVersion || this.updaterState.currentVersion;
          this.updaterState.latestVersion = res.latestVersion || "";
          this.updaterState.hasUpdate = !!res.hasUpdate;
          this.updaterState.assetName = res.assetName || "";
          this.updaterState.assetSize = res.assetSize || 0;
          this.updaterState.downloadUrl = res.downloadUrl || "";
          this.updaterState.releaseUrl = res.releaseUrl || this.updaterState.releaseUrl;
          this.updaterState.changelog = res.changelog || "";
          this.updaterState.error = "";
          if (this.updaterState.hasUpdate && silent) {
            NS.UI && NS.UI.toast && NS.UI.toast(`Доступно обновление Kimerra v${this.updaterState.latestVersion}!`, "info");
            if (this.updaterState.autoInstall && this.updaterState.downloadUrl) {
              this.installUpdate().catch(() => {});
            }
          }
        } else {
          this.updaterState.ok = false;
          this.updaterState.error = (res && res.error) || "Не удалось проверить обновления";
        }
      } catch (err) {
        this.updaterState.checking = false;
        this.updaterState.error = (err && err.message) || "Ошибка проверки обновлений";
      }
      this.emit();
      return this.updaterState;
    }

    async installUpdate() {
      if (this.updaterState.installing || !this.updaterState.downloadUrl) return;
      this.updaterState.installing = true;
      this.updaterState.error = "";
      this.updaterState.progress = { state: "downloading", percent: 0, downloadedBytes: 0, totalBytes: 0, error: "" };
      this.emit();
      const res = await NS.Api.nativeUpdaterInstall(this.updaterState.downloadUrl);
      if (!res || !res.ok) {
        this.updaterState.installing = false;
        this.updaterState.error = (res && res.error) || "Не удалось запустить обновление";
        this.emit();
        return;
      }
      let polling = false;
      let applyingSince = 0;
      const poll = setInterval(async () => {
        if (polling) return;
        polling = true;
        try {
          const p = await NS.Api.nativeUpdaterProgress();
          if (p && p.ok) {
            this.updaterState.progress = p;
            if (p.state === "error" || (applyingSince > 0 && p.state === "idle")) {
              this.updaterState.installing = false;
              this.updaterState.error = p.error || (p.state === "idle" ? "Обновление отменено или прервано" : "Ошибка загрузки");
              clearInterval(poll);
              this.emit();
              if (NS.UI && NS.UI.settingsOpen && NS.UI.settingsTab === "updates") NS.UI.renderSettings();
            } else if (p.state === "done") {
              this.updaterState.installing = false;
              clearInterval(poll);
              this.emit();
              if (NS.UI && NS.UI.settingsOpen && NS.UI.settingsTab === "updates") NS.UI.renderSettings();
            } else {
              if (p.state === "applying") {
                if (!applyingSince) applyingSince = Date.now();
                if (Date.now() - applyingSince > 25000) {
                  this.updaterState.installing = false;
                  this.updaterState.error = "Обновление отменено или не завершилось";
                  clearInterval(poll);
                  NS.UI && NS.UI.toast && NS.UI.toast("Обновление отменено или не завершилось", "warn");
                  this.emit();
                  if (NS.UI && NS.UI.settingsOpen && NS.UI.settingsTab === "updates") NS.UI.renderSettings();
                  return;
                }
              } else {
                applyingSince = 0;
              }
              if (NS.UI && NS.UI.syncUpdateProgressInPlace) NS.UI.syncUpdateProgressInPlace();
            }
          }
        } finally {
          polling = false;
        }
      }, 180);
    }

    async checkTelemostUpdate(silent = false) {
      if (this.tmUpdaterState.checking) return this.tmUpdaterState;
      this.tmUpdaterState.checking = true;
      this.tmUpdaterState.error = "";
      if (!silent) this.emit();
      try {
        const res = await NS.Api.nativeTelemostUpdateCheck();
        this.tmUpdaterState.checking = false;
        this.tmUpdaterState.checked = true;
        if (res && res.ok) {
          this.tmUpdaterState.ok = true;
          this.tmUpdaterState.isPortable = !!res.isPortable;
          this.tmUpdaterState.currentVersion = res.currentVersion || "";
          this.tmUpdaterState.latestVersion = res.latestVersion || "";
          this.tmUpdaterState.hasUpdate = !!res.hasUpdate;
          this.tmUpdaterState.downloadUrl = res.downloadUrl || "";
          this.tmUpdaterState.sha256 = res.sha256 || "";
          this.tmUpdaterState.size = res.size || 0;
        } else {
          this.tmUpdaterState.ok = false;
          this.tmUpdaterState.currentVersion = (res && res.currentVersion) || this.tmUpdaterState.currentVersion || "";
          this.tmUpdaterState.error = (res && res.error) || "Не удалось проверить версию Яндекс Телемоста";
        }
      } catch (err) {
        this.tmUpdaterState.checking = false;
        this.tmUpdaterState.error = (err && err.message) || "Ошибка проверки Телемоста";
      }
      this.emit();
      if (NS.UI && NS.UI.settingsOpen && NS.UI.settingsTab === "updates") NS.UI.renderSettings();
      return this.tmUpdaterState;
    }

    async installTelemostUpdate() {
      if (this.tmUpdaterState.installing || !this.tmUpdaterState.downloadUrl) return;
      this.tmUpdaterState.installing = true;
      this.tmUpdaterState.error = "";
      this.tmUpdaterState.progress = { state: "downloading", detail: "Запуск обновления...", percent: 0, downloadedBytes: 0, totalBytes: 0, error: "" };
      this.emit();
      const res = await NS.Api.nativeTelemostUpdateInstall(this.tmUpdaterState.downloadUrl, this.tmUpdaterState.sha256);
      if (!res || !res.ok) {
        this.tmUpdaterState.installing = false;
        this.tmUpdaterState.error = (res && res.error) || "Не удалось запустить обновление Телемоста";
        this.emit();
        return;
      }
      let polling = false;
      let applyingSince = 0;
      const poll = setInterval(async () => {
        if (polling) return;
        polling = true;
        try {
          const p = await NS.Api.nativeTelemostUpdateProgress();
          if (p && p.ok) {
            this.tmUpdaterState.progress = p;
            if (p.state === "error" || (applyingSince > 0 && p.state === "idle")) {
              this.tmUpdaterState.installing = false;
              this.tmUpdaterState.error = p.error || (p.state === "idle" ? "Обновление Телемоста отменено" : "Ошибка обновления Телемоста");
              clearInterval(poll);
              this.emit();
              if (NS.UI && NS.UI.settingsOpen && NS.UI.settingsTab === "updates") NS.UI.renderSettings();
            } else if (p.state === "done") {
              this.tmUpdaterState.installing = false;
              clearInterval(poll);
              this.emit();
              if (NS.UI && NS.UI.settingsOpen && NS.UI.settingsTab === "updates") NS.UI.renderSettings();
            } else {
              if (p.state === "applying") {
                if (!applyingSince) applyingSince = Date.now();
                if (Date.now() - applyingSince > 25000) {
                  this.tmUpdaterState.installing = false;
                  this.tmUpdaterState.error = "Обновление Телемоста отменено или не завершилось";
                  clearInterval(poll);
                  NS.UI && NS.UI.toast && NS.UI.toast("Обновление отменено или не завершилось", "warn");
                  this.emit();
                  if (NS.UI && NS.UI.settingsOpen && NS.UI.settingsTab === "updates") NS.UI.renderSettings();
                  return;
                }
              } else {
                applyingSince = 0;
              }
              if (NS.UI && NS.UI.syncUpdateProgressInPlace) NS.UI.syncUpdateProgressInPlace();
            }
          }
        } finally {
          polling = false;
        }
      }, 180);
    }

    _computeViewDigest(view) {
      if (!view) return "";
      const occs = [];
      for (const [rid, list] of view.presenceByRoom.entries()) {
        occs.push([rid, list.map((o) => `${o.guid}:${o.muted?1:0}${o.deafened?1:0}${o.cam?1:0}${o.stream?1:0}${o.speaking?1:0}${o.serverMuted?1:0}:${o.voiceFx || "none"}:${o.voiceProfile || "standard"}:${o.hdStream ? o.hdStream.id : ""}`)]);
      }
      const statuses = {};
      for (const g of view.members) {
        statuses[g] = NS.Api.getUserPresenceStatus(g, view.chatId);
      }
      const games = [];
      if (view.gameByGuid) {
        for (const [g, gm] of view.gameByGuid.entries()) {
          if (gm && gm.n) games.push(`${g}:${gm.id || ""}:${gm.n}`);
        }
      }
      return JSON.stringify({
        r: view.rooms.map((x) => `${x.id}:${x.name}:${x.icon || ""}:${x.url}`),
        n: view.nicks,
        sm: view.serverMuted,
        cr: view.customRoles,
        mr: view.memberRoles,
        tb: view.tipBlocked,
        bn: view.banned,
        av: view.customAvatars,
        ca: this.getChannelAvatarUrl(view.chatId) || (view.chat && view.chat.avatar_id) || "",
        cc: view.consoleChatId || "",
        ac: view.activities || [],
        ft: view.features || null,
        m: view.members,
        o: occs,
        s: statuses,
        g: games
      });
    }

    _startLiveSyncLoop() {
      if (this._livePollTimer) return;
      const tick = async () => {
        if (!this._pollBusy) {
          this._pollBusy = true;
          try {
            const chId = this.activeChannelId;
            if (chId) {
              const lastMem = this._lastMembersSyncAt.get(chId) || 0;
              await this.syncChannelNow(chId, Date.now() - lastMem > 15000);
            }
            const vCh = this.voiceChannelId;
            if (vCh && vCh !== chId) {
              const lastVMem = this._lastMembersSyncAt.get(vCh) || 0;
              await this.syncChannelNow(vCh, Date.now() - lastVMem > 15000);
            }
            if (Date.now() - this._lastBgChannelPollAt > 12000) {
              this._lastBgChannelPollAt = Date.now();
              const others = this.getChannels().filter((c) => c.chat_id !== chId);
              if (others.length > 0) {
                const bg = others[this._bgChannelCursor % others.length];
                this._bgChannelCursor++;
                if (bg && bg.chat_id) await this.syncChannelNow(bg.chat_id, false);
              }
            }
          } catch {}
          this._pollBusy = false;
        }
        const fast = Date.now() < this._fastRtcUntil;
        const hdStreaming = !!(NS.HdRtc && NS.HdRtc.isStreaming());
        const delay = document.hidden ? 4500 : (fast ? 420 : (hdStreaming ? 1100 : LIVE_POLL_MS));
        this._livePollTimer = setTimeout(tick, delay);
      };
      this._livePollTimer = setTimeout(tick, LIVE_POLL_MS);
    }

    async ensureChannelLoaded(chatId) {
      if (!chatId) return;
      const firstLoad = !this.fetchedChats.has(chatId);
      this.fetchedChats.add(chatId);
      const hist = await NS.Api.fetchChatHistory(chatId, 200);
      if (hist && Array.isArray(hist.messages)) {
        this._upsertFetchedMessages(chatId, hist.messages);
      }
      if (firstLoad || Date.now() - (this._lastMembersSyncAt.get(chatId) || 0) > 15000) {
        const users = await NS.Api.fetchChatMembers(chatId);
        if (Array.isArray(users) && users.length > 0) {
          this.membersByChat.set(chatId, users.map((u) => u && u.guid).filter(Boolean));
        }
        this._lastMembersSyncAt.set(chatId, Date.now());
      }
      const st = NS.Api.getState();
      const chat = st && st.chats && st.chats[chatId];
      if (firstLoad && chat) {
        const pinTsList = Array.isArray(chat.pinned_messages) ? chat.pinned_messages.slice() : [];
        if (chat.pinned_message_timestamp && !pinTsList.includes(chat.pinned_message_timestamp)) {
          pinTsList.push(chat.pinned_message_timestamp);
        }
        for (const ts of pinTsList) {
          const pm = await NS.Api.fetchMessage(chatId, ts);
          if (pm) this._upsertFetchedMessages(chatId, [pm]);
        }
      }
      let view = this.parseChannel(chatId);
      if (firstLoad && view && view.avRefs && typeof view.avRefs === "object") {
        const map = this.fetchedMessagesByChat.get(chatId);
        let fetchedAny = false;
        for (const ts of Object.values(view.avRefs)) {
          if (ts && (!map || !map.has(ts))) {
            const avMsg = await NS.Api.fetchMessage(chatId, ts);
            if (avMsg) {
              this._upsertFetchedMessages(chatId, [avMsg]);
              fetchedAny = true;
            }
          }
        }
        if (fetchedAny) view = this.parseChannel(chatId);
      }
      this._lastChannelDigests.set(chatId, this._computeViewDigest(view));
      this.emit();
      await this.ensureConsoleChat(chatId).catch(() => {});
      if (chatId === this.activeChannelId) {
        if (!this._initPresChats) this._initPresChats = new Set();
        if (!this._initPresChats.has(chatId)) {
          this._initPresChats.add(chatId);
          this.publishPresence(chatId, !this.activeRoomId, false, true);
        }
      }
    }

    getProtocolChatId(chatId) {
      if (!chatId) return chatId;
      const v = this.channelCache.get(chatId);
      const conId = this._consoleByMain.get(chatId) || (v && v.consoleChatId) || null;
      if (!conId || conId === chatId) return chatId;
      const st = NS.Api.getState();
      const joined = !!(
        (st && st.chats && st.chats[conId] && (!st.chats[conId].relations || st.chats[conId].relations.role !== 0)) ||
        NS.Api.extraChats.has(conId) ||
        this._joinedConsoles.has(conId)
      );
      return joined ? conId : chatId;
    }

    async _sendProtocolMessage(chatId, text, legacyTtlMs = 25000, ephemeralInConsole = false) {
      const targetId = this.getProtocolChatId(chatId);
      if (targetId && targetId !== chatId) {
        if (ephemeralInConsole && legacyTtlMs > 0) {
          return await this._sendEphemeralMessage(targetId, text, legacyTtlMs);
        }
        return await NS.Api.sendSilentMessage(targetId, text);
      }
      return await this._sendEphemeralMessage(chatId, text, legacyTtlMs);
    }

    _pruneStaleConsoleSpam(chatId, conId) {
      if (!conId || this._consolePrunedChats.has(conId)) return;
      this._consolePrunedChats.add(conId);
      const myGuid = NS.Api.getMyGuid();
      const map = this.fetchedMessagesByChat.get(conId);
      if (!myGuid || !map || map.size === 0) return;
      const serverNow = NS.Api.getServerNowMs();
      const stale = [];
      for (const m of map.values()) {
        if (!m || m.deleted) continue;
        const fg = (m.from && m.from.guid) || m.fromGuid || null;
        if (fg !== myGuid) continue;
        const txt = extractText(m);
        if (!txt) continue;
        const createdMs = getMsgCreatedMs(m);
        if (createdMs > 0 && serverNow - createdMs < 60000) continue;
        if (txt.startsWith(RTC_PREFIX) || txt.startsWith(TIP_PREFIX) || txt.startsWith(POKE_PREFIX)) {
          stale.push(m);
        }
      }
      if (!stale.length) return;
      // Gently delete up to 45 own stale ephemeral messages so console history never overflows
      const toDel = stale.slice(0, 45);
      (async () => {
        for (const m of toDel) {
          try {
            await NS.Api.deleteSilentMessage(conId, m);
            map.delete(m.timestamp);
          } catch {}
          await new Promise((r) => setTimeout(r, 70));
        }
      })().catch(() => {});
    }

    async ensureConsoleChat(chatId) {
      if (!chatId || NS.Api.isConsoleChat({ chat_id: chatId })) return null;
      const view = this.getChannelView(chatId);
      if (!view) return null;
      const st = NS.Api.getState();

      if (view.consoleChatId) {
        const conId = view.consoleChatId;
        this._knownConsoleChatIds.add(conId);
        this._consoleByMain.set(chatId, conId);
        const alreadyIn = !!(
          (st && st.chats && st.chats[conId] && (!st.chats[conId].relations || st.chats[conId].relations.role !== 0)) ||
          NS.Api.extraChats.has(conId) ||
          this._joinedConsoles.has(conId)
        );
        if (alreadyIn) {
          this._joinedConsoles.add(conId);
          NS.Api.muteChatNotifications(conId).catch(() => {});
          if (view.isAdmin) {
            if (!view.consoleInviteHash) {
              try {
                const url = await NS.Api.getInviteLink(conId, false);
                const h = url ? NS.Api.extractInviteHash(url) : null;
                if (h) {
                  await this._commitState(chatId, (s) => { s.consoleInviteHash = h; }).catch(() => {});
                }
              } catch {}
            }
            const memList = Array.isArray(view.members) ? view.members : [];
            for (const mg of memList) {
              if (!mg || mg === NS.Api.getMyGuid()) continue;
              const ak = `${conId}:${mg}`;
              if (this._consoleAddedMembers.has(ak)) continue;
              this._consoleAddedMembers.add(ak);
              NS.Api.addMemberToChat(conId, mg).catch(() => {});
            }
          }
          if (!this.fetchedChats.has(conId)) {
            this.fetchedChats.add(conId);
            const hCon = await NS.Api.fetchChatHistory(conId, 220).catch(() => null);
            if (hCon && Array.isArray(hCon.messages)) this._upsertFetchedMessages(conId, hCon.messages);
            this._pruneStaleConsoleSpam(chatId, conId);
            this.parseChannel(chatId);
            this.emit();
          }
          return conId;
        }
        if (view.consoleInviteHash && !this._consoleJoinBusy.has(chatId)) {
          this._consoleJoinBusy.add(chatId);
          try {
            const joined = await NS.Api.joinByInviteInput(view.consoleInviteHash);
            const realId = (joined && joined.chat_id) || conId;
            this._knownConsoleChatIds.add(realId);
            this._consoleByMain.set(chatId, realId);
            this._joinedConsoles.add(realId);
            NS.Api.muteChatNotifications(realId).catch(() => {});
            this.fetchedChats.add(realId);
            const hCon = await NS.Api.fetchChatHistory(realId, 220).catch(() => null);
            if (hCon && Array.isArray(hCon.messages)) this._upsertFetchedMessages(realId, hCon.messages);
            this._pruneStaleConsoleSpam(chatId, realId);
            this.parseChannel(chatId);
            this.emit();
            return realId;
          } catch (err) {
            console.warn("[Kimerra] auto-join console chat skipped:", (err && err.message) || err);
          } finally {
            this._consoleJoinBusy.delete(chatId);
          }
        }
        return null;
      }

      if (view.isAdmin && NS.Api.apiClient && !this._consoleCreateBusy.has(chatId)) {
        this._consoleCreateBusy.add(chatId);
        try {
          const baseName = (view.chat && view.chat.name) || "Канал";
          const initialMembers = (view.members || []).filter((g) => g && g !== NS.Api.getMyGuid());
          const cChat = await NS.Api.createGroupChannel(`${baseName} console`, `⟪TC:CONSOLE:${chatId}⟫`, initialMembers);
          if (cChat && cChat.chat_id) {
            const conId = cChat.chat_id;
            for (const mg of initialMembers) this._consoleAddedMembers.add(`${conId}:${mg}`);
            this._knownConsoleChatIds.add(conId);
            this._consoleByMain.set(chatId, conId);
            this._joinedConsoles.add(conId);
            NS.Api.muteChatNotifications(conId).catch(() => {});
            let hash = null;
            try {
              const url = await NS.Api.getInviteLink(conId, false);
              if (url) hash = NS.Api.extractInviteHash(url);
            } catch {}
            await this._commitState(chatId, (s) => {
              s.consoleChatId = conId;
              if (hash) s.consoleInviteHash = hash;
            });
            return conId;
          }
        } catch (err) {
          console.warn("[Kimerra] create console chat warning:", (err && err.message) || err);
        } finally {
          this._consoleCreateBusy.delete(chatId);
        }
      }
      return null;
    }

    getChannels() {
      const myGuid = NS.Api.getMyGuid();
      const filtered = NS.Api.getGroupChats().filter((c) => {
        if (!c || !c.chat_id) return false;
        if (NS.Api.isConsoleChat(c) || this._knownConsoleChatIds.has(c.chat_id)) return false;
        if (this.deletedChannels && this.deletedChannels.has(c.chat_id)) return false;
        const v = this.channelCache.get(c.chat_id);
        if (v && v.deleted) return false;
        if (v && v.banned && myGuid && v.banned[myGuid] && myGuid !== v.adminGuid) {
          return false;
        }
        return true;
      });
      if (!Array.isArray(this.channelOrder) || this.channelOrder.length === 0) {
        return filtered;
      }
      const rank = new Map();
      this.channelOrder.forEach((id, idx) => rank.set(id, idx));
      return filtered.slice().sort((a, b) => {
        const ra = rank.has(a.chat_id) ? rank.get(a.chat_id) : 1e9;
        const rb = rank.has(b.chat_id) ? rank.get(b.chat_id) : 1e9;
        return ra - rb;
      });
    }

    reorderChannel(draggedId, targetId, placeAfter = false) {
      if (!draggedId || !targetId || draggedId === targetId) return;
      const ordered = this.getChannels().map((c) => c.chat_id);
      const fromIdx = ordered.indexOf(draggedId);
      if (fromIdx === -1) return;
      ordered.splice(fromIdx, 1);
      let toIdx = ordered.indexOf(targetId);
      if (toIdx === -1) {
        ordered.push(draggedId);
      } else {
        if (placeAfter) toIdx += 1;
        ordered.splice(toIdx, 0, draggedId);
      }
      this.channelOrder = ordered;
      try {
        localStorage.setItem("tc_channel_order", JSON.stringify(ordered));
      } catch {}
      this.emit();
    }

    async joinChannelByInvite(input) {
      if (this._joinLeaveBusy) throw new Error("Операция уже выполняется");
      this._joinLeaveBusy = true;
      try {
        const chat = await NS.Api.joinByInviteInput(input);
        if (!chat || !chat.chat_id) throw new Error("Не удалось получить данные канала");
        const chatId = chat.chat_id;
        await this.ensureChannelLoaded(chatId);
        const view = this.getChannelView(chatId);
        const myGuid = NS.Api.getMyGuid();
        if (view && view.banned && myGuid && view.banned[myGuid] && myGuid !== view.adminGuid) {
          try { await NS.Api.leaveChannel(chatId); } catch {}
          this._purgeLocalChannel(chatId);
          throw new Error("Вы заблокированы на этом канале и не можете войти");
        }
        localStorage.setItem("tc_joined_at_" + chatId, String(Date.now()));
        this.setActiveChannel(chatId);
        return chat;
      } finally {
        this._joinLeaveBusy = false;
      }
    }

    _purgeLocalChannel(chatId) {
      this.fetchedChats.delete(chatId);
      this.fetchedMessagesByChat.delete(chatId);
      this.membersByChat.delete(chatId);
      this.channelCache.delete(chatId);
      this._serverMutedByChat.delete(chatId);
      NS.Api.extraChats.delete(chatId);
      if (this.activeChannelId === chatId) {
        this.activeChannelId = null;
        const next = this.getChannels()[0];
        if (next && next.chat_id) {
          this.activeChannelId = next.chat_id;
          localStorage.setItem("tc_last_channel", next.chat_id);
        } else {
          localStorage.removeItem("tc_last_channel");
          this.homeMode = true;
        }
      }
    }

    _markChannelDeleted(chatId) {
      if (!chatId) return;
      if (!this.deletedChannels) this.deletedChannels = new Set();
      this.deletedChannels.add(chatId);
      try {
        localStorage.setItem("tc_deleted_channels_v1", JSON.stringify(Array.from(this.deletedChannels).slice(-200)));
      } catch {}
      if (Array.isArray(this.channelOrder)) {
        this.channelOrder = this.channelOrder.filter((id) => id !== chatId);
        try { localStorage.setItem("tc_channel_order", JSON.stringify(this.channelOrder)); } catch {}
      }
    }

    async leaveChannelClean(chatId) {
      if (!chatId || this._joinLeaveBusy) return;
      this._joinLeaveBusy = true;
      try {
        const view = this.channelCache.get(chatId);
        const conId = (view && view.consoleChatId) || this._consoleByMain.get(chatId) || null;
        if (NS.Activities && typeof NS.Activities.stopChannelMedia === "function") {
          NS.Activities.stopChannelMedia(chatId);
        }
        if ((this.voiceChannelId === chatId || this.activeChannelId === chatId) && this.activeRoomId) {
          await this.leaveRoom();
        }
        await this.publishPresence(chatId, true, true);
        try { await NS.Api.leaveChannel(chatId); } catch {}
        if (conId && conId !== chatId) {
          try { await NS.Api.leaveChannel(conId); } catch {}
          this._joinedConsoles.delete(conId);
          this.fetchedMessagesByChat.delete(conId);
          NS.Api.extraChats.delete(conId);
        }
        this._purgeLocalChannel(chatId);
        this.refreshAll();
      } finally {
        this._joinLeaveBusy = false;
      }
    }

    async deleteChannelPermanently(chatId) {
      if (!chatId || this._joinLeaveBusy) return;
      const view = this.getChannelView(chatId);
      if (!view || !view.isAdmin) {
        throw new Error("Удалить канал может только администратор");
      }
      this._joinLeaveBusy = true;
      try {
        const myGuid = NS.Api.getMyGuid();
        const conId = (view && view.consoleChatId) || this._consoleByMain.get(chatId) || null;
        const otherMembers = Array.from(new Set(
          (view.members || []).concat(this.membersByChat.get(chatId) || []).filter((g) => g && g !== myGuid)
        ));

        if (NS.Activities && typeof NS.Activities.stopChannelMedia === "function") {
          NS.Activities.stopChannelMedia(chatId);
        }
        if ((this.voiceChannelId === chatId || this.activeChannelId === chatId) && this.activeRoomId) {
          await this.leaveRoom().catch(() => {});
        }

        const seq = Date.now() + Math.floor(Math.random() * 1000);
        const sts = Math.round(NS.Api.getServerNowMs());
        const delCmd = { seq, type: "delete_channel", target: "*", ts: Date.now(), sts };

        // 1. Mark state deleted & clear all rooms/activities so offline/online peers auto-remove it
        await this._commitState(chatId, (s) => {
          s.deleted = true;
          s.deletedAt = Date.now();
          s.rooms = [];
          s.activities = [];
          s.cmd = delCmd;
          s.cmds = [...(Array.isArray(s.cmds) ? s.cmds.slice(-7) : []), delCmd];
        }).catch(() => {});

        // 2. Broadcast instant delete command to online peers
        try {
          const cmdText = CMD_PREFIX + JSON.stringify({ v: 1, ...delCmd });
          await this._sendProtocolMessage(chatId, cmdText, 12000, true).catch(() => {});
        } catch {}

        await new Promise((r) => setTimeout(r, 350));

        // 3. Disband & delete console chat + main channel chat (revoke public invite, kick members, leave/delete)
        if (conId && conId !== chatId) {
          await NS.Api.deleteOrDisbandChat(conId, otherMembers).catch(() => {});
          this._joinedConsoles.delete(conId);
          this._knownConsoleChatIds.delete(conId);
          this._consoleByMain.delete(chatId);
          this.fetchedChats.delete(conId);
          this.fetchedMessagesByChat.delete(conId);
          NS.Api.extraChats.delete(conId);
        }
        await NS.Api.deleteOrDisbandChat(chatId, otherMembers).catch(() => {});

        // 4. Purge local caches & persist deleted channel tombstone
        this._deleteNotifiedChats.add(chatId);
        this._markChannelDeleted(chatId);
        this._purgeLocalChannel(chatId);
        this.refreshAll();
      } finally {
        this._joinLeaveBusy = false;
      }
    }

    async _enforceChannelDeleted(chatId, view) {
      if (!chatId || this._deleteNotifiedChats.has(chatId)) return;
      this._deleteNotifiedChats.add(chatId);
      this._markChannelDeleted(chatId);
      const chName = (view && view.chat && view.chat.name) || "Канал";
      const conId = (view && view.consoleChatId) || this._consoleByMain.get(chatId) || null;
      if (NS.Activities && typeof NS.Activities.stopChannelMedia === "function") {
        NS.Activities.stopChannelMedia(chatId);
      }
      if (this.voiceChannelId === chatId && this.activeRoomId) {
        await this.leaveRoom().catch(() => {});
      }
      NS.Sounds.leave();
      NS.UI && NS.UI.toast && NS.UI.toast(`Канал «${chName}» был удалён администратором`, "warn");
      try { await NS.Api.leaveChannel(chatId); } catch {}
      if (conId && conId !== chatId) {
        try { await NS.Api.leaveChannel(conId); } catch {}
        this._joinedConsoles.delete(conId);
        this._knownConsoleChatIds.delete(conId);
        this._consoleByMain.delete(chatId);
        this.fetchedChats.delete(conId);
        this.fetchedMessagesByChat.delete(conId);
        NS.Api.extraChats.delete(conId);
      }
      this._purgeLocalChannel(chatId);
      this.refreshAll();
    }

    refreshAll() {
      const chats = this.getChannels();
      const dms = NS.Api.getDirectChats();
      NS.Api.subscribeOnline(dms.map((d) => d.partnerGuid).filter(Boolean));

      const consoleToMute = [];
      for (const c of NS.Api.getGroupChats()) {
        if (!c || !c.chat_id) continue;
        if (NS.Api.isConsoleChat(c) || this._knownConsoleChatIds.has(c.chat_id)) {
          if (!this._batchMutedConsoles.has(c.chat_id)) {
            this._batchMutedConsoles.add(c.chat_id);
            consoleToMute.push(c.chat_id);
          }
          continue;
        }
        this.parseChannel(c.chat_id);
      }
      if (consoleToMute.length && typeof NS.Api.muteChatNotificationsBatch === "function") {
        NS.Api.muteChatNotificationsBatch(consoleToMute).catch(() => {});
      }

      const visibleChats = this.getChannels();
      if (this.activeChannelId && !visibleChats.some((c) => c.chat_id === this.activeChannelId)) {
        this.activeChannelId = null;
      }
      if (!this.homeMode && !this.activeChannelId) {
        if (visibleChats.length > 0) {
          const saved = localStorage.getItem("tc_last_channel");
          const found = visibleChats.find((c) => c.chat_id === saved) || visibleChats[0];
          this.activeChannelId = found.chat_id;
          this.ensureChannelLoaded(this.activeChannelId);
          const wantedDm = (NS.UI && NS.UI.activeRightChatKey && NS.UI.activeRightChatKey !== "channel" &&
            Array.isArray(NS.UI.openDmTabs) && NS.UI.openDmTabs.some((t) => t.chatId === NS.UI.activeRightChatKey))
            ? NS.UI.activeRightChatKey
            : null;
          NS.Api.navigateToChat(wantedDm || this.activeChannelId);
        } else {
          this.homeMode = true;
        }
      } else if (this.homeMode && !this._restoredHomeNav) {
        this._restoredHomeNav = true;
        const dmTarget = this.activeDmChatId || (dms[0] && dms[0].chat && dms[0].chat.chat_id) || null;
        if (dmTarget) {
          this.activeDmChatId = dmTarget;
          NS.Api.navigateToChat(dmTarget);
        }
      }
      let unreadSum = 0;
      const chanDigs = [];
      for (const c of visibleChats) {
        unreadSum += (NS.Api.getUnreadCount ? NS.Api.getUnreadCount(c.chat_id) : 0);
        const view = this.channelCache.get(c.chat_id);
        if (view) {
          const d = this._computeViewDigest(view);
          this._lastChannelDigests.set(c.chat_id, d);
          chanDigs.push(c.chat_id + ":" + d);
        }
      }
      const rDigest = [visibleChats.length, dms.length, this.activeChannelId || "", this.homeMode ? 1 : 0, this.activeRoomId || "", unreadSum, chanDigs.join(",")].join("|");
      if (rDigest === this._lastRefreshDigest) {
        this.syncOverlayState();
        return;
      }
      this._lastRefreshDigest = rDigest;
      this.emit();
    }

    setHomeMode(dmChatId = null) {
      this.homeMode = true;
      try { localStorage.setItem("tc_home_mode_v1", "1"); } catch {}
      if (dmChatId) {
        this.activeDmChatId = dmChatId;
        try { localStorage.setItem("tc_last_dm_chat_v1", dmChatId); } catch {}
        NS.Api.navigateToChat(dmChatId);
      } else {
        const dms = NS.Api.getDirectChats();
        if (!this.activeDmChatId && dms[0]) this.activeDmChatId = dms[0].chat.chat_id;
        if (this.activeDmChatId) {
          try { localStorage.setItem("tc_last_dm_chat_v1", this.activeDmChatId); } catch {}
          NS.Api.navigateToChat(this.activeDmChatId);
        }
      }
      this.emit();
    }

    setActiveChannel(chatId) {
      if (!chatId) return;
      if (NS.Api.isConsoleChat({ chat_id: chatId }) || this._knownConsoleChatIds.has(chatId)) return;
      this.homeMode = false;
      this.activeChannelId = chatId;
      try {
        localStorage.setItem("tc_home_mode_v1", "0");
        localStorage.setItem("tc_last_channel", chatId);
      } catch {}
      this.ensureChannelLoaded(chatId);
      this.ensureConsoleChat(chatId).catch(() => {});
      if (NS.UI && NS.UI.activeRightChatKey && NS.UI.activeRightChatKey !== "channel") {
        NS.UI.activeRightChatKey = "channel";
        try { localStorage.setItem("tc_active_right_chat_v1", "channel"); } catch {}
      }
      NS.Api.navigateToChat(chatId);
      this.emit();
    }

    parseChannel(chatId) {
      const st = NS.Api.getState();
      const chat = (st && st.chats && st.chats[chatId]) || NS.Api.extraChats.get(chatId);
      const finalMerged = new Map();
      const collectChatMsgs = (cid) => {
        if (!cid) return;
        const msgStore = st && st.messages && st.messages.chats && st.messages.chats[cid];
        const cache = (msgStore && msgStore.cache) || {};
        const fetchedMap = this.fetchedMessagesByChat.get(cid);
        for (const m of Object.values(cache)) {
          if (m && m.timestamp && !m.deleted) {
            const k = `${cid}:${m.timestamp}`;
            const prev = finalMerged.get(k);
            if (!prev || isNewerMsg(m, prev.m)) finalMerged.set(k, { m, cid });
          }
        }
        if (fetchedMap) {
          for (const [ts, m] of fetchedMap.entries()) {
            if (!m || m.deleted) continue;
            const k = `${cid}:${ts}`;
            const prev = finalMerged.get(k);
            if (!prev || isNewerMsg(m, prev.m)) {
              finalMerged.set(k, { m, cid });
            }
          }
        }
      };
      const prevView = this.channelCache.get(chatId);
      let linkedConId = this._consoleByMain.get(chatId) || (prevView && prevView.consoleChatId) || null;
      collectChatMsgs(chatId);
      if (linkedConId) collectChatMsgs(linkedConId);

      // Peek STATE_PREFIX first in case consoleChatId was newly discovered from main chat
      if (!linkedConId) {
        for (const entry of finalMerged.values()) {
          const txt = extractText(entry.m);
          if (txt && txt.startsWith(STATE_PREFIX)) {
            const p = safeJsonParse(txt.slice(STATE_PREFIX.length));
            if (p && p.consoleChatId && typeof p.consoleChatId === "string") {
              linkedConId = p.consoleChatId;
              this._knownConsoleChatIds.add(linkedConId);
              this._consoleByMain.set(chatId, linkedConId);
              collectChatMsgs(linkedConId);
            }
          }
        }
      }
      const allMsgs = Array.from(finalMerged.values()).filter((e) => e && e.m && e.m.data && e.m.data.text);

      const stateMsgs = [];
      const presByGuid = new Map();
      const cmdMsgs = [];
      const avatarEntries = new Map();
      const modMsgs = [];
      const tipMsgs = [];
      const pokeMsgs = [];
      const rtcMsgs = [];
      const actMsgs = [];
      const myOwnMainPresMsgs = [];
      const myOwnConsolePresMsgs = [];
      const gameIcons = new Map(prevView && prevView.gameIcons ? prevView.gameIcons : []);
      const myGuid = NS.Api.getMyGuid();

      for (const entry of allMsgs) {
        const m = entry.m;
        const txt = extractText(m);
        if (!txt) continue;
        const fromGuid = (m.from && m.from.guid) || m.fromGuid || null;
        const msgChatId = entry.cid || m.chatId || chatId;

        if (txt.startsWith(STATE_PREFIX)) {
          const parsed = safeJsonParse(txt.slice(STATE_PREFIX.length));
          if (parsed && typeof parsed === "object") {
            stateMsgs.push({ msg: m, fromGuid, data: parsed, chatId: msgChatId });
            if (parsed.consoleChatId && typeof parsed.consoleChatId === "string") {
              this._knownConsoleChatIds.add(parsed.consoleChatId);
              this._consoleByMain.set(chatId, parsed.consoleChatId);
            }
          }
        } else if (txt.startsWith(PRES_PREFIX)) {
          const parsed = safeJsonParse(txt.slice(PRES_PREFIX.length));
          if (parsed && typeof parsed === "object" && fromGuid) {
            if (fromGuid === myGuid) {
              if (linkedConId && msgChatId === linkedConId) myOwnConsolePresMsgs.push(m);
              else myOwnMainPresMsgs.push(m);
            }
            const prev = presByGuid.get(fromGuid);
            const curSrv = getMsgServerMs(m);
            const prevSrv = prev ? getMsgServerMs(prev.msg) : -1;
            const curSeq = Number(parsed.seq || parsed.ts || 0) || 0;
            const prevSeq = prev ? (Number(prev.data.seq || prev.data.ts || 0) || 0) : -1;
            const better = !prev ||
              (curSrv > 0 && prevSrv > 0 && curSrv !== prevSrv
                ? curSrv > prevSrv
                : (curSeq !== prevSeq ? curSeq > prevSeq : isNewerMsg(m, prev.msg)));
            if (better) {
              presByGuid.set(fromGuid, { msg: m, data: parsed, cid: msgChatId });
            }
          }
        } else if (txt.startsWith(CMD_PREFIX)) {
          const parsed = safeJsonParse(txt.slice(CMD_PREFIX.length));
          if (parsed && typeof parsed === "object" && fromGuid && parsed.seq) {
            cmdMsgs.push({ msg: m, fromGuid, data: parsed });
          }
        } else if (txt.startsWith(AVATAR_PREFIX)) {
          const parsed = safeJsonParse(txt.slice(AVATAR_PREFIX.length));
          if (parsed && typeof parsed === "object" && parsed.target) {
            const prev = avatarEntries.get(parsed.target);
            if (!prev || isNewerMsg(m, prev.msg)) {
              avatarEntries.set(parsed.target, { msg: m, fromGuid, data: parsed });
            }
          }
        } else if (txt.startsWith(MOD_PREFIX)) {
          const parsed = safeJsonParse(txt.slice(MOD_PREFIX.length));
          if (parsed && typeof parsed === "object" && fromGuid && parsed.target) {
            modMsgs.push({ msg: m, fromGuid, data: parsed });
          }
        } else if (txt.startsWith(TIP_PREFIX)) {
          const parsed = safeJsonParse(txt.slice(TIP_PREFIX.length));
          if (parsed && typeof parsed === "object" && fromGuid && parsed.to) {
            tipMsgs.push({ msg: m, fromGuid, data: parsed });
          }
        } else if (txt.startsWith(POKE_PREFIX)) {
          const parsed = safeJsonParse(txt.slice(POKE_PREFIX.length));
          if (parsed && typeof parsed === "object" && fromGuid && parsed.to) {
            pokeMsgs.push({ msg: m, fromGuid, data: parsed });
          }
        } else if (txt.startsWith(RTC_PREFIX)) {
          const parsed = safeJsonParse(txt.slice(RTC_PREFIX.length));
          if (parsed && typeof parsed === "object" && fromGuid && (parsed.t || parsed._c === 1 || parsed.kind === "stream-thumb")) {
            rtcMsgs.push({ msg: m, fromGuid, data: parsed });
          }
        } else if (txt.startsWith(ACT_PREFIX)) {
          const parsed = safeJsonParse(txt.slice(ACT_PREFIX.length));
          if (parsed && typeof parsed === "object" && fromGuid && parsed.tab) {
            actMsgs.push({ msg: m, fromGuid, data: parsed });
          }
        } else if (txt.startsWith(GICON_PREFIX)) {
          const parsed = safeJsonParse(txt.slice(GICON_PREFIX.length));
          if (parsed && parsed.id && typeof parsed.data === "string" && parsed.data.startsWith("data:image/")) {
            gameIcons.set(String(parsed.id), parsed.data);
            this.gameIconsById.set(String(parsed.id), parsed.data);
          }
        }
      }

      const defaultAdmin = getCreatorAdminGuid(chat, stateMsgs, myGuid);

      stateMsgs.sort((a, b) => {
        const ta = getMsgServerMs(a.msg) || (a.msg.timestamp || 0);
        const tb = getMsgServerMs(b.msg) || (b.msg.timestamp || 0);
        return tb - ta;
      });
      let chosenState = null;
      const pinned = (chat && chat.pinned_messages) || [];

      for (const item of stateMsgs) {
        const isCreator = defaultAdmin ? (item.fromGuid === defaultAdmin) : isChannelAdminByChat(chat, item.fromGuid);
        if (isCreator) {
          if (!chosenState || pinned.includes(item.msg.timestamp)) {
            chosenState = item;
            if (pinned.includes(item.msg.timestamp)) break;
          }
        }
      }

      const rawState = (chosenState && chosenState.data) || {};
      const customRoles = Array.isArray(rawState.customRoles)
        ? rawState.customRoles.filter((r) => r && r.id && r.name).slice(0, 16)
        : [];
      const memberRoles = rawState.memberRoles && typeof rawState.memberRoles === "object"
        ? { ...rawState.memberRoles }
        : {};
      if (defaultAdmin && memberRoles[defaultAdmin]) {
        delete memberRoles[defaultAdmin];
      }
      const tipBlocked = rawState.tipBlocked && typeof rawState.tipBlocked === "object"
        ? { ...rawState.tipBlocked }
        : {};
      const banned = rawState.banned && typeof rawState.banned === "object"
        ? { ...rawState.banned }
        : {};

      const isModUser = (g) => !!g && memberRoles[g] === "moder";

      const customAvatars = {};
      const avatarMsgs = new Map();
      const channelAvatar = this.getChannelAvatarUrl(chatId);
      for (const [targetKey, item] of avatarEntries.entries()) {
        if (targetKey === "channel") continue;
        const isAuth = item.fromGuid === defaultAdmin || isChannelAdminByChat(chat, item.fromGuid);
        const isModAuth = targetKey !== defaultAdmin && isModUser(item.fromGuid);
        if (isAuth || isModAuth) {
          avatarMsgs.set(targetKey, item.msg);
          const urlData = typeof item.data.data === "string" && item.data.data.startsWith("data:image/") ? item.data.data : null;
          if (urlData) {
            customAvatars[targetKey] = urlData;
          }
        }
      }

      const rooms = Array.isArray(rawState.rooms)
        ? rawState.rooms.slice(0, MAX_ROOMS).map((r) => ({
            id: String(r.id || ""),
            name: String(r.name || "Комната"),
            icon: String(r.icon || ""),
            url: String(r.url || ""),
            createdAt: r.createdAt || 0
          })).filter((r) => r.id && r.url)
        : [];

      const nicks = rawState.nicks && typeof rawState.nicks === "object" ? { ...rawState.nicks } : {};
      const serverMuted = rawState.serverMuted && typeof rawState.serverMuted === "object" ? { ...rawState.serverMuted } : {};

      // Apply Moderator actions (nick, mute, unmute) chronologically if issued by current Moderator on non-Admin
      modMsgs.sort((a, b) => (getMsgServerMs(a.msg) || a.msg.timestamp || 0) - (getMsgServerMs(b.msg) || b.msg.timestamp || 0));
      const freshModMuteCmds = [];
      for (const mm of modMsgs) {
        if (!isModUser(mm.fromGuid)) continue;
        const tgt = mm.data.target;
        if (!tgt || tgt === defaultAdmin) continue;
        if (mm.data.action === "nick") {
          const clean = String(mm.data.value || "").trim().slice(0, 32);
          if (clean) nicks[tgt] = clean;
          else delete nicks[tgt];
        } else if (mm.data.action === "mute") {
          serverMuted[tgt] = true;
          if (tgt === myGuid) freshModMuteCmds.push({ cmd: { seq: mm.data.seq, target: tgt, type: "mute", ts: mm.data.ts, sts: mm.data.sts }, ms: mm.data.sts || getMsgServerMs(mm.msg) });
        } else if (mm.data.action === "unmute") {
          delete serverMuted[tgt];
          if (tgt === myGuid) freshModMuteCmds.push({ cmd: { seq: mm.data.seq, target: tgt, type: "unmute", ts: mm.data.ts, sts: mm.data.sts }, ms: mm.data.sts || getMsgServerMs(mm.msg) });
        }
      }
      this._serverMutedByChat.set(chatId, serverMuted);

      const serverNow = NS.Api.getServerNowMs();
      const telecordPresence = new Map();
      const presenceByRoom = new Map();
      const gameByGuid = new Map();

      let peerRefMap = this._peerPresRefByChat.get(chatId);
      if (!peerRefMap) {
        peerRefMap = new Map();
        this._peerPresRefByChat.set(chatId, peerRefMap);
      }

      for (const [guid, entry] of presByGuid.entries()) {
        if (entry.msg && entry.msg.timestamp) {
          peerRefMap.set(guid, { cid: entry.cid || entry.msg.chatId || chatId, ts: entry.msg.timestamp });
        }
        const p = entry.data;
        const msgServerMs = getMsgServerMs(entry.msg);
        const clampedSts = (typeof p.sts === "number" && p.sts > 1e11 && Math.abs(p.sts - serverNow) < 300000) ? p.sts : 0;
        const presFreshMs = msgServerMs > 1e11
          ? Math.max(msgServerMs, clampedSts)
          : Math.max(clampedSts, p.ts || 0);
        const ageMs = presFreshMs > 0 ? Math.max(0, serverNow - presFreshMs) : Math.max(0, Date.now() - (p.ts || 0));
        const gIcon = (p.game && p.game.id) ? (gameIcons.get(String(p.game.id)) || this.gameIconsById.get(String(p.game.id)) || null) : null;
        const presGame = (p.game && typeof p.game === "object" && p.game.n && ageMs <= PRESENCE_TTL_MS)
          ? { id: String(p.game.id || "game"), n: String(p.game.n).slice(0, 48), icon: gIcon }
          : null;

        const presRec = {
          guid,
          online: p.online !== false && p.status !== "offline",
          status: p.status || (p.online === false ? "offline" : "online"),
          roomId: p.roomId || null,
          muted: !!p.muted || !!serverMuted[guid],
          serverMuted: !!serverMuted[guid],
          deafened: !!p.deafened,
          cam: !!p.cam,
          voiceFx: p.voiceFx || "none",
          voiceProfile: p.voiceProfile || "standard",
          stream: !!p.stream || !!(p.hdStream && p.hdStream.id),
          hdStream: (p.hdStream && p.hdStream.id) ? p.hdStream : null,
          game: presGame,
          speaking: !!p.speaking && !p.muted && !p.deafened && !serverMuted[guid] && (guid === myGuid ? this.selfSpeaking : ageMs <= SPEAKING_REMOTE_TTL_MS),
          msgServerMs: presFreshMs,
          ts: p.ts || 0
        };

        telecordPresence.set(guid, presRec);
        if (presGame && presRec.online) gameByGuid.set(guid, presGame);
        const prevGlobal = this._latestPresenceByGuid.get(guid);
        if (!prevGlobal || presFreshMs >= (prevGlobal.msgServerMs || 0)) {
          this._latestPresenceByGuid.set(guid, presRec);
        }

        // Liveness tracking independent of server clock: if this peer's presence record
        // changed since we last saw it (seq/ts/roomId edit), it is alive right now.
        let liveAgeMs = ageMs;
        try {
          if (!this._peerPresLive) this._peerPresLive = new Map();
          const sig = String(p.seq || 0) + "|" + String(p.ts || 0) + "|" + String(p.sts || 0) + "|" + String(p.roomId || "") + "|" + String(msgServerMs || 0);
          const prevLive = this._peerPresLive.get(guid);
          const nowLocal = Date.now();
          if (!prevLive) {
            this._peerPresLive.set(guid, { sig, seenAt: nowLocal - ageMs });
          } else if (prevLive.sig !== sig) {
            prevLive.sig = sig;
            prevLive.seenAt = nowLocal;
          }
          const rec = this._peerPresLive.get(guid);
          liveAgeMs = Math.min(ageMs, Math.max(0, nowLocal - rec.seenAt));
        } catch (_) {}

        if (!presRec.roomId || !presRec.online) continue;
        if (liveAgeMs > PRESENCE_TTL_MS) continue;
        if (!rooms.some((r) => r.id === presRec.roomId)) continue;
        if (!presenceByRoom.has(presRec.roomId)) presenceByRoom.set(presRec.roomId, []);
        presenceByRoom.get(presRec.roomId).push(presRec);
      }
      if (myGuid && this.showGameActivity && this.currentGame && this.currentGame.name) {
        const gid = String(this.currentGame.id || "game");
        gameByGuid.set(myGuid, { id: gid, n: String(this.currentGame.name).slice(0, 48), icon: this.currentGame.icon || this.gameIconsById.get(gid) || gameIcons.get(gid) || null });
      } else if (myGuid && !this.showGameActivity) {
        gameByGuid.delete(myGuid);
      }

      // Ensure local user always shows in activeRoomId immediately even before server echo arrives
      if (myGuid && this.voiceChannelId === chatId && this.activeRoomId && rooms.some((r) => r.id === this.activeRoomId)) {
        const list = presenceByRoom.get(this.activeRoomId) || [];
        const existingIdx = list.findIndex((x) => x.guid === myGuid);
        const myRec = {
          guid: myGuid,
          online: true,
          status: NS.Api._myManualStatus || "online",
          roomId: this.activeRoomId,
          muted: this.selfMuted || !!serverMuted[myGuid],
          serverMuted: !!serverMuted[myGuid],
          deafened: this.selfDeafened,
          cam: this.selfCamera,
          voiceFx: this.getEffectiveVoiceEffect(),
          voiceProfile: (this.audioPrefs && this.audioPrefs.voiceProfile) || "standard",
          stream: this.selfStreaming || !!this.selfHdStream,
          hdStream: (this.selfStreamMode === "hd" && this.selfHdStream) ? this.selfHdStream : null,
          game: (this.showGameActivity && this.currentGame && this.currentGame.name)
            ? { id: String(this.currentGame.id || "game"), n: String(this.currentGame.name).slice(0, 48), icon: this.currentGame.icon || this.gameIconsById.get(String(this.currentGame.id || "game")) || null }
            : null,
          speaking: this.selfSpeaking && !this.selfMuted && !this.selfDeafened && !serverMuted[myGuid],
          msgServerMs: serverNow,
          ts: Date.now()
        };
        if (existingIdx >= 0) list[existingIdx] = myRec;
        else list.push(myRec);
        presenceByRoom.set(this.activeRoomId, list);
      }

      const sortPresDesc = (arr) => arr.sort((a, b) => {
        const ca = getMsgCreatedMs(a), cb = getMsgCreatedMs(b);
        if (ca !== cb) return cb - ca;
        const sa = getMsgServerMs(a), sb = getMsgServerMs(b);
        if (sa !== sb) return sb - sa;
        return (b.version || 0) - (a.version || 0);
      });
      sortPresDesc(myOwnConsolePresMsgs);
      sortPresDesc(myOwnMainPresMsgs);
      const resolvedConsoleId = rawState.consoleChatId || linkedConId || null;
      if (resolvedConsoleId) {
        this._knownConsoleChatIds.add(resolvedConsoleId);
        this._consoleByMain.set(chatId, resolvedConsoleId);
      }
      const conChatObj = resolvedConsoleId ? ((st && st.chats && st.chats[resolvedConsoleId]) || NS.Api.extraChats.get(resolvedConsoleId)) : null;
      const conPinned = (conChatObj && conChatObj.pinned_messages) || [];
      let mainStateMsg = null, consoleStateMsg = null;
      for (const item of stateMsgs) {
        const isCreator = defaultAdmin ? (item.fromGuid === defaultAdmin) : isChannelAdminByChat(chat, item.fromGuid);
        if (!isCreator) continue;
        if (resolvedConsoleId && item.chatId === resolvedConsoleId) {
          if (!consoleStateMsg || conPinned.includes(item.msg.timestamp)) consoleStateMsg = item.msg;
        } else if (item.chatId === chatId) {
          if (!mainStateMsg || pinned.includes(item.msg.timestamp)) mainStateMsg = item.msg;
        }
      }
      const protoTarget = this.getProtocolChatId(chatId);
      const chosenMyPres = (resolvedConsoleId && protoTarget === resolvedConsoleId)
        ? (myOwnConsolePresMsgs[0] || null)
        : (myOwnMainPresMsgs[0] || myOwnConsolePresMsgs[0] || null);
      const rawActivities = Array.isArray(rawState.activities) ? rawState.activities.filter((x) => typeof x === "string" && x) : [];
      const features = {
        ...DEFAULT_CHANNEL_FEATURES,
        ...(rawState.features && typeof rawState.features === "object" ? rawState.features : {})
      };

      const memberSet = new Set();
      for (const g of (this.membersByChat.get(chatId) || [])) memberSet.add(g);
      if (chat && Array.isArray(chat.members)) {
        for (const g of chat.members) memberSet.add(g);
      }
      for (const occs of presenceByRoom.values()) {
        for (const o of occs) memberSet.add(o.guid);
      }
      if (defaultAdmin) memberSet.add(defaultAdmin);
      if (myGuid) memberSet.add(myGuid);

      const members = Array.from(memberSet);
      const subKey = members.slice().sort().join(",");
      if (subKey && subKey !== this._lastSubscribedOnlineKey) {
        this._lastSubscribedOnlineKey = subKey;
        NS.Api.subscribeOnline(members);
      }

      const cmdList = Array.isArray(rawState.cmds) ? rawState.cmds.slice(-8) : [];
      if (rawState.cmd && !cmdList.some((c) => c && c.seq === rawState.cmd.seq)) {
        cmdList.push(rawState.cmd);
      }

      const view = {
        chatId,
        chat,
        deleted: !!rawState.deleted,
        consoleChatId: resolvedConsoleId,
        consoleInviteHash: rawState.consoleInviteHash || null,
        activities: rawActivities,
        features,
        gameIcons,
        adminGuid: defaultAdmin,
        isAdmin: !!defaultAdmin && defaultAdmin === myGuid,
        isModer: isModUser(myGuid),
        stateMsg: consoleStateMsg || mainStateMsg || (chosenState ? chosenState.msg : null),
        mainStateMsg: mainStateMsg || null,
        consoleStateMsg: consoleStateMsg || null,
        myPresMsg: chosenMyPres,
        myMainPresMsg: myOwnMainPresMsgs[0] || null,
        icon: null,
        color: rawState.color || null,
        channelAvatar,
        customAvatars,
        avatarMsgs,
        rooms,
        nicks,
        serverMuted,
        customRoles,
        memberRoles,
        tipBlocked,
        banned,
        kicked: rawState.kicked && typeof rawState.kicked === "object" ? { ...rawState.kicked } : {},
        avRefs: rawState.avRefs && typeof rawState.avRefs === "object" ? { ...rawState.avRefs } : {},
        members,
        telecordPresence,
        presenceByRoom,
        gameByGuid,
        cmd: rawState.cmd || null,
        cmds: cmdList
      };

      this.channelCache.set(chatId, view);

      if (view.deleted) {
        this._enforceChannelDeleted(chatId, view);
        return view;
      }

      if (myGuid && view.banned[myGuid] && myGuid !== view.adminGuid) {
        this._enforceBan(chatId, view);
        return view;
      }

      if (myGuid && view.kicked[myGuid] && myGuid !== view.adminGuid) {
        const kRec = view.kicked[myGuid];
        const joinedAt = parseInt(localStorage.getItem("tc_joined_at_" + chatId) || "0", 10) || 0;
        if (kRec && kRec.seq && !this.executedSeqs.has(kRec.seq) && (!joinedAt || !kRec.at || kRec.at > joinedAt - 2000)) {
          const ms = kRec.sts || kRec.at || (chosenState ? getMsgServerMs(chosenState.msg) : 0);
          this._handleAdminCommand(chatId, { seq: kRec.seq, target: myGuid, type: "kick", ts: kRec.at || Date.now(), sts: kRec.sts }, ms);
          return view;
        }
      }

      if (this.voiceChannelId === chatId && this.activeRoomId) {
        this._syncVoiceFxRoomPeers(chatId, presenceByRoom, view);
      }

      // Peer stream start/stop sounds + peer room join/leave sounds & tips-style join banner
      try {
        if (this.voiceChannelId === chatId && this.activeRoomId) {
          const seedKey = chatId + "|" + this.activeRoomId;
          const roomOccs = presenceByRoom.get(this.activeRoomId) || [];
          const nowStreaming = new Set();
          const nowPeers = new Set();
          for (const o of roomOccs) {
            if (o && o.guid && o.guid !== myGuid) {
              nowPeers.add(o.guid);
              if (o.stream) nowStreaming.add(o.guid);
            }
          }
          const allowNotif = this.shouldPlayChannelNotif(chatId);

          const prevStream = this._roomStreamPeers instanceof Set ? this._roomStreamPeers : new Set();
          if (this._roomStreamSeedKey === seedKey && allowNotif) {
            let started = false, stopped = false;
            for (const g of nowStreaming) if (!prevStream.has(g) && !this.isUserLocallyMuted(g)) started = true;
            for (const g of prevStream) if (!nowStreaming.has(g)) stopped = true;
            if (started && NS.Sounds && NS.Sounds.streamStart) NS.Sounds.streamStart();
            else if (stopped && NS.Sounds && NS.Sounds.streamStop) NS.Sounds.streamStop();
          }
          this._roomStreamSeedKey = seedKey;
          this._roomStreamPeers = nowStreaming;

          const prevPeers = this._roomPeersSet instanceof Set ? this._roomPeersSet : new Set();
          if (this._roomPeersSeedKey === seedKey) {
            const curRm = rooms.find((r) => r.id === this.activeRoomId);
            const curRmName = (curRm && curRm.name) || "Комната";
            let anyJoined = false;
            let anyLeft = false;
            for (const g of nowPeers) {
              if (!prevPeers.has(g)) {
                anyJoined = true;
                if (allowNotif && NS.UI && typeof NS.UI.showRoomJoinBanner === "function") {
                  NS.UI.showRoomJoinBanner(chatId, g, curRmName);
                }
              }
            }
            for (const g of prevPeers) {
              if (!nowPeers.has(g)) anyLeft = true;
            }
            if (allowNotif) {
              if (anyJoined && NS.Sounds && NS.Sounds.join) NS.Sounds.join();
              else if (anyLeft && NS.Sounds && NS.Sounds.leave) NS.Sounds.leave();
            }
          }
          this._roomPeersSeedKey = seedKey;
          this._roomPeersSet = nowPeers;
        } else if (!this.activeRoomId && (this._roomStreamSeedKey || this._roomPeersSeedKey)) {
          this._roomStreamSeedKey = "";
          this._roomStreamPeers = new Set();
          this._roomPeersSeedKey = "";
          this._roomPeersSet = new Set();
        }
      } catch (_) {}

      if (this.voiceChannelId === chatId && this.activeRoomId) {
        const occList = presenceByRoom.get(this.activeRoomId) || [];
        if (this.watchingHdStream) {
          const sOcc = occList.find((o) => o.guid === this.watchingHdStream.streamerGuid);
          if (sOcc && sOcc.hdStream && sOcc.hdStream.id === this.watchingHdStream.id) {
            this._watchMissingStreak = 0;
          } else {
            const vp = NS.HdRtc && NS.HdRtc.viewingPeer;
            const liveIce = !!(vp && (vp.iceConnectionState === "connected" || vp.iceConnectionState === "completed"));
            const maxMiss = liveIce ? 4 : 2;
            this._watchMissingStreak = (this._watchMissingStreak || 0) + 1;
            if (this._watchMissingStreak >= maxMiss) {
              this._watchMissingStreak = 0;
              this.stopWatchingHdStream(false);
            }
          }
        } else if (this.selfStreamMode !== "hd") {
          this._watchMissingStreak = 0;
          const peerHd = occList.find((o) => o.guid !== myGuid && o.hdStream && o.hdStream.id);
          if (peerHd && !this._dismissedHdIds.has(peerHd.hdStream.id)) {
            this.watchHdStream(peerHd.guid, peerHd.hdStream).catch(() => {});
          }
        }
      } else if (this.watchingHdStream) {
        this._watchMissingStreak = 0;
        this.stopWatchingHdStream(false);
      }

      if (this.voiceChannelId === chatId) {
        this._enforceServerMute(chatId, view);
      }

      if (chosenState && chosenState.fromGuid === view.adminGuid && cmdList.length > 0) {
        const stateMsgServerMs = getMsgServerMs(chosenState.msg);
        for (const c of cmdList) {
          if (!c) continue;
          const cmdMs = (typeof c.sts === "number" && c.sts > 1e11) ? c.sts : stateMsgServerMs;
          this._handleAdminCommand(chatId, c, cmdMs);
        }
      }

      if (cmdMsgs.length > 0) {
        cmdMsgs.sort((a, b) => (getMsgServerMs(a.msg) || a.data.sts || 0) - (getMsgServerMs(b.msg) || b.data.sts || 0));
        for (const cm of cmdMsgs) {
          const isAdm = cm.fromGuid === view.adminGuid;
          const isModMute = isModUser(cm.fromGuid) && (cm.data.type === "mute" || cm.data.type === "unmute") && cm.data.target !== view.adminGuid;
          if (!isAdm && !isModMute) continue;
          const cmdMs = getMsgServerMs(cm.msg) || cm.data.sts || 0;
          this._handleAdminCommand(chatId, cm.data, cmdMs);
        }
      }

      for (const mc of freshModMuteCmds) {
        this._handleAdminCommand(chatId, mc.cmd, mc.ms);
      }

      // Handle incoming Tips addressed to me
      if (view.features.allowTips !== false) {
        for (const tm of tipMsgs) {
          const d = tm.data;
          if (!d || d.to !== myGuid || !d.seq || this.executedSeqs.has("tip:" + d.seq)) continue;
          if (tipBlocked[tm.fromGuid]) continue;
          const msgMs = getMsgServerMs(tm.msg);
          if (msgMs > 0 && (serverNow - msgMs > 30000 || (this._bootServerMs && msgMs < this._bootServerMs - 10000))) continue;
          if (msgMs === 0 && d.ts && Math.abs(Date.now() - d.ts) > 30000) continue;

          this.executedSeqs.add("tip:" + d.seq);
          if (!this.isUserLocallyMuted(tm.fromGuid)) {
            NS.Sounds.playTip();
            const senderName = this.getDisplayName(chatId, tm.fromGuid);
            NS.UI && NS.UI.toast && NS.UI.toast(`🔔 ${senderName} типнул(а) вас!`, "info");
            NS.UI && NS.UI.pulseAvatar && NS.UI.pulseAvatar(tm.fromGuid);
          }
        }
      }

      // Handle incoming silent Pokes addressed to me
      if (view.features.allowPokes !== false) {
        for (const pm of pokeMsgs) {
          const d = pm.data;
          if (!d || d.to !== myGuid || !d.seq || this.executedSeqs.has("poke:" + d.seq)) continue;
          const msgMs = getMsgServerMs(pm.msg);
          if (msgMs > 0 && (serverNow - msgMs > 30000 || (this._bootServerMs && msgMs < this._bootServerMs - 10000))) continue;
          if (msgMs === 0 && d.ts && Math.abs(Date.now() - d.ts) > 30000) continue;

          this.executedSeqs.add("poke:" + d.seq);
          if (!this.pokePrefs.blockIncoming && !this.isUserLocallyMuted(pm.fromGuid)) {
            const senderName = this.getDisplayName(chatId, pm.fromGuid);
            NS.UI && NS.UI.showPokeFlash && NS.UI.showPokeFlash({
              fromGuid: pm.fromGuid,
              senderName,
              text: String(d.text || ""),
              emoji: String(d.emoji || "👉")
            });
          }
        }
      }

      // Handle Activity tabs messages (Whiteboard, Cinema, DJ)
      if (actMsgs.length > 0 && NS.Activities && typeof NS.Activities.ingestMessages === "function") {
        actMsgs.sort((a, b) => (getMsgServerMs(a.msg) || a.data.ts || 0) - (getMsgServerMs(b.msg) || b.data.ts || 0));
        NS.Activities.ingestMessages(chatId, actMsgs, view);
      }
      if (NS.Activities && typeof NS.Activities.syncRoomPlayback === "function") {
        try { NS.Activities.syncRoomPlayback(chatId); } catch (_) {}
      }

      // Handle WebRTC HD stream & Voice FX signaling (with chunked SDP reassembly)
      if (rtcMsgs.length > 0) {
        for (const [cid, rec] of this._rtcChunks.entries()) {
          if (Date.now() - rec.firstAt > 30000) this._rtcChunks.delete(cid);
        }
        const dispatchRtc = (fromGuid, d) => {
          if (!d || (d.to && d.to !== myGuid)) return;
          if (d.kind === "stream-thumb") {
            if (fromGuid && fromGuid !== myGuid && typeof d.thumb === "string" && d.thumb.startsWith("data:image/")) {
              if (!this.streamThumbs) this.streamThumbs = new Map();
              this.streamThumbs.set(fromGuid, { thumb: d.thumb, id: d.id || null, res: d.res || "", at: Date.now() });
              NS.UI && NS.UI.updateStreamsGalleryThumbs && NS.UI.updateStreamsGalleryThumbs();
            }
            return;
          }
          if (fromGuid !== myGuid) this._fastRtcUntil = Math.max(this._fastRtcUntil, Date.now() + 18000);
          if ((d.kind === "vfx" || d.kind === "whisper") && NS.VoiceFx) {
            NS.VoiceFx.handleSignal(chatId, fromGuid, d).catch(() => {});
          } else if (d.kind === "act" && NS.Activities && typeof NS.Activities.handleRtcSignal === "function") {
            NS.Activities.handleRtcSignal(chatId, fromGuid, d);
          } else if (NS.HdRtc) {
            NS.HdRtc.handleSignal(chatId, fromGuid, d).catch((err) => {
              console.warn("[Kimerra] RTC signal handle warning:", err);
            });
          }
        };
        for (const rm of rtcMsgs) {
          let d = rm.data;
          if (!d) continue;
          if (d.to && d.to !== myGuid) continue;
          const editTag = d.kind === "stream-thumb" ? `:${rm.msg.editTimestamp || rm.msg.version || 0}:${d.at || 0}` : "";
          const sigKey = "rtc:" + (rm.msg.messageId || rm.msg.timestamp) + ":" + (d._c ? `${d.cid}:${d.p}` : `${d.t || d.kind}:${d.id || ""}`) + editTag;
          if (this.executedSeqs.has(sigKey)) continue;
          const msgMs = getMsgServerMs(rm.msg);
          if (msgMs > 0 && (serverNow - msgMs > 25000 || (this._bootServerMs && msgMs < this._bootServerMs - 8000))) continue;
          this.executedSeqs.add(sigKey);

          if (d._c === 1 && d.cid && typeof d.p === "number" && typeof d.n === "number" && typeof d.d === "string") {
            let rec = this._rtcChunks.get(d.cid);
            if (!rec) {
              rec = { parts: new Map(), total: d.n, fromGuid: rm.fromGuid, firstAt: Date.now() };
              this._rtcChunks.set(d.cid, rec);
            }
            rec.parts.set(d.p, d.d);
            if (rec.parts.size >= rec.total) {
              this._rtcChunks.delete(d.cid);
              let joined = "";
              for (let i = 0; i < rec.total; i++) joined += rec.parts.get(i) || "";
              const full = safeJsonParse(joined);
              if (full && typeof full === "object") dispatchRtc(rec.fromGuid, full);
            }
          } else {
            dispatchRtc(rm.fromGuid, d);
          }
        }
      }

      return view;
    }

    getChannelView(chatId) {
      return this.channelCache.get(chatId) || this.parseChannel(chatId);
    }

    getDisplayName(chatId, guid) {
      if (!guid) return "Участник";
      const view = chatId ? this.channelCache.get(chatId) : null;
      if (view && view.nicks && view.nicks[guid]) return view.nicks[guid];
      const u = NS.Api.getUser(guid);
      return (u && (u.display_name || u.public_name || u.nickname)) || "Участник";
    }

    getMemberAvatarUrl(chatId, guid) {
      if (!guid) return null;
      const view = chatId ? this.channelCache.get(chatId) : null;
      if (view && view.customAvatars && view.customAvatars[guid]) {
        return view.customAvatars[guid];
      }
      return NS.Api.getAvatarUrl(NS.Api.getUser(guid));
    }

    getGameIcon(chatId, gameId) {
      if (!gameId) return null;
      const k = String(gameId);
      const view = chatId ? this.channelCache.get(chatId) : null;
      if (view && view.gameIcons && view.gameIcons.has(k)) return view.gameIcons.get(k);
      return this.gameIconsById.get(k) || null;
    }

    getMemberGame(chatId, guid) {
      if (!guid) return null;
      if (guid === NS.Api.getMyGuid()) {
        if (!this.showGameActivity || !this.currentGame || !this.currentGame.name) return null;
        const gid = String(this.currentGame.id || "game");
        return { id: gid, n: String(this.currentGame.name), icon: this.currentGame.icon || this.getGameIcon(chatId, gid) };
      }
      const view = chatId ? this.channelCache.get(chatId) : null;
      if (view && view.gameByGuid && view.gameByGuid.has(guid)) {
        const g = view.gameByGuid.get(guid);
        return g ? { ...g, icon: g.icon || this.getGameIcon(chatId, g.id) } : null;
      }
      const prev = this._latestPresenceByGuid.get(guid);
      return (prev && prev.online && prev.game && prev.game.n)
        ? { ...prev.game, icon: prev.game.icon || this.getGameIcon(chatId, prev.game.id) }
        : null;
    }

    async refreshGameActivity(forcePublish = false) {
      if (!this.showGameActivity) {
        const had = !!this.currentGame;
        this.currentGame = null;
        if (had || forcePublish) {
          const ch = this.voiceChannelId || this.activeChannelId;
          if (ch) this.publishPresence(ch, !this.activeRoomId, false).catch(() => {});
          this.emit();
        }
        return null;
      }
      const res = await NS.Api.nativeGameActivity().catch(() => null);
      const gIcon = (res && typeof res.icon === "string" && res.icon.startsWith("data:image/")) ? res.icon : null;
      const next = (res && res.ok && res.active && res.name)
        ? { id: String(res.id || "game"), name: String(res.name).slice(0, 48), exe: String(res.exe || ""), icon: gIcon }
        : null;
      if (next && next.icon) {
        this.gameIconsById.set(next.id, next.icon);
      }
      const prevKey = this.currentGame ? `${this.currentGame.id}:${this.currentGame.name}:${!!this.currentGame.icon}` : "";
      const nextKey = next ? `${next.id}:${next.name}:${!!next.icon}` : "";
      this.currentGame = next;
      const ch = this.voiceChannelId || this.activeChannelId;
      if (next && next.icon && ch) {
        const view = this.channelCache.get(ch);
        const pubKey = `${ch}:${next.id}`;
        if (next.icon.length <= 3600 && !(view && view.gameIcons && view.gameIcons.has(next.id)) && !this._publishedGameIcons.has(pubKey)) {
          this._publishedGameIcons.add(pubKey);
          this._sendProtocolMessage(ch, GICON_PREFIX + JSON.stringify({ v: 1, id: next.id, data: next.icon }), 60000).catch(() => {});
        }
      }
      if (prevKey !== nextKey || forcePublish) {
        if (ch) this.publishPresence(ch, !this.activeRoomId, false).catch(() => {});
        this.emit();
      }
      return next;
    }

    async setShowGameActivity(flag) {
      this.showGameActivity = !!flag;
      localStorage.setItem("tc_show_game_activity", this.showGameActivity ? "1" : "0");
      if (!this.showGameActivity) {
        this.currentGame = null;
        const ch = this.voiceChannelId || this.activeChannelId;
        if (ch) await this.publishPresence(ch, !this.activeRoomId, false).catch(() => {});
        this.emit();
      } else {
        await this.refreshGameActivity(true);
      }
    }

    getChannelAvatarUrl(chatId) {
      if (!chatId) return null;
      const st = NS.Api.getState();
      const storeChat = st && st.chats && st.chats[chatId];
      const extraChat = NS.Api.extraChats.get(chatId);
      let chat = storeChat || extraChat;
      if (storeChat && extraChat) {
        chat = (extraChat.version || 0) > (storeChat.version || 0) ? extraChat : storeChat;
      }
      return NS.Api.getAvatarUrl(chat, "middle");
    }

    async _commitAvatarMessage(chatId, targetKey, dataUrl) {
      const view = this.getChannelView(chatId);
      const myGuid = NS.Api.getMyGuid();
      const isModAllowed = targetKey !== "channel" && targetKey !== view.adminGuid && this.isModerator(chatId, myGuid);
      if (!view.isAdmin && view.adminGuid && view.adminGuid !== myGuid && !isModAllowed) {
        throw new Error("Недостаточно прав для смены аватарки");
      }
      const protoChatId = this.getProtocolChatId(chatId);
      const payload = { v: 1, target: targetKey, data: dataUrl || null };
      const text = AVATAR_PREFIX + JSON.stringify(payload);
      const existing = view.avatarMsgs && view.avatarMsgs.get(targetKey);
      let res = null;
      if (existing && existing.timestamp && existing.chatId === protoChatId) {
        try {
          res = await NS.Api.editSilentMessage(protoChatId, existing, text);
        } catch {
          res = await NS.Api.sendSilentMessage(protoChatId, text);
        }
      } else {
        res = await NS.Api.sendSilentMessage(protoChatId, text);
      }
      if (res && res.timestamp) {
        this._upsertFetchedMessages(protoChatId, [{
          chatId: protoChatId,
          messageId: res.messageId,
          timestamp: res.timestamp,
          editTimestamp: Math.floor(NS.Api.getServerNowMs() * 1000),
          version: res.version || 1,
          from: { guid: myGuid },
          type: "plain",
          data: { text: { message_text: text } }
        }]);
        if (view.isAdmin || !view.adminGuid || view.adminGuid === myGuid) {
          await this._commitState(chatId, (s) => {
            if (!s.avRefs || typeof s.avRefs !== "object") s.avRefs = {};
            if (dataUrl) s.avRefs[targetKey] = res.timestamp;
            else delete s.avRefs[targetKey];
          }).catch(() => {});
        }
      }
      const h = await NS.Api.fetchChatHistory(protoChatId, 40);
      if (h && h.messages) this._upsertFetchedMessages(protoChatId, h.messages);
      this.parseChannel(chatId);
      if (NS.UI && NS.UI.rescanChatDom) NS.UI.rescanChatDom();
      this.emit();
    }

    getMemberRole(chatId, guid) {
      const view = chatId ? this.channelCache.get(chatId) : null;
      if (!view || !guid) return { type: "member", id: null, label: "Участник", color: null };
      if (guid === view.adminGuid) {
        return { type: "admin", id: "admin", label: "Админ", color: "#f0b232" };
      }
      const rid = view.memberRoles && view.memberRoles[guid];
      if (!rid) return { type: "member", id: null, label: "Участник", color: null };
      if (rid === "moder") {
        return { type: "moder", id: "moder", label: "Модер", color: "#5865f2" };
      }
      const cr = Array.isArray(view.customRoles) ? view.customRoles.find((x) => x.id === rid) : null;
      if (cr) {
        return { type: "custom", id: cr.id, label: cr.name, color: cr.color || "#23a55a" };
      }
      return { type: "member", id: null, label: "Участник", color: null };
    }

    isModerator(chatId, guid) {
      const view = chatId ? this.channelCache.get(chatId) : null;
      return !!(view && guid && view.memberRoles && view.memberRoles[guid] === "moder");
    }

    canModerateTarget(chatId, actorGuid, targetGuid) {
      const view = chatId ? this.channelCache.get(chatId) : null;
      if (!view || !actorGuid || !targetGuid) return false;
      if (actorGuid === view.adminGuid) return true;
      return this.isModerator(chatId, actorGuid) && targetGuid !== view.adminGuid;
    }

    async _sendModAction(chatId, targetGuid, action, value = null) {
      const seq = Date.now() + Math.floor(Math.random() * 100);
      const sts = Math.round(NS.Api.getServerNowMs());
      const myGuid = NS.Api.getMyGuid();
      const protoChatId = this.getProtocolChatId(chatId);
      const text = MOD_PREFIX + JSON.stringify({ v: 1, seq, ts: Date.now(), sts, target: targetGuid, action, value });
      this._fastRtcUntil = Date.now() + 8000;
      const res = await this._sendProtocolMessage(chatId, text, 25000);
      if (res && res.timestamp) {
        this._upsertFetchedMessages(protoChatId, [{
          chatId: protoChatId,
          messageId: res.messageId,
          timestamp: res.timestamp,
          version: res.version || 1,
          from: { guid: myGuid },
          type: "plain",
          data: { text: { message_text: text } }
        }]);
        this.parseChannel(chatId);
        this.emit();
      }
    }

    async createCustomRole(chatId, name, color = "#23a55a") {
      const clean = String(name || "").trim().slice(0, 24);
      if (!clean) throw new Error("Введите название роли");
      const role = { id: "cr-" + Math.random().toString(36).slice(2, 8), name: clean, color: color || "#23a55a" };
      await this._commitState(chatId, (s) => {
        if (!Array.isArray(s.customRoles)) s.customRoles = [];
        s.customRoles.push(role);
      });
      return role;
    }

    async deleteCustomRole(chatId, roleId) {
      await this._commitState(chatId, (s) => {
        s.customRoles = (s.customRoles || []).filter((r) => r.id !== roleId);
        if (s.memberRoles) {
          for (const [g, rid] of Object.entries(s.memberRoles)) {
            if (rid === roleId) delete s.memberRoles[g];
          }
        }
      });
    }

    async assignMemberRole(chatId, targetGuid, roleIdOrNull) {
      await this._commitState(chatId, (s) => {
        if (!s.memberRoles || typeof s.memberRoles !== "object") s.memberRoles = {};
        if (roleIdOrNull) s.memberRoles[targetGuid] = roleIdOrNull;
        else delete s.memberRoles[targetGuid];
      });
    }

    async setTipBlocked(chatId, targetGuid, blocked) {
      await this._commitState(chatId, (s) => {
        if (!s.tipBlocked || typeof s.tipBlocked !== "object") s.tipBlocked = {};
        if (blocked) s.tipBlocked[targetGuid] = true;
        else delete s.tipBlocked[targetGuid];
      });
    }

    async _sendEphemeralMessage(chatId, text, ttlMs = 10000) {
      const res = await NS.Api.sendSilentMessage(chatId, text);
      if (res && res.timestamp) {
        setTimeout(() => {
          NS.Api.deleteSilentMessage(chatId, res).catch(() => {});
        }, ttlMs);
      }
      return res;
    }

    getChannelFeatures(chatId) {
      const view = chatId ? this.channelCache.get(chatId) : null;
      return {
        ...DEFAULT_CHANNEL_FEATURES,
        ...(view && view.features && typeof view.features === "object" ? view.features : {})
      };
    }

    async setChannelFeatures(chatId, patch, activities = null) {
      if (!chatId) return;
      const cleanActs = Array.isArray(activities)
        ? Array.from(new Set(activities.map((x) => String(x || "").trim()).filter(Boolean)))
        : null;
      await this._commitState(chatId, (s) => {
        s.features = {
          ...DEFAULT_CHANNEL_FEATURES,
          ...(s.features && typeof s.features === "object" ? s.features : {}),
          ...(patch && typeof patch === "object" ? patch : {})
        };
        if (cleanActs !== null) {
          s.activities = cleanActs;
        }
      });
      if (cleanActs !== null && NS.Activities && typeof NS.Activities.stopChannelMedia === "function") {
        if (!cleanActs.includes("cinema") && !cleanActs.includes("dj")) {
          NS.Activities.stopChannelMedia(chatId);
        }
      }
      if (patch && patch.allowWhisper === false && this.activeWhisperGuid && (this.voiceChannelId === chatId || this.activeChannelId === chatId)) {
        this.stopWhisper().catch(() => {});
      }
    }

    isChannelNotifsMuted(chatId) {
      return !!(chatId && this.mutedChannelNotifs && this.mutedChannelNotifs[chatId]);
    }

    toggleChannelNotifsMuted(chatId, forceVal = null) {
      if (!chatId) return false;
      const next = forceVal === null ? !this.isChannelNotifsMuted(chatId) : !!forceVal;
      if (next) this.mutedChannelNotifs[chatId] = true;
      else delete this.mutedChannelNotifs[chatId];
      try { localStorage.setItem("tc_muted_ch_notifs_v1", JSON.stringify(this.mutedChannelNotifs)); } catch {}
      this.emit();
      return next;
    }

    shouldPlayChannelNotif(chatId = null) {
      if (this.selfDeafened) return false;
      const cid = chatId || this.voiceChannelId || this.activeChannelId;
      if (!cid) return true;
      if (this.getChannelFeatures(cid).allowNotifications === false) return false;
      if (this.isChannelNotifsMuted(cid)) return false;
      return true;
    }

    async sendTip(chatId, targetGuid) {
      const view = this.getChannelView(chatId);
      const myGuid = NS.Api.getMyGuid();
      if (!myGuid || !targetGuid || targetGuid === myGuid) return;
      if (this.getChannelFeatures(chatId).allowTips === false) {
        throw new Error("Типы отключены в настройках канала");
      }
      if (view.tipBlocked && view.tipBlocked[myGuid]) {
        throw new Error("Администратор ограничил вам возможность типать");
      }
      const lastAt = this._lastTipSentAt.get(targetGuid) || 0;
      if (Date.now() - lastAt < 3000) {
        throw new Error("Подождите пару секунд перед следующим Типом");
      }
      this._lastTipSentAt.set(targetGuid, Date.now());
      const seq = Date.now() + Math.floor(Math.random() * 100);
      const text = TIP_PREFIX + JSON.stringify({ v: 1, seq, ts: Date.now(), from: myGuid, to: targetGuid });
      await this._sendProtocolMessage(chatId, text, 15000, true);
    }

    async sendPoke(chatId, targetGuid, overrideText = null, overrideEmoji = null) {
      const myGuid = NS.Api.getMyGuid();
      if (!myGuid || !targetGuid || targetGuid === myGuid) return;
      if (this.getChannelFeatures(chatId).allowPokes === false) {
        throw new Error("Тычки отключены в настройках канала");
      }
      const lastAt = this._lastPokeSentAt.get(targetGuid) || 0;
      if (Date.now() - lastAt < 2000) {
        throw new Error("Подождите пару секунд перед следующей тычкой");
      }
      this._lastPokeSentAt.set(targetGuid, Date.now());
      const seq = Date.now() + Math.floor(Math.random() * 100);
      const pTxt = String(overrideText !== null ? overrideText : (this.pokePrefs.text || "")).trim().slice(0, 64);
      const pEmo = String(overrideEmoji !== null ? overrideEmoji : (this.pokePrefs.emoji || "👉")).trim().slice(0, 8);
      const text = POKE_PREFIX + JSON.stringify({ v: 1, seq, ts: Date.now(), from: myGuid, to: targetGuid, text: pTxt, emoji: pEmo });
      await this._sendProtocolMessage(chatId, text, 15000, true);
    }

    updatePokePrefs(patch) {
      this.pokePrefs = { ...this.pokePrefs, ...(patch || {}) };
      try { localStorage.setItem("tc_poke_prefs_v1", JSON.stringify(this.pokePrefs)); } catch {}
      this.emit();
    }

    async sendActivityMessage(chatId, payloadObj) {
      if (!chatId || !payloadObj) return null;
      const myGuid = NS.Api.getMyGuid();
      const packet = { v: 1, from: myGuid, ts: Date.now(), ...payloadObj };
      const text = ACT_PREFIX + JSON.stringify(packet);
      const protoChatId = this.getProtocolChatId(chatId);
      const isEphemeralAct = payloadObj.a === "danmaku" || payloadObj.a === "cursor";
      const res = await this._sendProtocolMessage(chatId, text, 18000, isEphemeralAct);
      if (res && res.timestamp) {
        this._upsertFetchedMessages(protoChatId, [{
          chatId: protoChatId,
          messageId: res.messageId,
          timestamp: res.timestamp,
          version: res.version || 1,
          from: { guid: myGuid },
          type: "plain",
          data: { text: { message_text: text } }
        }]);
      }
      return res;
    }

    async setChannelActivities(chatId, activities) {
      const clean = Array.isArray(activities)
        ? Array.from(new Set(activities.map((x) => String(x || "").trim()).filter(Boolean)))
        : [];
      await this._commitState(chatId, (s) => {
        s.activities = clean;
      });
    }

    async setChannelAvatar(chatId, srcOrFile) {
      const view = this.getChannelView(chatId);
      const myGuid = NS.Api.getMyGuid();
      if (!view.isAdmin && view.adminGuid && view.adminGuid !== myGuid) {
        throw new Error("Только администратор может менять аватарку канала");
      }
      if (!srcOrFile) {
        await NS.Api.removeChatAvatar(chatId);
      } else {
        const blob = await NS.Api.prepareSquareBlob(srcOrFile, 512);
        await NS.Api.uploadChatAvatar(chatId, blob);
      }
      if (view.icon) {
        await this._commitState(chatId, (s) => { s.icon = undefined; }).catch(() => {});
      }
      this.parseChannel(chatId);
      this.emit();
    }

    async setMemberAvatar(chatId, targetGuid, srcOrFile) {
      if (!targetGuid) return;
      if (!srcOrFile) {
        await this._commitAvatarMessage(chatId, targetGuid, null);
        return;
      }
      const dataUrl = await NS.Api.prepareAvatarDataUrl(srcOrFile, 96, 3500);
      await this._commitAvatarMessage(chatId, targetGuid, dataUrl);
    }

    async _commitState(chatId, mutator) {
      const view = this.getChannelView(chatId);
      const myGuid = NS.Api.getMyGuid();
      if (!view.isAdmin && view.adminGuid && view.adminGuid !== myGuid) {
        throw new Error("Только администратор канала может менять настройки");
      }
      const next = {
        v: 1,
        creator: view.adminGuid || myGuid,
        admin: view.adminGuid || myGuid,
        consoleChatId: view.consoleChatId || undefined,
        consoleInviteHash: view.consoleInviteHash || undefined,
        activities: Array.isArray(view.activities) ? view.activities.slice(0, 12) : [],
        features: { ...DEFAULT_CHANNEL_FEATURES, ...(view.features && typeof view.features === "object" ? view.features : {}) },
        icon: undefined,
        color: view.color || undefined,
        rooms: view.rooms.slice(0, MAX_ROOMS),
        nicks: { ...view.nicks },
        serverMuted: { ...(view.serverMuted || {}) },
        customRoles: Array.isArray(view.customRoles) ? view.customRoles.slice(0, 16) : [],
        memberRoles: { ...(view.memberRoles || {}) },
        tipBlocked: { ...(view.tipBlocked || {}) },
        banned: { ...(view.banned || {}) },
        kicked: { ...(view.kicked || {}) },
        avRefs: { ...(view.avRefs || {}) },
        cmds: Array.isArray(view.cmds) ? view.cmds.slice(-8) : [],
        cmd: view.cmd || undefined
      };
      mutator(next);
      next.rooms = (next.rooms || []).slice(0, MAX_ROOMS);
      if (Array.isArray(next.cmds)) next.cmds = next.cmds.slice(-8);

      const text = STATE_PREFIX + JSON.stringify(next);
      const conId = next.consoleChatId || view.consoleChatId || this._consoleByMain.get(chatId) || null;
      const protoTarget = conId && this.getProtocolChatId(chatId) === conId ? conId : chatId;

      const upsertAndRefresh = async (targetCid, msgObj, needPin) => {
        if (!msgObj || !msgObj.timestamp) return;
        this._upsertFetchedMessages(targetCid, [{
          chatId: targetCid,
          messageId: msgObj.messageId,
          timestamp: msgObj.timestamp,
          version: msgObj.version || 1,
          from: { guid: myGuid },
          type: "plain",
          data: { text: { message_text: text } }
        }]);
        if (needPin) await NS.Api.pinMessage(targetCid, msgObj.timestamp).catch(() => {});
      };

      if (protoTarget !== chatId) {
        // Primary state lives in Shadow Console Chat
        let conWritten = false;
        if (view.consoleStateMsg && view.consoleStateMsg.timestamp) {
          try {
            const edited = await NS.Api.editSilentMessage(protoTarget, view.consoleStateMsg, text);
            await upsertAndRefresh(protoTarget, edited, false);
            conWritten = true;
          } catch {}
        }
        if (!conWritten) {
          const sent = await NS.Api.sendSilentMessage(protoTarget, text);
          await upsertAndRefresh(protoTarget, sent, true);
        }
        // Keep main pinned state in sync via in-place edit only so legacy v1.0.7 users & new invitees stay synced without extra messages
        if (view.mainStateMsg && view.mainStateMsg.timestamp) {
          try {
            const edMain = await NS.Api.editSilentMessage(chatId, view.mainStateMsg, text);
            await upsertAndRefresh(chatId, edMain, false);
          } catch {}
        } else {
          try {
            const sentMain = await NS.Api.sendSilentMessage(chatId, text);
            await upsertAndRefresh(chatId, sentMain, true);
          } catch {}
        }
        const hCon = await NS.Api.fetchChatHistory(protoTarget, 40).catch(() => null);
        if (hCon && hCon.messages) this._upsertFetchedMessages(protoTarget, hCon.messages);
        this.parseChannel(chatId);
        this.emit();
        return;
      }

      if (view.stateMsg && view.stateMsg.timestamp) {
        try {
          const edited = await NS.Api.editSilentMessage(chatId, view.stateMsg, text);
          await upsertAndRefresh(chatId, edited, false);
          const h = await NS.Api.fetchChatHistory(chatId, 40);
          if (h && h.messages) this._upsertFetchedMessages(chatId, h.messages);
          this.parseChannel(chatId);
          this.emit();
          return;
        } catch (err) {
          console.warn("[TeleCord] edit state failed, posting fresh:", err);
        }
      }
      const sent = await NS.Api.sendSilentMessage(chatId, text);
      await upsertAndRefresh(chatId, sent, true);
      const h2 = await NS.Api.fetchChatHistory(chatId, 40);
      if (h2 && h2.messages) this._upsertFetchedMessages(chatId, h2.messages);
      this.parseChannel(chatId);
      this.emit();
    }

    async createRoom(chatId, roomName, icon = "") {
      const view = this.getChannelView(chatId);
      if (!view.isAdmin) throw new Error("Только администратор может создавать комнаты");
      if (view.rooms.length >= MAX_ROOMS) {
        throw new Error(`Достигнут лимит: максимум ${MAX_ROOMS} комнат в канале`);
      }
      const conf = await NS.Api.createRoomConference(chatId);
      const room = {
        id: "r-" + Math.random().toString(36).slice(2, 8),
        name: (roomName || `Комната ${view.rooms.length + 1}`).trim().slice(0, 40),
        icon: sanitizeEmojiIcon(icon),
        url: conf.url,
        createdAt: Date.now()
      };
      await this._commitState(chatId, (s) => {
        if (s.rooms.length >= MAX_ROOMS) throw new Error(`Максимум ${MAX_ROOMS} комнат`);
        s.rooms.push(room);
      });
      return room;
    }

    async renameRoom(chatId, roomId, newName, icon) {
      await this._commitState(chatId, (s) => {
        const r = s.rooms.find((x) => x.id === roomId);
        if (r) {
          if (typeof newName === "string" && newName.trim()) r.name = newName.trim().slice(0, 40);
          if (icon !== undefined) r.icon = sanitizeEmojiIcon(icon);
        }
      });
    }

    async setRoomIcon(chatId, roomId, icon) {
      await this._commitState(chatId, (s) => {
        const r = s.rooms.find((x) => x.id === roomId);
        if (r) r.icon = sanitizeEmojiIcon(icon);
      });
    }

    async deleteRoom(chatId, roomId) {
      await this._commitState(chatId, (s) => {
        s.rooms = s.rooms.filter((x) => x.id !== roomId);
      });
      if (this.voiceChannelId === chatId && this.activeRoomId === roomId) {
        await this.leaveRoom();
      }
    }

    async updateChannelStyle(chatId, { name, description, color }) {
      const view = this.getChannelView(chatId);
      const nameChanged = typeof name === "string" && name.trim() && view.chat && view.chat.name !== name.trim();
      const descChanged = typeof description === "string" && view.chat && view.chat.description !== description;
      if (nameChanged || descChanged) {
        await NS.Api.setChatInfo(chatId, nameChanged ? name.trim() : undefined, descChanged ? description : undefined);
        if (nameChanged && view.consoleChatId) {
          NS.Api.setChatInfo(view.consoleChatId, `${name.trim()} console`, undefined).catch(() => {});
        }
      }
      await this._commitState(chatId, (s) => {
        s.icon = undefined;
        if (color !== undefined) s.color = color || undefined;
      });
    }

    async setMemberNickname(chatId, targetGuid, nickname) {
      const view = this.getChannelView(chatId);
      const myGuid = NS.Api.getMyGuid();
      if (!view.isAdmin && this.isModerator(chatId, myGuid) && targetGuid !== view.adminGuid) {
        await this._sendModAction(chatId, targetGuid, "nick", (nickname || "").trim().slice(0, 32));
        return;
      }
      await this._commitState(chatId, (s) => {
        const clean = (nickname || "").trim().slice(0, 32);
        if (clean) s.nicks[targetGuid] = clean;
        else delete s.nicks[targetGuid];
      });
    }

    async sendModerationCommand(chatId, targetGuid, type, extra = {}) {
      const view = this.getChannelView(chatId);
      const myGuid = NS.Api.getMyGuid();
      if (!view.isAdmin && this.isModerator(chatId, myGuid) && (type === "mute" || type === "unmute") && targetGuid !== view.adminGuid) {
        await this._sendModAction(chatId, targetGuid, type, null);
        return;
      }
      const seq = Date.now() + Math.floor(Math.random() * 100);
      const sts = Math.round(NS.Api.getServerNowMs());
      const cmdObj = { seq, target: targetGuid, type, ts: Date.now(), sts, ...extra };
      await this._commitState(chatId, (s) => {
        s.cmd = cmdObj;
        s.cmds = [...(Array.isArray(s.cmds) ? s.cmds : []), cmdObj].slice(-8);
        if (!s.serverMuted || typeof s.serverMuted !== "object") s.serverMuted = {};
        if (!s.kicked || typeof s.kicked !== "object") s.kicked = {};
        if (type === "mute") {
          s.serverMuted[targetGuid] = true;
        } else if (type === "unmute") {
          delete s.serverMuted[targetGuid];
        } else if (type === "kick") {
          // Preserve serverMuted[targetGuid] on channel so rejoining cannot bypass a server mute!
          s.kicked[targetGuid] = { seq, at: Date.now(), sts };
        }
      });
      this._fastRtcUntil = Date.now() + 8000;
      await this._sendProtocolMessage(chatId, CMD_PREFIX + JSON.stringify(cmdObj), 25000, true).catch(() => {});
      // Kick uses client-side voluntary exit so the user can rejoin later without hitting Yandex 403 blacklist
      if (type === "ban") {
        try {
          await NS.Api.kickMemberFromChat(chatId, targetGuid);
          if (view.consoleChatId) {
            NS.Api.kickMemberFromChat(view.consoleChatId, targetGuid).catch(() => {});
          }
          const users = await NS.Api.fetchChatMembers(chatId);
          if (Array.isArray(users) && users.length > 0) {
            this.membersByChat.set(chatId, users.map((u) => u && u.guid).filter(Boolean));
          }
          this.parseChannel(chatId);
          this.emit();
        } catch (err) {
          console.warn("[Kimerra] kickMemberFromChat warning:", err);
        }
      } else if (type === "kick") {
        setTimeout(() => {
          NS.Api.fetchChatMembers(chatId).then((users) => {
            if (Array.isArray(users) && users.length > 0) {
              this.membersByChat.set(chatId, users.map((u) => u && u.guid).filter(Boolean));
              this.parseChannel(chatId);
              this.emit();
            }
          }).catch(() => {});
        }, 1200);
      }
    }

    async banMember(chatId, targetGuid) {
      const view = this.getChannelView(chatId);
      const myGuid = NS.Api.getMyGuid();
      if (!view.isAdmin || !targetGuid || targetGuid === myGuid || targetGuid === view.adminGuid) {
        throw new Error("Недостаточно прав для бана");
      }
      const dName = this.getDisplayName(chatId, targetGuid);
      const seq = Date.now() + Math.floor(Math.random() * 100);
      const cmdObj = { seq, target: targetGuid, type: "ban", ts: Date.now() };
      await this._commitState(chatId, (s) => {
        if (!s.banned || typeof s.banned !== "object") s.banned = {};
        s.banned[targetGuid] = { name: dName, at: Date.now(), by: myGuid };
        if (s.memberRoles) delete s.memberRoles[targetGuid];
        if (s.serverMuted) delete s.serverMuted[targetGuid];
        s.cmd = cmdObj;
        s.cmds = [...(Array.isArray(s.cmds) ? s.cmds : []), cmdObj].slice(-8);
      });
      try {
        await NS.Api.kickMemberFromChat(chatId, targetGuid);
        const users = await NS.Api.fetchChatMembers(chatId);
        if (Array.isArray(users) && users.length > 0) {
          this.membersByChat.set(chatId, users.map((u) => u && u.guid).filter(Boolean));
        }
      } catch (err) {
        console.warn("[Kimerra] kickMemberFromChat on ban warning:", err);
      }
      this.parseChannel(chatId);
      this.emit();
    }

    async unbanMember(chatId, targetGuid) {
      const view = this.getChannelView(chatId);
      const myGuid = NS.Api.getMyGuid();
      if (!view.isAdmin || !targetGuid) {
        throw new Error("Недостаточно прав для разбана");
      }
      await this._commitState(chatId, (s) => {
        if (s.banned && typeof s.banned === "object") {
          delete s.banned[targetGuid];
        }
      });
      // Re-add member cleanly via Yandex API so server-side 403 blacklist is also lifted
      try {
        await NS.Api.addMemberToChat(chatId, targetGuid);
      } catch {}
      this.parseChannel(chatId);
      this.emit();
    }

    async _enforceBan(chatId, view) {
      if (this._banNotifiedChats.has(chatId)) return;
      this._banNotifiedChats.add(chatId);
      NS.Sounds.leave();
      NS.UI && NS.UI.toast && NS.UI.toast(`Вы заблокированы администратором канала «${(view.chat && view.chat.name) || "Канал"}»`, "error");
      if (this.voiceChannelId === chatId && this.activeRoomId) {
        await this.leaveRoom().catch(() => {});
      }
      await this.publishPresence(chatId, true, true).catch(() => {});
      try { await NS.Api.leaveChannel(chatId); } catch {}
      this._purgeLocalChannel(chatId);
      this.refreshAll();
    }

    async _enforceServerMute(chatId, view) {
      const myGuid = NS.Api.getMyGuid();
      const lockedMuted = !!(view && view.serverMuted && myGuid && view.serverMuted[myGuid]);
      const prev = this.selfServerMuted;
      this.selfServerMuted = lockedMuted;
      if (lockedMuted && this.voiceChannelId === chatId && this.activeRoomId) {
        if (NS.VoiceFx) NS.VoiceFx._closeOutgoingPeers();
        const changedMute = !this.selfMuted;
        if (changedMute) {
          this.selfMuted = true;
          this.selfSpeaking = false;
          this._lastLocalMuteAt = Date.now();
          this.publishPresence(chatId, false, false);
          this.emit();
        }
        await this._applyNativeMicMuted(true);
      } else if (prev && !lockedMuted && this.voiceChannelId === chatId) {
        this.emit();
      }
    }

    async _applyNativeMicMuted(wantMuted) {
      if (!this.activeRoomId) return;
      const targetMuted = !!wantMuted;
      this._vfxNativeMicMuted = targetMuted;
      this._nativeMicOpUntil = Date.now() + 2800;
      this._lastLocalMuteAt = Date.now();
      try {
        const st = await NS.Api.nativeStatus();
        if (st && st.ok && (st.micToggleOn === 0 || st.micToggleOn === 1)) {
          if ((st.micToggleOn === 1) === targetMuted) {
            this._nativeMicOpUntil = Date.now() + 700;
            return;
          }
        }
      } catch {}
      // Explicit absolute mute/unmute (never blind toggle) so VoiceFX switching can't leave the mic muted
      await NS.Api.nativeCallAction(targetMuted ? "mic_mute_on" : "mic_mute_off");
      for (let i = 0; i < 3; i++) {
        await new Promise((r) => setTimeout(r, 140));
        try {
          const st2 = await NS.Api.nativeStatus();
          if (!st2 || !st2.ok || (st2.micToggleOn !== 0 && st2.micToggleOn !== 1)) {
            this._nativeMicOpUntil = Date.now() + 700;
            return;
          }
          if ((st2.micToggleOn === 1) === targetMuted) {
            this._nativeMicOpUntil = Date.now() + 700;
            return;
          }
          if (i === 1) await NS.Api.nativeCallAction(targetMuted ? "mic_mute_on" : "mic_mute_off");
        } catch {
          this._nativeMicOpUntil = Date.now() + 700;
          return;
        }
      }
      this._nativeMicOpUntil = Date.now() + 700;
    }

    async _handleAdminCommand(chatId, cmd, msgServerMs = 0) {
      const myGuid = NS.Api.getMyGuid();
      if (!cmd || (cmd.target !== myGuid && !(cmd.type === "delete_channel" && cmd.target === "*"))) return;
      if (!cmd.seq || this.executedSeqs.has(cmd.seq)) return;

      const serverNow = NS.Api.getServerNowMs();
      if (msgServerMs > 0) {
        if (serverNow - msgServerMs > 90000) return;
        if (this._bootServerMs && msgServerMs < this._bootServerMs - 15000) return;
      } else if (cmd.ts && Math.abs(Date.now() - cmd.ts) > 90000) {
        return;
      }

      this.executedSeqs.add(cmd.seq);
      const arr = Array.from(this.executedSeqs).slice(-60);
      localStorage.setItem("tc_exec_seqs", JSON.stringify(arr));

      if (cmd.type === "delete_channel") {
        const view = this.channelCache.get(chatId);
        await this._enforceChannelDeleted(chatId, view);
        return;
      }
      if (cmd.type === "mute") {
        this.selfServerMuted = true;
        this.selfSpeaking = false;
        if (!this.selfMuted) {
          this.selfMuted = true;
          this._lastLocalMuteAt = Date.now();
          await this._applyNativeMicMuted(true);
        }
        this.publishPresence(chatId, !this.activeRoomId, false);
        NS.Sounds.mute();
        NS.UI && NS.UI.toast("Администратор заглушил вам микрофон", "warn");
        this.emit();
      } else if (cmd.type === "unmute") {
        this.selfServerMuted = false;
        if (this.selfMuted && !this.selfDeafened) {
          this.selfMuted = false;
          this._lastLocalMuteAt = Date.now();
          await this._applyNativeMicMuted(false);
        }
        this.publishPresence(chatId, !this.activeRoomId, false);
        NS.Sounds.unmute();
        NS.UI && NS.UI.toast("Администратор снял с вас серверный мьют", "success");
        this.emit();
      } else if (cmd.type === "move" && cmd.roomId) {
        const view = this.getChannelView(chatId);
        const room = view.rooms.find((r) => r.id === cmd.roomId);
        if (room) {
          NS.Sounds.notify();
          NS.UI && NS.UI.toast(`Администратор перенёс вас в «${room.name}»`, "warn");
          await this.joinRoom(chatId, room.id);
        }
      } else if (cmd.type === "room_kick") {
        if (this.voiceChannelId === chatId && this.activeRoomId) {
          NS.Sounds.leave();
          NS.UI && NS.UI.toast("Администратор выгнал вас из комнаты", "warn");
          await this.leaveRoom();
        }
      } else if (cmd.type === "kick" || cmd.type === "ban") {
        const isBan = cmd.type === "ban";
        NS.Sounds.leave();
        NS.UI && NS.UI.toast(isBan ? "Вы заблокированы на канале" : "Администратор исключил вас из канала", "error");
        if (isBan) this._banNotifiedChats.add(chatId);
        if (this.voiceChannelId === chatId || this.activeRoomId) {
          await this.leaveRoom();
        }
        await this.publishPresence(chatId, true, true);
        try { await NS.Api.leaveChannel(chatId); } catch {}
        this._purgeLocalChannel(chatId);
        this.refreshAll();
      }
    }

    async publishPresence(chatId, leaving = false, goingOffline = false, forceRotate = false) {
      if (!chatId) return;
      this._lastPresPublishAt = Date.now();
      const view = this.getChannelView(chatId);
      const isInRoom = !leaving && !goingOffline && this.voiceChannelId === chatId && !!this.activeRoomId;
      const serverMuted = this.isSelfServerMuted(chatId);
      const effMuted = this.selfMuted || serverMuted;
      const serverNowMs = Math.round(NS.Api.getServerNowMs());
      const payload = {
        v: 2,
        online: !goingOffline,
        status: goingOffline ? "offline" : (NS.Api._myManualStatus || "online"),
        roomId: isInRoom ? this.activeRoomId : null,
        muted: effMuted,
        deafened: this.selfDeafened,
        cam: isInRoom ? this.selfCamera : false,
        voiceFx: isInRoom ? this.getEffectiveVoiceEffect() : "none",
        voiceProfile: isInRoom ? ((this.audioPrefs && this.audioPrefs.voiceProfile) || "standard") : "standard",
        stream: isInRoom ? (this.selfStreaming || !!this.selfHdStream) : false,
        hdStream: (isInRoom && this.selfStreamMode === "hd" && this.selfHdStream) ? this.selfHdStream : null,
        game: (this.showGameActivity && !goingOffline && this.currentGame && this.currentGame.name)
          ? { id: String(this.currentGame.id || "game"), n: String(this.currentGame.name).slice(0, 48) }
          : null,
        speaking: isInRoom && !effMuted && !this.selfDeafened && !!this.selfSpeaking,
        sts: serverNowMs,
        seq: Date.now(),
        ts: Date.now()
      };
      const text = PRES_PREFIX + JSON.stringify(payload);
      const myGuid = NS.Api.getMyGuid();

      const protoChatId = this.getProtocolChatId(chatId);
      // Always reuse & edit existing presence message in the target protocol chat
      let canEdit = !!(view.myPresMsg && view.myPresMsg.timestamp && (protoChatId === chatId || view.myPresMsg.chatId === protoChatId));
      // Rotate old presence messages using CREATION timestamp (not editTimestamp!): edited messages
      // keep their original creation position in Yandex chat history, so a buried presence message
      // falls outside the history window peers fetch on restart or room switch -> "phantom" disappearance.
      let rotateOld = null;
      if (canEdit && !goingOffline) {
        const createdMs = getMsgCreatedMs(view.myPresMsg) || serverNowMs;
        const createdAgeMs = Math.max(0, serverNowMs - createdMs);
        let newerCount = 0;
        const pMap = this.fetchedMessagesByChat.get(protoChatId);
        if (pMap && view.myPresMsg.timestamp) {
          for (const ts of pMap.keys()) {
            if (ts > view.myPresMsg.timestamp) newerCount++;
          }
        }
        if (createdAgeMs > 180000 || newerCount >= 12 || (forceRotate && createdAgeMs > 25000)) {
          rotateOld = view.myPresMsg;
          canEdit = false;
        }
      }

      // Mirror presence into the main channel chat (if a legacy record exists there) so peers
      // reading either chat see identical room state.
      if (protoChatId !== chatId && view.myMainPresMsg && view.myMainPresMsg.timestamp) {
        const sig = [payload.roomId, payload.stream, payload.muted, payload.deafened, payload.voiceFx, payload.status].join("|");
        if (sig !== this._lastMainPresMirroredSig || Date.now() - (this._lastMainPresMirroredAt || 0) > 45000) {
          this._lastMainPresMirroredSig = sig;
          this._lastMainPresMirroredAt = Date.now();
          NS.Api.editSilentMessage(chatId, view.myMainPresMsg, text).catch(() => {});
        }
      }

      try {
        let res = null;
        if (canEdit) {
          res = await NS.Api.editSilentMessage(protoChatId, view.myPresMsg, text);
        } else {
          res = await NS.Api.sendSilentMessage(protoChatId, text);
          if (rotateOld && res && res.timestamp) {
            const pMap = this.fetchedMessagesByChat.get(protoChatId);
            if (pMap && rotateOld.timestamp) pMap.delete(rotateOld.timestamp);
            const oldToDel = rotateOld;
            setTimeout(() => {
              NS.Api.deleteSilentMessage(protoChatId, oldToDel).catch(() => {});
            }, 2500);
          }
          if (!rotateOld && protoChatId !== chatId && view.myMainPresMsg && view.myMainPresMsg.timestamp) {
            const mMap = this.fetchedMessagesByChat.get(chatId);
            if (mMap) mMap.delete(view.myMainPresMsg.timestamp);
            NS.Api.deleteSilentMessage(chatId, view.myMainPresMsg).catch(() => {});
          }
        }
        if (res && res.timestamp) {
          this._upsertFetchedMessages(protoChatId, [{
            chatId: protoChatId,
            messageId: res.messageId,
            timestamp: res.timestamp,
            editTimestamp: Math.floor(NS.Api.getServerNowMs() * 1000),
            version: res.version || 1,
            from: { guid: myGuid },
            type: "plain",
            data: { text: { message_text: text } }
          }]);
          this.parseChannel(chatId);
        }
      } catch {
        try {
          const res2 = await NS.Api.sendSilentMessage(protoChatId, text);
          if (res2 && res2.timestamp) {
            this._upsertFetchedMessages(protoChatId, [{
              chatId: protoChatId,
              messageId: res2.messageId,
              timestamp: res2.timestamp,
              editTimestamp: Math.floor(NS.Api.getServerNowMs() * 1000),
              version: res2.version || 1,
              from: { guid: myGuid },
              type: "plain",
              data: { text: { message_text: text } }
            }]);
            this.parseChannel(chatId);
          }
        } catch {}
      }
    }

    _scheduleSpeakingPublish() {
      const vCh = this.voiceChannelId;
      if (!vCh || !this.activeRoomId) return;
      const now = Date.now();
      if (this._presDebounceTimer) {
        clearTimeout(this._presDebounceTimer);
        this._presDebounceTimer = null;
      }
      if (this.selfSpeaking && now - this._lastPresPublishAt > 1400) {
        this.publishPresence(vCh, false, false);
      } else {
        this._presDebounceTimer = setTimeout(() => {
          this._presDebounceTimer = null;
          if (this.voiceChannelId && this.activeRoomId) {
            this.publishPresence(this.voiceChannelId, false, false);
          }
        }, 650);
      }
    }

    setLocalSpeaking(flag) {
      const next = !!flag && !this.selfMuted && !this.selfDeafened && !this.isSelfServerMuted() && !!this.activeRoomId;
      if (next === this.selfSpeaking) return;
      this.selfSpeaking = next;
      const myGuid = NS.Api.getMyGuid();
      if (myGuid && NS.UI && typeof NS.UI.updateSpeakingDom === "function") {
        NS.UI.updateSpeakingDom(myGuid, next);
      }
      this.syncOverlayState();
      this._scheduleSpeakingPublish();
    }

    getUserVolume(guid) {
      const rec = guid && this.userVolumes[guid];
      return {
        vol: rec && typeof rec.vol === "number" ? Math.max(0, Math.min(200, rec.vol)) : 100,
        muted: !!(rec && rec.muted)
      };
    }

    isUserLocallyMuted(guid) {
      return !!(guid && this.userVolumes[guid] && (this.userVolumes[guid].muted || this.userVolumes[guid].vol === 0));
    }

    setUserVolume(guid, vol, muted) {
      if (!guid) return;
      const cleanVol = Math.max(0, Math.min(200, Math.round(Number(vol) ?? 100)));
      const cleanMuted = !!muted;
      this.userVolumes[guid] = { vol: cleanVol, muted: cleanMuted };
      localStorage.setItem("tc_user_vols_v7", JSON.stringify(this.userVolumes));
      if (NS.HdRtc) {
        NS.HdRtc.setViewerUserVolume(guid, cleanVol, cleanMuted);
      }
      if (NS.VoiceFx) {
        NS.VoiceFx.applyUserVolume(guid, cleanVol, cleanMuted, this.selfDeafened);
      }
      if (this.voiceChannelId && this.activeRoomId) {
        const view = this.channelCache.get(this.voiceChannelId);
        if (view) this._syncPeerVolumeBoost(this.voiceChannelId, view.presenceByRoom.get(this.activeRoomId) || []);
      }
      this._recomputeTelemostSessionVolume();
      this.emit();
    }

    _needPeerVolumeBoost(remotes) {
      if (!remotes || remotes.length === 0) return false;
      if (remotes.length === 1) {
        const uv = this.getUserVolume(remotes[0].guid);
        return uv.vol > 100 && !uv.muted;
      }
      return remotes.some((r) => {
        const uv = this.getUserVolume(r.guid);
        const locMuted = uv.muted || uv.vol === 0;
        return uv.vol > 100 || (locMuted && !remotes.every((x) => this.isUserLocallyMuted(x.guid)));
      });
    }

    _syncPeerVolumeBoost(chatId, occs) {
      if (!NS.VoiceFx || typeof NS.VoiceFx.requestPeerBoost !== "function") return;
      if (!chatId || !this.activeRoomId || this.voiceChannelId !== chatId) return;
      const myGuid = NS.Api.getMyGuid();
      const remotes = (occs || []).filter((o) => o && o.guid && o.guid !== myGuid);
      const wantAny = this._needPeerVolumeBoost(remotes);
      for (const r of remotes) {
        const hasVfx = (r.voiceFx && r.voiceFx !== "none") || r.voiceProfile === "voice_isolation" || r.voiceProfile === "studio";
        const uv = this.getUserVolume(r.guid);
        const needFromPeer = wantAny && !uv.muted && uv.vol > 0 && !hasVfx;
        if (needFromPeer) this._fastRtcUntil = Math.max(this._fastRtcUntil, Date.now() + 15000);
        NS.VoiceFx.requestPeerBoost(chatId, r.guid, needFromPeer);
      }
    }

    _recomputeTelemostSessionVolume() {
      const base = Math.max(0, Math.min(100, Number(this.audioPrefs.callVolume ?? 100)));
      const vCh = this.voiceChannelId;
      if (!vCh || !this.activeRoomId) {
        NS.Api.nativeSetAppVolume(base);
        return;
      }
      const view = this.channelCache.get(vCh);
      const occs = view ? (view.presenceByRoom.get(this.activeRoomId) || []) : [];
      const myGuid = NS.Api.getMyGuid();
      const remotes = occs.filter((o) => o.guid !== myGuid);
      const anyPeerUsingVfx = remotes.some((r) => (r.voiceFx && r.voiceFx !== "none") || r.voiceProfile === "voice_isolation" || r.voiceProfile === "studio");
      const needBoost = this._needPeerVolumeBoost(remotes);
      const allPeersViaWebRtc = (needBoost || anyPeerUsingVfx) && remotes.length > 0 && NS.VoiceFx &&
        typeof NS.VoiceFx.hasConnectedIncomingPeer === "function" &&
        remotes.every((r) => this.isUserLocallyMuted(r.guid) || NS.VoiceFx.hasConnectedIncomingPeer(r.guid));
      if (allPeersViaWebRtc || anyPeerUsingVfx) {
        // IMPORTANT: Telemost call audio and Kimerra's WebRTC <audio> (VoiceFX / boost) are rendered
        // by the same QtWebEngineProcess audio session. Muting the session (volume 0) would silence
        // the VoiceFX peers as well, so keep the session at the base level and let per-peer
        // <audio>/WebAudio gain handle VoiceFX + boost.
        NS.Api.nativeSetAppVolume(base);
        return;
      }
      if (remotes.length === 1) {
        const uv = this.getUserVolume(remotes[0].guid);
        const eff = uv.muted ? 0 : Math.min(100, Math.round((base * uv.vol) / 100));
        NS.Api.nativeSetAppVolume(eff);
      } else if (remotes.length > 1 && remotes.every((r) => this.isUserLocallyMuted(r.guid))) {
        NS.Api.nativeSetAppVolume(0);
      } else {
        NS.Api.nativeSetAppVolume(base);
      }
    }

    onMicLevel(fn) {
      this._micMeterListeners.add(fn);
      return () => this._micMeterListeners.delete(fn);
    }

    _saveAudioPrefs() {
      localStorage.setItem("tc_audio_prefs_v7", JSON.stringify(this.audioPrefs));
    }

    _shouldMuteNativeForVoiceFx(peerGuids = null) {
      if (this.activeWhisperGuid) return true;
      if (!this.isVoiceFxTransmitting()) return false;
      let peers = peerGuids;
      if (!Array.isArray(peers)) {
        const vCh = this.voiceChannelId;
        const view = vCh ? this.channelCache.get(vCh) : null;
        const occs = (view && this.activeRoomId && view.presenceByRoom.get(this.activeRoomId)) || [];
        const myGuid = NS.Api.getMyGuid();
        peers = occs.map((o) => o.guid).filter((g) => g && g !== myGuid);
      }
      if (!peers.length) return false;
      return !!(NS.VoiceFx && typeof NS.VoiceFx.areAllPeersConnected === "function" && NS.VoiceFx.areAllPeersConnected(peers));
    }

    async validateAndSyncAudioDevices() {
      if (!NS.Api || typeof NS.Api.nativeAudioDevices !== "function") return null;
      try {
        const res = await NS.Api.nativeAudioDevices();
        if (!res || !res.ok) return res;
        const ins = Array.isArray(res.inputs) ? res.inputs : [];
        const outs = Array.isArray(res.outputs) ? res.outputs : [];
        let changed = false;

        if (this.audioPrefs.inputDeviceId && !ins.some((d) => d.id === this.audioPrefs.inputDeviceId)) {
          this.audioPrefs.inputDeviceId = "";
          localStorage.removeItem("tc_mic_device_id");
          changed = true;
        }
        if (this.audioPrefs.outputDeviceId && !outs.some((d) => d.id === this.audioPrefs.outputDeviceId)) {
          this.audioPrefs.outputDeviceId = "";
          changed = true;
        }
        if (changed) this._saveAudioPrefs();

        if (this.audioPrefs.inputDeviceId) {
          await NS.Api.nativeSetDefaultAudioDevice(this.audioPrefs.inputDeviceId).catch(() => {});
          if (this.audioPrefs.micVolume !== undefined && this.audioPrefs.micVolume !== 100) {
            await NS.Api.nativeSetMicVolume(this.audioPrefs.inputDeviceId, Math.min(100, this.audioPrefs.micVolume)).catch(() => {});
          }
        } else if (res.defaultInput) {
          await NS.Api.nativeSetDefaultAudioDevice(res.defaultInput).catch(() => {});
        }

        if (this.audioPrefs.outputDeviceId) {
          await NS.Api.nativeSetDefaultAudioDevice(this.audioPrefs.outputDeviceId).catch(() => {});
        } else if (res.defaultOutput && res.defaultCommOutput && res.defaultOutput !== res.defaultCommOutput) {
          await NS.Api.nativeSetDefaultAudioDevice(res.defaultOutput).catch(() => {});
        }

        if (NS.VoiceFx) {
          NS.VoiceFx.inputDeviceId = this.audioPrefs.inputDeviceId || "";
        }
        return res;
      } catch {
        return null;
      }
    }

    async _resolveChromiumMicConstraint(prof) {
      const isStandardPure = prof === "standard";
      const isStudio = prof === "studio";
      const base = isStandardPure
        ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
        : { echoCancellation: !isStudio, noiseSuppression: prof === "voice_isolation", autoGainControl: !isStudio };
      try {
        if (this.audioPrefs.inputDeviceId && NS.Api.nativeAudioDevices && navigator.mediaDevices?.enumerateDevices) {
          const nat = await NS.Api.nativeAudioDevices();
          const sel = nat && Array.isArray(nat.inputs) ? nat.inputs.find((d) => d.id === this.audioPrefs.inputDeviceId) : null;
          if (sel && sel.name) {
            const cDevs = await navigator.mediaDevices.enumerateDevices();
            const cIns = cDevs.filter((d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications");
            const clean = (s) => String(s || "").replace(/^(?:По умолчанию|Default|Связь|Communications)\s*-\s*/i, "").trim().toLowerCase();
            const targetName = clean(sel.name);
            const match = cIns.find((d) => clean(d.label) === targetName || clean(d.label).includes(targetName) || targetName.includes(clean(d.label)));
            if (match) base.deviceId = { ideal: match.deviceId };
          }
        }
      } catch {}
      return base;
    }

    async setVoiceProfile(profile) {
      const clean = profile || "standard";
      this.audioPrefs.voiceProfile = clean;
      this._saveAudioPrefs();
      const vCh = this.voiceChannelId || this.activeChannelId;
      if (NS.VoiceFx) {
        const myGuid = NS.Api.getMyGuid();
        const view = vCh ? this.channelCache.get(vCh) : null;
        const occs = (view && this.activeRoomId && view.presenceByRoom.get(this.activeRoomId)) || [];
        const peerGuids = occs.map((o) => o.guid).filter((g) => g && g !== myGuid);
        const canTx = this.isVoiceFxTransmitting();
        await NS.VoiceFx.setProfile(clean, {
          inRoom: !!this.activeRoomId,
          canTransmit: canTx,
          chatId: vCh,
          roomId: this.activeRoomId,
          peerGuids
        });
        if (this.activeRoomId && vCh) {
          this._lastLocalMuteAt = Date.now();
          this._nativeMicOpUntil = Date.now() + 2800;
          if (this._shouldMuteNativeForVoiceFx(peerGuids)) {
            this._vfxNativeMicMuted = true;
            this._fastRtcUntil = Date.now() + 18000;
            await this._applyNativeMicMuted(true);
          } else {
            this._vfxNativeMicMuted = false;
            if (!this.selfMuted && !this.selfDeafened && !this.isSelfServerMuted(vCh)) {
              await this._applyNativeMicMuted(false);
            }
          }
          await this.publishPresence(vCh, false, false);
        }
      }
      if (this.activeRoomId || this._vadPreviewOnly) {
        await this.startMicVad(this._vadPreviewOnly);
      }
      this.emit();
    }

    async setVoiceEffect(effectId) {
      const fx = effectId || "none";
      this.audioPrefs.voiceEffect = fx;
      this._saveAudioPrefs();
      const vCh = this.voiceChannelId || this.activeChannelId;
      if (NS.VoiceFx) {
        const myGuid = NS.Api.getMyGuid();
        const view = vCh ? this.channelCache.get(vCh) : null;
        const occs = (view && this.activeRoomId && view.presenceByRoom.get(this.activeRoomId)) || [];
        const peerGuids = occs.map((o) => o.guid).filter((g) => g && g !== myGuid);
        const canTx = this.isVoiceFxTransmitting();
        await NS.VoiceFx.setEffect(fx, {
          inRoom: !!this.activeRoomId,
          canTransmit: canTx,
          chatId: vCh,
          roomId: this.activeRoomId,
          peerGuids
        });
        if (this.activeRoomId && vCh) {
          this._lastLocalMuteAt = Date.now();
          this._nativeMicOpUntil = Date.now() + 2800;
          if (this._shouldMuteNativeForVoiceFx(peerGuids)) {
            this._vfxNativeMicMuted = true;
            this._fastRtcUntil = Date.now() + 18000;
            await this._applyNativeMicMuted(true);
          } else {
            this._vfxNativeMicMuted = false;
            if (!this.selfMuted && !this.selfDeafened && !this.isSelfServerMuted(vCh)) {
              await this._applyNativeMicMuted(false);
            }
          }
          await this.publishPresence(vCh, false, false);
        }
      }
      this.emit();
    }

    _syncVoiceFxRoomPeers(chatId, presenceByRoom, view = null) {
      if (!NS.VoiceFx || !this.activeRoomId || this.voiceChannelId !== chatId) return;
      const myGuid = NS.Api.getMyGuid();
      const occs = presenceByRoom.get(this.activeRoomId) || [];
      const peerGuids = occs.map((o) => o.guid).filter((g) => g && g !== myGuid);
      const canTx = this.isVoiceFxTransmitting();
      if (view && view.serverMuted) {
        for (const g of peerGuids) {
          if (view.serverMuted[g]) {
            NS.VoiceFx.applyUserVolume(g, 0, true, this.selfDeafened);
          } else {
            const uv = this.getUserVolume(g);
            NS.VoiceFx.applyUserVolume(g, uv.vol, uv.muted, this.selfDeafened);
          }
        }
      }
      this._syncPeerVolumeBoost(chatId, occs);
      if (this.activeWhisperGuid || this._shouldMuteNativeForVoiceFx(peerGuids)) {
        this._applyNativeMicMuted(true).catch(() => {});
      }
      NS.VoiceFx.syncRoomState(chatId, this.activeRoomId, peerGuids, canTx).catch(() => {});
      if (typeof NS.VoiceFx.syncWhisperPeers === "function") {
        NS.VoiceFx.syncWhisperPeers(chatId, this.activeRoomId, Object.keys(this.whispers || {}), peerGuids);
      }
    }

    async setMicVolume(percent) {
      const pct = Math.max(0, Math.min(200, Math.round(Number(percent) ?? 100)));
      this.audioPrefs.micVolume = pct;
      this._saveAudioPrefs();
      await NS.Api.nativeSetMicVolume(this.audioPrefs.inputDeviceId || "", Math.min(100, pct));
      if (this._vadGain && this._vadCtx) {
        this._vadGain.gain.setValueAtTime(pct / 100, this._vadCtx.currentTime);
      }
      if (NS.VoiceFx) {
        NS.VoiceFx.setMicVolume(pct);
      }
    }

    setVadThreshold(percent) {
      const th = Math.max(0, Math.min(100, Math.round(Number(percent) ?? 22)));
      this.audioPrefs.vadThreshold = th;
      this._saveAudioPrefs();
      if (NS.VoiceFx) NS.VoiceFx.setVadThreshold(th);
    }

    async setCallVolume(percent) {
      this.audioPrefs.callVolume = Math.max(0, Math.min(100, Math.round(Number(percent) ?? 100)));
      this._saveAudioPrefs();
      this._recomputeTelemostSessionVolume();
    }

    async setInputDevice(winDeviceId) {
      this.audioPrefs.inputDeviceId = winDeviceId || "";
      localStorage.setItem("tc_mic_device_id", winDeviceId || "");
      this._saveAudioPrefs();
      if (winDeviceId) await NS.Api.nativeSetDefaultAudioDevice(winDeviceId);
      await NS.Api.nativeSetMicVolume(winDeviceId || "", Math.min(100, this.audioPrefs.micVolume || 100));
      if (NS.VoiceFx) NS.VoiceFx.setInputDeviceId(winDeviceId || "");
      if (this.activeRoomId || this._vadPreviewOnly) {
        await this.startMicVad(this._vadPreviewOnly);
      }
    }

    async setOutputDevice(winDeviceId) {
      this.audioPrefs.outputDeviceId = winDeviceId || "";
      this._saveAudioPrefs();
      if (winDeviceId) await NS.Api.nativeSetDefaultAudioDevice(winDeviceId);
      if (NS.HdRtc) await NS.HdRtc.setSinkDevice("default");
    }

    async startMicVad(previewOnly = false) {
      this.stopMicVad();
      this._vadPreviewOnly = !!previewOnly;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
      try {
        const prof = this.audioPrefs.voiceProfile || "standard";
        const isStandardPure = prof === "standard";
        const audioCfg = await this._resolveChromiumMicConstraint(prof);
        const constraints = { audio: audioCfg };
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraints);
        } catch {
          delete audioCfg.deviceId;
          stream = await navigator.mediaDevices.getUserMedia(constraints);
        }
        if (!this.activeRoomId && !this._vadPreviewOnly) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const ctx = new AC();
        const src = ctx.createMediaStreamSource(stream);
        const gain = ctx.createGain();
        gain.gain.value = isStandardPure ? 1.0 : ((this.audioPrefs.micVolume || 100) / 100);
        const an = ctx.createAnalyser();
        an.fftSize = 256;
        src.connect(gain);
        gain.connect(an);
        const buf = new Float32Array(an.fftSize);
        this._vadStream = stream;
        this._vadCtx = ctx;
        this._vadGain = gain;
        this._vadLastLoudAt = 0;

        this._vadTimer = setInterval(() => {
          an.getFloatTimeDomainData(buf);
          let sumSq = 0;
          for (let i = 0; i < buf.length; i++) sumSq += buf[i] * buf[i];
          const rms = Math.sqrt(sumSq / buf.length);
          const level = Math.min(100, Math.round(rms * 350));
          this.currentMicLevel = level;
          for (const fn of this._micMeterListeners) {
            try { fn(level); } catch {}
          }

          const vCh = this.voiceChannelId || this.activeChannelId;
          if (!this.activeRoomId || this.selfMuted || this.selfDeafened || this.isSelfServerMuted(vCh)) {
            this.setLocalSpeaking(false);
            return;
          }
          if (this.audioPrefs.voiceProfile === "always_on") {
            if (!this.selfSpeaking) {
              this._vadLastLoudAt = Date.now();
              this.setLocalSpeaking(true);
            }
            return;
          }
          // In Standard mode ignore vadThreshold and use a fixed low threshold solely for avatar glow ring
          const th = this.audioPrefs.voiceProfile === "standard" ? 10 : Number(this.audioPrefs.vadThreshold ?? 22);
          const offTh = Math.max(4, th - 3);
          const now = Date.now();
          if (level >= th) {
            this._vadLastLoudAt = now;
            this.setLocalSpeaking(true);
          } else if (level >= offTh && this.selfSpeaking) {
            this._vadLastLoudAt = now;
          } else if (now - this._vadLastLoudAt > 450) {
            this.setLocalSpeaking(false);
          }
        }, 55);
      } catch (err) {
        console.warn("[TeleCord] VAD mic init fallback:", err && err.message ? err.message : err);
      }
    }

    stopMicVad() {
      this._vadPreviewOnly = false;
      this.currentMicLevel = 0;
      if (this._presDebounceTimer) {
        clearTimeout(this._presDebounceTimer);
        this._presDebounceTimer = null;
      }
      if (this._vadTimer) {
        clearInterval(this._vadTimer);
        this._vadTimer = null;
      }
      this._vadGain = null;
      if (this._vadCtx) {
        try { this._vadCtx.close(); } catch {}
        this._vadCtx = null;
      }
      if (this._vadStream) {
        try { this._vadStream.getTracks().forEach((t) => t.stop()); } catch {}
        this._vadStream = null;
      }
      this.selfSpeaking = false;
    }

    async joinRoom(chatId, roomId) {
      const view = this.getChannelView(chatId);
      const room = view.rooms.find((r) => r.id === roomId);
      if (!room) throw new Error("Комната не найдена");

      if (this.voiceChannelId === chatId && this.activeRoomId === roomId && NS.Api.callState.inCall) {
        this.activeChannelId = chatId;
        this.homeMode = false;
        this.emit();
        NS.Api.focusMeeting();
        return;
      }

      const prevVoiceCh = this.voiceChannelId;
      this._switchingRoom = true;
      try {
        if (NS.Api.callState.inCall || this.liveCallOpen || this.activeRoomId) {
          this._leavingCallUntil = Date.now() + 6000;
          if (NS.UI && typeof NS.UI.forceSyncDockNow === "function") {
            NS.UI.forceSyncDockNow();
          }
          await NS.Api.nativeCallAction("leave");
          for (let i = 0; i < 12; i++) {
            await new Promise((r) => setTimeout(r, 120));
            const nSt = await NS.Api.nativeStatus().catch(() => null);
            if (nSt && nSt.ok && !nSt.callWindowOpen) break;
          }
        }
        if (prevVoiceCh && prevVoiceCh !== chatId) {
          await this.publishPresence(prevVoiceCh, true, false).catch(() => {});
        }
        if (NS.VoiceFx) NS.VoiceFx.stopAll();
        if (NS.HdRtc) await NS.HdRtc.stopAll();
        else NS.Api.nativeHdStreamStop();

        this.homeMode = false;
        this.activeChannelId = chatId;
        this.voiceChannelId = chatId;
        this.activeRoomId = roomId;
        this.callStartedAt = Date.now();
        this.selfCamera = false;
        this.selfStreaming = false;
        this.selfStreamMode = null;
        this.selfHdStream = null;
        this._tmShareOnStreak = 0;
        this._tmShareOffStreak = 0;
        this.watchingHdStream = null;
        this._dismissedHdIds.clear();
        this.selfSpeaking = false;
        this.liveCallOpen = false;
        this._wasCallWindowOpen = false;
        this._callMissingStreak = 0;
        const srvMuted = !!(view.serverMuted && view.serverMuted[NS.Api.getMyGuid()]);
        this.selfServerMuted = srvMuted;
        this.selfMuted = srvMuted || (localStorage.getItem("tc_join_muted") === "1");
        if (this.shouldPlayChannelNotif(chatId)) NS.Sounds.join();
        this.publishPresence(chatId, false, false, true).catch(() => {});
        this.emit();
        if (NS.UI && typeof NS.UI.forceSyncDockNow === "function") {
          NS.UI.forceSyncDockNow();
        }
        await new Promise((r) => setTimeout(r, 60));

        await this.validateAndSyncAudioDevices().catch(() => {});

        const myGuid = NS.Api.getMyGuid();
        const occs = (view && view.presenceByRoom.get(roomId)) || [];
        const peerGuids = occs.map((o) => o.guid).filter((g) => g && g !== myGuid);
        await NS.Api.joinTelemostRoom(room.url, {
          mic: !this.selfMuted,
          camera: false
        });
        this.startMicVad(false);
        this._recomputeTelemostSessionVolume();
        if (this.isVoiceFxTransmitting() && NS.VoiceFx) {
          this._fastRtcUntil = Date.now() + 15000;
          NS.VoiceFx.syncRoomState(chatId, roomId, peerGuids, true).catch(() => {});
        }
        await this.publishPresence(chatId, false, false, false);
        this.emit();
      } finally {
        this._switchingRoom = false;
        if (NS.UI && typeof NS.UI.forceSyncDockNow === "function") {
          NS.UI.forceSyncDockNow();
        }
      }
    }

    async leaveRoom() {
      const prevCh = this.voiceChannelId || this.activeChannelId;
      this._leavingCallUntil = Date.now() + 6000;
      if (NS.UI && typeof NS.UI.forceSyncDockNow === "function") {
        NS.UI.forceSyncDockNow();
      }
      this.activeWhisperGuid = null;
      this.incomingWhispers.clear();
      this.stopMicVad();
      this._stopHdThumbTimer();
      if (this.streamThumbs) this.streamThumbs.clear();
      this._roomStreamPeers = new Set();
      this._roomStreamSeedKey = "";
      this._roomPeersSet = new Set();
      this._roomPeersSeedKey = "";
      NS.Api.nativeStreamPreview({ enabled: false });
      if (NS.VoiceFx) NS.VoiceFx.stopAll();
      if (NS.HdRtc) await NS.HdRtc.stopAll();
      else NS.Api.nativeHdStreamStop();
      this.voiceChannelId = null;
      this.activeRoomId = null;
      this.callStartedAt = 0;
      this.selfCamera = false;
      this.selfStreaming = false;
      this.selfStreamMode = null;
      this.selfHdStream = null;
      this._tmShareOnStreak = 0;
      this._tmShareOffStreak = 0;
      this.watchingHdStream = null;
      this._dismissedHdIds.clear();
      this.selfSpeaking = false;
      this.liveCallOpen = false;
      this._wasCallWindowOpen = false;
      this._callMissingStreak = 0;
      if (this.shouldPlayChannelNotif(prevCh)) NS.Sounds.leave();
      await NS.Api.nativeCallAction("leave");
      if (NS.UI && NS.UI.stageMode === "fullscreen") {
        NS.UI.setStageMode("embedded");
      }
      if (prevCh) await this.publishPresence(prevCh, true, false);
      this.emit();
    }

    async toggleMute() {
      const vCh = this.voiceChannelId || this.activeChannelId;
      if (this.selfMuted && this.isSelfServerMuted(vCh)) {
        NS.UI && NS.UI.toast("Ваш микрофон заглушён администратором канала", "warn");
        return;
      }
      this._lastLocalMuteAt = Date.now();
      this.selfMuted = !this.selfMuted;
      if (this.selfMuted) {
        this.selfSpeaking = false;
        NS.Sounds.mute();
      } else {
        NS.Sounds.unmute();
      }
      const view = vCh ? this.channelCache.get(vCh) : null;
      const myGuid = NS.Api.getMyGuid();
      const occs = (view && this.activeRoomId && view.presenceByRoom.get(this.activeRoomId)) || [];
      const peerGuids = occs.map((o) => o.guid).filter((g) => g && g !== myGuid);
      const vfxMuteNative = this._shouldMuteNativeForVoiceFx(peerGuids);
      if (vfxMuteNative && this.activeRoomId) {
        await this._applyNativeMicMuted(true);
        if (view) this._syncVoiceFxRoomPeers(vCh, view.presenceByRoom);
      } else {
        await NS.Api.nativeCallAction(this.selfMuted ? "mic_mute_on" : "mic_mute_off");
        if (this.isVoiceFxTransmitting() && view) this._syncVoiceFxRoomPeers(vCh, view.presenceByRoom);
      }
      if (vCh) {
        this.publishPresence(vCh, !this.activeRoomId, false);
      }
      this.emit();
    }

    async toggleDeafen() {
      const vCh = this.voiceChannelId || this.activeChannelId;
      this._lastLocalMuteAt = Date.now();
      this.selfDeafened = !this.selfDeafened;
      const fx = this.getEffectiveVoiceEffect();
      const prof = (this.audioPrefs && this.audioPrefs.voiceProfile) || "standard";
      const vfxActive = !!((fx && fx !== "none") || prof === "voice_isolation" || prof === "studio");
      if (this.selfDeafened) {
        this._mutedBeforeDeafen = this.selfMuted;
        if (!this.selfMuted) {
          this.selfMuted = true;
          await this._applyNativeMicMuted(true);
        }
        this.selfSpeaking = false;
        NS.Sounds.deafen();
        await NS.Api.nativeSetDeafen(true);
      } else {
        NS.Sounds.undeafen();
        await NS.Api.nativeSetDeafen(false);
        if (!this._mutedBeforeDeafen && this.selfMuted && !this.isSelfServerMuted(vCh)) {
          this.selfMuted = false;
          if (!this._shouldMuteNativeForVoiceFx()) await this._applyNativeMicMuted(false);
        }
      }
      if (vCh && this.activeRoomId) {
        const view = this.channelCache.get(vCh);
        if (view) this._syncVoiceFxRoomPeers(vCh, view.presenceByRoom);
        if (NS.VoiceFx) {
          for (const g of Object.keys(this.userVolumes)) {
            const uv = this.getUserVolume(g);
            NS.VoiceFx.applyUserVolume(g, uv.vol, uv.muted, this.selfDeafened);
          }
        }
      }
      if (NS.Activities && NS.Activities._cinRuntime) {
        NS.Activities._applyCinemaVolumeToRt(NS.Activities._cinRuntime);
      }
      if (vCh) {
        this.publishPresence(vCh, !this.activeRoomId, false);
      }
      this.emit();
    }

    async toggleCamera() {
      const vCh = this.voiceChannelId || this.activeChannelId;
      if (!this.activeRoomId) return;
      this.selfCamera = !this.selfCamera;
      await NS.Api.nativeCallAction("toggle_cam");
      if (vCh) this.publishPresence(vCh, false, false);
      this.emit();
    }

    async startTelemostStream() {
      const vCh = this.voiceChannelId || this.activeChannelId;
      if (!this.activeRoomId) return;
      if (this.selfStreamMode === "hd") await this.stopStream();
      if (NS.UI) NS.UI._userForcedKimerraView = false;
      this._lastLocalStreamAt = Date.now();
      this._tmShareOffStreak = 0;
      this.selfStreamMode = "telemost";
      this.selfStreaming = true;
      if (this.shouldPlayChannelNotif(vCh)) NS.Sounds.stream();
      this.emit();
      NS.UI && NS.UI.forceSyncDockNow && NS.UI.forceSyncDockNow();
      await NS.Api.nativeCallAction("toggle_share");
      if (vCh) this.publishPresence(vCh, false, false);
      this.emit();
    }

    async startHdStream(opts = {}) {
      const vCh = this.voiceChannelId || this.activeChannelId;
      if (!this.activeRoomId || !vCh) return;
      if (this.selfStreamMode === "telemost" && this.selfStreaming) {
        await this.stopStream();
      }
      this.watchingHdStream = null;
      this._hdLaunchedAt = Date.now();
      this._fastRtcUntil = Date.now() + 20000;

      // All HD modes (incl. former "VDO Ninja") run through native DXGI capture + WebRTC/WebCodecs,
      // so the host always gets a live self-preview and viewers never see a black iframe.
      const info = await NS.HdRtc.startCapture(vCh, NS.Api.getMyGuid(), opts);
      this.selfStreamMode = "hd";
      this.selfStreaming = true;
      this.selfHdStream = info;
      this.showSelfHdInStage = true;
      if (this.shouldPlayChannelNotif(vCh)) NS.Sounds.stream();
      await this.publishPresence(vCh, false, false);
      this._startHdThumbTimer();
      this.emit();
      NS.UI && NS.UI.forceSyncDockNow && NS.UI.forceSyncDockNow();
    }

    _startHdThumbTimer() {
      this._stopHdThumbTimer();
      let busy = false;
      const tick = async () => {
        if (busy) return;
        busy = true;
        try {
          const vCh = this.voiceChannelId;
          if (!vCh || !this.activeRoomId || this.selfStreamMode !== "hd" || !this.selfHdStream) return;
          const st = await NS.Api.nativeHdStreamStatus();
          const thumb = st && typeof st.previewThumb === "string" ? st.previewThumb : "";
          if (!thumb || !thumb.startsWith("data:image/") || thumb.length > 2900) return;
          const myGuid = NS.Api.getMyGuid();
          if (!this.streamThumbs) this.streamThumbs = new Map();
          this.streamThumbs.set(myGuid, { thumb, id: this.selfHdStream.id, at: Date.now() });
          const protoChatId = this.getProtocolChatId(vCh);
          if (!protoChatId || protoChatId === vCh) return;
          const pkt = { kind: "stream-thumb", id: this.selfHdStream.id, thumb, at: Date.now() };
          const text = RTC_PREFIX + JSON.stringify(pkt);
          const existing = this._myThumbMsgByChat.get(vCh);
          let res = null;
          if (existing && existing.timestamp && existing.chatId === protoChatId) {
            res = await NS.Api.editSilentMessage(protoChatId, existing, text).catch(() => null);
          }
          if (!res || !res.timestamp) {
            res = await NS.Api.sendSilentMessage(protoChatId, text).catch(() => null);
          }
          if (res && res.timestamp) {
            this._myThumbMsgByChat.set(vCh, {
              chatId: protoChatId,
              messageId: res.messageId || (existing && existing.messageId),
              timestamp: res.timestamp,
              version: res.version || 1
            });
          }
        } catch (_) {}
        finally { busy = false; }
      };
      // Edit a single reusable thumbnail message every 12s (zero console chat spam!)
      this._hdThumbTimer = setInterval(tick, 12000);
      setTimeout(tick, 1800);
    }

    _stopHdThumbTimer() {
      if (this._hdThumbTimer) {
        clearInterval(this._hdThumbTimer);
        this._hdThumbTimer = null;
      }
      if (this._myThumbMsgByChat && this._myThumbMsgByChat.size > 0) {
        for (const [chId, msg] of this._myThumbMsgByChat.entries()) {
          if (msg && msg.chatId && msg.timestamp) {
            const pMap = this.fetchedMessagesByChat.get(msg.chatId);
            if (pMap) pMap.delete(msg.timestamp);
            NS.Api.deleteSilentMessage(msg.chatId, msg).catch(() => {});
          }
          this._myThumbMsgByChat.delete(chId);
        }
      }
    }

    async watchHdStream(streamerGuid, hdInfo) {
      const vCh = this.voiceChannelId || this.activeChannelId;
      if (!this.activeRoomId || !vCh || !hdInfo || !hdInfo.id) return;
      if (this.selfStreamMode === "hd") {
        throw new Error("Сначала остановите свой HD-стрим");
      }
      this._dismissedHdIds.delete(hdInfo.id);
      this._hdLaunchedAt = Date.now();
      this._fastRtcUntil = Date.now() + 18000;
      this._watchMissingStreak = 0;
      this.watchingHdStream = { streamerGuid, ...hdInfo };
      const uv = this.getUserVolume(streamerGuid);
      await NS.HdRtc.joinRemoteStream(vCh, NS.Api.getMyGuid(), streamerGuid, hdInfo, uv.vol / 100, uv.muted);
      this.emit();
      NS.UI && NS.UI.forceSyncDockNow && NS.UI.forceSyncDockNow();
    }

    async stopWatchingHdStream(manual = false) {
      if (manual && this.watchingHdStream && this.watchingHdStream.id) {
        this._dismissedHdIds.add(this.watchingHdStream.id);
      }
      this.watchingHdStream = null;
      await NS.HdRtc.stopViewing();
      if (NS.UI && NS.UI.stageMode === "fullscreen") {
        NS.UI.setStageMode("embedded");
      }
      this.emit();
      NS.UI && NS.UI.forceSyncDockNow && NS.UI.forceSyncDockNow();
    }

    async stopStream() {
      const vCh = this.voiceChannelId || this.activeChannelId;
      const wasStreaming = this.selfStreamMode === "hd" || !!this.selfStreaming || !!this.selfHdStream;
      this._stopHdThumbTimer();
      if (this.streamThumbs) this.streamThumbs.delete(NS.Api.getMyGuid());
      if (this.selfStreamMode === "hd") {
        await NS.HdRtc.stopAll();
        this.selfHdStream = null;
        this.selfStreamMode = null;
        this.selfStreaming = false;
      } else if (this.selfStreaming) {
        this._lastLocalStreamAt = Date.now();
        this.selfStreaming = false;
        this.selfStreamMode = null;
        NS.Api.nativeStreamPreview({ enabled: false });
        await NS.Api.nativeCallAction("toggle_share");
      }
      if (wasStreaming && this.shouldPlayChannelNotif(vCh) && NS.Sounds && NS.Sounds.streamStop) NS.Sounds.streamStop();
      if (NS.UI && NS.UI.stageMode === "fullscreen" && !this.watchingHdStream) {
        NS.UI.setStageMode("embedded");
      }
      if (vCh) await this.publishPresence(vCh, false, false);
      this.emit();
      NS.UI && NS.UI.forceSyncDockNow && NS.UI.forceSyncDockNow();
    }

    async toggleStream() {
      if (!this.activeRoomId) return;
      if (this.selfStreaming || this.selfHdStream) {
        await this.stopStream();
        NS.UI && NS.UI.toast("Демонстрация экрана остановлена", "info");
        return;
      }
      if (NS.UI && typeof NS.UI.openStreamPickerModal === "function") {
        NS.UI.openStreamPickerModal();
      } else {
        await this.startTelemostStream();
      }
    }
  }

  NS.Sync = new SyncEngine();
})();
