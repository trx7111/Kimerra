import fs from "fs";
import path from "path";
import { spawn, execFileSync } from "child_process";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUILD_DIR = __dirname;
const RUNTIME_DIR = path.join(BUILD_DIR, "runtime-cache");
const PATCH_SRC = path.join(BUILD_DIR, "dist", "Kimerra.exe");
const PATCH_EXE = path.join(RUNTIME_DIR, "Kimerra.exe");
const PORTABLE_EXE_SRC = path.join(BUILD_DIR, "dist", "KimerraPortable.exe");
const STUB_EXE_SRC = path.join(BUILD_DIR, "dist", "KimerraPortableStub.exe");

function ps(cmd) {
  try {
    return execFileSync("powershell.exe", ["-NoProfile", "-Command", cmd], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    }).trim();
  } catch (e) {
    return (e.stdout ? String(e.stdout) : "").trim();
  }
}

function getTelemostProcs() {
  const out = ps(
    `Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match '^(Kimerra|KimerraPortable|YanTrixcord|PortableYanTrixcord|YandexTelemost|QtWebEngineProcess|TeleCord)$' -or $_.ProcessName -like 'ytc_flush*' } | Select-Object ProcessName, Id, Path | ConvertTo-Json -Compress`
  );
  if (!out) return [];
  const parsed = JSON.parse(out);
  return Array.isArray(parsed) ? parsed : [parsed];
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function discoverCdpTarget(maxWaitMs = 25000) {
  const start = Date.now();
  let lastUrls = [];
  while (Date.now() - start < maxWaitMs) {
    const tmOut = ps(
      `Get-Process YandexTelemost -ErrorAction SilentlyContinue | ForEach-Object { Get-NetTCPConnection -State Listen -OwningProcess $_.Id -ErrorAction SilentlyContinue } | Where-Object { $_.LocalAddress -eq '127.0.0.1' } | Select-Object -ExpandProperty LocalPort`
    );
    const ports = (tmOut || "").split(/\r?\n/).map((s) => parseInt(s.trim(), 10)).filter((n) => n > 1024);
    for (const port of ports) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json`);
        if (res.ok) {
          const targets = await res.json();
          lastUrls = targets.map((x) => `${x.type}:${x.url}`);
          const t = targets.find((x) => x.url && x.url.includes("ychat://") && x.webSocketDebuggerUrl)
            || targets.find((x) => x.type === "page" && x.webSocketDebuggerUrl);
          if (t) return { port, target: t, allUrls: lastUrls };
        }
      } catch {}
    }
    await sleep(350);
  }
  return { port: 0, target: null, allUrls: lastUrls };
}

class CdpSession {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
    });
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    };
  }
  async eval(expr) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({
        id,
        method: "Runtime.evaluate",
        params: { expression: expr, awaitPromise: true, returnByValue: true }
      }));
    }).then((r) => {
      if (r && r.exceptionDetails) {
        throw new Error(r.exceptionDetails.text || (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || "Eval error");
      }
      return r && r.result ? r.result.value : undefined;
    });
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error("ASSERTION FAILED: " + msg);
}

function regExists(regPath, valName = null) {
  if (valName) {
    return ps(`try { $null = Get-ItemProperty '${regPath}' -Name '${valName}' -ErrorAction Stop; 'YES' } catch { 'NO' }`) === "YES";
  }
  return ps(`if (Test-Path '${regPath}') { 'YES' } else { 'NO' }`) === "YES";
}

function cleanupTestEnv(beforeSnap) {
  ps(`Get-Process YandexTelemost, Kimerra, KimerraPortable -ErrorAction SilentlyContinue | Stop-Process -Force`);
  if (!beforeSnap.hadLocalYandex && fs.existsSync(beforeSnap.localYandex)) {
    fs.rmSync(beforeSnap.localYandex, { recursive: true, force: true });
  }
  if (!beforeSnap.hadRoamingYandex && fs.existsSync(beforeSnap.roamingYandex)) {
    fs.rmSync(beforeSnap.roamingYandex, { recursive: true, force: true });
  }
  if (!beforeSnap.hadRegTm) {
    ps(`Remove-Item 'HKCU:\\Software\\Yandex\\Telemost' -Recurse -Force -ErrorAction SilentlyContinue`);
  }
  if (!beforeSnap.hadRegKimerra) {
    ps(`Remove-Item 'HKCU:\\Software\\Kimerra' -Recurse -Force -ErrorAction SilentlyContinue`);
  }
  if (!beforeSnap.hadRunTm) {
    ps(`Remove-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'Yandex.Telemost' -ErrorAction SilentlyContinue`);
  }
  if (!beforeSnap.hadRunKimerra) {
    ps(`Remove-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'Kimerra' -ErrorAction SilentlyContinue`);
  }
}

async function runPatchTest() {
  console.log("=== [TEST 1] Patch Kimerra.exe v1.0.1 E2E ===");
  assert(fs.existsSync(PATCH_SRC), "dist/Kimerra.exe missing: " + PATCH_SRC);
  assert(fs.existsSync(path.join(RUNTIME_DIR, "YandexTelemost.exe")), "runtime-cache/YandexTelemost.exe missing");

  const beforeSnap = {
    localYandex: path.join(process.env.LOCALAPPDATA, "Yandex"),
    roamingYandex: path.join(process.env.APPDATA, "Yandex"),
    hadLocalYandex: fs.existsSync(path.join(process.env.LOCALAPPDATA, "Yandex")),
    hadRoamingYandex: fs.existsSync(path.join(process.env.APPDATA, "Yandex")),
    hadRegTm: regExists("HKCU:\\Software\\Yandex\\Telemost"),
    hadRegKimerra: regExists("HKCU:\\Software\\Kimerra"),
    hadRunTm: regExists("HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "Yandex.Telemost"),
    hadRunKimerra: regExists("HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "Kimerra")
  };

  fs.copyFileSync(PATCH_SRC, PATCH_EXE);
  let cdp = null;

  try {
    const child = spawn(PATCH_EXE, [], { detached: true, stdio: "ignore", cwd: RUNTIME_DIR });
    child.unref();

    const found = await discoverCdpTarget(25000);
    assert(!!found.target, "Failed finding CDP target for Kimerra.exe; seen=" + JSON.stringify(found.allUrls));
    console.log("  CDP target URL:", found.target.url);
    cdp = new CdpSession(found.target.webSocketDebuggerUrl);

    // Wait for injected Kimerra namespace
    let nsReady = false;
    for (let i = 0; i < 40; i++) {
      nsReady = await cdp.eval(`!!(window.Kimerra && window.Kimerra.Api && window.Kimerra.UI)`);
      if (nsReady) break;
      await sleep(300);
    }
    assert(nsReady, "window.Kimerra namespace was not injected");

    // 1. Login Screen Guard + Pre-login Yandex Update Banner Hiding when unauthenticated
    await sleep(900);
    const guardRes = await cdp.eval(`(async () => {
      const updTag = document.createElement("div");
      updTag.setAttribute("data-test-tag", "panel_update_available");
      updTag.innerHTML = "<span>Доступна новая версия</span><button>Обновить</button>";
      document.body.prepend(updTag);
      const updGeneric = document.createElement("div");
      updGeneric.className = "yamb-top-upd-sim";
      updGeneric.innerHTML = "<span>Доступна новая версия</span><button>Обновить</button>";
      document.body.prepend(updGeneric);
      window.Kimerra.Api.syncYandexUpdateBannerVisibility();
      await new Promise(r => setTimeout(r, 80));
      const tagHiddenPre = getComputedStyle(updTag).display === "none";
      const genHiddenPre = getComputedStyle(updGeneric).display === "none";
      updTag.remove();
      updGeneric.remove();
      return {
        active: document.body.classList.contains("tc-active"),
        hasRail: !!document.getElementById("tc-guild-rail"),
        authId: window.Kimerra.Api.getState()?.authId || null,
        tagHiddenPre,
        genHiddenPre
      };
    })()`);
    assert(!guardRes.active && !guardRes.hasRail && guardRes.tagHiddenPre && guardRes.genHiddenPre, "Login guard or pre-login update bar hiding failed! " + JSON.stringify(guardRes));
    console.log("  [OK] Login guard + pre-login update banner hiding held:", JSON.stringify(guardRes));

    // Simulate Telemost login state in-page when host has no active cookies
    const simLogin = await cdp.eval(`(() => {
      const NS = window.Kimerra;
      if (!document.querySelector(".yamb-root__layout")) {
        const root = document.createElement("div");
        root.className = "yamb-root__layout";
        root.innerHTML = "<div class='yamb-Main'></div>";
        document.body.appendChild(root);
      }
      const fakeState = {
        authId: "me-guid-1",
        users: {
          "me-guid-1": { guid: "me-guid-1", display_name: "Test Tester", nickname: "tester", is_guest: false },
          "u2": { guid: "u2", display_name: "Peer User", nickname: "peer", is_guest: false }
        },
        chats: {}
      };
      NS.Api.store = {
        getState: () => fakeState,
        subscribe: () => () => {}
      };
      NS.Api.discover = () => true;
      NS.Api.getState = () => fakeState;
      NS.Api.apiClient = NS.Api.apiClient || { fetchChatHistory: async () => [], sendMessage: async () => ({}) };
      return true;
    })()`);
    assert(simLogin, "Failed to inject mock login state");

    let mounted = false;
    for (let i = 0; i < 30; i++) {
      mounted = await cdp.eval(`document.body.classList.contains("tc-active") && !!document.getElementById("tc-guild-rail")`);
      if (mounted) break;
      await sleep(250);
    }
    assert(mounted, "Kimerra UI did not auto-mount after Telemost authentication");
    console.log("  [OK] Auto-mounted Kimerra right after authentication");

    // 2. Version 1.0.1 + Branding + Title + Notification Blocker default
    await sleep(600);
    const brand = await cdp.eval(`(async () => {
      const NS = window.Kimerra;
      const homeImg = document.querySelector("[data-act='home'] img.tc-kimerra-logo");
      const fav = document.querySelector("link[rel*='icon']");
      const st = await NS.Api.nativeStatus();
      const sys = await NS.Api.nativeGetSystemPrefs();
      return {
        native: window.__TC_NATIVE__,
        title: document.title,
        hasHomeLogo: !!(homeImg && homeImg.src && homeImg.src.startsWith("data:image/png;base64,") && homeImg.complete && homeImg.naturalWidth > 0),
        hasFavicon: !!(fav && fav.href && fav.href.startsWith("data:image/png;base64,")),
        blockYmNotif: NS.Api.blockYandexNotifications,
        hasBlockClass: document.body.classList.contains("tc-block-ym-notif"),
        sys,
        trayMode: st && st.trayMode
      };
    })()`);
    assert(brand.native.appName === "Kimerra" && brand.native.version === "1.0.3", "Version mismatch: " + JSON.stringify(brand.native));
    assert(brand.hasHomeLogo && brand.hasFavicon, "Logo/favicon missing");
    assert(brand.blockYmNotif === true && brand.hasBlockClass, "Yandex notification blocker should default ON");
    assert(brand.sys && brand.sys.ok && brand.sys.gpuAccel === true && brand.sys.autoStart === false, "System prefs default mismatch: " + JSON.stringify(brand.sys));
    console.log("  [OK] v1.0.3 Branding, Notif Blocker & System Prefs:", JSON.stringify({ version: brand.native.version, sys: brand.sys }));

    // 3. System Prefs (/api/system/prefs): autoStart registry round-trip + gpuAccel round-trip
    await cdp.eval(`window.Kimerra.Api.nativeSetSystemPrefs({ autoStart: true, gpuAccel: false })`);
    assert(regExists("HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "Kimerra"), "autoStart Run\\Kimerra was not written");
    const sysOff = await cdp.eval(`window.Kimerra.Api.nativeSetSystemPrefs({ autoStart: false, gpuAccel: true })`);
    assert(!regExists("HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "Kimerra"), "autoStart Run\\Kimerra was not removed");
    assert(sysOff.gpuAccel === true && sysOff.autoStart === false, "System prefs restore failed: " + JSON.stringify(sysOff));
    console.log("  [OK] /api/system/prefs autoStart & gpuAccel round-trip");

    // 4. SDP bitrates + extmaps + Live HD Capture + Binary WS Server + WebCodecs Decode
    const hdLiveRes = await cdp.eval(`(async () => {
      const NS = window.Kimerra;
      const sampleSdp = [
        "v=0",
        "o=- 1 2 IN IP4 127.0.0.1",
        "m=video 9 UDP/TLS/RTP/SAVPF 96 97",
        "c=IN IP4 0.0.0.0",
        "a=rtpmap:96 H264/90000",
        "a=fmtp:96 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f",
        "a=rtpmap:97 VP8/90000",
        "a=extmap:1 http://www.webrtc.org/experiments/rtp-hdrext/abs-send-time",
        "a=extmap:2 http://www.ietf.org/id/draft-holmer-rmcat-transport-wide-cc-extensions-01",
        "a=extmap:9 urn:ietf:params:rtp-hdrext:framemarking"
      ].join("\\r\\n") + "\\r\\n";
      const sdpOut = NS.HdRtc.compactSdp(sampleSdp, 256, 18000);
      const origNativeStart = NS.Api.nativeHdStreamStart.bind(NS.Api);
      let startRes = null;
      NS.Api.nativeHdStreamStart = async (p) => { startRes = await origNativeStart(p); return startRes; };
      await NS.HdRtc.startCapture("test_hd", "me-guid-1", { preset: "hd60", fps: 30, bitrate: 8000, audio: false });
      NS.Api.nativeHdStreamStart = origNativeStart;
      await new Promise(r => setTimeout(r, 1200));
      const st = await NS.Api.nativeHdStreamStatus();
      return {
        hasAbsTime: sdpOut.includes("abs-send-time"),
        hasTwcc: sdpOut.includes("transport-wide-cc"),
        hasBas: sdpOut.includes("b=AS:18000"),
        hasXgoogle: sdpOut.includes("x-google-max-bitrate=18000"),
        ok: st.ok,
        framesSent: st.framesSent,
        decodedFrames: NS.HdRtc.decodedFrames,
        wsPort: startRes ? startRes.wsPort : 0
      };
    })()`);
    let nodeWsFrames = 0;
    if (hdLiveRes.wsPort > 0) {
      nodeWsFrames = await new Promise((resP) => {
        const tws = new WebSocket("ws://127.0.0.1:" + hdLiveRes.wsPort);
        let frames = 0;
        tws.onmessage = () => { frames++; if (frames >= 2) { try { tws.close(); } catch {} resP(frames); } };
        tws.onerror = () => resP(frames);
        setTimeout(() => { try { tws.close(); } catch {} resP(frames); }, 1000);
      });
    }
    await cdp.eval(`window.Kimerra.HdRtc.stopAll()`);
    assert(hdLiveRes.hasAbsTime && hdLiveRes.hasTwcc && hdLiveRes.hasBas && hdLiveRes.hasXgoogle, "compactSdp failed: " + JSON.stringify(hdLiveRes));
    assert(hdLiveRes.ok && hdLiveRes.framesSent > 0 && hdLiveRes.decodedFrames > 0 && nodeWsFrames >= 2, "Live HD Capture / Decode / Binary WS failed: " + JSON.stringify({ ...hdLiveRes, nodeWsFrames }));
    console.log("  [OK] compactSdp + Live HD Capture + WebCodecs Decode + Binary WS:", JSON.stringify({ ...hdLiveRes, nodeWsFrames }));

    // 5. Zero DOM flicker on #tc-hd-video + Separate voiceChannelId + Stage Fullscreen Exit on Leave + Kick vs Ban + Sidebar/Header Checks
    const stageAndSyncRes = await cdp.eval(`(async () => {
      const NS = window.Kimerra;
      const myGuid = "me-guid-1";
      const ch1 = "ch_test_1", ch2 = "ch_test_2";
      NS.Api.extraChats.set(ch1, { chat_id: ch1, name: "AlphaRoom", type: "group", creator_guid: myGuid, members: [myGuid, "u2"], relations: { role: 2 } });
      NS.Api.extraChats.set(ch2, { chat_id: ch2, name: "BetaChat", type: "group", creator_guid: myGuid, members: [myGuid, "u2"], relations: { role: 2 } });
      const mkState = (name, rUrl) => ({
        v: 1, creator: myGuid, admin: myGuid,
        rooms: [{ id: "r1", name: "Voice 1", url: rUrl }, { id: "r2", name: "Voice 2", url: rUrl }]
      });
      NS.Sync._upsertFetchedMessages(ch1, [{
        chatId: ch1, timestamp: 1000, version: 1, from: { guid: myGuid }, type: "plain",
        data: { text: { message_text: "⟪TC:STATE⟫" + JSON.stringify(mkState("Alpha", "https://telemost.yandex.ru/j/111")) } }
      }]);
      NS.Sync._upsertFetchedMessages(ch2, [{
        chatId: ch2, timestamp: 1001, version: 1, from: { guid: myGuid }, type: "plain",
        data: { text: { message_text: "⟪TC:STATE⟫" + JSON.stringify(mkState("Beta", "https://telemost.yandex.ru/j/222")) } }
      }]);

      // Enter room r1 on ch1 cleanly without launching real call
      NS.Sync.homeMode = false;
      NS.Sync.activeChannelId = ch1;
      NS.Sync.voiceChannelId = ch1;
      NS.Sync.activeRoomId = "r1";
      NS.Sync.selfHdStream = { id: "self-1", label: "2K60", ts: Date.now() };
      NS.Sync.showSelfHdInStage = true;
      NS.UI.docked = true;
      NS.UI.render();
      const vid1 = document.getElementById("tc-hd-video");
      NS.UI.render();
      const vid2 = document.getElementById("tc-hd-video");
      const sameVideoDom = !!(vid1 && vid2 && vid1 === vid2);
      NS.Sync.selfHdStream = null;

      // Spy nativeDock when switching activeChannelId -> ch2 while still in ch1 voice
      const dockCalls = [];
      const origDock = NS.Api.nativeDock;
      NS.Api.nativeDock = async (cfg) => { dockCalls.push(cfg); return { ok: true }; };
      NS.UI._lastDockKey = "";
      NS.UI.stageMode = "fullscreen";
      NS.Sync.activeChannelId = ch2;
      NS.UI.render();
      NS.UI.forceSyncDockNow();
      await new Promise(r => setTimeout(r, 40));
      const voicePreserved = NS.Sync.voiceChannelId === ch1 && NS.Sync.activeRoomId === "r1";
      const lastDock = dockCalls[dockCalls.length - 1] || null;
      NS.Api.nativeDock = origDock;

      // Clean leave must exit fullscreen
      NS.Sync.activeChannelId = ch1;
      NS.Sync.voiceChannelId = null;
      NS.Sync.activeRoomId = null;
      NS.UI.setStageMode("embedded");

      // Soft Kick vs Ban vs Unban test (mock Yandex network calls in memory)
      let apiKickCalled = 0, apiAddCalled = 0;
      const origApiKick = NS.Api.kickMemberFromChat;
      const origApiAdd = NS.Api.addMemberToChat;
      const origEditSilent = NS.Api.editSilentMessage;
      const origSendSilent = NS.Api.sendSilentMessage;
      const origFetchHist = NS.Api.fetchChatHistory;
      const origFetchMem = NS.Api.fetchChatMembers;
      const origSend = NS.Sync.sendProtocolMessage;
      NS.Api.kickMemberFromChat = async () => { apiKickCalled++; return { ok: true }; };
      NS.Api.addMemberToChat = async () => { apiAddCalled++; return { ok: true }; };
      NS.Api.editSilentMessage = async (cid, prev, text) => {
        const ts = (prev?.timestamp || 1000) + 100;
        const msg = { chatId: cid, messageId: "m-" + ts, timestamp: ts, version: 2, from: { guid: myGuid }, type: "plain", data: { text: { message_text: text } } };
        NS.Sync._upsertFetchedMessages(cid, [msg]);
        return { messageId: msg.messageId, timestamp: ts, version: 2 };
      };
      NS.Api.sendSilentMessage = async (cid, text) => NS.Api.editSilentMessage(cid, null, text);
      NS.Api.fetchChatHistory = async (cid) => ({ messages: NS.Sync.fetchedMessagesByChat.get(cid) || [] });
      NS.Api.fetchChatMembers = async () => [{ guid: myGuid }, { guid: "u2" }];
      NS.Sync.sendProtocolMessage = async () => ({ ok: true });

      await NS.Sync.sendModerationCommand(ch1, "u2", "kick");
      const kickApiAfterKick = apiKickCalled;
      const kickedInState = !!(NS.Sync.getChannelView(ch1)?.kicked?.u2);
      await NS.Sync.banMember(ch1, "u2");
      const kickApiAfterBan = apiKickCalled;
      await NS.Sync.unbanMember(ch1, "u2");
      const addApiAfterUnban = apiAddCalled;

      NS.Api.kickMemberFromChat = origApiKick;
      NS.Api.addMemberToChat = origApiAdd;
      NS.Api.editSilentMessage = origEditSilent;
      NS.Api.sendSilentMessage = origSendSilent;
      NS.Api.fetchChatHistory = origFetchHist;
      NS.Api.fetchChatMembers = origFetchMem;
      NS.Sync.sendProtocolMessage = origSend;

      // Tooltip hover check on guild rail icon
      NS.UI.renderGuildRail();
      const chBtn = document.querySelector("#tc-guild-rail [data-chat-id='" + ch1 + "'][data-tip]") || document.querySelector("#tc-guild-rail [data-tip]");
      if (chBtn) chBtn.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }));
      const tipEl = document.getElementById("tc-rail-tooltip");
      const tipDbg = {
        chBtnFound: !!chBtn,
        tipText: tipEl ? tipEl.textContent : null,
        tipDisplay: tipEl ? tipEl.style.display : null,
        chats: NS.Sync.getChannels().map(c => c.chat_id)
      };
      const tooltipOk = !!(tipEl && tipEl.style.display === "block" && tipEl.textContent.length > 0);
      if (chBtn) chBtn.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));

      return {
        sameVideoDom,
        voicePreserved,
        lastDock,
        kickApiAfterKick,
        kickedInState,
        kickApiAfterBan,
        addApiAfterUnban,
        tooltipOk,
        tipDbg
      };
    })()`);
    assert(stageAndSyncRes.sameVideoDom, "#tc-hd-video DOM node was recreated on UI render (flicker regression)!");
    assert(stageAndSyncRes.voicePreserved, "voiceChannelId did not stay independent when inspecting another channel");
    assert(stageAndSyncRes.lastDock && stageAndSyncRes.lastDock.occluded === true, "Expected docked call occluded:true when inspecting another channel: " + JSON.stringify(stageAndSyncRes.lastDock));
    assert(stageAndSyncRes.kickApiAfterKick === 0 && stageAndSyncRes.kickedInState && stageAndSyncRes.kickApiAfterBan === 1 && stageAndSyncRes.addApiAfterUnban === 1, "Kick/Ban/Unban API calls mismatch: " + JSON.stringify(stageAndSyncRes));
    assert(stageAndSyncRes.tooltipOk, "#tc-rail-tooltip did not show on rail icon hover: " + JSON.stringify(stageAndSyncRes.tipDbg));
    console.log("  [OK] Zero-Flicker HD DOM, voiceChannelId Occlusion, Soft Kick/Ban/Unban & Tooltip:", JSON.stringify(stageAndSyncRes));

    // 6. Standard Mic VAD Disabled + Update Banner Toggle + Pinned TreeWalker + Wheel Scroll + Chat Resizer
    const uiWidgetsRes = await cdp.eval(`(async () => {
      const NS = window.Kimerra;
      // Mic Popover Standard disables VAD slider
      const btn = document.querySelector("[data-act='mic-menu']");
      await NS.UI.openAudioPopover("mic", btn);
      await NS.Sync.setVoiceProfile("standard");
      document.querySelector("[data-vprof='standard']")?.click();
      await new Promise(r => setTimeout(r, 80));
      const stdDisabled = document.getElementById("tc-ap-vad-rng")?.disabled === true;
      const stdLabel = document.getElementById("tc-ap-vad-lbl")?.textContent.trim();
      document.querySelector("[data-vprof='voice_isolation']")?.click();
      await new Promise(r => setTimeout(r, 80));
      const isoEnabled = document.getElementById("tc-ap-vad-rng")?.disabled === false;
      NS.UI.closeAudioPopover();

      // Update Banner & Sounds Toggle
      NS.Sync.updaterState.hasUpdate = true;
      NS.Sync.updaterState.latestVersion = "1.0.2";
      NS.Sync.setUpdaterPref("showBanner", true);
      NS.UI.renderUpdateBanner();
      const bannerShown = getComputedStyle(document.getElementById("tc-update-banner")).display !== "none";
      NS.UI.settingsTab = "sounds";
      await NS.UI.renderSettings();
      const kUpdChk = document.getElementById("tc-kimerra-upd-notif");
      kUpdChk.checked = false;
      kUpdChk.dispatchEvent(new Event("change"));
      const bannerHidden = getComputedStyle(document.getElementById("tc-update-banner")).display === "none";
      NS.Sync.setUpdaterPref("showBanner", true);
      NS.Sync.updaterState.hasUpdate = false;
      NS.UI.renderUpdateBanner();
      NS.UI.closeSettings();

      // Wheel scrolling test on .tc-settings-content
      NS.UI.openSettings("sounds");
      await NS.UI.renderSettings();
      const scEl = document.querySelector("#tc-settings-root .tc-settings-content");
      const paneEl = scEl.querySelector(".tc-settings-pane");
      const filler = document.createElement("div");
      filler.style.height = "1600px";
      filler.style.minHeight = "1600px";
      filler.style.flexShrink = "0";
      paneEl.appendChild(filler);
      scEl.scrollTop = 0;
      const scDiag = { sh: scEl.scrollHeight, ch: scEl.clientHeight, ovY: getComputedStyle(scEl).overflowY, disp: getComputedStyle(document.getElementById("tc-settings-root")).display };
      filler.dispatchEvent(new WheelEvent("wheel", { deltaY: 180, bubbles: true, cancelable: true }));
      const scrolledTop = scEl.scrollTop;
      NS.UI.closeSettings();

      // Pinned ⟪TC:STATE⟫ TreeWalker hiding test
      const yChat = document.querySelector(".yamb-Main") || document.body;
      const pinBox = document.createElement("div");
      pinBox.className = "yamb-pinned-bar-test";
      pinBox.innerHTML = '<span>Закреплено</span><span>⟪TC:STATE⟫{"v":1}</span>';
      yChat.appendChild(pinBox);
      await new Promise(r => setTimeout(r, 150));
      const pinHidden = pinBox.getAttribute("data-tc-hidden") === "1" || getComputedStyle(pinBox).display === "none";
      pinBox.remove();

      // Onboarding popup hiding test ("Ширину колонок можно менять" / "А что ещё?") + green Yandex update bar + All 10 Settings tabs (incl. Portable Updates tab!)
      NS.UI.settingsTab = "sounds";
      await NS.UI.renderSettings();
      const ymNotifChkDefault = document.getElementById("tc-block-ym-notif")?.checked;
      NS.UI.closeSettings();

      const ymUpdBar = document.createElement("div");
      ymUpdBar.setAttribute("name", "panel_update_available");
      ymUpdBar.innerHTML = "<span>Доступна новая версия</span><button>Обновить</button>";
      document.body.prepend(ymUpdBar);
      await new Promise(r => setTimeout(r, 80));
      const ymUpdHiddenOn = getComputedStyle(ymUpdBar).display === "none";
      NS.Api.setBlockYandexNotifications(false);
      NS.UI.hideYandexOnboardingPopups();
      const ymUpdVisibleOff = getComputedStyle(ymUpdBar).display !== "none";
      NS.Api.setBlockYandexNotifications(true);
      NS.UI.hideYandexOnboardingPopups();
      const ymUpdHiddenReOn = getComputedStyle(ymUpdBar).display === "none";
      ymUpdBar.remove();

      const promo = document.createElement("div");
      promo.className = "ui-popup yamb-onboarding-card";
      promo.innerHTML = "<div>Ширину колонок можно менять</div><button>А что ещё?</button>";
      document.body.appendChild(promo);
      await new Promise(r => setTimeout(r, 80));
      const promoHidden = promo.getAttribute("data-tc-hidden") === "1" || getComputedStyle(promo).display === "none";
      promo.remove();

      // Click EVERY settings tab including Updates with simulated Portable=true
      NS.UI.openSettings("account");
      await new Promise(r => setTimeout(r, 120));
      const tabIds = ["account", "voice", "hdstream", "hotkeys", "overlay", "appearance", "sounds", "system", "updates", "about"];
      const tabResults = {};
      const origPort = NS.Sync.updaterState.isPortable;
      NS.Sync.updaterState.isPortable = true;
      for (const tid of tabIds) {
        const btnTab = document.querySelector("#tc-settings-root [data-stab='" + tid + "']");
        if (!btnTab) { tabResults[tid] = "NO_BTN"; continue; }
        btnTab.click();
        await new Promise(r => setTimeout(r, 90));
        const paneTxt = document.querySelector("#tc-settings-root .tc-settings-pane")?.textContent || "";
        tabResults[tid] = {
          active: NS.UI.settingsTab === tid,
          hasH2: !!document.querySelector("#tc-settings-root .tc-settings-pane h2"),
          hasCheckBtn: tid === "updates" ? !!document.getElementById("tc-upd-check") : true,
          hasPortBanner: tid === "updates" ? paneTxt.includes("Портативный режим (Единый файл KimerraPortable.exe)") && paneTxt.includes("v1.0.3") : true,
          noErr: !paneTxt.includes("Ошибка отображения вкладки")
        };
      }
      NS.Sync.updaterState.isPortable = origPort;
      NS.UI.closeSettings();

      // Sidebar width resizer drag + dblclick reset
      const sbResizer = document.getElementById("tc-sidebar-resizer");
      const beforeSbW = NS.UI.sidebarWidth;
      sbResizer.dispatchEvent(new MouseEvent("mousedown", { clientX: 316, bubbles: true }));
      window.dispatchEvent(new MouseEvent("mousemove", { clientX: 376, bubbles: true }));
      window.dispatchEvent(new MouseEvent("mouseup", { clientX: 376, bubbles: true }));
      const afterSbW = NS.UI.sidebarWidth;
      const cssVarSbW = getComputedStyle(document.documentElement).getPropertyValue("--tc-sidebar-width").trim();
      sbResizer.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      const resetSbW = NS.UI.sidebarWidth;
      NS.UI.sidebarWidth = beforeSbW;
      NS.UI.applyThemePrefs();

      // Channel drag-and-drop reorder test
      localStorage.removeItem("tc_channel_order");
      NS.Sync.channelOrder = [];
      const stObj = NS.Api.getState();
      stObj.chats = {
        "chdnd1": { chat_id: "chdnd1", name: "ChanOne", type: "group", creator_guid: "me-guid-1", members: ["me-guid-1"], relations: { role: 2 } },
        "chdnd2": { chat_id: "chdnd2", name: "ChanTwo", type: "group", creator_guid: "me-guid-1", members: ["me-guid-1"], relations: { role: 2 } }
      };
      NS.UI.renderGuildRail();
      const beforeOrd = Array.from(document.querySelectorAll("#tc-guild-rail .tc-guild-wrap[data-chat-id]")).map(w => w.dataset.chatId);
      const wrap1 = document.querySelector("#tc-guild-rail .tc-guild-wrap[data-chat-id='chdnd1']");
      const wrap2 = document.querySelector("#tc-guild-rail .tc-guild-wrap[data-chat-id='chdnd2']");
      const r1 = wrap1.getBoundingClientRect();
      const r2 = wrap2.getBoundingClientRect();
      wrap1.dispatchEvent(new MouseEvent("mousedown", { button: 0, clientX: r1.left + 10, clientY: r1.top + 10, bubbles: true }));
      window.dispatchEvent(new MouseEvent("mousemove", { clientX: r2.left + 10, clientY: r2.bottom - 2, bubbles: true }));
      window.dispatchEvent(new MouseEvent("mouseup", { clientX: r2.left + 10, clientY: r2.bottom - 2, bubbles: true }));
      const afterOrd = Array.from(document.querySelectorAll("#tc-guild-rail .tc-guild-wrap[data-chat-id]")).map(w => w.dataset.chatId);
      const savedOrd = localStorage.getItem("tc_channel_order");
      stObj.chats = {};
      localStorage.removeItem("tc_channel_order");
      NS.Sync.channelOrder = [];
      NS.UI.renderGuildRail();

      // Chat resizer drag test
      const resizer = document.getElementById("tc-chat-resizer");
      const beforeW = NS.UI.chatWidth;
      resizer.dispatchEvent(new MouseEvent("mousedown", { clientX: 800, bubbles: true }));
      window.dispatchEvent(new MouseEvent("mousemove", { clientX: 740, bubbles: true }));
      window.dispatchEvent(new MouseEvent("mouseup", { clientX: 740, bubbles: true }));
      const afterW = NS.UI.chatWidth;
      const cssVarW = getComputedStyle(document.documentElement).getPropertyValue("--tc-chat-width").trim();
      // restore
      NS.UI.chatWidth = beforeW;
      NS.UI.applyThemePrefs();

      return { stdDisabled, stdLabel, isoEnabled, bannerShown, bannerHidden, scrolledTop, scDiag, pinHidden, ymNotifChkDefault, ymUpdHiddenOn, ymUpdVisibleOff, ymUpdHiddenReOn, tabResults, promoHidden, beforeSbW, afterSbW, cssVarSbW, resetSbW, beforeOrd, afterOrd, savedOrd, beforeW, afterW, cssVarW };
    })()`);
    assert(uiWidgetsRes.stdDisabled && uiWidgetsRes.stdLabel.includes("Стандарт") && uiWidgetsRes.isoEnabled, "Standard VAD toggle failed: " + JSON.stringify(uiWidgetsRes));
    assert(uiWidgetsRes.bannerShown && uiWidgetsRes.bannerHidden, "Update banner show/hide failed: " + JSON.stringify(uiWidgetsRes));
    assert(uiWidgetsRes.scrolledTop > 0, "Wheel scroll did not scroll container: " + JSON.stringify(uiWidgetsRes));
    assert(uiWidgetsRes.pinHidden, "TreeWalker failed to hide pinned ⟪TC:STATE⟫ element");
    assert(uiWidgetsRes.ymNotifChkDefault === false && uiWidgetsRes.promoHidden && uiWidgetsRes.ymUpdHiddenOn && uiWidgetsRes.ymUpdVisibleOff && uiWidgetsRes.ymUpdHiddenReOn, "Notification default OFF, onboarding hider or Yandex update bar toggle failed: " + JSON.stringify(uiWidgetsRes));
    for (const [k, v] of Object.entries(uiWidgetsRes.tabResults || {})) {
      assert(v && v.active && v.hasH2 && v.hasCheckBtn && v.hasPortBanner && v.noErr, `Settings tab '${k}' failed: ${JSON.stringify(v)}`);
    }
    assert(uiWidgetsRes.afterSbW > uiWidgetsRes.beforeSbW && uiWidgetsRes.cssVarSbW === `${uiWidgetsRes.afterSbW}px` && uiWidgetsRes.resetSbW === 244, "Sidebar resizer drag/reset failed: " + JSON.stringify(uiWidgetsRes));
    assert(JSON.stringify(uiWidgetsRes.beforeOrd) !== JSON.stringify(uiWidgetsRes.afterOrd) && uiWidgetsRes.afterOrd.indexOf("chdnd2") < uiWidgetsRes.afterOrd.indexOf("chdnd1") && uiWidgetsRes.savedOrd && uiWidgetsRes.savedOrd.includes("chdnd2"), "Channel drag reorder failed: " + JSON.stringify(uiWidgetsRes));
    assert(uiWidgetsRes.afterW > uiWidgetsRes.beforeW && uiWidgetsRes.cssVarW === `${uiWidgetsRes.afterW}px`, "Chat resizer drag failed: " + JSON.stringify(uiWidgetsRes));
    console.log("  [OK] Mic Lock, Banner, Scroll, Pin/Promo Hide, Sidebar & Chat Resizers, Channel D&D:", JSON.stringify(uiWidgetsRes));

    // Quit cleanly
    await cdp.eval(`window.Kimerra.Api.nativeQuit()`).catch(() => {});
    cdp.close();
    cdp = null;
    for (let i = 0; i < 20; i++) {
      if (getTelemostProcs().length === 0) break;
      await sleep(350);
    }
    const leftover = getTelemostProcs();
    assert(leftover.length === 0, "Leftover processes after Patch quit: " + JSON.stringify(leftover));
    console.log("  [OK] Patch clean exit (0 leftover processes)\n");
  } catch (err) {
    console.error("  [TEST 1 ERROR]", err);
    throw err;
  } finally {
    if (cdp) cdp.close();
    cleanupTestEnv(beforeSnap);
    await sleep(400);
    if (fs.existsSync(PATCH_EXE)) {
      try { fs.rmSync(PATCH_EXE, { force: true }); } catch {}
    }
  }
}

function readPortableFooter(exePath) {
  const FOOTER_SZ = 56;
  const fd = fs.openSync(exePath, "r");
  const stat = fs.fstatSync(fd);
  const buf = Buffer.alloc(FOOTER_SZ);
  fs.readSync(fd, buf, 0, FOOTER_SZ, stat.size - FOOTER_SZ);
  fs.closeSync(fd);
  const magic = buf.toString("ascii", 0, 8);
  const runtimeOffset = buf.readBigUInt64LE(8);
  const runtimeSize = buf.readBigUInt64LE(16);
  const profileOffset = buf.readBigUInt64LE(24);
  const profileSize = buf.readBigUInt64LE(32);
  const version = buf.readUInt32LE(48);
  return { magic, runtimeOffset, runtimeSize, profileOffset, profileSize, version, totalSize: stat.size };
}

async function runPortableTest() {
  console.log("=== [TEST 2] Zero-Trace KimerraPortable.exe (Two-Cycle Settings Persistence) ===");
  assert(fs.existsSync(PORTABLE_EXE_SRC), "KimerraPortable.exe missing: " + PORTABLE_EXE_SRC);
  assert(!fs.existsSync(STUB_EXE_SRC), "KimerraPortableStub.exe must NOT exist in dist for single-file release!");
  console.log("  [OK] Confirmed dist has NO KimerraPortableStub.exe");

  const isoDir = path.join(BUILD_DIR, "portable-test");
  fs.rmSync(isoDir, { recursive: true, force: true });
  fs.mkdirSync(isoDir, { recursive: true });
  const isoExe = path.join(isoDir, "KimerraPortable.exe");
  fs.copyFileSync(PORTABLE_EXE_SRC, isoExe);

  const preFooter = readPortableFooter(isoExe);
  assert(preFooter.magic === "YTCPRT01" && preFooter.profileSize === 0n, "Unexpected initial footer");

  const localYandex = path.join(process.env.LOCALAPPDATA, "Yandex");
  const hadLocalYandexBefore = fs.existsSync(localYandex);
  const regBefore = ps(`if (Test-Path 'HKCU:\\Software\\Yandex\\Telemost') { (Get-ItemProperty 'HKCU:\\Software\\Yandex\\Telemost').MessengerDeviceId } else { 'NONE' }`);
  const runBefore = ps(`try { (Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -ErrorAction Stop).'Yandex.Telemost' } catch { 'ABSENT' }`);

  const launchAndAttach = async (label) => {
    console.log(`  [${label}] Launching isolated KimerraPortable.exe...`);
    const tStart = Date.now();
    const child = spawn(isoExe, [], { detached: true, stdio: "ignore", cwd: isoDir });
    child.unref();

    let tmPath = "";
    let tmPid = 0;
    for (let i = 0; i < 120; i++) {
      const procs = getTelemostProcs();
      const tm = procs.find((p) => p.ProcessName === "YandexTelemost" && p.Path && p.Path.toLowerCase().includes("\\kimerrart"));
      if (tm) {
        tmPath = tm.Path;
        tmPid = tm.Id;
        break;
      }
      await sleep(250);
    }
    const startupMs = Date.now() - tStart;
    assert(!!tmPath, `[${label}] Portable YandexTelemost.exe never launched from %TEMP%\\KimerraRT`);
    console.log(`  [OK] [${label}] Extracted & launched in ${startupMs} ms from ${tmPath} (PID ${tmPid})`);

    const found = await discoverCdpTarget(15000);
    assert(!!found.target, `[${label}] Portable CDP target not reachable`);
    const cdp = new CdpSession(found.target.webSocketDebuggerUrl);
    for (let i = 0; i < 30; i++) {
      const hasK = await cdp.eval(`!!(window.Kimerra && window.Kimerra.Api && window.Kimerra.UI)`).catch(() => false);
      if (hasK) break;
      await sleep(250);
    }
    await sleep(900);
    return { cdp, startupMs };
  };

  const quitAndVerifyZeroTrace = async (cdp, label) => {
    const tClose = Date.now();
    await cdp.eval(`window.Kimerra.Api.nativeQuit()`).catch(() => {});
    cdp.close();
    for (let i = 0; i < 60; i++) {
      if (getTelemostProcs().length === 0) {
        const leftoverTemp = fs.readdirSync(process.env.TEMP).filter((d) => /^KimerraRT|^YTC_|^ytc_flush_/i.test(d));
        if (leftoverTemp.length === 0) break;
      }
      await sleep(250);
    }
    const closeMs = Date.now() - tClose;
    await sleep(450);

    const procsAfter = getTelemostProcs();
    assert(procsAfter.length === 0, `[${label}] Leftover processes after Portable exit: ` + JSON.stringify(procsAfter));
    const tempLeft = fs.readdirSync(process.env.TEMP).filter((d) => /^KimerraRT|^YTC_|^ytc_flush_/i.test(d));
    assert(tempLeft.length === 0, `[${label}] Leftover %TEMP% sandbox files: ` + JSON.stringify(tempLeft));
    if (!hadLocalYandexBefore && fs.existsSync(localYandex)) {
      throw new Error(`[${label}] Portable left AppData\\Local\\Yandex behind on clean host!`);
    }
    const regAfter = ps(`if (Test-Path 'HKCU:\\Software\\Yandex\\Telemost') { (Get-ItemProperty 'HKCU:\\Software\\Yandex\\Telemost').MessengerDeviceId } else { 'NONE' }`);
    const yandexRootLeft = ps(`if (-not (Test-Path 'HKCU:\\Software\\Yandex')) { 'NONE' } else { 'EXISTS' }`);
    const runAfter = ps(`try { (Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -ErrorAction Stop).'Yandex.Telemost' } catch { 'ABSENT' }`);
    assert(regAfter === regBefore, `[${label}] Registry mismatch! Before=${regBefore} After=${regAfter}`);
    if (regBefore === "NONE") {
      assert(yandexRootLeft === "NONE", `[${label}] HKCU:\\Software\\Yandex leftover key still exists!`);
    }
    assert(runAfter === runBefore, `[${label}] Run key mismatch! Before=${runBefore} After=${runAfter}`);
    const isoContents = fs.readdirSync(isoDir);
    assert(isoContents.length === 1 && isoContents[0] === "KimerraPortable.exe", `[${label}] Portable left sidecar files: ` + JSON.stringify(isoContents));
    const postFooter = readPortableFooter(isoExe);
    assert(postFooter.magic === "YTCPRT01" && postFooter.profileSize > 0n && postFooter.profileSize < 64n * 1024n * 1024n, `[${label}] Unexpected Portable profile trailer size: ${postFooter.profileSize}`);
    console.log(`  [OK] [${label}] Zero-Trace close in ${closeMs} ms! 0 temp/sidecars/registry residue, profile=${postFooter.profileSize} bytes`);
  };

  // Run 1: Verify login guard, resized login window, pre-login update banner hiding, dummy Setup.msi skip & settings change
  const r1 = await launchAndAttach("Run1");
  await sleep(600);
  const winRect = ps(`
    Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class WinR { public struct R { public int L,T,R1,B; } [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r); }'
    $p = Get-Process YandexTelemost -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    if ($p) { $rc = New-Object WinR+R; [WinR]::GetWindowRect($p.MainWindowHandle, [ref]$rc) | Out-Null; "$($rc.R1 - $rc.L)x$($rc.B - $rc.T)" } else { "NOHWND" }
  `);
  const [wStr, hStr] = winRect.split("x");
  assert(parseInt(wStr, 10) >= 850 && parseInt(hStr, 10) >= 650, "Unauthenticated login window was NOT resized large enough! Got: " + winRect);
  console.log("  [OK] [Run1] Resized login window:", winRect);

  // Drop dummy Setup.msi inside active junctioned local_yt to ensure it is cleaned and NOT packed into profile
  const localYtSetup = path.join(localYandex, "Yandex.Telemost", "Setup.msi");
  fs.mkdirSync(path.dirname(localYtSetup), { recursive: true });
  fs.writeFileSync(localYtSetup, Buffer.alloc(65536, 0x41));

  const guard1 = await r1.cdp.eval(`(() => {
    const NS = window.Kimerra;
    const updEl = document.createElement("div");
    updEl.setAttribute("data-test-tag", "panel_update_available");
    updEl.innerHTML = "<span>Доступна новая версия</span><button>Обновить</button>";
    document.body.prepend(updEl);
    NS.Api.syncYandexUpdateBannerVisibility();
    const updHiddenPreLogin = getComputedStyle(updEl).display === "none";
    updEl.remove();

    const out = {
      hasKimerra: !!NS,
      active: document.body.classList.contains("tc-active"),
      hasRail: !!document.getElementById("tc-guild-rail"),
      ver: window.__TC_NATIVE__?.version,
      updHiddenPreLogin
    };
    localStorage.setItem("tc_block_ym_notif", "0");
    localStorage.setItem("tc_sidebar_width", "312");
    localStorage.setItem("tc_channel_order", '["ch_b","ch_a"]');
    NS.Api.setBlockYandexNotifications(false);
    return out;
  })()`);
  assert(guard1.hasKimerra && !guard1.active && !guard1.hasRail && guard1.ver === "1.0.3" && guard1.updHiddenPreLogin, "Run1 login guard/version/prelogin-upd failed: " + JSON.stringify(guard1));
  await sleep(350);
  await quitAndVerifyZeroTrace(r1.cdp, "Run1");

  // Run 2: Verify persisted localStorage settings survived inside KimerraPortable.exe
  const r2 = await launchAndAttach("Run2");
  const persisted = await r2.cdp.eval(`(() => ({
    lsNotif: localStorage.getItem("tc_block_ym_notif"),
    lsSidebarW: localStorage.getItem("tc_sidebar_width"),
    lsChanOrder: localStorage.getItem("tc_channel_order"),
    apiBlockNotif: window.Kimerra.Api.blockYandexNotifications,
    uiSidebarW: window.Kimerra.UI.sidebarWidth,
    ver: window.__TC_NATIVE__?.version
  }))()`);
  assert(
    persisted.ver === "1.0.3" &&
    persisted.lsNotif === "0" &&
    persisted.lsSidebarW === "312" &&
    persisted.lsChanOrder === '["ch_b","ch_a"]' &&
    persisted.apiBlockNotif === false &&
    persisted.uiSidebarW === 312,
    "Portable settings did NOT persist across restart! Got: " + JSON.stringify(persisted)
  );
  console.log("  [OK] [Run2] Portable settings persistence verified:", JSON.stringify(persisted));
  await quitAndVerifyZeroTrace(r2.cdp, "Run2");

  fs.rmSync(isoDir, { recursive: true, force: true });
}

(async () => {
  await runPatchTest();
  await runPortableTest();
  console.log("ALL_KIMERRA_CHECKS_PASSED");
})().catch((err) => {
  console.error("VERIFY_KIMERRA_FAILED:", err);
  process.exit(1);
});
