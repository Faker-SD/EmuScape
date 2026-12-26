// (own build) Cloud saves: where each emulator keeps its saves on this PC.
// places(exe, systemId, romDirs) → [{ key, label, root, rules }]: key names the place the same on every PC (the emulator,
// not this PC's path), root is this PC's folder, rules say which files under it are saves ('**' = any folders below,
// '*' = one folder or file name). The emulators keep writing where they always do: EmuScape only copies these files.
const fs = require('fs'), path = require('path'), os = require('os');

const isDir = p => { try { return !!p && fs.statSync(p).isDirectory(); } catch { return false; } };
const isFile = p => { try { return !!p && fs.statSync(p).isFile(); } catch { return false; } };
const env = process.env;
const HOME = env.USERPROFILE || env.HOME || os.homedir();
const APPDATA = env.APPDATA || path.join(HOME, 'AppData', 'Roaming');
const LOCAL = env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
const XDG_DATA = env.XDG_DATA_HOME || path.join(HOME, '.local', 'share');
const XDG_CONF = env.XDG_CONFIG_HOME || path.join(HOME, '.config');
const WIN = process.platform === 'win32';

function docs() { try { return require('./emucfg').docsDirs(); } catch { return [path.join(HOME, 'Documents')]; } }
const first = list => list.find(isDir) || null;
const readText = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const iniVal = (src, key) => { const m = new RegExp('^\\s*' + key.replace(/[\\.]/g, m => '\\' + m) + '\\s*=\\s*"?([^"\\r\\n]*)"?', 'mi').exec(src); return m ? m[1].trim() : ''; };

