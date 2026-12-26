'use strict';
// (own build) Cloud saves for PC games: where a game keeps its saves, so the player doesn't have to know.
// The places come from main/savedb.json, packed by build/savedb.py from the Ludusavi Manifest (MIT,
// github.com/mtkennerly/ludusavi-manifest), whose data comes from PCGamingWiki. A game is matched by its Steam id
// or by its name; each of its save paths is filled in for this PC and looked for, and the one with the newest save
// wins. What comes back is a folder plus the patterns of the files in it that are the save (Cloud saves backs up
// only those), named the same on every PC so another PC with the same game finds the same files.
const fs = require('fs'), path = require('path'), os = require('os');

let db = null, byName = null, bySteam = null;
function load() {
  if (db) return db;
  try { db = JSON.parse(fs.readFileSync(path.join(__dirname, 'savedb.json'), 'utf8')).games || []; } catch { db = []; }
  byName = new Map(); bySteam = new Map();
  for (const g of db) { const k = norm(g.n); if (k && !byName.has(k)) byName.set(k, g); for (const d of g.d || []) { const dk = norm(d); if (dk && !byName.has(dk)) byName.set(dk, g); } for (const s of g.s || []) bySteam.set(String(s), g); }
  return db;
}
// "Red Dead Redemption 2™ - Ultimate Edition" and "red dead redemption 2" are the same game
const EDITIONS = /\b(game of the year|goty|definitive|ultimate|complete|deluxe|gold|enhanced|remastered|anniversary|director'?s cut|special|standard|premium|collector'?s)( edition)?$/;
function norm(s) {
  let t = String(s || '').toLowerCase().replace(/[™®©]/g, '').replace(/&/g, ' and ').replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  for (let i = 0; i < 2; i++) t = t.replace(/ (edition)$/, '').replace(EDITIONS, '').trim();
  return t;
}
function entryFor(game) {
  load();
  for (const id of [game.appid, game.steamId].filter(Boolean)) { const g = bySteam.get(String(id)); if (g) return g; }
  for (const n of [game.title, game.dir && path.basename(game.dir)].filter(Boolean)) { const g = byName.get(norm(n)); if (g) return g; }
  return null;
}

