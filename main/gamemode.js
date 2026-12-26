'use strict';
// (own build) While a game runs, without being asked:
//  - the PC stays awake (Windows counts only the keyboard and mouse as someone there: with a controller it dimmed the
//    screen and went to sleep mid-game; Electron's power-save blocker, the same as a video player uses);
//  - Windows' "High performance" power plan, and the one the player had back when the game ends (also after a crash:
//    the plan to restore is kept in a file until it's put back);
//  - a warning when the controller's battery runs low (a Windows notification: EmuScape is behind the game then).
// Settings → Controls / System turn each off (ui.keepAwake, ui.gamePower, ui.battWarn).
const fs = require('fs'), path = require('path');
const { execFile } = require('child_process');

let log = () => {}, getCfg = () => ({ ui: {} }), dataDir = '', blocker = null, electron = null, on = false;
const HIGH = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', ULTIMATE = 'e9a42b02-d5df-448d-aa00-03f14749eb61';
const keep = () => path.join(dataDir, 'power-plan-to-restore.txt');
const run = args => new Promise(res => execFile('powercfg', args, { windowsHide: true, timeout: 8000 }, (e, out) => res(e ? '' : String(out || ''))));
const guidOf = s => (/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(s) || [])[1] || '';

function init(o) {
  log = o.log || log; getCfg = o.getCfg || getCfg; dataDir = o.dataDir; electron = o.electron;
  restorePlan().catch(() => {}); // left from a game that never ended properly (EmuScape closed, the PC turned off)
}
const ui = () => (getCfg() || {}).ui || {};

async function setPlan() {
  if (process.platform !== 'win32' || ui().gamePower === false) return;
  const cur = guidOf(await run(['/getactivescheme'])); if (!cur || cur === HIGH || cur === ULTIMATE) return;
  const list = await run(['/list']); const target = list.includes(ULTIMATE) ? ULTIMATE : list.includes(HIGH) ? HIGH : '';
  if (!target) { log('Game mode: this PC has no High performance power plan; left as it is'); return; }
  try { fs.writeFileSync(keep(), cur); } catch {}
  await run(['/setactive', target]); log('Game mode: High performance power plan on');
}
async function restorePlan() {
  if (process.platform !== 'win32') return; let g = ''; try { g = fs.readFileSync(keep(), 'utf8').trim(); } catch { return; }
  if (guidOf(g)) { await run(['/setactive', guidOf(g)]); log('Game mode: the power plan back as it was'); }
  try { fs.unlinkSync(keep()); } catch {}
}

function begin() {
  if (on) return; on = true;
  if (ui().keepAwake !== false && electron) { try { blocker = electron.powerSaveBlocker.start('prevent-display-sleep'); } catch {} }
  setPlan().catch(e => log('Game mode:', e.message));
}
function end() {
  if (!on) return; on = false;
  if (blocker != null && electron) { try { electron.powerSaveBlocker.stop(blocker); } catch {} blocker = null; }
  restorePlan().catch(e => log('Game mode:', e.message));
}

// the controller's battery (main/padwatch.js reads it once a minute during a game): a notification at 15 % and again
// at 5 %, while it isn't charging
let warned = 101;
function battery(pct, charging) {
  if (charging || !(pct >= 0)) { if (charging) warned = 101; return; }
  if (pct <= 0) return; // a pad with no battery reading: DS4Windows' virtual PS4 controller reads 0 % (a real pad shuts off before 0)
  if (ui().battWarn === false || !electron || !electron.Notification || !electron.Notification.isSupported()) return;
  const step = pct <= 5 ? 5 : pct <= 15 ? 15 : 101; if (step >= warned) return; warned = step; if (step > 15) return;
  try { new electron.Notification({ title: step === 5 ? 'Controller almost out of battery' : 'Controller battery low', body: `${pct}% left: plug it in to keep playing.`, silent: false }).show(); } catch {}
  log('Game mode: controller battery', pct + '%');
}
module.exports = { init, begin, end, battery };
