// (own build) Cloud saves: a copy of every emulator's saves, in your Google Drive (a private folder only EmuScape can see,
// drive.appdata) or in a folder you pick (OneDrive, Dropbox, Google Drive for desktop…). The emulators keep their saves
// where they always do; EmuScape copies them up after a game and brings newer ones down before a game, so another PC
// carries on where you left off. Nothing is ever deleted: a save that is replaced is kept in a backup folder first.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), http = require('http');
const places = require('./saveplaces');

let dataDir = '', log = () => {}, notify = () => {}, getCfg = () => ({}), openUrl = () => {}, safe = null, emuPath = p => p, nameFor = () => '';
let state = null, busy = null;

function init(o) { dataDir = path.join(o.dataDir, 'savesync'); log = o.log || log; notify = o.notify || notify; getCfg = o.getCfg || getCfg; openUrl = o.openUrl || openUrl; safe = o.safeStorage || null; emuPath = o.emuPath || emuPath; nameFor = o.nameFor || nameFor; try { fs.mkdirSync(dataDir, { recursive: true }); } catch {} }
const stateFile = () => path.join(dataDir, 'state.json');
function loadState() { if (state) return state; try { state = JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { state = {}; } state.places = state.places || {}; state.device = state.device || crypto.randomBytes(6).toString('hex'); return state; }
function saveState() { try { const t = stateFile() + '.tmp'; fs.writeFileSync(t, JSON.stringify(state)); fs.renameSync(t, stateFile()); } catch (e) { log('Cloud saves: state not written', e.message); } }
const savesCfg = () => (getCfg().saves || {});

// ---------- Google: sign-in (the browser, PKCE, answer on 127.0.0.1) and the Drive app folder ----------
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata openid email';
const NO_DRIVE = 'Google didn\'t give EmuScape its Drive folder. Sign in again and tick the Google Drive box on Google\'s page.';
function client() {
  let c = {}; try { c = require('./google-client.json'); } catch {}
  const id = process.env.EMUSCAPE_GOOGLE_ID || c.id || '', secret = process.env.EMUSCAPE_GOOGLE_SECRET || c.secret || '';
  return id ? { id, secret } : null;
}
const tokFile = () => path.join(dataDir, 'google.bin');
function readTok() {
  try { const b = fs.readFileSync(tokFile()); const txt = safe && safe.isEncryptionAvailable() ? safe.decryptString(b) : b.toString('utf8'); return JSON.parse(txt); } catch { return null; }
}
function writeTok(t) {
  const txt = JSON.stringify(t); try { fs.writeFileSync(tokFile(), safe && safe.isEncryptionAvailable() ? safe.encryptString(txt) : Buffer.from(txt)); } catch (e) { log('Cloud saves: sign-in not kept', e.message); }
}
let access = null;
async function token() {
  const t = readTok(); if (!t || !t.refresh) throw new Error('Sign in with Google first.');
  if (access && access.exp > Date.now() + 60000) return access.tok;
  const c = client(); if (!c) throw new Error('Google sign-in isn\'t set up in this build of EmuScape.');
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', signal: AbortSignal.timeout(30000), headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, refresh_token: t.refresh, grant_type: 'refresh_token' }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { if (j.error === 'invalid_grant') { try { fs.unlinkSync(tokFile()); } catch {} throw new Error('Google sign-in expired: sign in again.'); } throw new Error('Google: ' + (j.error_description || j.error || r.status)); }
  access = { tok: j.access_token, exp: Date.now() + (j.expires_in || 3000) * 1000 }; return access.tok;
}
function account() { const t = readTok(); return t && t.refresh ? { email: t.email || '' } : null; }
function signOut() { access = null; try { fs.unlinkSync(tokFile()); } catch {} log('Cloud saves: signed out of Google'); }

function signIn() {
  const c = client(); if (!c) return Promise.reject(new Error('Google sign-in isn\'t set up in this build of EmuScape yet.'));
  const verifier = crypto.randomBytes(32).toString('base64url'), challenge = crypto.createHash('sha256').update(verifier).digest('base64url'), st = crypto.randomBytes(12).toString('hex');
  return new Promise((resolve, reject) => {
    let done = false; const end = (err, v) => { if (done) return; done = true; clearTimeout(timer); try { srv.close(); } catch {} err ? reject(err) : resolve(v); };
    const page = (ok, msg) => `<!doctype html><meta charset=utf-8><title>EmuScape</title><body style="font:18px system-ui;background:#0d0f1a;color:#eef;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center"><h2>${ok ? '✓ Signed in' : 'Sign-in didn\'t finish'}</h2><p>${msg}</p></div>`;
    const srv = http.createServer(async (req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1'); if (u.pathname !== '/') { res.writeHead(404); return res.end(); }
      const code = u.searchParams.get('code'), err = u.searchParams.get('error');
      if (err || !code || u.searchParams.get('state') !== st) { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(page(false, 'You can close this tab and try again in EmuScape.')); return end(new Error(err === 'access_denied' ? 'Sign-in was cancelled.' : 'Sign-in didn\'t finish.')); }
      try {
        const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirect }) });
        const j = await r.json(); if (!r.ok || !j.refresh_token) throw new Error(j.error_description || j.error || 'no refresh token');
        if (j.scope && !/drive\.appdata/.test(j.scope)) { try { await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(j.refresh_token), { method: 'POST' }); } catch {} throw new Error(NO_DRIVE); } // Google's screen lets the Drive box be left unticked
        let email = ''; try { email = JSON.parse(Buffer.from(String(j.id_token).split('.')[1], 'base64url').toString()).email || ''; } catch {}
        writeTok({ refresh: j.refresh_token, email, at: Date.now() }); access = { tok: j.access_token, exp: Date.now() + (j.expires_in || 3000) * 1000 };
        res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(page(true, 'Your saves will be backed up to your Google Drive. You can close this tab and go back to EmuScape.'));
        log('Cloud saves: signed in to Google as', email || '(no email)'); end(null, { email });
      } catch (e) { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(page(false, 'You can close this tab and try again in EmuScape.')); end(new Error('Google: ' + e.message)); }
    });
    let redirect = '';
    const timer = setTimeout(() => end(new Error('Sign-in took too long. Try again.')), 5 * 60000);
    srv.on('error', e => end(e));
    srv.listen(0, '127.0.0.1', () => {
      redirect = 'http://127.0.0.1:' + srv.address().port;
      const q = new URLSearchParams({ client_id: c.id, redirect_uri: redirect, response_type: 'code', scope: SCOPE, code_challenge: challenge, code_challenge_method: 'S256', state: st, access_type: 'offline', prompt: 'consent' });
      openUrl('https://accounts.google.com/o/oauth2/v2/auth?' + q);
    });
  });
}

