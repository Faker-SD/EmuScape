'use strict';
// (own build) Dolphin follows the controller that's plugged in. Dolphin's player 1 (GameCube pad 1, Wii Remote 1)
// listens to one named controller ("SDL/0/Nintendo Switch Pro Controller"). Played another day with a DualSense,
// Dolphin kept waiting for the Switch Pro: no buttons, not even to get to its menu. Before a GameCube / Wii game,
// when player 1's controller isn't plugged in and another one is, player 1 is moved to that one:
//  - the buttons set up for that controller before (in Dolphin, by the player) come back as they were: each time
//    Dolphin closes, player 1's setup is remembered under its controller's name;
//  - a controller never set up gets the same buttons as the last one (the names Dolphin gives an SDL pad's buttons
//    are the same for every SDL pad; an Xbox pad's (XInput) face buttons are named A B X Y instead of S E W N).
// Learned too: the name Dolphin gives a controller (from its model, when it's the only one plugged in after the player
// chose it in Dolphin), so a pad missing from the list below works from its second time.
const fs = require('fs'), path = require('path');

let dataDir = '', log = () => {};
function init(o) { dataDir = path.join(o.dataDir, 'padfollow'); log = o.log || log; try { fs.mkdirSync(dataDir, { recursive: true }); } catch {} }

// vendor:product → the name Dolphin (SDL3) shows for it
const SDL_NAMES = {
  '054c:0ce6': 'DualSense Wireless Controller', '054c:0df2': 'DualSense Edge Wireless Controller',
  '054c:05c4': 'PS4 Controller', '054c:09cc': 'PS4 Controller', '054c:0ba0': 'PS4 Controller',
  '057e:2009': 'Nintendo Switch Pro Controller', '057e:2069': 'Nintendo Switch 2 Pro Controller'
};
const SECTIONS = { 'GCPadNew.ini': 'GCPad1', 'WiimoteNew.ini': 'Wiimote1' };
const store = () => path.join(dataDir, 'state.json');
function load() { try { const j = JSON.parse(fs.readFileSync(store(), 'utf8')); return { names: j.names || {}, setups: j.setups || {} }; } catch { return { names: {}, setups: {} }; } }
function save(st) { try { const t = store() + '.tmp'; fs.writeFileSync(t, JSON.stringify(st, null, 1)); fs.renameSync(t, store()); } catch (e) { log('Controller follow: could not save', e.message); } }