// the folders of this PC the database's paths start from
function folders(game) {
  const env = process.env, home = os.homedir(), local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  let docs = ''; try { docs = require('electron').app.getPath('documents'); } catch {} // Documents moved to OneDrive or another drive
  return {
    '<home>': home, '<winAppData>': env.APPDATA || path.join(home, 'AppData', 'Roaming'), '<winLocalAppData>': local,
    '<winLocalAppDataLow>': path.join(path.dirname(local), 'LocalLow'), '<winDocuments>': docs || path.join(home, 'Documents'),
    '<winPublic>': env.PUBLIC || 'C:\\Users\\Public', '<winProgramData>': env.PROGRAMDATA || 'C:\\ProgramData', '<winDir>': env.WINDIR || 'C:\\Windows',
    '<osUserName>': (() => { try { return os.userInfo().username; } catch { return ''; } })(),
    '<root>': game.root || '', '<storeUserId>': '*', '<storeGameId>': '*'
  };
}
// where the game is installed: Steam's folder for it, else the folder of its program and the two above it
// (D:\Games\Hollow Knight\bin\x64\game.exe → …\x64, …\bin, …\Hollow Knight)
function bases(game) {
  const out = [];
  if (game.dir) out.push(game.dir);
  if (game.exe) { let d = path.dirname(game.exe); for (let i = 0; i < 3 && d && path.dirname(d) !== d; i++) { out.push(d); d = path.dirname(d); } }
  return [...new Set(out)];
}
const GLOB = /[*?[\]]/;
// one path of the database filled in for this PC: '<winDocuments>/Rockstar Games/X/Profiles/<storeUserId>' →
// 'C:/Users/me/Documents/Rockstar Games/X/Profiles/*'; null when it needs a folder this game hasn't got
function fill(p, f, base) {
  if (/<base>|<game>/.test(p) && !base) return null;
  if (p.includes('<root>') && !f['<root>']) return null;
  let out = p.replace(/<base>/g, base || '').replace(/<game>/g, base ? path.basename(base) : '');
  out = out.replace(/<[a-zA-Z]+>/g, k => (k in f ? f[k] : '\u0000'));
  if (out.includes('\u0000') || !out) return null;
  return out.replace(/\\/g, '/').replace(/\[[^\]]*\]/g, '*').replace(/\?/g, '*').replace(/\/+/g, '/');
}
// the folder to back up (the part without wildcards) and the patterns of the save inside it
function split(full) {
  const segs = full.split('/'); let i = 0; while (i < segs.length && !GLOB.test(segs[i])) i++;
  return { root: segs.slice(0, i).join('/') || '/', rest: segs.slice(i).join('/') };
}
const segRe = s => new RegExp('^' + s.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i');
// the folders and files that match a filled-in path (wildcards walked, at most 40)
async function expand(full) {
  const { root, rest } = split(full); const segs = rest ? rest.split('/') : [], hits = [];
  const walk = async (dir, i) => {
    if (hits.length >= 40) return;
    if (i >= segs.length) { hits.push(dir); return; }
    if (!GLOB.test(segs[i])) { const p = path.join(dir, segs[i]); try { await fs.promises.stat(p); await walk(p, i + 1); } catch {} return; }
    let ents; try { ents = await fs.promises.readdir(dir); } catch { return; }
    const re = segRe(segs[i]); for (const e of ents) if (re.test(e)) await walk(path.join(dir, e), i + 1);
  };
  try { await fs.promises.stat(root); } catch { return { root, rest, hits }; }
  await walk(root, 0);
  return { root, rest, hits };
}
// how many files and the newest one under a match (a folder walked to 6 levels, 3000 files at most)
async function weigh(p) {
  let n = 0, newest = 0, bytes = 0;
  const walk = async (q, d) => {
    if (n >= 3000) return; let st; try { st = await fs.promises.stat(q); } catch { return; }
    if (st.isFile()) { n++; bytes += st.size; if (st.mtimeMs > newest) newest = st.mtimeMs; return; }
    if (!st.isDirectory() || d > 6) return; let ents; try { ents = await fs.promises.readdir(q); } catch { return; }
    for (const e of ents) await walk(path.join(q, e), d + 1);
  };
  await walk(p, 0); return { n, newest, bytes };
}
// folders far too broad to back up whole (a path in the database that is just the Documents folder, say)
function tooBroad(root, f) {
  const r = path.resolve(root).toLowerCase().replace(/[\\/]+$/, '');
  const top = ['<home>', '<winAppData>', '<winLocalAppData>', '<winLocalAppDataLow>', '<winDocuments>', '<winPublic>', '<winProgramData>', '<winDir>', '<root>'].filter(k => f[k]).map(k => path.resolve(f[k]).toLowerCase().replace(/[\\/]+$/, ''));
  return top.includes(r) || r.split(/[\\/]/).filter(Boolean).length <= 1; // a top folder, or a drive (C:\, D:\Games is fine)
}

// find(game) → { found: true, name, root, rules, files, newest } | { found: false, known: bool, name? }
// game: { title, appid?, steamId?, dir?, root?, exe? }
async function find(game) {
  const e = entryFor(game || {});
  if (!e) return { found: false, known: false };
  const f = folders(game), bs = bases(game), cands = [], home = os.homedir();
  // Documents: the one Windows says, and the usual ones (moved to OneDrive, or Windows not asked)
  const docs = [...new Set([f['<winDocuments>'], path.join(home, 'Documents'), path.join(home, 'OneDrive', 'Documents')].map(d => path.normalize(d)))];
  for (const p of e.p) {
    const fs1 = p.includes('<winDocuments>') ? docs.map(d => ({ ...f, '<winDocuments>': d })) : [f];
    const fills = [...new Set(fs1.flatMap(ff => /<base>|<game>/.test(p) ? bs.map(b => fill(p, ff, b)) : [fill(p, ff, '')]).filter(Boolean))];
    for (const full of fills) {
      const { root, rest, hits } = await expand(full); if (!hits.length) continue;
      let w = { n: 0, newest: 0, bytes: 0 }; for (const h of hits) { const x = await weigh(h); w.n += x.n; w.bytes += x.bytes; if (x.newest > w.newest) w.newest = x.newest; }
      if (!w.n) continue;
      // the folder to back up and its patterns: a path that is a single file or folder with no wildcards is backed up
      // from its folder (a file: just that file); one with wildcards from the part before them
      let r = root, rules;
      if (rest) rules = [rest, rest + '/**'];
      else { let st = null; try { st = await fs.promises.stat(root); } catch {} if (st && st.isFile()) { r = path.dirname(root); rules = [path.basename(root)]; } else rules = ['**']; }
      if (tooBroad(r, f)) continue; // walking all of Documents for a few files would take ages
      cands.push({ root: path.normalize(r), rules, files: w.n, bytes: w.bytes, newest: w.newest, base: /<base>|<game>/.test(p) });
    }
  }
  if (!cands.length) return { found: false, known: true, name: e.n };
  // the place with the newest save; outside the game's own folder first when it's a tie (a game's folder also holds
  // the game itself)
  cands.sort((a, b) => (b.newest - a.newest) || (a.base - b.base) || (b.files - a.files));
  const best = cands[0];
  // two patterns for the same folder are backed up together (saves and screenshots of a save in Profiles\*\…)
  const rules = [...new Set(cands.filter(c => c.root === best.root).flatMap(c => c.rules))].slice(0, 8);
  const same = cands.filter(c => c.root === best.root);
  return { found: true, name: e.n, root: best.root, rules, files: same.reduce((a, c) => a + c.files, 0), bytes: same.reduce((a, c) => a + c.bytes, 0), newest: best.newest, others: cands.length - 1 };
}

const known = game => !!entryFor(game || {});
// the game's name in the database: the same on every PC, whatever the shelf calls it (its copy in the cloud goes by it)
const nameOf = game => { const e = entryFor(game || {}); return e ? e.n : ''; };
module.exports = { find, known, nameOf, _test: { norm, fill, split, entryFor, load } };