async function gfetch(url, opt = {}, tries = 3) {
  for (let i = 0; ; i++) {
    let r; try { r = await fetch(url, { ...opt, signal: AbortSignal.timeout(90000), headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + await token() } }); }
    catch (e) { if (i < tries) { await new Promise(res => setTimeout(res, 1000 * (i + 1))); continue; } throw new Error('Google Drive didn\'t answer (' + (e.name === 'TimeoutError' ? 'timed out' : e.message) + ')'); }
    if (r.status === 401 && i < tries) { access = null; continue; }
    if ((r.status === 429 || r.status >= 500) && i < tries) { await new Promise(res => setTimeout(res, 800 * (i + 1))); continue; }
    if (!r.ok) { const t = await r.text().catch(() => '');
      // signed in without the Drive box ticked (or the access was taken back): forget that sign-in and say what to do
      if (r.status === 403 && /insufficient|scope|PERMISSION_DENIED/i.test(t)) { signOut(); throw new Error(NO_DRIVE); }
      let msg = ''; try { msg = JSON.parse(t).error.message; } catch {} throw new Error('Google Drive: ' + (msg || ('error ' + r.status)).slice(0, 140)); }
    return r;
  }
}
const DRIVE = 'https://www.googleapis.com/drive/v3/files', UP = 'https://www.googleapis.com/upload/drive/v3/files';
// a file in the app folder (create or replace), from a path or a buffer: a resumable upload (no 5 MB limit)
async function driveUpload(id, name, body) {
  const start = await gfetch(id ? `${UP}/${id}?uploadType=resumable` : `${UP}?uploadType=resumable`, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify(id ? {} : { name, parents: ['appDataFolder'] }) });
  const loc = start.headers.get('location'); if (!loc) throw new Error('Google Drive: no upload address');
  const data = Buffer.isBuffer(body) ? body : await fs.promises.readFile(body);
  const r = await fetch(loc, { method: 'PUT', signal: AbortSignal.timeout(300000), headers: { 'Content-Length': String(data.length) }, body: data });
  if (!r.ok) throw new Error('Google Drive upload ' + r.status);
  return (await r.json()).id;
}
const google = {
  name: 'Google Drive',
  async manifest(key) {
    const q = encodeURIComponent(`name='${key}.manifest.json' and trashed=false`);
    const j = await (await gfetch(`${DRIVE}?spaces=appDataFolder&q=${q}&fields=files(id)&pageSize=5`)).json();
    const f = j.files && j.files[0]; if (!f) return { files: {} };
    const m = await (await gfetch(`${DRIVE}/${f.id}?alt=media`)).json().catch(() => ({ files: {} }));
    m._id = f.id; m.files = m.files || {}; return m;
  },
  async saveManifest(key, m) { const { _id, ...body } = m; m._id = await driveUpload(_id, key + '.manifest.json', Buffer.from(JSON.stringify(body))); },
  async upload(key, rel, src, e, prev) { e.id = await driveUpload(prev && prev.id, key + '/' + rel, src); },
  async download(key, rel, e, dst) { const r = await gfetch(`${DRIVE}/${e.id}?alt=media`); await fs.promises.writeFile(dst, Buffer.from(await r.arrayBuffer())); },
};

