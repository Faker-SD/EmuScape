// (own build) Send report: a problem report from the player, sent to the EmuScape repository's Issues on GitHub, where the
// developer reads and fixes it. It carries what the player wrote, the version and system, which consoles are set up and
// the last part of EmuScape's log (already scrubbed of private data when it was written, and again here: emails, the
// Windows user name, tokens). Sent with the build's own reporting key (main/report-token.json, written by the release
// build from a GitHub secret: it can only open issues in that one repository); without one, GitHub's "new issue" page
// opens in the browser with the report filled in.
const fs = require('fs'), path = require('path'), os = require('os');

const REPO = 'Faker-SD/EmuScape';
let LOG = '', log = () => {}, getCfg = () => ({}), version = () => '', openUrl = () => {}, dataDir = '';
let lastSent = 0;
function init(o) { LOG = o.logFile; log = o.log || log; getCfg = o.getCfg || getCfg; version = o.version || version; openUrl = o.openUrl || openUrl; dataDir = o.dataDir || ''; }

function token() { try { const j = JSON.parse(fs.readFileSync(path.join(__dirname, 'report-token.json'), 'utf8')); return String(j.token || '').trim(); } catch { return ''; } }

const HOME = os.homedir(), USER = (() => { try { return os.userInfo().username; } catch { return ''; } })();
function scrub(t) {
  t = String(t || '');
  if (HOME) t = t.split(HOME).join('%USERPROFILE%');
  if (USER && USER.length > 2) t = t.replace(new RegExp('\\b' + USER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'gi'), '<user>');
  return t.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>')
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|GOCSPX-[A-Za-z0-9_-]{10,}|ya29\.[A-Za-z0-9._-]{20,}|AIza[0-9A-Za-z_-]{30,})\b/g, '<secret>')
    .replace(/([?&](?:key|token|password|pass|sspassword|devpassword|api_key|apikey|access_token|refresh_token)=)[^&\s"]+/gi, '$1<secret>');
}

function tail(file, lines) { try { const t = fs.readFileSync(file, 'utf8'); return t.split('\n').slice(-lines).join('\n'); } catch { return ''; } }

function summary() {
  const c = getCfg() || {}, sys = c.systems || {};
  const on = Object.entries(sys).filter(([, s]) => s && s.enabled !== false && (s.emulator || (s.romDirs || []).length)).map(([id, s]) => `${id}: ${s.emulator ? path.basename(String(s.emulator)) : '(no emulator)'}`);
  return [`- **EmuScape** ${version()} · Electron ${process.versions.electron}`, `- **System** ${os.type()} ${os.release()} (${process.arch}) · ${Math.round(os.totalmem() / 1073741824)} GB RAM`,
    `- **Cloud saves** ${(c.saves && c.saves.mode) || 'off'}`, `- **Consoles** ${on.length ? on.join(', ') : 'none set up'}`].join('\n');
}

function build({ text, where, error } = {}) {
  const msg = String(text || '').trim().slice(0, 4000);
  const title = 'Report: ' + (msg.split('\n')[0].slice(0, 80) || (error ? 'error · ' + String(error).slice(0, 70) : 'problem in EmuScape'));
  const parts = ['### What happened', msg || '_(nothing written)_'];
  if (where) parts.push('', `_Sent from: ${String(where).slice(0, 80)}_`);
  if (error) parts.push('', '### Error', '```', String(error).slice(0, 3000), '```');
  parts.push('', '### Setup', summary());
  let body = parts.join('\n'), logPart = tail(LOG, 400);
  // GitHub's limit is 65 536 characters: the log is cut from the top to fit
  const room = 60000 - body.length; if (logPart.length > room) logPart = '…\n' + logPart.slice(-room);
  body += '\n\n<details><summary>EmuScape log (last lines)</summary>\n\n```\n' + logPart + '\n```\n</details>\n';
  return { title: scrub(title), body: scrub(body) };
}

async function send(o = {}) {
  if (Date.now() - lastSent < 30000) throw new Error('A report was just sent: wait a moment before sending another.');
  const r = build(o), tok = token();
  if (!tok) { // no reporting key in this build: GitHub's page, filled in (a shorter log: an address can't hold it all)
    const short = r.body.length > 6000 ? r.body.slice(0, 6000) + '\n…\n```\n</details>' : r.body;
    openUrl(`https://github.com/${REPO}/issues/new?` + new URLSearchParams({ title: r.title, body: short }));
    lastSent = Date.now(); log('Send report: opened GitHub in the browser'); return { ok: true, browser: true };
  }
  const res = await fetch(`https://api.github.com/repos/${REPO}/issues`, { method: 'POST', signal: AbortSignal.timeout(30000),
    headers: { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'EmuScape', 'X-GitHub-Api-Version': '2022-11-28' },
    body: JSON.stringify({ title: r.title, body: r.body }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { log('Send report: GitHub said', res.status, (j && j.message) || ''); throw new Error(res.status === 401 || res.status === 403 ? 'The report couldn\'t be sent (EmuScape\'s reporting key was refused).' : 'The report couldn\'t be sent (GitHub ' + res.status + '). Try again later.'); }
  lastSent = Date.now(); log('Send report: sent as issue #' + j.number); return { ok: true, number: j.number, url: j.html_url };
}

module.exports = { init, send, build, scrub, hasKey: () => !!token() };
