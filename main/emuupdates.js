'use strict';
// (own build) Emulators kept up to date without asking: once a day, while no game runs, every emulator EmuScape downloaded
// (Download emulators: they carry .boxshelf-install.json) is checked against its newest release and, when there's a newer
// one, downloaded over the old copy (its settings and saves next to it stay, as with a manual update). Emulators the
// player installed some other way (EmuDeck, by hand) are left alone. Settings → Library → Keep emulators up to date.
let names = () => ({}), log = () => {}, emuinstall = null, getCfg = () => ({ ui: {} }), busy = () => false, notify = () => {}, timer = null;
const DAY = 864e5;
function init(o) { names = o.names || names; log = o.log || log; emuinstall = o.emuinstall; getCfg = o.getCfg; busy = o.busy || busy; notify = o.notify || notify;
  clearInterval(timer); timer = setInterval(() => run().catch(() => {}), 30 * 60e3); setTimeout(() => run().catch(() => {}), 5 * 60e3); }
let running = false;
async function run(force) {
  const c = getCfg() || {}, ui = c.ui || {};
  if (running || process.platform !== 'win32' || ui.emuAutoUpdate === false) return null;
  if (!force && Date.now() - (+ui.emuUpdatedAt || 0) < DAY) return null;
  if (busy()) return null; // a game is on: next time
  running = true; const done = [];
  try {
    const st = emuinstall.status();
    for (const e of Object.values(st.list || {})) {
      if (!e.installed || !e.version || e.busy) continue; // only the ones EmuScape put there
      if (busy()) break;
      try { const r = await emuinstall.check(e.id, true); if (!r || !r.version || r.version === e.version) continue;
        log('Emulator updates:', e.id, e.version, '→', r.version); await emuinstall.install(e.id, names(), () => {}); done.push(`${e.id} ${r.version}`); }
      catch (err) { log('Emulator updates:', e.id, err.message); }
    }
  } finally { running = false; try { notify({ at: Date.now(), done }); } catch {} }
  return done;
}
module.exports = { init, run };
