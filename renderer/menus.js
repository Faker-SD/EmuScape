// (own build) Menu styles (Settings → Look → How games show): more ways to draw the same shelf, each an original layout
// in the spirit of a console home screen. Like Grid view, it's only another drawing: the consoles at the top, the
// selection, A / Enter, Y, LB / RB, the search and the Home menu are the shelf's own.
//   channels  — a page of rounded screens, 4 × 3, paged left and right; up / down go a row
//   tiles     — one row of big square tiles, the chosen one outlined, its name above
//   ribbon    — a row of small tiles near the top, the chosen one first and larger, its art behind everything
//   spotlight — the chosen game's art fills the screen, a row of small icons above its name and Play
//   panels    — a row where the chosen tile opens wide to show its art
//   stack     — big tiles leaning back in a line, the chosen one in front
"use strict";
window.BS_MENUS = function (A) {
  // what app.js shares: its functions, and getters for the values that change (the mode, the selection, the console…)
  const { cur, go, play_, isGame, frontUrl, shelfFor, yearOf, PC_SRC, setInput, play, openDetails, thumb, curGame, gvTime, descFor, ANDROID, sysStep } = A;
  const V = A.v;
  const STYLES = ["channels", "tiles", "ribbon", "spotlight", "panels", "stack"];
  const MV = window.MV = { on: false, style: "", el: null, sig: "", selSig: "", top: null, bot: null, left: null, page: -1 };
  const esc = x => String(x == null ? "" : x).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const wanted = () => { try { const v = V.cfgInfo && V.cfgInfo.config.ui.view; return !ANDROID && STYLES.includes(v) ? v : ""; } catch { return ""; } };
  MV.styles = STYLES;
  MV.grid = () => MV.on && MV.style === "channels"; // up / down go a row (app.js asks)
  const COLS = 4, ROWS = 3, PER = COLS * ROWS;
  MV.vert = d => {
    // true when it moved; false at the top or bottom row, so up / down change console there as on the shelf
    if (V.mode !== "browse" || !MV.grid()) return false; const c = cur(); if (!c || !c.items || !c.items.length) return false;
    const n = c.items.length, pg = Math.floor(V.sel / PER), inPg = V.sel % PER; let k = V.sel + d * COLS;
    if (Math.floor(k / PER) !== pg || k < 0 || k > n - 1) { if (d > 0 && Math.floor(inPg / COLS) < ROWS - 1 && pg * PER + inPg + COLS > n - 1 && Math.floor((n - 1) / COLS) > Math.floor(V.sel / COLS)) k = n - 1; else return false; }
    if (go(k)) { play_("tick", { dir: d }); return true; } return false;
  };

  const artOf = g => { if (!isGame(g)) return ""; const f = frontUrl(g); return (g.art && (g.art.hero || g.art.front)) || f || ""; };
  const coverOf = g => (isGame(g) ? frontUrl(g) : "") || "";
  const label = g => g.kind === "random" ? "Surprise me" : g.title || "";
  function meta(g) {
    if (!isGame(g)) return "";
    const s = shelfFor(g) || cur(), i = g.info || {}, year = g.kind === "rom" ? (i.release ? String(i.release).slice(0, 4) : i.year || "") : (typeof yearOf === "function" ? yearOf(g) : "") || "";
    const plat = g.kind === "steam" ? (PC_SRC[g.source] || "Steam") + " · PC" : (s && s.name) || "";
    return [year, plat].filter(Boolean).join(" · ");
  }

  function build() {
    if (MV.el) return MV.el;
    const d = document.createElement("div"); d.id = "mv";
    d.innerHTML = '<div class="mv-bg" id="mvBg"></div><div class="mv-frame"><div class="mv-head" id="mvHead"></div><div class="mv-track" id="mvTrack"></div><div class="mv-foot" id="mvFoot"></div></div>'
      // channels: the whole screen is the menu: the console at the top (‹ ›), and a bar at the bottom with the clock and
      // two round buttons (Settings, Find)
      + '<button type="button" class="mv-arrow l" data-a="prev" aria-label="Previous page">‹</button><button type="button" class="mv-arrow r" data-a="next" aria-label="Next page">›</button>'
      + '<div class="mv-chtop"><button type="button" class="mv-sys" data-a="sys-">‹</button><span class="mv-sysname" id="mvSys"></span><button type="button" class="mv-sys" data-a="sys+">›</button><span class="mv-chgame" id="mvGame"></span></div>'
      + '<div class="mv-chbar"><svg class="mv-curve" viewBox="0 0 1600 200" preserveAspectRatio="none" aria-hidden="true"><path class="f" d="M0 40 H250 C330 40 340 78 420 78 H1180 C1260 78 1270 40 1350 40 H1600 V200 H0 Z"/><path class="s" d="M0 40 H250 C330 40 340 78 420 78 H1180 C1260 78 1270 40 1350 40 H1600"/></svg>'
      + '<button type="button" class="mv-pod l" data-a="settings" title="Settings"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/></svg></button>'
      + '<div class="mv-clock"><div class="mv-time" id="mvTime"></div><div class="mv-date" id="mvDate"></div></div>'
      + '<button type="button" class="mv-pod r" data-a="find" title="Find a game"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5.5 5.5"/></svg></button></div>';
    // inside the app's own layer (#app is fixed: a layer of its own), under its top bar (5) and hints (6): on the body it
    // covered them, and the Settings button could not be seen
    const app = document.getElementById("app"); if (app) app.prepend(d); else document.body.append(d); MV.el = d;
    d.addEventListener("click", e => {
      if (V.mode !== "browse") return; const t = e.target.closest("[data-k]"), b = e.target.closest("[data-a]");
      if (b) { setInput("mouse"); const a = b.dataset.a;
        if (a === "play") play(); else if (a === "details") openDetails(); else if (a === "prev" || a === "next") page(a === "next" ? 1 : -1);
        else if (a === "sys-" || a === "sys+") sysStep(a === "sys+" ? 1 : -1); else if (a === "settings") { try { window.Setup && Setup.open(); } catch {} } else if (a === "find") { try { window.BS_FIND && BS_FIND.open(); } catch {} }
        return; }
      if (t) { setInput("mouse"); const k = +t.dataset.k; if (k !== V.sel) { go(k); play_("tick", { dir: 1 }); } else play(); }
    });
    return d;
  }
  function page(d) { const c = cur(); if (!c || !c.items) return; const n = c.items.length, pg = Math.floor(V.sel / PER) + d; if (pg < 0 || pg * PER > n - 1) return; if (go(Math.min(n - 1, pg * PER))) play_("tick", { dir: d }); }

  function tile(g, k, art) {
    // channels: a wide screen. A game with wide art (PC games' Steam art) fills it; a box cover is shown whole, over a
    // blurred copy of itself (cut to fit, the covers lost their tops and bottoms)
    if (MV.style === "channels") {
      const hero = isGame(g) && g.art && g.art.hero, cv = coverOf(g), u = hero || cv;
      const img = !u ? `<span class="mv-x">${esc(label(g))}</span>` : hero ? `<img loading="lazy" decoding="async" src="${esc(thumb(hero, 480))}" alt="">`
        : `<img class="mv-blur" loading="lazy" decoding="async" src="${esc(thumb(cv, 160))}" alt=""><img class="mv-fit" loading="lazy" decoding="async" src="${esc(thumb(cv, 320))}" alt="">`;
      return `<div class="mv-t${k === V.sel ? " on" : ""}" data-k="${k}"><div class="mv-c">${img}</div><div class="mv-n">${esc(label(g))}</div></div>`;
    }
    const src = art ? artOf(g) : coverOf(g), img = src ? `<img loading="lazy" decoding="async" src="${esc(thumb(src, art ? 512 : 320))}" alt="">` : `<span class="mv-x">${esc(label(g))}</span>`;
    return `<div class="mv-t${k === V.sel ? " on" : ""}" data-k="${k}"><div class="mv-c">${img}</div><div class="mv-n">${esc(label(g))}</div></div>`;
  }
  function render() {
    const el = build(), c = cur(), items = (c && c.items) || [], tr = el.querySelector("#mvTrack");
    el.className = "mv-" + MV.style;
    if (MV.style === "channels") {
      const pages = []; for (let p = 0; p * PER < Math.max(1, items.length); p++) pages.push(items.slice(p * PER, p * PER + PER));
      tr.innerHTML = pages.map((pg, p) => `<div class="mv-page">${pg.map((g, j) => tile(g, p * PER + j, false)).join("")}${Array.from({ length: PER - pg.length }, () => '<div class="mv-t mv-empty"><div class="mv-c"></div></div>').join("")}</div>`).join("")
        ;
    } else tr.innerHTML = items.map((g, k) => tile(g, k, MV.style === "panels" || MV.style === "stack" || MV.style === "spotlight")).join("");
    MV.selSig = ""; MV.page = -1; selUpdate(true);
  }
  // the chosen game: its tile, its name and facts, the art behind, the track moved to show it
  function selUpdate(force) {
    if (!MV.el) return; const g = curGame(), k = V.sel, sig = V.sysIdx + "|" + k + "|" + (g && g.id);
    if (sig === MV.selSig && !force) return; MV.selSig = sig;
    const el = MV.el, tr = el.querySelector("#mvTrack");
    el.querySelectorAll(".mv-t.on").forEach(t => t.classList.remove("on"));
    const t = tr.querySelector(`.mv-t[data-k="${k}"]`); if (t) t.classList.add("on");
    // art behind (ribbon, spotlight, panels, stack)
    const bg = el.querySelector("#mvBg"), art = g && artOf(g);
    if (["ribbon", "spotlight", "panels", "stack"].includes(MV.style)) { const u = art ? `url("${thumb(art, MV.style === "spotlight" ? 1280 : 640).replace(/"/g, "%22")}")` : "none"; if (bg.dataset.u !== u) { bg.dataset.u = u; bg.classList.remove("in"); void bg.offsetWidth; bg.style.backgroundImage = u; bg.classList.add("in"); } }
    else bg.style.backgroundImage = "none";
    // name and facts
    const head = el.querySelector("#mvHead"), foot = el.querySelector("#mvFoot"), name = g ? label(g) : ((cur() && cur().name) || "");
    const played = g && isGame(g) && (g.kind === "rom" || g.kind === "steam") ? gvTime(g) : "";
    if (MV.style === "channels") { head.innerHTML = ""; foot.innerHTML = ""; const c = cur(), n = (c && c.items || []).filter(isGame).length; el.querySelector("#mvSys").textContent = ((c && c.name) || "") + (n ? `  ·  ${n}` : ""); el.querySelector("#mvGame").textContent = g && isGame(g) ? name : ""; }
    else if (MV.style === "tiles") { head.innerHTML = `<div class="mv-title">${esc(name)}</div>`; foot.innerHTML = `<div class="mv-round"><button type="button" data-a="details" title="Details">⋯</button><button type="button" data-a="play" title="Play">▶</button></div>`; }
    else {
      const desc = g && isGame(g) ? (descFor(g) || "") : "";
      head.innerHTML = MV.style === "spotlight" ? "" : `<div class="mv-title">${esc(name)}</div><div class="mv-meta">${esc(meta(g || {}))}</div>`;
      foot.innerHTML = (MV.style === "spotlight" ? `<div class="mv-title big">${esc(name)}</div><div class="mv-meta">${esc(meta(g || {}))}</div>` : "")
        + (g && isGame(g) ? `<div class="mv-acts"><button type="button" class="mv-play" data-a="play">▶ Play</button><button type="button" class="mv-more" data-a="details" title="Details">⋯</button>${played ? `<span class="mv-time">◷ ${esc(played)}</span>` : ""}</div>${desc && MV.style !== "stack" ? `<p class="mv-desc">${esc(desc)}</p>` : ""}` : "");
    }
    // show it
    if (MV.style === "channels") { const pg = Math.floor(k / PER); if (pg !== MV.page) { MV.page = pg; tr.style.setProperty("--pg", pg); } const n = ((cur() && cur().items) || []).length; el.querySelector(".mv-arrow.l").hidden = pg === 0; el.querySelector(".mv-arrow.r").hidden = (pg + 1) * PER > n - 1; }
    else if (MV.style === "stack") stack(k);
    else if (t) { const anchor = MV.style === "tiles" ? tr.clientWidth * .08 : tr.clientWidth * .04; const x = Math.max(0, t.offsetLeft - anchor); if (Math.abs(tr.scrollLeft - x) > 2) tr.scrollTo({ left: x, behavior: force ? "auto" : "smooth" }); }
  }
  // stack: the chosen tile in front, the next ones further back and to the right, the ones before it gone off to the left
  function stack(k) {
    const ts = MV.el.querySelectorAll("#mvTrack .mv-t");
    ts.forEach(t => { const o = +t.dataset.k - k; if (o < -1 || o > 6) { t.style.visibility = "hidden"; t.style.transform = `translateX(${o < 0 ? -60 : 120}vw)`; return; }
      t.style.visibility = ""; t.style.zIndex = 20 - Math.abs(o);
      t.style.transform = o < 0 ? "translate3d(-75%,0,0) scale(.9)" : `translate3d(${o === 0 ? 0 : 52 + (o - 1) * 22}%,0,${-o * 140}px) rotateY(${o === 0 ? 0 : -18}deg)`;
      t.style.opacity = o < 0 ? 0 : Math.max(.25, 1 - o * .13); });
  }

  function measure() {
    const b = [...document.querySelectorAll(".hud-buttons,.hud-buttons button,#counter,#raPts,.brand,#sysWord,#sysCount")].filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden").map(e => e.getBoundingClientRect().bottom).filter(y => y > 0 && y < innerHeight * .45);
    const top = Math.round(Math.max(110, ...b) + 10); if (top !== MV.top) { MV.top = top; MV.el.style.setProperty("--mv-top", top + "px"); }
    const tb = document.documentElement.classList.contains("tb-left") && document.getElementById("tabs"); const l = tb && tb.getClientRects().length ? Math.round(tb.getBoundingClientRect().right + 10) : 0; if (l !== MV.left) { MV.left = l; MV.el.style.setProperty("--mv-left", l + "px"); }
    const h = document.querySelector(".hints,#hints"); const hb = h && h.getClientRects().length ? Math.round(innerHeight - h.getBoundingClientRect().top + 10) : 84; if (hb !== MV.bot) { MV.bot = hb; MV.el.style.setProperty("--mv-bot", hb + "px"); }
  }
  function clock() { if (!MV.el || MV.style !== "channels") return; const d = new Date(), t = MV.el.querySelector("#mvTime"), dt = MV.el.querySelector("#mvDate");
    const tt = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(/\s?[AP]\.?M\.?$/i, ""), dd = d.toLocaleDateString([], { weekday: "short", month: "numeric", day: "numeric" });
    if (t.textContent !== tt) t.textContent = tt; if (dt.textContent !== dd) dt.textContent = dd; }
  function tick() {
    const st = wanted(), H = document.documentElement;
    if (!!st !== MV.on || (st && st !== MV.style)) {
      MV.on = !!st; MV.style = st; H.classList.toggle("mv-on", MV.on); STYLES.forEach(s => H.classList.toggle("mv-is-" + s, s === st));
      if (!MV.on) { H.classList.remove("mv-show"); if (MV.el) { MV.el.remove(); MV.el = null; } }
      else { build(); MV.sig = ""; MV.top = MV.bot = MV.left = null; }
    }
    if (!MV.on) return;
    measure();
    const vis = V.mode === "browse"; MV.el.classList.toggle("show", vis); H.classList.toggle("mv-show", vis);
    const c = cur(), sig = MV.style + "|" + V.sysIdx + "|" + (c && c.items ? c.items.length + ":" + c.items.map(g => g.id).join(",").length : 0) + "|" + V.shelves.length + "|" + (c && c.items && c.items[0] && c.items[0].id);
    if (sig !== MV.sig) { MV.sig = sig; render(); } else selUpdate(false);
    clock();
  }
  addEventListener("resize", () => { MV.selSig = ""; });
  setInterval(tick, 90);
  return MV;
};