// ---------- a folder (OneDrive, Dropbox, Google Drive for desktop…): <folder>\EmuScape Saves\<place>\… ----------
const folderRoot = () => { const f = savesCfg().folder; if (!f) throw new Error('Choose the folder for your saves first.'); if (!fs.existsSync(f)) throw new Error('The saves folder isn\'t there: ' + f); return path.join(f, 'EmuScape Saves'); };
const safeRel = rel => rel.split('/').filter(s => s && s !== '.' && s !== '..').join(path.sep);
const folder = {
  name: 'your folder',
  async manifest(key) { try { const m = JSON.parse(await fs.promises.readFile(path.join(folderRoot(), key, 'manifest.json'), 'utf8')); m.files = m.files || {}; return m; } catch { return { files: {} }; } },
  async saveManifest(key, m) { const d = path.join(folderRoot(), key); await fs.promises.mkdir(d, { recursive: true }); const t = path.join(d, 'manifest.json.tmp'); await fs.promises.writeFile(t, JSON.stringify(m)); await fs.promises.rename(t, path.join(d, 'manifest.json')); },
  async upload(key, rel, src) { const dst = path.join(folderRoot(), key, 'files', safeRel(rel)); await fs.promises.mkdir(path.dirname(dst), { recursive: true }); await fs.promises.copyFile(src, dst + '.tmp'); await fs.promises.rename(dst + '.tmp', dst); },
  async download(key, rel, e, dst) { await fs.promises.copyFile(path.join(folderRoot(), key, 'files', safeRel(rel)), dst); },
};

function backend() { const m = savesCfg().mode; return m === 'google' ? (account() ? google : null) : m === 'folder' ? (savesCfg().folder ? folder : null) : null; }
function enabled() { return !!backend(); }

// ---------- the sync of one place ----------
const stamp = () => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
async function keepBackup(place, rel, runStamp) {
  const src = path.join(place.root, safeRel(rel)); if (!fs.existsSync(src)) return;
  const dst = path.join(dataDir, 'backups', place.key, runStamp, safeRel(rel)); await fs.promises.mkdir(path.dirname(dst), { recursive: true }); await fs.promises.copyFile(src, dst);
}
function pruneBackups(key) { const d = path.join(dataDir, 'backups', key); try { const runs = fs.readdirSync(d).sort(); for (const r of runs.slice(0, Math.max(0, runs.length - 15))) fs.rmSync(path.join(d, r), { recursive: true, force: true }); } catch {} }