// Eden and the emulators made from it (yuzu's family): a "user" folder next to the program (portable), else its AppData
// folder; saves in nand/user/save (or the NAND folder its settings name). Lichii and Eglantine (Switch 2) are Eden forks.
const EDEN_FAMILY = [['lichii', 'Lichii'], ['eglantine', 'Eglantine'], ['eden', 'Eden'], ['citron', 'Citron'], ['sudachi', 'Sudachi'], ['suyu', 'Suyu'], ['torzu', 'Torzu'], ['yuzu', 'yuzu']];
function edenPlaces(exe, kind, name) {
  const dir = path.dirname(exe);
  const user = first([path.join(dir, 'user'), WIN ? path.join(APPDATA, name) : path.join(XDG_DATA, kind), path.join(XDG_DATA, name)]);
  if (!user) return [];
  let nand = path.join(user, 'nand');
  const ini = readText(path.join(user, 'config', 'qt-config.ini')) || readText(path.join(WIN ? user : path.join(XDG_CONF, kind), 'config', 'qt-config.ini'));
  const custom = iniVal(ini, 'nand_directory');
  if (custom && !/^@/.test(custom) && isDir(custom.replace(/\//g, path.sep))) nand = path.resolve(custom.replace(/\//g, path.sep));
  return [{ key: kind, label: name, root: nand, rules: ['user/save/**'], grp: 5 }];
}

// Ryujinx / Ryubing: a "portable" folder next to the program, else AppData\Ryujinx. The saves need the system save that
// says which save belongs to which game (8000000000000000) and saveMeta.
function ryuPlaces(exe) {
  const root = first([path.join(path.dirname(exe), 'portable'), WIN ? path.join(APPDATA, 'Ryujinx') : path.join(XDG_CONF, 'Ryujinx')]);
  return root ? [{ key: 'ryujinx', label: 'Ryujinx', root, rules: ['bis/user/save/**', 'bis/user/saveMeta/**', 'bis/system/save/8000000000000000/**'], grp: 4 }] : [];
}

function retroarchPlaces(exe) {
  const dir = path.dirname(exe), out = [];
  const cfgFile = [path.join(dir, 'retroarch.cfg'), path.join(APPDATA, 'RetroArch', 'retroarch.cfg'), path.join(XDG_CONF, 'retroarch', 'retroarch.cfg')].find(isFile);
  const src = cfgFile ? readText(cfgFile) : '', base = cfgFile ? path.dirname(cfgFile) : dir;
  const at = (key, def) => { const v = iniVal(src, key); if (!v || v === 'default') return path.join(base, def); return path.resolve(base, v.replace(/^:[\\/]?/, dir + path.sep)); };
  const saves = at('savefile_directory', 'saves'), states = at('savestate_directory', 'states');
  if (isDir(saves)) out.push({ key: 'retroarch-saves', label: 'RetroArch saves', root: saves, rules: ['**'] });
  if (isDir(states) && path.resolve(states).toLowerCase() !== path.resolve(saves).toLowerCase()) out.push({ key: 'retroarch-states', label: 'RetroArch save states', root: states, rules: ['**'] });
  return out;
}

function dolphinPlaces(exe) {
  let dirs = []; try { dirs = require('./emucfg').dolphinUserDirs(exe); } catch {}
  if (!WIN) dirs.push(path.join(XDG_DATA, 'dolphin-emu'), path.join(HOME, '.var', 'app', 'org.DolphinEmu.dolphin-emu', 'data', 'dolphin-emu'));
  const root = first(dirs); return root ? [{ key: 'dolphin', label: 'Dolphin', root, rules: ['GC/*/**', 'Wii/title/00010000/*/data/**', 'Wii/title/00010001/*/data/**', 'Wii/title/00010004/*/data/**', 'StateSaves/**'], grp: r => /^Wii\//i.test(r) ? 4 : 0 }] : []; // (game saves only: not the Wii menu's own files or GC/SRAM.raw, rewritten at every start)
}

function cemuPlaces(exe) {
  const dir = path.dirname(exe), xml = readText(path.join(dir, 'settings.xml')) || readText(path.join(dir, 'portable', 'settings.xml')) || readText(path.join(APPDATA, 'Cemu', 'settings.xml'));
  const m = /<mlc_path>([^<]+)<\/mlc_path>/i.exec(xml);
  const root = first([m && m[1].trim(), path.join(dir, 'portable', 'mlc01'), path.join(dir, 'mlc01'), path.join(APPDATA, 'Cemu', 'mlc01'), path.join(LOCAL, 'Cemu', 'mlc01'), path.join(XDG_DATA, 'Cemu', 'mlc01')].filter(Boolean));
  return root ? [{ key: 'cemu', label: 'Cemu', root, rules: ['usr/save/**'], grp: 4 }] : [];
}

function azaharPlaces(exe) {
  const out = []; let sd = null; try { sd = require('./n3ds')._test.sdmcDir(exe); } catch {}
  if (isDir(sd)) out.push({ key: 'azahar', label: 'Azahar / Citra', root: sd, rules: ['Nintendo 3DS/*/*/title/*/*/data/**', 'Nintendo 3DS/*/*/extdata/**'], grp: 6 });
  const states = sd && path.join(path.dirname(sd), 'states'); if (isDir(states)) out.push({ key: 'azahar-states', label: 'Azahar save states', root: states, rules: ['**'] });
  return out;
}

const simple = (key, label, roots, rules) => { const root = first(roots); return root ? [{ key, label, root, rules }] : []; };
const portableOr = (exe, markers, folder) => { const dir = path.dirname(exe); return markers.some(f => fs.existsSync(path.join(dir, f))) ? [dir] : docs().map(d => path.join(d, folder)); };

const BY_EXE = [
  [/retroarch/i, retroarchPlaces],
  [/dolphin/i, dolphinPlaces],
  [/cemu/i, cemuPlaces],
  [/ryujinx|ryubing/i, ryuPlaces],
  [/azahar|citra|lime3ds/i, azaharPlaces],
  [/pcsx2/i, exe => simple('pcsx2', 'PCSX2', [...portableOr(exe, ['portable.ini', 'portable.txt'], 'PCSX2'), path.join(XDG_CONF, 'PCSX2')], ['memcards/**', 'sstates/**'])],
  [/duckstation/i, exe => simple('duckstation', 'DuckStation', [...portableOr(exe, ['portable.txt'], 'DuckStation'), path.join(XDG_DATA, 'duckstation')], ['memcards/**', 'savestates/**'])],
  [/ppsspp/i, exe => simple('ppsspp', 'PPSSPP', [path.join(path.dirname(exe), 'memstick', 'PSP'), ...docs().map(d => path.join(d, 'PPSSPP', 'PSP')), path.join(XDG_CONF, 'ppsspp', 'PSP')], ['SAVEDATA/**', 'PPSSPP_STATE/**'])],
  [/rpcs3/i, exe => simple('rpcs3', 'RPCS3', [path.join(path.dirname(exe), 'dev_hdd0', 'home', '00000001'), path.join(XDG_CONF, 'rpcs3', 'dev_hdd0', 'home', '00000001')], ['savedata/**'])],
  [/shadps4/i, exe => simple('shadps4', 'shadPS4', [path.join(path.dirname(exe), 'user'), path.join(APPDATA, 'shadPS4'), path.join(XDG_DATA, 'shadPS4')], ['savedata/**'])],
  [/xenia/i, exe => simple('xenia', 'Xenia', [...portableOr(exe, ['portable.txt'], 'Xenia').map(d => path.join(d, 'content'))], ['*/*/00000001/**', '*/00000001/**'])],
  [/vita3k/i, exe => simple('vita3k', 'Vita3K', [path.join(path.dirname(exe), 'ux0', 'user'), path.join(APPDATA, 'Vita3K', 'Vita3K', 'ux0', 'user')], ['*/savedata/**'])],
  [/desmume/i, exe => simple('desmume', 'DeSmuME', [path.dirname(exe)], ['Battery/**', 'States/**'])],
  [/flycast/i, exe => simple('flycast', 'Flycast', [path.join(path.dirname(exe), 'data'), path.join(XDG_DATA, 'flycast')], ['*vmu*', '**/*.state'])],
  [/redream/i, exe => simple('redream', 'Redream', [path.dirname(exe)], ['vmu*.bin', 'saves/**'])],
  [/snes9x/i, exe => simple('snes9x', 'Snes9x', [path.dirname(exe)], ['Saves/**'])],
  [/mesen/i, exe => simple('mesen', 'Mesen', [path.dirname(exe), ...docs().map(d => path.join(d, 'Mesen2'))], ['Saves/**', 'SaveStates/**'])],
  [/^rmg/i, exe => simple('rmg', 'RMG', [path.join(path.dirname(exe), 'Save'), path.join(XDG_DATA, 'RMG')], ['**'])],
];

// battery saves and states some emulators leave next to the game itself (melonDS, mGBA, VisualBoyAdvance-M, BlastEm…)
const ROMSIDE_EXT = /\.(sav|srm|dsv|mln|ss[0-9]|state[0-9]*|eep|fla|sra|mpk|rtc|mcr|mcd|vmu|bkr)$/i;
const ROMSIDE_SYSTEMS = new Set(['nes', 'snes', 'n64', 'gb', 'gbc', 'gba', 'nds', 'megadrive', 'mastersystem', 'gamegear', 'pcengine', 'atarilynx', 'wonderswan', 'psx']);

function places(exe, systemId, romDirs = []) {
  const out = [], base = path.basename(exe || '').toLowerCase();
  if (exe) {
    const fam = EDEN_FAMILY.find(([k]) => base.includes(k));
    if (fam) out.push(...edenPlaces(exe, fam[0], fam[1]));
    else { const hit = BY_EXE.find(([re]) => re.test(base)); if (hit) try { out.push(...hit[1](exe)); } catch {} }
  }
  if (ROMSIDE_SYSTEMS.has(systemId) || /^u-/.test(systemId || '')) (romDirs || []).forEach((d, i) => { if (isDir(d)) out.push({ key: 'games-' + systemId + (i ? '-' + i : ''), label: 'Saves next to the games', root: d, rules: ['**'], ext: ROMSIDE_EXT, depth: 3 }); });
  return out;
}

// rules → a test for a path below the root ('a/b/c.sav', always with /)
function matcher(rules) {
  const res = rules.map(r => new RegExp('^' + r.split('/').map(s => s === '**' ? '(?:.+)' : s.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')).join('/') + '$', 'i'));
  return rel => res.some(re => re.test(rel));
}

// the save files of a place: { 'rel/path': { m (seconds), s (bytes) } }; limits keep a wrong folder from taking forever
const MAX_FILES = 20000, MAX_SIZE = 256 * 1024 * 1024;
async function scan(place) {
  const ok = matcher(place.rules), out = {}; let n = 0;
  const walk = async (dir, rel, depth) => {
    if (n >= MAX_FILES || depth > (place.depth || 12)) return;
    let ents; try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (n >= MAX_FILES) return;
      const r = rel ? rel + '/' + e.name : e.name, p = path.join(dir, e.name);
      // (own build) a link or junction is followed (EmuDeck links Dolphin's GC / Wii / StateSaves, RetroArch's saves… to
      // its own Emulation\saves folder): it was skipped, so those saves were never seen
      let isDir = e.isDirectory(), isFile = e.isFile();
      if (e.isSymbolicLink()) { try { const t = await fs.promises.stat(p); isDir = t.isDirectory(); isFile = t.isFile(); } catch { continue; } }
      if (isDir) { await walk(p, r, depth + 1); continue; }
      if (!isFile || !ok(r) || (place.ext && !place.ext.test(e.name))) continue;
      try { const st = await fs.promises.stat(p); if (st.size > MAX_SIZE) continue; out[r] = { m: Math.floor(st.mtimeMs / 1000), s: st.size }; n++; } catch {}
    }
  };
  await walk(place.root, '', 0);
  return out;
}

// which game a save file belongs to (the files of one game are chosen together when two PCs have different saves):
// a place's leading folders (grp), else the file's own name without its endings ("Mario.srm", "Mario.state2" → "Mario")
const SIMPLE_GRP = { ppsspp: 2, rpcs3: 2, shadps4: 2, vita3k: 3 };
function groupOf(place, rel) {
  if (place.one) return 'save'; // (own build) a PC game's save folder: the whole folder is that one game's save
  const segs = rel.split('/'); let n = typeof place.grp === 'function' ? place.grp(rel) : place.grp;
  if (n === undefined) n = SIMPLE_GRP[place.key] || 0;
  if (place.key === 'xenia') { const i = segs.indexOf('00000001'); if (i >= 0) n = Math.min(segs.length - 1, i + 2); }
  if (n && segs.length > n) return segs.slice(0, n).join('/');
  const f = segs[segs.length - 1];
  return f.replace(/(\.(state|ss)\d*|\.auto)$/i, '').replace(/\.[^.]{1,8}$/, '').replace(/\.(state|ss)\d*$/i, '');
}
// a readable name for that game: a Switch / 3DS title id stays the id unless EmuScape knows the game (see savesync)
const groupName = g => g.split('/').pop();

module.exports = { places, scan, matcher, groupOf, groupName, _test: { EDEN_FAMILY, ROMSIDE_EXT } };
