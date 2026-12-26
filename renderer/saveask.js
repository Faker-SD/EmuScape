/* (own build) Cloud saves: "Two different saves" — when this PC and the cloud (another PC) have different saves of a game,
   the player picks which one to keep, one game at a time. BS_SAVEASK.open(conflicts) → Promise of { id: 'local' | 'cloud' }
   (a game skipped with "Decide later" isn't in it; null when every game was skipped). The save not picked is kept as a
   backup by main/savesync.js. Mouse, keyboard (← → Enter, Esc = later) and controller (d-pad / stick, A, B = later). */
(function () {
  let cur = null;
  const fmt = s => { if (!s) return 'unknown'; const d = new Date(s * 1000), now = new Date(), y = new Date(now - 864e5);
    const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return 'today, ' + t;
    if (d.toDateString() === y.toDateString()) return 'yesterday, ' + t;
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' }) + ', ' + t; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function css() {
    if (document.getElementById('bsSaveAskCss')) return;
    const st = document.createElement('style'); st.id = 'bsSaveAskCss';
    st.textContent = `#bsSaveAsk{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;background:rgba(4,6,14,.78);backdrop-filter:blur(10px);font-family:inherit;color:#eef0ff;animation:bsSaIn .18s ease-out}
@keyframes bsSaIn{from{opacity:0}to{opacity:1}}
#bsSaveAsk .sa-box{width:min(860px,92vw);padding:34px 36px 26px;border-radius:26px;background:linear-gradient(160deg,#1b1f3a,#10121f);box-shadow:0 30px 90px rgba(0,0,0,.6),inset 0 0 0 1px rgba(255,255,255,.07)}
#bsSaveAsk .sa-kick{font-size:13px;letter-spacing:.22em;text-transform:uppercase;color:#9ea6d8;font-weight:700}
#bsSaveAsk h2{margin:8px 0 2px;font-size:34px;line-height:1.15}
#bsSaveAsk .sa-sub{color:#aab0d6;font-size:17px;margin-bottom:24px}
#bsSaveAsk .sa-opts{display:grid;grid-template-columns:1fr 1fr;gap:18px}
#bsSaveAsk .sa-opt{all:unset;cursor:pointer;display:block;padding:22px 22px 20px;border-radius:18px;background:rgba(255,255,255,.05);box-shadow:inset 0 0 0 2px rgba(255,255,255,.08);transition:transform .12s,box-shadow .12s,background .12s}
#bsSaveAsk .sa-opt.on{background:rgba(120,140,255,.16);box-shadow:inset 0 0 0 3px #8aa2ff;transform:translateY(-2px)}
#bsSaveAsk .sa-opt .sa-ic{font-size:30px}
#bsSaveAsk .sa-opt .sa-t{font-size:22px;font-weight:700;margin:8px 0 4px}
#bsSaveAsk .sa-opt .sa-w{color:#c3c8ea;font-size:16px}
#bsSaveAsk .sa-opt .sa-nw{display:inline-block;margin-left:8px;padding:2px 9px;border-radius:999px;background:#2e7d4f;color:#dfffea;font-size:12px;font-weight:700;vertical-align:middle;letter-spacing:.03em}
#bsSaveAsk .sa-note{margin-top:18px;color:#8e95c0;font-size:14px}
#bsSaveAsk .sa-foot{display:flex;justify-content:space-between;align-items:center;margin-top:22px}
#bsSaveAsk .sa-later{all:unset;cursor:pointer;color:#aab0d6;font-size:15px;padding:8px 12px;border-radius:10px}#bsSaveAsk .sa-later:hover{background:rgba(255,255,255,.07)}
#bsSaveAsk .sa-n{color:#8e95c0;font-size:14px}`;
    document.head.append(st);
  }
  function open(list) {
    list = (list || []).filter(Boolean); if (!list.length) return Promise.resolve(null);
    if (cur) cur.finish(true);
    css();
    return new Promise(resolve => {
      const answers = {}; let i = 0, pick = 0, prev = {}, held = 0, heldAt = 0;
      const el = document.createElement('div'); el.id = 'bsSaveAsk'; el.setAttribute('role', 'dialog'); document.body.append(el);
      const draw = () => {
        const c = list[i], localNewer = (c.local || 0) > (c.cloud || 0);
        // (own build) the same window for another two-way question (BS_SAVEASK.choice): its own words, answers 'a' / 'b'
        if (c.custom) { const o = c.custom;
          el.innerHTML = `<div class="sa-box"><div class="sa-kick">${esc(o.kick || '')}</div><h2>${esc(o.title || '')}</h2><div class="sa-sub">${esc(o.sub || '')}</div>
            <div class="sa-opts">${['a', 'b'].map((v, k) => `<button type="button" class="sa-opt ${pick === k ? 'on' : ''}" data-v="${v}"><div class="sa-ic">${esc(o[v].ic || '')}</div><div class="sa-t">${esc(o[v].t || '')}</div><div class="sa-w">${esc(o[v].w || '')}</div></button>`).join('')}</div>
            ${o.note ? `<div class="sa-note">${esc(o.note)}</div>` : ''}<div class="sa-foot"><span></span><span class="sa-n">← → choose · Enter / A</span></div></div>`;
          el.querySelectorAll('.sa-opt').forEach((b, k) => { b.onmouseenter = () => { if (pick !== k) { pick = k; mark(); } }; b.onclick = () => choose(b.dataset.v); });
          return; }
        el.innerHTML = `<div class="sa-box"><div class="sa-kick">Cloud saves · two different saves</div>
          <h2>${esc(c.name || 'A game')}</h2><div class="sa-sub">${esc(c.label || '')} · this PC and your cloud have different saves of this game. Which one do you want to keep playing?</div>
          <div class="sa-opts">
            <button type="button" class="sa-opt ${pick === 0 ? 'on' : ''}" data-v="local"><div class="sa-ic">🖥️</div><div class="sa-t">This PC${localNewer ? '<span class="sa-nw">NEWER</span>' : ''}</div><div class="sa-w">Saved ${esc(fmt(c.local))}</div></button>
            <button type="button" class="sa-opt ${pick === 1 ? 'on' : ''}" data-v="cloud"><div class="sa-ic">☁️</div><div class="sa-t">The cloud${!localNewer ? '<span class="sa-nw">NEWER</span>' : ''}</div><div class="sa-w">From your other PC · saved ${esc(fmt(c.cloud))}</div></button>
          </div>
          <div class="sa-note">"Newer" only means saved more recently, not further in the game. The save you don't pick isn't lost: it's kept in Settings → Cloud saves → Saves EmuScape replaced.</div>
          <div class="sa-foot"><button type="button" class="sa-later">Decide later</button><span class="sa-n">${list.length > 1 ? `${i + 1} of ${list.length} · ` : ''}← → choose · Enter / A keep</span></div></div>`;
        el.querySelectorAll('.sa-opt').forEach((b, k) => { b.onmouseenter = () => { if (pick !== k) { pick = k; mark(); } }; b.onclick = () => choose(b.dataset.v); });
        el.querySelector('.sa-later').onclick = () => choose(null);
      };
      const mark = () => el.querySelectorAll('.sa-opt').forEach((b, k) => b.classList.toggle('on', k === pick));
      const choose = v => { if (v) answers[list[i].id] = v; i++; pick = 0; if (i >= list.length) finish(); else draw(); };
      const key = e => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Tab') { pick = pick ? 0 : 1; mark(); }
        else if (e.key === 'Enter' || e.key === ' ') choose(list[i].custom ? (pick ? 'b' : 'a') : pick ? 'cloud' : 'local');
        else if (e.key === 'Escape' || e.key === 'Backspace') choose(null);
        else return;
        e.preventDefault(); e.stopPropagation();
      };
      // the controller: the shelf hands it over while this is up (BS_MODAL in app.js's pad loop)
      const before = window.BS_MODAL;
      const pad = (gp, t) => {
        const b = k => !!(gp.buttons[k] && gp.buttons[k].pressed), x = (gp.axes && gp.axes[0]) || 0;
        const dir = b(14) || x < -0.5 ? -1 : b(15) || x > 0.5 ? 1 : 0;
        if (dir && (dir !== held || t - heldAt > 380)) { pick = dir < 0 ? 0 : 1; mark(); heldAt = t; }
        held = dir;
        const edge = k => b(k) && !prev[k];
        if (edge(0)) choose(list[i] && list[i].custom ? (pick ? 'b' : 'a') : pick ? 'cloud' : 'local'); else if (edge(1)) choose(null);
        prev = { 0: b(0), 1: b(1) }; return true;
      };
      const finish = quiet => { removeEventListener('keydown', key, true); if (window.BS_MODAL === pad) window.BS_MODAL = before; try { el.remove(); } catch {} cur = null; if (!quiet) resolve(Object.keys(answers).length ? answers : null); else resolve(null); };
      cur = { finish };
      addEventListener('keydown', key, true);
      // the press that brought this up (A on the shelf) mustn't pick at once: buttons held now count as already down
      try { const gps = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : []; for (const g of gps) { if (g.buttons[0] && g.buttons[0].pressed) prev[0] = true; if (g.buttons[1] && g.buttons[1].pressed) prev[1] = true; } } catch {}
      window.BS_MODAL = pad;
      draw();
    });
  }
  // (own build) choice({ kick, title, sub, a: { ic, t, w }, b: { ic, t, w }, note }) → Promise of 'a' | 'b' | null (B / Esc)
  const choice = o => open([{ id: 'q', custom: o }]).then(r => (r && r.q) || null);
  window.BS_SAVEASK = { open, choice, isOpen: () => !!cur };
})();