// dir: 'pull' (before a game), 'push' (after it), 'both' (Sync now). → { up, down }
// a readable name for a game's saves when EmuScape doesn't know its title: "Wii game R7PE · USA", "Switch game 0100…"
function niceName(key, g) { const r = regionOf(key, g); if (r) return (/^Wii\//i.test(g) ? 'Wii game' : 'GameCube game') + r.replace(/^ · /, ' ').replace(/, /, ' · ');
  const last = places.groupName(g); if (/^0100[0-9a-f]{12}$/i.test(last)) return 'Switch game ' + last.toUpperCase(); return last; }
// (own build) a Wii / GameCube save's disc id and region, so two versions of one game can be told apart ("· R7PE, USA")
function regionOf(key, g) {
  if (key !== 'dolphin') return ''; const m = /Wii\/title\/0001000[014]\/([0-9a-f]{8})/i.exec(g); let id = '';
  if (m) { id = Buffer.from(m[1], 'hex').toString('latin1'); if (!/^[A-Z0-9]{4}$/.test(id)) return ''; } else { const n = /^\d\d-([A-Z0-9]{4})-/.exec(g.split('/').pop()); if (n) id = n[1]; else return ''; }
  const R = { E: 'USA', P: 'Europe', J: 'Japan', K: 'Korea', D: 'Germany', F: 'France', S: 'Spain', I: 'Italy', U: 'Australia', X: 'Europe', Y: 'Europe' };
  return ` · ${id}${R[id[3]] ? ', ' + R[id[3]] : ''}`;
}
async function syncPlace(be, place, dir, deadline, progress = () => {}, only = null) {
  const st = loadState(), base = st.places[place.key] || (st.places[place.key] = {});
  const local = await places.scan(place), man = await be.manifest(place.key), remote = man.files;
  const pick = only ? rel => only(place, rel) : () => true; // (own build) one game's files only (Sync this game)
  let up = 0, down = 0, changed = 0, done = 0; const run = stamp();
  const same = (a, b) => a && b && a.m === b.m && a.s === b.s;
  // (own build) two different saves of one game (changed here AND on another PC since they last agreed, or a PC joining
  // with saves of its own): EmuScape doesn't pick, the player does (decide[id] = 'local' | 'cloud'); until then both stay
  const decide = st.decide || (st.decide = {}), conflicts = st.conflicts || (st.conflicts = {}), clash = new Map();
  const all = [...new Set([...Object.keys(local), ...Object.keys(remote)])].filter(pick);
  for (const rel of all) { const L = local[rel], R = remote[rel], B = base[rel];
    if (L && R && !same(L, R) && !same(L, B) && !same(R, B)) { const g = places.groupOf(place, rel), id = place.key + '|' + g;
      const c = clash.get(id) || { id, key: place.key, label: place.label, group: g, name: place.one ? place.label : nameFor(place.key, g) ? nameFor(place.key, g) + regionOf(place.key, g) : niceName(place.key, g), local: 0, cloud: 0, dev: '', at: Date.now() };
      c.local = Math.max(c.local, L.m); c.cloud = Math.max(c.cloud, R.m); c.dev = R.dev || c.dev; clash.set(id, c); } }
  const used = new Set();
  // what to do with each file, decided first (so the progress can say "340 / 1200")
  const plan = [];
  for (const rel of all) {
    const L = local[rel], R = remote[rel], B = base[rel];
    if (same(L, R)) { base[rel] = { m: L.m, s: L.s }; continue; }
    const lc = !!L && !same(L, B), rc = !!R && !same(R, B);
    if (L && R) { const id = place.key + '|' + places.groupOf(place, rel);
      if (clash.has(id) || decide[id]) { const d = decide[id];
        if (d === 'local') { used.add(id); plan.push({ rel, act: 'up', L, R, keepCloud: true }); }
        else if (d === 'cloud') { used.add(id); plan.push({ rel, act: 'down', L, R }); }
        continue; } } // not chosen yet: left as they are on both sides
    let act = null;
    if (!L && R) act = 'down'; // a save missing on this PC (deleted, emulator reinstalled): the backup brings it back (nothing is ever deleted)
    else if (lc && !rc) act = 'up'; else if (rc && !lc) act = 'down'; else if (lc && rc) act = (L.m >= R.m ? 'up' : 'down');
    if (!act || (act === 'up' && dir === 'pull') || (act === 'down' && dir === 'push')) continue;
    plan.push({ rel, act, L, R });
  }
  // the games still waiting for a choice (this place's old ones that no longer clash are dropped)
  for (const id of Object.keys(conflicts)) if (conflicts[id].key === place.key && !clash.has(id) && (!only || only(place, null, conflicts[id].group))) delete conflicts[id];
  for (const [id, c] of clash) if (!decide[id]) conflicts[id] = c;
  const waiting = [...clash.values()].filter(c => !decide[c.id]);
  if (!plan.length) { saveState(); return { up, down, conflicts: waiting }; }
  progress(place, 0, plan.length);
  let fatal = null, lastSave = Date.now();
  const one = async job => { const { rel, act, L, R } = job;
    if (act === 'up') {
      const e = { m: L.m, s: L.s, dev: st.device, at: Date.now() };
      if (job.keepCloud && R) { const bk = path.join(dataDir, 'backups', place.key, run + ' (cloud copy)', safeRel(rel)); await fs.promises.mkdir(path.dirname(bk), { recursive: true }); await be.download(place.key, rel, R, bk); } // the cloud's save you didn't pick is kept too
      await be.upload(place.key, rel, path.join(place.root, safeRel(rel)), e, R); remote[rel] = e; base[rel] = { m: L.m, s: L.s }; up++; changed++;
    } else {
      const dst = path.join(place.root, safeRel(rel)); await fs.promises.mkdir(path.dirname(dst), { recursive: true });
      const tmp = dst + '.emuscape-tmp'; await be.download(place.key, rel, R, tmp);
      if (L) await keepBackup(place, rel, run);
      await fs.promises.rename(tmp, dst); try { await fs.promises.utimes(dst, R.m, R.m); } catch {}
      base[rel] = { m: R.m, s: R.s }; down++;
    }
  };
  // several files at once (Google Drive is slow one by one; a first sync on a new PC can be thousands of files)
  let next = 0; const N = Math.min(6, plan.length);
  const worker = async () => {
    while (!fatal && next < plan.length) {
      if (deadline && Date.now() > deadline) { log('Cloud saves: out of time for', place.key); return; }
      const job = plan[next++];
      try { await one(job); } catch (e) { log('Cloud saves:', place.key, job.rel, job.act, e.message); if (/Sign in|expired|isn't set up|folder/i.test(e.message)) fatal = e; }
      done++; progress(place, done, plan.length);
      // the list of what's in the cloud is written along the way too: a sync cut short (EmuScape closed) doesn't upload again
      if (changed && Date.now() - lastSave > 20000) { lastSave = Date.now(); try { man.at = Date.now(); man.dev = st.device; await be.saveManifest(place.key, man); saveState(); } catch (e) { log('Cloud saves: list not saved yet', e.message); } }
    }
  };
  await Promise.all(Array.from({ length: N }, worker));
  if (changed) { man.at = Date.now(); man.dev = st.device; await be.saveManifest(place.key, man); }
  if (down || up) pruneBackups(place.key);
  if (!fatal) for (const id of used) { delete decide[id]; delete conflicts[id]; }
  saveState(); if (fatal) throw fatal; return { up, down, conflicts: waiting };
}

// the places of a game (its emulator + its console's games folders), or of every console set up
function placesFor(systemId, exe) {
  const sc = (getCfg().systems || {})[systemId] || {};
  let e = exe || sc.emulator; try { e = e ? emuPath(e) : e; } catch {}
  return places.places(e, systemId, sc.romDirs || []);
}
// (own build) a PC game's save folder (Details → Save folder): one place of its own, named the same on every PC (saveKey)
function pcPlace(id) { const g = (getCfg().games || {})[id]; return g && g.saveDir && g.saveKey ? { key: g.saveKey, label: g.saveName || g.saveKey.slice(3), root: g.saveDir, rules: g.saveRules && g.saveRules.length ? g.saveRules : ['**'], one: true, depth: g.saveRules && g.saveRules.length && !g.saveRules.some(r => r.includes('**')) ? Math.max(...g.saveRules.map(r => r.split('/').length)) : 8 } : null; }
function pcPlaces() { return Object.keys(getCfg().games || {}).map(pcPlace).filter(Boolean); }
function allPlaces() {
  const seen = new Set(), out = [...pcPlaces()], sys = getCfg().systems || {};
  for (const [id, sc] of Object.entries(sys)) { if (!sc || sc.enabled === false || (!sc.emulator && !(sc.romDirs || []).length)) continue;
    let exe = sc.emulator; try { exe = exe ? emuPath(exe) : exe; } catch {}
    for (const p of places.places(exe, id, sc.romDirs || [])) { const k = p.key + '|' + p.root.toLowerCase(); if (seen.has(k)) continue; seen.add(k); out.push(p); } }
  return out;
}

async function runOn(list, dir, why, ms, only = null) {
  const be = backend(); if (!be || !list.length) return null;
  if (busy) { try { await busy; } catch {} }
  const deadline = ms ? Date.now() + ms : 0, t0 = Date.now();
  const job = (async () => {
    let up = 0, down = 0, err = null; const waiting = [];
    notify({ state: 'syncing', dir, why });
    let shown = 0; const progress = (p, d, t) => { const now = Date.now(); if (d && d < t && now - shown < 400) return; shown = now; notify({ state: 'syncing', dir, why, label: p.label, done: d, total: t }); };
    for (const p of list) { try { const r = await syncPlace(be, p, dir, deadline, progress, only); up += r.up; down += r.down; if (r.conflicts) waiting.push(...r.conflicts); } catch (e) { err = e; log('Cloud saves:', p.key, e.message); if (/Sign in|expired|isn't set up|folder/i.test(e.message)) break; } }
    const st = loadState(); st.last = { at: Date.now(), up, down, err: err ? err.message : '', where: be.name }; saveState();
    log(`Cloud saves (${why}): ${up} up, ${down} down in ${Date.now() - t0} ms` + (err ? ' · ' + err.message : ''));
    notify({ state: err ? 'error' : 'done', dir, why, up, down, error: err ? err.message : '', conflicts: waiting.length });
    return { up, down, error: err ? err.message : '', conflicts: waiting };
  })();
  busy = job; try { return await job; } finally { if (busy === job) busy = null; }
}
// before a game: newer saves from the cloud (25 s at most, the game waits); after it: this PC's saves up (in the background)
const beforeGame = (systemId, exe) => enabled() && savesCfg().auto !== false ? runOn(placesFor(systemId, exe), 'pull', 'before the game', 25000).catch(e => log('Cloud saves before game', e.message)) : Promise.resolve(null);
const afterGame = (systemId, exe) => { if (enabled() && savesCfg().auto !== false) setTimeout(() => runOn(placesFor(systemId, exe), 'push', 'after the game').catch(e => log('Cloud saves after game', e.message)), 2500); };
const syncAll = () => runOn(allPlaces(), 'both', 'Sync now');
// a PC game with a save folder: before it starts (newer saves down, 25 s at most), after it (its saves up), or on its own
const pcList = id => { const p = pcPlace(id); return p ? [p] : []; };
const beforePc = id => enabled() && savesCfg().auto !== false && pcList(id).length ? runOn(pcList(id), 'both', 'before the game', 25000).catch(e => log('Cloud saves before game', e.message)) : Promise.resolve(null);
const afterPc = id => { if (enabled() && savesCfg().auto !== false && pcList(id).length) setTimeout(() => runOn(pcList(id), 'push', 'after the game').catch(e => log('Cloud saves after game', e.message)), 2500); };
const syncPc = id => pcList(id).length ? runOn(pcList(id), 'both', 'this game') : Promise.resolve({ up: 0, down: 0, conflicts: [], none: true });
// (own build) Sync this game: only the save files of one game, found by its ids (a Switch / PS title id, a disc id) or its
// file name (RetroArch, saves next to the game); an emulator whose saves can't be told apart per game (one memory card for
// every game…) has all its saves synced instead, and the answer says so (whole: true)
async function syncGame(systemId, exe, match = {}) {
  const list = placesFor(systemId, exe); if (!list.length) return { up: 0, down: 0, conflicts: [], none: true };
  const toks = (match.tokens || []).map(t => String(t || '').toLowerCase()).filter(t => t.length >= 4), stem = String(match.stem || '').toLowerCase();
  const only = (place, rel, group) => { const g = String(group || places.groupOf(place, rel)).toLowerCase(), last = g.split('/').pop(); return (stem && last === stem) || toks.some(t => g.includes(t)); };
  // does any place hold files of this game (here or in the cloud)? else every save of its emulator
  const be = backend(); if (!be) return null; let found = false;
  for (const p of list) { const loc = await places.scan(p); if (Object.keys(loc).some(r => only(p, r))) { found = true; break; }
    try { const man = await be.manifest(p.key); if (Object.keys(man.files || {}).some(r => only(p, r))) { found = true; break; } } catch {} }
  const r = await runOn(list, 'both', 'this game', 0, found ? only : null);
  return r ? { ...r, whole: !found } : r;
}
// (own build) the saves EmuScape replaced (backups\<place>\<when>\…), one entry per game and time, newest first, and
// putting one back: its files return to the emulator's folder (what's there now is kept as a backup first), then go up
async function listFiles(dir, rel = '', out = [], depth = 0) { let ents = []; try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) { const r = rel ? rel + '/' + e.name : e.name; if (e.isDirectory()) { if (depth < 14) await listFiles(path.join(dir, e.name), r, out, depth + 1); } else if (e.isFile()) out.push(r); } return out; }
async function backups() {
  const root = path.join(dataDir, 'backups'), out = [], known = new Map(allPlaces().map(p => [p.key, p]));
  let keys = []; try { keys = await fs.promises.readdir(root); } catch { return out; }
  for (const key of keys) { const place = known.get(key) || { key, label: key }; let runs = []; try { runs = await fs.promises.readdir(path.join(root, key)); } catch { continue; }
    for (const run of runs) { const files = await listFiles(path.join(root, key, run)), groups = new Map();
      for (const rel of files) { const g = places.groupOf(place, rel); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(rel); }
      const m = /^(\d{4})-(\d\d)-(\d\d)-(\d\d)-(\d\d)-(\d\d)/.exec(run), at = m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : 0;
      for (const [g, list] of groups) out.push({ id: key + '|' + run + '|' + g, key, run, group: g, label: place.label, name: niceName(key, g), files: list.length, at, cloud: /cloud copy/.test(run) }); } }
  return out.sort((a, b) => b.at - a.at).slice(0, 300);
}
async function restore(id) {
  const [key, run, ...rest] = String(id || '').split('|'), group = rest.join('|');
  if (!key || !run || /[\\/]|\.\./.test(key + run)) throw new Error('That backup isn\'t there.');
  const place = allPlaces().find(p => p.key === key); if (!place) throw new Error('Set up that emulator first: EmuScape doesn\'t know where its saves go on this PC.');
  const src = path.join(dataDir, 'backups', key, run), files = (await listFiles(src)).filter(r => places.groupOf(place, r) === group);
  if (!files.length) throw new Error('That backup isn\'t there.');
  const now = stamp() + ' (before putting back)';
  for (const rel of files) { const dst = path.join(place.root, safeRel(rel));
    if (fs.existsSync(dst)) { const bk = path.join(dataDir, 'backups', key, now, safeRel(rel)); await fs.promises.mkdir(path.dirname(bk), { recursive: true }); await fs.promises.copyFile(dst, bk); }
    await fs.promises.mkdir(path.dirname(dst), { recursive: true }); await fs.promises.copyFile(path.join(src, safeRel(rel)), dst);
    const t = Math.floor(Date.now() / 1000); try { await fs.promises.utimes(dst, t, t); } catch {} } // dated now: the copy put back is the newest, so it goes up
  log('Cloud saves: put back', key, run, group, files.length, 'file(s)');
  const r = enabled() ? await runOn([place], 'push', 'put back', 0, (p, rel, g) => String(g || places.groupOf(p, rel)) === group) : null;
  return { files: files.length, up: r ? r.up : 0 };
}
// the games waiting for a choice, and the choice itself: { id: 'local' | 'cloud' } → applied at once (that place synced)
function conflicts() { return Object.values(loadState().conflicts || {}).sort((a, b) => a.label.localeCompare(b.label) || a.name.localeCompare(b.name)); }
async function resolve(answers = {}) {
  const st = loadState(), keys = new Set(); st.decide = st.decide || {};
  for (const [id, v] of Object.entries(answers || {})) if ((v === 'local' || v === 'cloud') && st.conflicts && st.conflicts[id]) { st.decide[id] = v; keys.add(st.conflicts[id].key); }
  saveState(); if (!keys.size) return { up: 0, down: 0, conflicts: conflicts() };
  log('Cloud saves: choices', JSON.stringify(answers));
  const list = allPlaces().filter(p => keys.has(p.key));
  return runOn(list, 'both', 'your choice');
}

function status() {
  const st = loadState(), c = savesCfg();
  return { mode: c.mode || 'off', folder: c.folder || '', auto: c.auto !== false, google: { ready: !!client(), account: account() }, last: st.last || null, busy: !!busy,
    places: allPlaces().map(p => ({ key: p.key, label: p.label, root: p.root })), backups: path.join(dataDir, 'backups'), conflicts: conflicts() };
}

module.exports = { init, signIn, signOut, account, status, enabled, beforeGame, afterGame, beforePc, afterPc, syncPc, pcPlace, syncAll, syncGame, conflicts, resolve, backups, restore, _test: { syncPlace, folder, loadState } };
