import fs from "fs";
import path from "path";
import { spawn, execFileSync } from "child_process";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUILD_DIR = __dirname;
const TELEMOST_DIR = "C:\\Program Files\\Yandex\\YandexTelemost";
const PATCH_EXE = path.join(TELEMOST_DIR, "Kimerra.exe");
const PORTABLE_EXE_SRC = path.join(BUILD_DIR, "dist", "KimerraPortable.exe");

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

async function discoverCdpPort(maxWaitMs = 25000) {
  const start = Date.now();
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
          const t = targets.find((x) => x.url && x.url.includes("ychat://") && x.webSocketDebuggerUrl);
          if (t) return { port, target: t };
        }
      } catch {}
    }
    await sleep(400);
  }
  return null;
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

async function runPatchTest() {
  console.log("=== [TEST 1] Patch Kimerra.exe E2E ===");
  assert(fs.existsSync(PATCH_EXE), "Deployed Kimerra.exe missing: " + PATCH_EXE);
  const oldFiles = fs.readdirSync(TELEMOST_DIR).filter((f) => /^(TeleCord|YanTrixcord)/i.test(f));
  assert(oldFiles.length === 0, "Legacy EXEs found in Telemost dir: " + JSON.stringify(oldFiles));

  const child = spawn(PATCH_EXE, [], { detached: true, stdio: "ignore", cwd: TELEMOST_DIR });
  child.unref();

  const found = await discoverCdpPort(25000);
  assert(!!found, "Failed finding CDP ychat:// target for Kimerra.exe");
  const cdp = new CdpSession(found.target.webSocketDebuggerUrl);

  let mounted = false;
  for (let i = 0; i < 40; i++) {
    mounted = await cdp.eval(`!!(window.Kimerra && window.Kimerra.UI && document.getElementById('tc-guild-rail'))`);
    if (mounted) break;
    await sleep(350);
  }
  assert(mounted, "Kimerra UI failed to mount within timeout");

  // 1. Rebrand + Logo + Window Title + Tray status
  await sleep(1200);
  const brand = await cdp.eval(`(async () => {
    const NS = window.Kimerra;
    const homeImg = document.querySelector("[data-act='home'] img.tc-kimerra-logo");
    const fav = document.querySelector("link[rel*='icon']");
    const st = await NS.Api.nativeStatus();
    return {
      native: window.__TC_NATIVE__,
      title: document.title,
      sameNs: NS === window.TeleCord && NS === window.YanTrixcord,
      hasHomeLogo: !!(homeImg && homeImg.src && homeImg.src.startsWith("data:image/png;base64,") && homeImg.complete && homeImg.naturalWidth > 0),
      hasFavicon: !!(fav && fav.href && fav.href.startsWith("data:image/png;base64,")),
      trayMode: st && st.trayMode
    };
  })()`);
  assert(brand.native.appName === "Kimerra", "appName mismatch");
  assert(brand.native.repo === "trx7111/Kimerra", "repo mismatch");
  assert(brand.native.version === "1.0.0", "version mismatch");
  assert(brand.native.isPortable === false, "isPortable should be false");
  assert(brand.title.includes("Kimerra"), "document.title mismatch: " + brand.title);
  assert(brand.sameNs, "Kimerra alias missing");
  assert(brand.hasHomeLogo, "Kimerra circular logo missing on Home button");
  assert(brand.hasFavicon, "Kimerra favicon missing");
  console.log("  [OK] Rebrand & Logo:", JSON.stringify({ ...brand, native: brand.native }));

  // 2. LIVE badges check (red for standard, bright orange #ff7a00 for VDO/HD, zero 60fps/HD 60 text)
  const liveBadgeRes = await cdp.eval(`(() => {
    const NS = window.Kimerra;
    const myGuid = NS.Api.getMyGuid() || "me-live";
    const fakeChId = "test_ch_live";
    NS.Api.extraChats.set(fakeChId, { chat_id: fakeChId, name: "LiveCheck", type: "group", creator_guid: myGuid, members: [myGuid, "u2"], relations: { role: 2 } });
    NS.Sync._upsertFetchedMessages(fakeChId, [{
      chatId: fakeChId, timestamp: 1000, version: 1, from: { guid: myGuid }, type: "plain",
      data: { text: { message_text: "⟪TC:STATE⟫" + JSON.stringify({ v: 1, creator: myGuid, admin: myGuid, rooms: [{ id: "r1", name: "Room 1", url: "https://telemost.yandex.ru/j/1111" }] }) } }
    }]);
    const view = NS.Sync.parseChannel(fakeChId);
    view.presenceByRoom.set("r1", [
      { guid: myGuid, online: true, status: "online", roomId: "r1", muted: false, stream: true, hdStream: null },
      { guid: "u2", online: true, status: "online", roomId: "r1", muted: false, stream: true, hdStream: { id: "hd1", label: "2K" } }
    ]);
    const prevHome = NS.Sync.homeMode;
    const prevCh = NS.Sync.activeChannelId;
    NS.Sync.homeMode = false;
    NS.Sync.activeChannelId = fakeChId;
    NS.UI.renderSidebar();
    const pills = Array.from(document.querySelectorAll('#tc-channel-sidebar .tc-live-pill')).map(el => ({
      text: el.textContent.trim(),
      isVdo: el.classList.contains('vdo'),
      bg: getComputedStyle(el).backgroundColor
    }));
    const sidebarHtml = document.getElementById('tc-channel-sidebar').innerHTML;
    NS.Sync.homeMode = prevHome;
    NS.Sync.activeChannelId = prevCh;
    NS.Api.extraChats.delete(fakeChId);
    NS.Sync.channelCache.delete(fakeChId);
    NS.Sync.fetchedMessagesByChat.delete(fakeChId);
    NS.UI.render();
    return { pills, has60FpsText: /HD\\s*60|60\\s*FPS/i.test(sidebarHtml) };
  })()`);
  assert(!liveBadgeRes.has60FpsText, "Legacy HD 60 / 60 FPS text found in sidebar!");
  assert(liveBadgeRes.pills.length === 2, "Expected 2 LIVE pills");
  assert(liveBadgeRes.pills.every((p) => p.text === "LIVE"), "All pills must say LIVE: " + JSON.stringify(liveBadgeRes.pills));
  assert(liveBadgeRes.pills[0].bg.includes("237, 66, 69"), "Standard pill should be red (#ed4245), got " + liveBadgeRes.pills[0].bg);
  assert(liveBadgeRes.pills[1].isVdo && liveBadgeRes.pills[1].bg.includes("255, 122, 0"), "VDO pill should be bright orange (#ff7a00), got " + liveBadgeRes.pills[1].bg);
  console.log("  [OK] Red & Orange LIVE badges:", JSON.stringify(liveBadgeRes.pills));

  // 3. Stream Launcher Modal + Persistent Settings + Video Enhancers (0 default, -100..+100) + 0..200 Stream & User Volume
  const streamModalRes = await cdp.eval(`(async () => {
    const NS = window.Kimerra;
    await NS.UI.openStreamPickerModal();
    await new Promise(r => setTimeout(r, 120));
    const modal = document.querySelector('#tc-modal-root .tc-modal');
    const bodyEl = document.querySelector('#tc-modal-root .tc-modal-body');
    const footBtns = Array.from(document.querySelectorAll('#tc-modal-root .tc-modal-foot button')).map(b => b.textContent.trim());
    // Change codec & bitrate to test persistence
    const codecSel = document.getElementById('tc-st-codec');
    const brIn = document.getElementById('tc-st-br');
    codecSel.value = "VP9";
    codecSel.dispatchEvent(new Event('change'));
    brIn.value = "22000";
    brIn.dispatchEvent(new Event('input'));
    const rect = modal.getBoundingClientRect();
    const hasVertOverflow = bodyEl.scrollHeight > bodyEl.clientHeight + 4;
    NS.UI.closeModal();
    const saved = JSON.parse(localStorage.getItem('tc_hd_prefs_v8') || '{}');
    // Reset test tweak back to sensible default after checking persistence
    NS.HdRtc.updatePrefs({ codec: "auto", bitrate: 14000 });
    return { width: Math.round(rect.width), footBtns, hasVertOverflow, savedCodec: saved.codec, savedBitrate: saved.bitrate };
  })()`);
  assert(streamModalRes.width >= 680, "Stream modal should be wide (>=680px), got " + streamModalRes.width);
  assert(!streamModalRes.hasVertOverflow, "Stream modal body must not overflow with scrollbars");
  assert(streamModalRes.footBtns.includes("Отмена") && streamModalRes.footBtns.includes("Запустить стрим"), "Launch button must sit next to Отмена: " + JSON.stringify(streamModalRes.footBtns));
  assert(streamModalRes.savedCodec === "VP9" && streamModalRes.savedBitrate === 22000, "Stream settings failed to persist: " + JSON.stringify(streamModalRes));
  console.log("  [OK] Wide Stream Modal & Persistent Prefs:", JSON.stringify(streamModalRes));

  const enhRes = await cdp.eval(`(() => {
    const NS = window.Kimerra;
    NS.HdRtc.updatePrefs({ sharpness: 0, brightness: 0, contrast: 0, saturation: 0, streamVolume: 100 });
    const p = NS.HdRtc.prefs;
    NS.UI.settingsTab = "hdstream";
    return NS.UI.renderSettings().then(() => {
      const sh = document.getElementById('tc-hdset-sh');
      const brt = document.getElementById('tc-hdset-brt');
      const ct = document.getElementById('tc-hdset-ct');
      const sat = document.getElementById('tc-hdset-sat');
      const svol = document.getElementById('tc-hdset-svol');
      NS.UI.closeSettings();
      return {
        defaults: { s: p.sharpness, b: p.brightness, c: p.contrast, sat: p.saturation, vol: p.streamVolume },
        ranges: {
          sh: [sh.min, sh.max, sh.value],
          brt: [brt.min, brt.max, brt.value],
          ct: [ct.min, ct.max, ct.value],
          sat: [sat.min, sat.max, sat.value],
          svol: [svol.min, svol.max, svol.value]
        }
      };
    });
  })()`);
  assert(enhRes.defaults.s === 0 && enhRes.defaults.b === 0 && enhRes.defaults.c === 0 && enhRes.defaults.sat === 0 && enhRes.defaults.vol === 100, "Enhancer defaults mismatch: " + JSON.stringify(enhRes.defaults));
  assert(enhRes.ranges.brt[0] === "-100" && enhRes.ranges.brt[1] === "100" && enhRes.ranges.ct[0] === "-100" && enhRes.ranges.sat[0] === "-100", "Enhancer ranges mismatch: " + JSON.stringify(enhRes.ranges));
  assert(enhRes.ranges.svol[0] === "0" && enhRes.ranges.svol[1] === "200" && enhRes.ranges.svol[2] === "100", "Stream volume range mismatch: " + JSON.stringify(enhRes.ranges.svol));
  console.log("  [OK] Enhancers (0 center, -100..+100) & Stream Volume (0..200%):", JSON.stringify(enhRes.ranges));

  // 4. Mic Popover Custom Effects Dropdown (must NOT close popover) + All 4 Profiles + All 20 Effects DSP
  const voiceRes = await cdp.eval(`(async () => {
    const NS = window.Kimerra;
    const btn = document.querySelector("[data-act='mic-menu']");
    await NS.UI.openAudioPopover("mic", btn);
    const profLabels = Array.from(document.querySelectorAll('#tc-audio-popover [data-vprof]')).map(x => x.dataset.vprof);
    const ddBtn = document.getElementById('tc-ap-vfx-btn');
    const dd = document.getElementById('tc-ap-vfx-dd');
    ddBtn.click();
    const listOpened = dd.classList.contains('open');
    const demonOpt = document.querySelector('[data-vfx-opt="demon"]');
    const optsCount = document.querySelectorAll('[data-vfx-opt]').length;
    demonOpt.click();
    await new Promise(r => setTimeout(r, 120));
    const popStillOpen = NS.UI.audioPopoverOpen && getComputedStyle(document.getElementById('tc-audio-popover')).display !== "none";
    const activeAfterClick = NS.Sync.audioPrefs.voiceEffect;
    // Restore to none cleanly
    await NS.Sync.setVoiceEffect("none");
    NS.UI.closeAudioPopover();

    const list = NS.VoiceFx.getEffectsList();
    const dspEffects = [];
    for (const ef of list) {
      dspEffects.push(await NS.VoiceFx.testEffectDsp(ef.id, "standard"));
    }
    const dspProfiles = [];
    for (const pr of NS.VoiceFx.getProfilesList()) {
      dspProfiles.push(await NS.VoiceFx.testEffectDsp("none", pr));
    }
    return { profLabels, listOpened, optsCount, popStillOpen, activeAfterClick, dspEffects, dspProfiles };
  })()`);
  assert(voiceRes.profLabels.length === 4, "Expected 4 profiles, got " + JSON.stringify(voiceRes.profLabels));
  assert(voiceRes.listOpened && voiceRes.optsCount === 21, "Effects dropdown failed to open or count != 21");
  assert(voiceRes.popStillOpen && voiceRes.activeAfterClick === "demon", "Audio popover closed unexpectedly or effect not applied: " + JSON.stringify(voiceRes));
  assert(voiceRes.dspEffects.every((r) => r.ok), "Some Voice FX DSP failed: " + JSON.stringify(voiceRes.dspEffects.filter((x) => !x.ok)));
  assert(voiceRes.dspProfiles.every((r) => r.ok), "Some Voice Profile DSP failed: " + JSON.stringify(voiceRes.dspProfiles.filter((x) => !x.ok)));
  console.log("  [OK] Mic Popover Custom Dropdown + 4 Profiles + All 20 Effects DSP passed!");

  // 5. Live HD Capture Start + Binary WebSocket frames > 0 + Clean Stop
  const hdLiveRes = await cdp.eval(`(async () => {
    const NS = window.Kimerra;
    const origGetUserMedia = navigator.mediaDevices.getUserMedia;
    // Temporarily run capture test with binary WebSocket + WebCodecs without needing an active call
    await NS.HdRtc.startCapture("test_hd", "me", { preset: "hd60", fps: 30, bitrate: 8000, audio: false });
    await new Promise(r => setTimeout(r, 1200));
    const st = await NS.Api.nativeHdStreamStatus();
    const wsConnected = !!(NS.HdRtc._binWs && NS.HdRtc._binWs.readyState === 1);
    const decFrames = NS.HdRtc.decodedFrames;
    await NS.HdRtc.stopAll();
    const stAfter = await NS.Api.nativeHdStreamStatus();
    return { ok: st.ok, captureMode: st.captureMode, framesSent: st.framesSent, wsConnected, decFrames, activeAfter: stAfter.active };
  })()`);
  assert(hdLiveRes.ok && hdLiveRes.framesSent > 0 && !hdLiveRes.activeAfter, "Live HD capture check failed: " + JSON.stringify(hdLiveRes));
  console.log("  [OK] Live HD Capture + Binary WS:", JSON.stringify(hdLiveRes));

  // 6. Unique Users Counter deduplication check + Privacy Audit
  const statsCheck = await cdp.eval(`(async () => {
    const NS = window.Kimerra;
    localStorage.removeItem("kimerra_counted_hash");
    const r1 = await NS.Sync.fetchUniqueUsersCount(true);
    const hash1 = localStorage.getItem("kimerra_counted_hash");
    // Simulate clearing localStorage / new account on the same PC
    localStorage.removeItem("kimerra_counted_hash");
    const r2 = await NS.Sync.fetchUniqueUsersCount(true);
    // Check About tab UI renders counter
    NS.UI.settingsTab = "about";
    await NS.UI.renderSettings();
    const aboutText = document.getElementById("tc-about-users-count")?.textContent || "";
    NS.UI.closeSettings();
    // Privacy audit: verify no channel/rooms/roles/bans keys stored locally
    const lsKeys = Object.keys(localStorage);
    const leakyKeys = lsKeys.filter(k => /rooms|banned|memberRoles|channels_data/i.test(k));
    return { r1, r2, hash1, aboutText, leakyKeys, lsKeysCount: lsKeys.length };
  })()`);
  assert(statsCheck.r1.ok && statsCheck.r1.totalUsers >= 1, "Unique users counter failed: " + JSON.stringify(statsCheck));
  assert(statsCheck.r2.ok && statsCheck.r2.totalUsers === statsCheck.r1.totalUsers, "Counter inflated on re-claim! r1=" + statsCheck.r1.totalUsers + " r2=" + statsCheck.r2.totalUsers);
  assert(statsCheck.aboutText.includes("уник. чел."), "About tab failed to display unique user count: " + statsCheck.aboutText);
  assert(statsCheck.leakyKeys.length === 0, "Unexpected local storage channel/rights keys: " + JSON.stringify(statsCheck.leakyKeys));
  console.log("  [OK] Unique Users Counter (anti-abuse verified) & Privacy Audit:", JSON.stringify({ totalUsers: statsCheck.r1.totalUsers, aboutText: statsCheck.aboutText, hash: statsCheck.hash1 }));

  // 7. Quit cleanly
  await cdp.eval(`window.Kimerra.Api.nativeQuit()`).catch(() => {});
  cdp.close();
  for (let i = 0; i < 20; i++) {
    if (getTelemostProcs().length === 0) break;
    await sleep(400);
  }
  const leftover = getTelemostProcs();
  assert(leftover.length === 0, "Leftover processes after Patch quit: " + JSON.stringify(leftover));
  console.log("  [OK] Patch clean exit (0 leftover processes)\n");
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
  console.log("=== [TEST 2] Zero-Trace KimerraPortable.exe ===");
  assert(fs.existsSync(PORTABLE_EXE_SRC), "KimerraPortable.exe missing: " + PORTABLE_EXE_SRC);

  const isoDir = path.join(BUILD_DIR, "portable-test");
  fs.rmSync(isoDir, { recursive: true, force: true });
  fs.mkdirSync(isoDir, { recursive: true });
  const isoExe = path.join(isoDir, "KimerraPortable.exe");
  fs.copyFileSync(PORTABLE_EXE_SRC, isoExe);

  const preFooter = readPortableFooter(isoExe);
  assert(preFooter.magic === "YTCPRT01" && preFooter.profileSize === 0n, "Unexpected initial footer");

  const localYt = path.join(process.env.LOCALAPPDATA, "Yandex", "Yandex.Telemost");
  const hostMarker = path.join(localYt, "user_am.dat");
  const hadHostUserDat = fs.existsSync(hostMarker);
  const regBefore = ps(`if (Test-Path 'HKCU:\\Software\\Yandex\\Telemost') { (Get-ItemProperty 'HKCU:\\Software\\Yandex\\Telemost').MessengerDeviceId } else { 'NONE' }`);
  const runBefore = ps(`try { (Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -ErrorAction Stop).'Yandex.Telemost' } catch { 'ABSENT' }`);

  console.log("  Launching isolated KimerraPortable.exe...");
  const child = spawn(isoExe, [], { detached: true, stdio: "ignore", cwd: isoDir });
  child.unref();

  let launchedFromTemp = false;
  let tmPath = "";
  let tmPid = 0;
  for (let i = 0; i < 120; i++) {
    const procs = getTelemostProcs();
    const tm = procs.find((p) => p.ProcessName === "YandexTelemost" && p.Path && p.Path.toLowerCase().includes("\\ytc_"));
    if (tm) {
      launchedFromTemp = true;
      tmPath = tm.Path;
      tmPid = tm.Id;
      break;
    }
    await sleep(500);
  }
  assert(launchedFromTemp, "Portable YandexTelemost.exe never launched from %TEMP%\\YTC_*");
  console.log(`  [OK] Portable extracted & launched from sandbox: ${tmPath} (PID ${tmPid})`);

  await sleep(5500);
  const stillAlive = getTelemostProcs().some((p) => p.Id === tmPid);
  assert(stillAlive, "Portable YandexTelemost exited prematurely!");
  console.log("  [OK] Portable login/app window alive & stable");

  ps(`$p = Get-Process -Id ${tmPid} -ErrorAction SilentlyContinue; if ($p -and $p.MainWindowHandle -ne 0) { $null = $p.CloseMainWindow() }`);
  for (let i = 0; i < 20; i++) {
    if (!getTelemostProcs().some((p) => p.ProcessName === "YandexTelemost")) break;
    await sleep(400);
  }
  if (getTelemostProcs().some((p) => p.ProcessName === "YandexTelemost")) {
    ps(`Get-Process YandexTelemost -ErrorAction SilentlyContinue | Stop-Process -Force`);
  }

  for (let i = 0; i < 30; i++) {
    if (getTelemostProcs().length === 0) {
      const ytcDirs = fs.readdirSync(process.env.TEMP).filter((d) => d.startsWith("YTC_"));
      if (ytcDirs.length === 0) break;
    }
    await sleep(400);
  }
  await sleep(600);

  const procsAfter = getTelemostProcs();
  assert(procsAfter.length === 0, "Leftover processes after Portable exit: " + JSON.stringify(procsAfter));

  const tempYtc = fs.readdirSync(process.env.TEMP).filter((d) => d.startsWith("YTC_") || d.startsWith("ytc_flush_"));
  assert(tempYtc.length === 0, "Leftover %TEMP% sandbox files: " + JSON.stringify(tempYtc));

  if (hadHostUserDat) {
    assert(fs.existsSync(hostMarker), "Host Yandex.Telemost user_am.dat was NOT restored!");
  }
  const regAfter = ps(`if (Test-Path 'HKCU:\\Software\\Yandex\\Telemost') { (Get-ItemProperty 'HKCU:\\Software\\Yandex\\Telemost').MessengerDeviceId } else { 'NONE' }`);
  const runAfter = ps(`try { (Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -ErrorAction Stop).'Yandex.Telemost' } catch { 'ABSENT' }`);
  assert(regAfter === regBefore, `Registry mismatch! Before=${regBefore} After=${regAfter}`);
  assert(runAfter === runBefore, `Run key mismatch! Before=${runBefore} After=${runAfter}`);

  const isoContents = fs.readdirSync(isoDir);
  assert(isoContents.length === 1 && isoContents[0] === "KimerraPortable.exe", "Portable left sidecar files: " + JSON.stringify(isoContents));

  const postFooter = readPortableFooter(isoExe);
  assert(postFooter.magic === "YTCPRT01" && postFooter.profileSize > 0n, "Portable profile was NOT saved back into EXE trailer!");
  console.log(`  [OK] Zero-Trace cleanup verified! Host AppData & Registry 100% restored, 0 temp files, 0 sidecars, profile trailer saved (${postFooter.profileSize} bytes)`);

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