// the Device a plugged-in pad has in Dolphin ('' = not known)
function deviceOf(pad, st) {
  const k = pad.vendor + ':' + pad.product;
  if (st.names[k]) return st.names[k];
  if (pad.style === 'xbox') return 'XInput/0/Gamepad';
  return SDL_NAMES[k] ? 'SDL/0/' + SDL_NAMES[k] : '';
}
// "SDL/1/DualSense Wireless Controller" and "SDL/0/DualSense Wireless Controller" are the same pad for this
const devKey = d => String(d || '').replace(/^(SDL|XInput|WGInput|DInput)\/\d+\//i, '$1//').toLowerCase();

// an ini file as sections of lines, kept exactly (line ends, comments, order)
function readIni(f) {
  let src; try { src = fs.readFileSync(f, 'utf8'); } catch { return null; }
  if (src.includes('\u0000')) return null;
  const nl = src.includes('\r\n') ? '\r\n' : '\n', bom = src.charCodeAt(0) === 0xFEFF ? '\uFEFF' : '';
  return { nl, bom, lines: src.replace(/^\uFEFF/, '').split(/\r?\n/) };
}
function sectionAt(lines, name) { const s = lines.findIndex(l => l.trim() === '[' + name + ']'); if (s < 0) return null; let e = s + 1; while (e < lines.length && !/^\s*\[.+\]\s*$/.test(lines[e])) e++; return { s, e }; }
const valOf = (body, key) => { const re = new RegExp('^\\s*' + key.replace(/[/]/g, '\\/') + '\\s*=\\s*(.*?)\\s*$'); for (const l of body) { const m = re.exec(l); if (m) return m[1]; } return ''; };
function writeIni(f, ini) {
  const bak = f + '.boxshelf-bak'; try { if (!fs.existsSync(bak)) fs.copyFileSync(f, bak); } catch {}
  const t = f + '.tmp'; fs.writeFileSync(t, ini.bom + ini.lines.join(ini.nl)); fs.renameSync(t, f);
}
// an SDL pad's face buttons and an Xbox pad's (XInput, Windows.Gaming.Input) have different names in Dolphin
const TO_SDL = { 'Button A': 'Button S', 'Button B': 'Button E', 'Button X': 'Button W', 'Button Y': 'Button N' };
const TO_XI = Object.fromEntries(Object.entries(TO_SDL).map(([a, b]) => [b, a]));
const isSdl = d => /^SDL\//i.test(d);
function translate(body, from, to) {
  if (isSdl(from) === isSdl(to)) return body;
  const map = isSdl(to) ? TO_SDL : TO_XI;
  return body.map(l => /^\s*Device\s*=/.test(l) ? l : l.replace(/`([^`:]+)`/g, (m, n) => map[n] ? '`' + map[n] + '`' : m));
}

// Dolphin's Config folder (the one EmuScape uses: dolphinUserDirs order) → player 1 moved to a plugged-in pad
// pads: padsense.list(). Returns what changed (for the log), or null.
function beforeGame(cfgDir, pads) {
  if (!cfgDir || !Array.isArray(pads) || !pads.length) return null;
  const st = load(), here = pads.map(p => ({ pad: p, dev: deviceOf(p, st) })).filter(x => x.dev);
  if (!here.length) return null;
  const changed = [];
  for (const [file, sec] of Object.entries(SECTIONS)) {
    const f = path.join(cfgDir, file), ini = readIni(f); if (!ini) continue;
    const at = sectionAt(ini.lines, sec); if (!at) continue;
    const body = ini.lines.slice(at.s + 1, at.e), cur = valOf(body, 'Device');
    if (!cur || /keyboard|mouse|^Bluetooth|^Android/i.test(cur)) continue; // keyboard players and real Wii Remotes: theirs
    if (sec === 'Wiimote1' && valOf(body, 'Source') === '2') continue; // a real Wii Remote
    if (here.some(x => devKey(x.dev) === devKey(cur))) continue; // its controller is plugged in: nothing to do
    // the pad to move to: one set up before in Dolphin first, else the first one plugged in
    const to = (here.find(x => st.setups[file + '|' + devKey(x.dev)]) || here[0]).dev;
    st.setups[file + '|' + devKey(cur)] = body; // the old pad's setup, kept for when it's back
    const saved = st.setups[file + '|' + devKey(to)];
    let next = saved ? saved.slice() : translate(body, cur, to);
    let hasDev = false; next = next.map(l => /^\s*Device\s*=/.test(l) ? (hasDev = true, 'Device = ' + to) : l); if (!hasDev) next.unshift('Device = ' + to);
    ini.lines.splice(at.s + 1, at.e - at.s - 1, ...next);
    try { writeIni(f, ini); changed.push(`${sec}: ${cur} → ${to}${saved ? ' (its own buttons)' : ''}`); } catch (e) { log('Controller follow: could not write', f, e.message); }
  }
  save(st);
  if (changed.length) log('Controller follow (Dolphin):', changed.join('; '));
  return changed.length ? changed : null;
}
// after Dolphin closes: player 1's setup remembered under its controller; and, when one pad is plugged in and player 1
// was set to a pad EmuScape had no name for, that name learned for this pad's model
function afterGame(cfgDir, pads) {
  if (!cfgDir) return;
  const st = load(); let learned = '';
  for (const [file, sec] of Object.entries(SECTIONS)) {
    const ini = readIni(path.join(cfgDir, file)); if (!ini) continue;
    const at = sectionAt(ini.lines, sec); if (!at) continue;
    const body = ini.lines.slice(at.s + 1, at.e), cur = valOf(body, 'Device');
    if (!cur || /keyboard|mouse|^Bluetooth|^Android/i.test(cur)) continue;
    st.setups[file + '|' + devKey(cur)] = body;
    const real = (pads || []).filter(p => p.style !== 'xbox');
    if (isSdl(cur) && real.length === 1 && (pads || []).length === 1) { const k = real[0].vendor + ':' + real[0].product; if (!SDL_NAMES[k] && st.names[k] !== cur) { st.names[k] = cur; learned = k + ' = ' + cur; } }
  }
  save(st);
  if (learned) log('Controller follow: learned', learned);
}

module.exports = { init, beforeGame, afterGame, _t: { devKey, translate, SDL_NAMES } };
