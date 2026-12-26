'use strict';
// (own build) Best graphics for my PC: EmuScape reads which graphics card the PC has, sorts it into one of three tiers
// and sets each emulator's internal resolution to what that card handles smoothly (Settings → Look → Graphics for this
// PC). Light: integrated graphics and older cards (GTX 1050 / 1060, RX 570…), the console's own resolution or a little
// above; Balanced: mid cards (RTX 2060 / 3060, RX 6600…), about 1080p; Sharp: strong cards (RTX 3080, 40 / 50 series,
// RX 6800 / 7800 and up), 1440p–4K. Each emulator's own settings file, backed up first (<file>.boxshelf-bak, as every
// EmuScape change). Switch emulators get less (they're the heaviest).
const fs = require('fs'), path = require('path');
const { execFile } = require('child_process');

let log = () => {}, emucfg = null, emusetup = null, padfollow = null, gpuCache = null;
function init(o) { log = o.log || log; emucfg = o.emucfg; emusetup = o.emusetup; padfollow = o.padfollow; }

function gpus() {
  if (gpuCache) return Promise.resolve(gpuCache);
  if (process.platform !== 'win32') return Promise.resolve([]);
  return new Promise(res => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_VideoController).Name'], { windowsHide: true, timeout: 15000 }, (e, out) => {
    gpuCache = e ? [] : String(out || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean).filter(n => !/basic display|remote|virtual|parsec|meta|idd|displaylink/i.test(n)); res(gpuCache); }));
}
// the card that games run on: a dedicated one over the one built into the processor
function mainGpu(list) { const ded = list.find(n => /nvidia|geforce|rtx|gtx|radeon rx|radeon pro|arc a\d|arc b\d|radeon \d{4}/i.test(n) && !/radeon\(tm\) graphics|vega \d+ graphics/i.test(n)); return ded || list[0] || ''; }
function tierOf(name) {
  const n = String(name || '').toLowerCase(); let m;
  if (!n) return 'balanced';
  if ((m = /rtx\s*(\d{4})/.exec(n))) { const v = +m[1]; const gen = Math.floor(v / 1000), lvl = v % 100 === 0 ? Math.floor((v % 1000) / 10) : v % 1000 / 10;
    if (gen >= 5 || (gen === 4 && lvl >= 6) || (gen === 3 && lvl >= 8) || (gen === 2 && lvl >= 8)) return 'sharp'; return 'balanced'; }
  if ((m = /gtx\s*(\d{3,4})/.exec(n))) { const v = +m[1]; return v >= 1070 && v < 1600 || v >= 1660 ? 'balanced' : 'light'; }
  if ((m = /rx\s*(\d{4})/.exec(n))) { const v = +m[1]; if (v >= 9000) return 'sharp'; if (v >= 7000) return v >= 7700 ? 'sharp' : 'balanced'; if (v >= 6000) return v >= 6800 ? 'sharp' : 'balanced'; if (v >= 5000) return v >= 5600 ? 'balanced' : 'light'; return 'light'; }
  if (/arc\s*(a7|a5|b5|b7)/.test(n)) return 'balanced';
  if (/radeon 8[0-9]{2}m|radeon 890m|radeon 780m/.test(n)) return 'balanced'; // the strongest built-in graphics
  return 'light'; // built-in graphics (Intel UHD / Iris, Radeon Graphics), MX, older cards
}
// each emulator: its file, and the resolution per tier
const SCALE = {
  dolphin: { light: 2, balanced: 3, sharp: 5 },      // ×native (2 = 720p … 5 = ~2.5K)
  pcsx2: { light: 2, balanced: 3, sharp: 4 },
  ppsspp: { light: 2, balanced: 4, sharp: 6 },
  duckstation: { light: 3, balanced: 5, sharp: 8 },
  azahar: { light: 2, balanced: 3, sharp: 4 },
  eden: { light: 2, balanced: 3, sharp: 4 },         // resolution_setup: 2 = 1×, 3 = 1.5×, 4 = 2×
  rpcs3: { light: 100, balanced: 150, sharp: 200 }   // percent
};
const isFile = f => { try { return fs.statSync(f).isFile(); } catch { return false; } };
function kindOf(exe) { const n = path.basename(exe || '').toLowerCase();
  if (/dolphin/.test(n)) return 'dolphin'; if (/pcsx2/.test(n)) return 'pcsx2'; if (/ppsspp/.test(n)) return 'ppsspp'; if (/duckstation/.test(n)) return 'duckstation';
  if (/azahar|lime3ds|citra/.test(n)) return 'azahar'; if (/rpcs3/.test(n)) return 'rpcs3'; if (/lichii|eglantine|eden|citron|sudachi|suyu|torzu|yuzu/.test(n)) return 'eden'; return null; }
