const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = __dirname;
const srcDir = path.join(root, "src");
const distDir = path.join(root, "dist");
fs.mkdirSync(distDir, { recursive: true });

const jsParts = [
  "00_kimerra_logo.js",
  "00b_i18n.js",
  "01_icons_sounds.js",
  "02_yandex_api.js",
  "02b_signalsmith_stretch.js",
  "03_hd_rtc.js",
  "03_voice_fx.js",
  "03_sync.js",
  "03b_activities.js",
  "04_ui.js"
];

const bundledJs = jsParts
  .map((f) => `/* === ${f} === */\n` + fs.readFileSync(path.join(srcDir, f), "utf8"))
  .join("\n\n");

const outJs = path.join(distDir, "telecord.js");
fs.writeFileSync(outJs, bundledJs, "utf8");

// Validate JS syntax
execFileSync(process.execPath, ["--check", outJs], { stdio: "inherit" });

const css = fs.readFileSync(path.join(srcDir, "telecord.css"), "utf8");
const outCss = path.join(distDir, "telecord.css");
fs.writeFileSync(outCss, css, "utf8");

console.log(`Built telecord.js (${bundledJs.length} bytes) & telecord.css (${css.length} bytes)`);
