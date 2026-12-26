'use strict';
// (own build) PlayStation / Nintendo controllers in PC games that don't go through Steam. Steam translates a DualSense
// or a Switch Pro for its own games (Steam Input); a game started with its own program (Details → Program, a game added by
// hand) gets no translation, and many PC games only understand Xbox controllers (Red Dead Redemption 2 with a DualSense:
// the PC sees the pad, the game doesn't). DS4Windows (GPL-3.0, github.com/schmaldeo/DS4Windows, the maintained fork) shows
// the pad to Windows as an Xbox controller. EmuScape downloads it into data\tools\DS4Windows (Settings → Controller), and
// around such a game starts it minimized and closes it afterwards, only when a PlayStation or Nintendo pad is on and only
// if EmuScape started it (one the player opened stays). Its driver (ViGEmBus) is installed by DS4Windows itself the
// first time it opens (it asks; Windows asks for permission). Windows only.
const fs = require('fs'), path = require('path');
const { spawn, execFile } = require('child_process');

let dataDir = '', log = () => {}, emuinstall = null, startedByUs = false;
function init(o) { dataDir = o.dataDir; log = o.log || log; emuinstall = o.emuinstall; }
const ENTRY = { id: 'DS4Windows', gh: 'schmaldeo/DS4Windows', exe: /^DS4Windows\.exe$/i, want: [/x64.*\.zip$/i, /win.*64.*\.zip$/i, /\.zip$/i] };
const dir = () => path.join(dataDir, 'tools', 'DS4Windows');
function exe() { try { return emuinstall._findExe(dir(), ENTRY.exe, 3) || ''; } catch { return ''; } }
const running = () => new Promise(res => execFile('tasklist', ['/FI', 'IMAGENAME eq DS4Windows.exe', '/NH'], { windowsHide: true, timeout: 5000 }, (e, out) => res(!e && /DS4Windows\.exe/i.test(String(out || '')))));

function status(cfg) { const x = exe(); let ver = ''; try { ver = JSON.parse(fs.readFileSync(path.join(dir(), '.boxshelf-install.json'), 'utf8')).version || ''; } catch {} return { windows: process.platform === 'win32', installed: !!x, exe: x, version: ver, on: cfg.ui.ds4Auto !== false }; }
async function install(onStep) {
  if (process.platform !== 'win32') throw new Error('DS4Windows is for Windows.');
  const r = await emuinstall.getTool(ENTRY, dir(), onStep);
  open(false); // the first time it asks where to keep its settings and offers to install its driver (ViGEmBus)
  return r;
}
function open(min) { const x = exe(); if (!x) throw new Error('DS4Windows isn\'t downloaded yet.'); const p = spawn(x, min ? ['-m'] : [], { cwd: path.dirname(x), detached: true, stdio: 'ignore' }); p.on('error', e => log('DS4Windows:', e.message)); p.unref(); return p; }

// before a PC game started with its own program: DS4Windows on (minimized) when a PlayStation or Nintendo pad is plugged in
async function before(cfg, pads) {
  startedByUs = false;
  if (process.platform !== 'win32' || cfg.ui.ds4Auto === false || !exe()) return false;
  if (!(pads || []).some(p => p.style === 'ps' || p.style === 'nintendo')) return false; // an Xbox pad needs nothing
  if (await running()) return false; // the player's own: left alone
  try { open(true); startedByUs = true; log('DS4Windows: started for a PC game outside Steam (the pad shows as an Xbox controller)'); }
  catch (e) { log('DS4Windows: could not start', e.message); return false; }
  await new Promise(r => setTimeout(r, 2500)); // its Xbox controller in place before the game looks for controllers
  return true;
}
// after the game: closed, if EmuScape started it
function after() {
  if (!startedByUs) return; startedByUs = false; const x = exe(); if (!x) return;
  const p = spawn(x, ['-command', 'shutdown'], { cwd: path.dirname(x), detached: true, stdio: 'ignore' }); p.on('error', e => log('DS4Windows: could not close', e.message)); p.unref();
  log('DS4Windows: closed after the game');
}
module.exports = { init, status, install, open, before, after };
