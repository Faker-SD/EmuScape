/* (own build) Send report: a small window where the player says what went wrong; EmuScape adds its version, setup and the
   last lines of its log (no passwords) and sends it to the developer (main/report.js → GitHub Issues).
   BS_REPORT.open({ where, error }) → Promise of the result (or null when closed). Esc closes; Ctrl+Enter sends. */
(function () {
  let cur = null;
  const api = window.boxshelf || {};
  function css() {
    if (document.getElementById('bsReportCss')) return;
    const st = document.createElement('style'); st.id = 'bsReportCss';
    st.textContent = `#bsReport{position:fixed;inset:0;z-index:2147483001;display:grid;place-items:center;background:rgba(4,6,14,.78);backdrop-filter:blur(10px);color:#eef0ff;font-family:inherit}
#bsReport .rp-box{width:min(760px,92vw);padding:30px 32px 24px;border-radius:24px;background:linear-gradient(160deg,#1b1f3a,#10121f);box-shadow:0 30px 90px rgba(0,0,0,.6),inset 0 0 0 1px rgba(255,255,255,.07)}
#bsReport .rp-kick{font-size:13px;letter-spacing:.22em;text-transform:uppercase;color:#9ea6d8;font-weight:700}
#bsReport h2{margin:8px 0 6px;font-size:30px}
#bsReport .rp-sub{color:#aab0d6;font-size:16px;margin-bottom:16px}
#bsReport textarea{box-sizing:border-box;width:100%;min-height:150px;resize:vertical;padding:14px 16px;border-radius:14px;border:0;outline:0;background:rgba(255,255,255,.06);box-shadow:inset 0 0 0 2px rgba(255,255,255,.1);color:#fff;font:inherit;font-size:17px;line-height:1.45}
#bsReport textarea:focus{box-shadow:inset 0 0 0 2px #8aa2ff}
#bsReport .rp-err{margin-top:12px;padding:10px 12px;border-radius:10px;background:rgba(255,90,90,.1);color:#ffb3b3;font-size:13px;max-height:80px;overflow:auto;white-space:pre-wrap;font-family:ui-monospace,Consolas,monospace}
#bsReport .rp-note{margin-top:12px;color:#8e95c0;font-size:14px}
#bsReport .rp-foot{display:flex;justify-content:flex-end;gap:12px;margin-top:20px}
#bsReport .rp-btn{all:unset;cursor:pointer;padding:12px 22px;border-radius:12px;font-weight:700;font-size:16px;background:rgba(255,255,255,.08)}
#bsReport .rp-btn.go{background:#fff;color:#111}#bsReport .rp-btn:focus-visible,#bsReport .rp-btn:hover{box-shadow:0 0 0 3px #8aa2ff}
#bsReport .rp-btn[disabled]{opacity:.5;pointer-events:none}`;
    document.head.append(st);
  }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function open(o = {}) {
    if (cur) cur.close(null);
    css();
    return new Promise(resolve => {
      const el = document.createElement('div'); el.id = 'bsReport'; el.setAttribute('role', 'dialog');
      el.innerHTML = `<div class="rp-box"><div class="rp-kick">Send report</div><h2>${o.error ? 'Something went wrong' : 'Tell us what happened'}</h2>
        <div class="rp-sub">Write what you were doing and what went wrong. The report goes to EmuScape's developer so it can be fixed.</div>
        <textarea placeholder="Example: I opened Zelda from the Switch 2 shelf and the emulator closed after the logo…"></textarea>
        ${o.error ? `<div class="rp-err">${esc(String(o.error).split('\n').slice(0, 4).join('\n'))}</div>` : ''}
        <div class="rp-note">Sent with it: EmuScape's version, your Windows version, which consoles are set up and the last part of EmuScape's log. No passwords, emails or your Windows user name.</div>
        <div class="rp-foot"><button type="button" class="rp-btn no">Cancel</button><button type="button" class="rp-btn go">Send report</button></div></div>`;
      document.body.append(el);
      const ta = el.querySelector('textarea'), go = el.querySelector('.go'), no = el.querySelector('.no');
      const close = v => { removeEventListener('keydown', key, true); if (window.BS_MODAL === pad) window.BS_MODAL = before; try { el.remove(); } catch {} cur = null; resolve(v); };
      const send = async () => {
        go.disabled = true; go.textContent = 'Sending…';
        try { const r = await api.reportSend({ text: ta.value, where: o.where || '', error: o.error || '' });
          close(r); if (window.bsToast) bsToast(r && r.browser ? 'GitHub opened in your browser: press Submit there' : `Report sent${r && r.number ? ' (#' + r.number + ')' : ''} · thank you!`); }
        catch (e) { go.disabled = false; go.textContent = 'Send report'; if (window.bsToast) bsToast(String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
      };
      go.onclick = send; no.onclick = () => close(null);
      const key = e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); return; }
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); send(); return; }
        e.stopPropagation(); // typing here never reaches the shelf
      };
      // a controller: A sends, B closes (the text is typed on a keyboard; a report can be sent without any)
      const before = window.BS_MODAL; let prev = { 0: true, 1: true };
      const pad = gp => { const b = k => !!(gp.buttons[k] && gp.buttons[k].pressed); if (b(0) && !prev[0] && document.activeElement !== ta) send(); if (b(1) && !prev[1]) close(null); prev = { 0: b(0), 1: b(1) }; return true; };
      window.BS_MODAL = pad;
      addEventListener('keydown', key, true);
      cur = { close };
      setTimeout(() => ta.focus(), 50);
    });
  }
  window.BS_REPORT = { open, isOpen: () => !!cur };
})();