function azaharIni(exe) { const d = path.dirname(exe); const c = [path.join(d, 'user', 'config', 'qt-config.ini')]; if (process.env.APPDATA) for (const n of ['Azahar', 'Lime3DS', 'Citra']) c.push(path.join(process.env.APPDATA, n, 'config', 'qt-config.ini')); return c.find(isFile) || ''; }
function rpcs3Yml(exe) { const d = path.dirname(exe); return [path.join(d, 'config', 'config.yml'), path.join(d, 'config.yml')].find(isFile) || ''; }

function applyOne(kind, exe, tier) {
  const v = SCALE[kind] && SCALE[kind][tier]; if (v == null) return null; const F = emusetup._files;
  if (kind === 'dolphin') { const d = F.dolphinDir(exe); if (!d) return null; const f = path.join(d, 'Config', 'GFX.ini'); emucfg.setIni(f, 'Settings', { InternalResolution: String(v) }, 'Graphics (Dolphin):'); return f; }
  if (kind === 'pcsx2') { const f = F.pcsx2Ini(exe); if (!f) return null; emucfg.setIni(f, 'EmuCore/GS', { upscale_multiplier: String(v) }, 'Graphics (PCSX2):'); return f; }
  if (kind === 'ppsspp') { const f = F.ppssppIni(exe); if (!f || !isFile(f)) return null; emucfg.setIni(f, 'Graphics', { InternalResolution: String(v) }, 'Graphics (PPSSPP):'); return f; }
  if (kind === 'duckstation') { const f = F.duckIni(exe); if (!f || !isFile(f)) return null; emucfg.setIni(f, 'GPU', { ResolutionScale: String(v) }, 'Graphics (DuckStation):'); return f; }
  if (kind === 'azahar') { const f = azaharIni(exe); if (!f) return null; emucfg.setIni(f, 'Renderer', { 'resolution_factor\\default': 'false', resolution_factor: String(v) }, 'Graphics (Azahar):'); return f; }
  if (kind === 'eden') { const f = padfollow.edenIni(exe); if (!f) return null; emucfg.setIni(f, 'Renderer', { 'resolution_setup\\default': 'false', resolution_setup: String(v) }, 'Graphics (Switch):'); return f; }
  if (kind === 'rpcs3') { const f = rpcs3Yml(exe); if (!f) return null; let t = fs.readFileSync(f, 'utf8'); if (!/^(\s*)Resolution Scale:\s*\d+/m.test(t)) return null;
    const bak = f + '.boxshelf-bak'; if (!isFile(bak)) { try { fs.copyFileSync(f, bak); } catch {} }
    fs.writeFileSync(f, t.replace(/^(\s*Resolution Scale:\s*)\d+/m, `$1${v}`)); log('Graphics (RPCS3): Resolution Scale', v, f); return f; }
  return null;
}
async function info() { const list = await gpus(), gpu = mainGpu(list); return { gpu, all: list, tier: tierOf(gpu) }; }
// systems: cfg.systems; tier: 'light' | 'balanced' | 'sharp' (or the detected one). Returns [{ system, emulator, file }]
async function apply(systems, tier) {
  if (!['light', 'balanced', 'sharp'].includes(tier)) tier = (await info()).tier;
  const out = [], seen = new Set();
  for (const [id, sc] of Object.entries(systems || {})) {
    const exe = sc && sc.emulator; if (!exe) continue; const kind = kindOf(exe); if (!kind) continue;
    const key = kind + '|' + exe.toLowerCase(); if (seen.has(key)) continue; seen.add(key);
    try { const f = applyOne(kind, exe, tier); if (f) out.push({ system: id, emulator: kind, file: f }); } catch (e) { log('Graphics:', kind, e.message); }
  }
  log('Graphics for this PC:', tier, '→', out.map(x => x.emulator).join(', ') || 'nothing to set'); return { tier, done: out };
}
// a PC game: the graphics card maker's own app picks its settings (NVIDIA app / GeForce Experience, AMD Software), else a
// guide for this game and this card
function vendorApp() {
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  return [path.join(pf, 'NVIDIA Corporation', 'NVIDIA app', 'CEF', 'NVIDIA app.exe'), path.join(pf, 'NVIDIA Corporation', 'NVIDIA GeForce Experience', 'NVIDIA GeForce Experience.exe'),
    path.join(pf, 'AMD', 'CNext', 'CNext', 'RadeonSoftware.exe')].find(isFile) || '';
}
module.exports = { init, info, apply, vendorApp, tierOf, mainGpu, SCALE };
