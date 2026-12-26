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

// ---------- PlayStation or Xbox, per game ----------
// A game that shows PlayStation buttons gets the pad as a DualShock 4 (Red Dead Redemption 2: ✕ ○ △ □ on screen), the
// others as an Xbox 360 controller (what every PC game understands). Which games: PCGamingWiki's page of the game says
// ("playstation controllers" / "playstation prompts", or the older "dualshock 4" / "dualshock prompts"), found by its
// Steam id or its name; each answer kept in data\pcgw-pads.json. Settings → Controls: Automatic, PlayStation or Xbox.
const https = require('https');
const cacheFile = () => path.join(dataDir, 'pcgw-pads.json');
let cache = null;
const loadCache = () => { if (cache) return cache; try { cache = JSON.parse(fs.readFileSync(cacheFile(), 'utf8')); } catch { cache = {}; } return cache; };
const saveCache = () => { try { fs.writeFileSync(cacheFile(), JSON.stringify(cache)); } catch {} };
function getJson(url, ms = 6000, hops = 0) {
  return new Promise((res, rej) => { const q = https.get(url, { headers: { 'User-Agent': 'EmuScape (controller type)', Accept: 'application/json' } }, r => {
    if ([301, 302, 303, 307, 308].includes(r.statusCode) && r.headers.location && hops < 4) { r.resume(); return res({ redirect: new URL(r.headers.location, url).toString() }); }
    if (r.statusCode !== 200) { r.resume(); return rej(new Error('PCGamingWiki answered ' + r.statusCode)); }
    let b = ''; r.setEncoding('utf8'); r.on('data', c => { b += c; if (b.length > 4e6) q.destroy(); }); r.on('end', () => { try { res(JSON.parse(b)); } catch { rej(new Error('unreadable answer')); } }); });
    q.on('error', rej); q.setTimeout(ms, () => q.destroy(new Error('PCGamingWiki did not answer'))); });
}
const API = 'https://www.pcgamingwiki.com/w/api.php';
async function pageOf(game) {
  if (game.appid) { try { const r = await getJson('https://www.pcgamingwiki.com/api/appid.php?appid=' + encodeURIComponent(game.appid)); const m = r && r.redirect && /\/wiki\/([^?#]+)/.exec(r.redirect); if (m) return decodeURIComponent(m[1]).replace(/_/g, ' '); } catch {} }
  if (game.title) { const r = await getJson(API + '?action=opensearch&format=json&limit=1&namespace=0&search=' + encodeURIComponent(game.title)); if (Array.isArray(r) && r[1] && r[1][0]) return r[1][0]; }
  return '';
}
// 'ps' (it shows PlayStation buttons), 'xbox' (it doesn't), or '' (not known)
function readInput(wikitext) {
  const v = k => { const m = new RegExp('\\|\\s*' + k + '\\s*=\\s*([a-z/]+)', 'i').exec(wikitext); return m ? m[1].toLowerCase() : ''; };
  const pads = v('playstation controllers') || v('dualshock 4'), prompts = v('playstation prompts') || v('dualshock prompts');
  if (pads === 'true' && (prompts === 'true' || prompts === 'limited' || prompts === '')) return prompts === '' ? 'ps?' : 'ps';
  if (pads === 'false' || prompts === 'false') return 'xbox';
  return '';
}
async function typeFor(game) {
  const key = game.appid ? 'steam:' + game.appid : 'name:' + String(game.title || '').toLowerCase(); const c = loadCache()[key];
  if (c && Date.now() - c.at < 30 * 864e5) return c.t;
  let t = '';
  try { const page = await pageOf(game); if (page) { const r = await getJson(API + '?action=parse&format=json&prop=wikitext&page=' + encodeURIComponent(page));
      const wt = r && r.parse && r.parse.wikitext && (r.parse.wikitext['*'] || r.parse.wikitext); t = typeof wt === 'string' ? readInput(wt) : ''; log('Controller type:', game.title || game.appid, '→', t || 'not known', '(PCGamingWiki: ' + page + ')'); } }
  catch (e) { log('Controller type: PCGamingWiki', e.message); return c ? c.t : ''; }
  cache[key] = { t, at: Date.now() }; saveCache(); return t;
}
// where DS4Windows keeps its profiles: next to it when it was set up that way, else %APPDATA%\DS4Windows
function profileFile() {
  const x = exe(); const dirs = [x && path.dirname(x), process.env.APPDATA && path.join(process.env.APPDATA, 'DS4Windows')].filter(Boolean);
  for (const d of dirs) { const main = path.join(d, 'Profiles.xml'); if (!fs.existsSync(main)) continue;
    let name = 'Default'; try { const m = /<Controller1>([^<]+)<\/Controller1>/.exec(fs.readFileSync(main, 'utf8')); if (m && m[1].trim()) name = m[1].trim(); } catch {}
    const f = path.join(d, 'Profiles', name + '.xml'); if (fs.existsSync(f)) return f; }
  return '';
}
function setOutput(kind) {
  const f = profileFile(); if (!f) return false; let x; try { x = fs.readFileSync(f, 'utf8'); } catch { return false; }
  const want = kind === 'ps' ? 'DS4' : 'X360', cur = (/<OutputContDevice>([^<]*)<\/OutputContDevice>/.exec(x) || [])[1];
  if (cur === want) return true;
  const y = cur != null ? x.replace(/<OutputContDevice>[^<]*<\/OutputContDevice>/, `<OutputContDevice>${want}</OutputContDevice>`) : x.replace(/<\/DS4Windows>\s*$/, `  <OutputContDevice>${want}</OutputContDevice>\n</DS4Windows>`);
  try { fs.writeFileSync(f, y); log('DS4Windows: the pad shows as', kind === 'ps' ? 'a DualShock 4 (PlayStation buttons)' : 'an Xbox 360 controller'); return true; } catch (e) { log('DS4Windows: could not set its controller type', e.message); return false; }
}

// before a PC game started with its own program: DS4Windows on (minimized) when a PlayStation or Nintendo pad is plugged in
async function before(cfg, pads, game) {
  startedByUs = false;
  if (process.platform !== 'win32' || cfg.ui.ds4Auto === false || !exe()) return false;
  if (!(pads || []).some(p => p.style === 'ps' || p.style === 'nintendo')) return false; // an Xbox pad needs nothing
  if (await running()) return false; // the player's own: left alone
  // PlayStation or Xbox for this game (a Nintendo pad: always Xbox, the buttons are where an Xbox pad has them)
  try { const ps = (pads || []).some(p => p.style === 'ps'), pref = cfg.ui.ds4Type || 'auto';
    let kind = !ps || pref === 'xbox' ? 'xbox' : pref === 'ps' ? 'ps' : await Promise.race([typeFor(game || {}), new Promise(r => setTimeout(() => r(''), 6000))]);
    if (kind) setOutput(kind === 'ps' || kind === 'ps?' ? 'ps' : 'xbox'); /* not known (or no answer): left as the player had it */ } catch (e) { log('DS4Windows: controller type', e.message); }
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
module.exports = { init, status, install, open, before, after, typeFor, _t: { readInput, setOutput, profileFile } };
