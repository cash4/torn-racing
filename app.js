/* Torn Racing A-Class Guide — vanilla JS SPA */
(() => {
  'use strict';
  const D = window.GUIDE_DATA;
  const $ = (s, el = document) => el.querySelector(s);
  const app = $('#app');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const norm = s => String(s ?? '').toLowerCase().replace(/^\([^)]*\)\s*-\s*/, '').replace(/polyeurathane/g, 'polyurethane').replace(/[^a-z0-9]/g, '');

  /* ---------- persistent state ---------- */
  const LS = {
    get(k, d) { try { return JSON.parse(localStorage.getItem('tr.' + k)) ?? d; } catch { return d; } },
    set(k, v) { localStorage.setItem('tr.' + k, JSON.stringify(v)); },
  };
  const state = {
    checks: LS.get('checks', {}),       // { buildId: { upgradeName: true } }
    key: LS.get('apiKey', ''),
    garage: LS.get('garage', null),     // { cars: [{id, model, nick, partIds, ...}], catalog: [{id,name,category,sub,points}], fetched }
    assign: LS.get('assign', {}),       // { buildId: carInstanceId }
    upgMap: LS.get('upgMap', {}),       // manual overrides { sheetUpgradeName: tornUpgradeId }
  };

  /* ---------- sheet name -> Torn upgrade id matching ---------- */
  if (state.garage && !state.garage.catalog) state.garage = null; // cached by an older version
  const SYN = {
    tyres: 'tires', tyre: 'tires', polyeurathane: 'polyurethane', fibre: 'fiber',
    bushes: 'bushings', race: 'racing', boot: 'trunk', bonnet: 'hood',
    and: '', the: '', '&': '',
  };
  const tokens = s => String(s).toLowerCase()
    .replace(/^\([^)]*\)\s*-\s*/, '')          // drop '(Track) - ' style prefixes
    .replace(/\(([^)]*)\)/g, ' $1 ')
    .split(/[^a-z0-9]+/).map(w => SYN[w] ?? w).filter(Boolean);
  function similarity(a, b) {
    const A = new Set(tokens(a)), B = new Set(tokens(b));
    if (!A.size || !B.size) return 0;
    let inter = 0; for (const t of A) if (B.has(t)) inter++;
    return inter / Math.max(A.size, B.size);
  }
  let matchCache = null;
  function upgradeMatches() {
    if (matchCache) return matchCache;
    // A-class cars can fit upgrades from every class up to A (e.g. Strip Out is class E), so search the full catalog.
    const RANK = { E: 0, D: 1, C: 2, B: 3, A: 4 };
    const cat = (state.garage?.catalog || []).filter(c => (RANK[c.cls] ?? 0) <= 4);
    const out = {};
    for (const u of D.upgrades) {
      const manual = state.upgMap[u.name];
      if (manual !== undefined && manual !== '') { out[u.name] = { id: String(manual), score: 1, manual: true }; continue; }
      let best = null;
      for (const c of cat) {
        const exact = norm(c.name) === norm(u.name) ? 0.5 : 0;
        const s = similarity(u.name, c.name) + exact + (c.points === u.points ? 0.05 : 0);
        if (!best || s > best.score) best = { id: String(c.id), score: s };
      }
      out[u.name] = best && best.score >= 0.5 ? best : null;
    }
    return (matchCache = out);
  }
  const catalogById = id => state.garage?.catalog.find(c => String(c.id) === String(id));

  /* ---------- lookups ---------- */
  const upgByName = Object.fromEntries(D.upgrades.map(u => [u.name, u]));
  const categories = [...new Set(D.upgrades.map(u => u.category))];
  const buildByRef = ref => ref && D.builds.find(b => b.car === ref.car && b.code === ref.code);
  const surface = code => (code || '')[0] === 'T' ? 'T' : (code || '')[0] === 'D' ? 'D' : '';
  const codeLabel = code => {
    if (!code) return '';
    const s = code.startsWith('Mix') ? 'Mixed Surface' : code[0] === 'T' ? 'Track' : code[0] === 'D' ? 'Dirt' : 'Unknown Surface';
    const rest = code.startsWith('Mix') ? code.slice(3) : code.slice(1);
    const r = rest[0] === 'L' ? 'Long Ratio' : rest[0] === 'S' ? 'Short Ratio' : 'No Ratio Gearbox';
    const t = rest[1] && rest[1] !== '?' ? `Turbo ${rest[1]}` : 'No Turbo';
    return `${s} · ${r} · ${t}`;
  };

  /* ---------- detect 3-letter build code from fitted parts ---------- */
  function detectBuild(car) {
    const parts = (car?.partIds || []).map(catalogById).filter(Boolean);
    let tires = null, susp = null, gear = null, turbo = null;
    const surfVotes = new Set();
    let ratio = null, turboNum = null;

    for (const p of parts) {
      const n = p.name.toLowerCase();
      const cat = (p.category || '').toLowerCase();
      if (/track t[iy]res/.test(n)) { tires = p.name; surfVotes.add('T'); }
      else if (/rally t[iy]res/.test(n)) { tires = p.name; surfVotes.add('D'); }
      else if (cat.includes('t') && /t[iy]re/.test(n) && !tires) { tires = p.name; }

      if (/coil[- ]?over/.test(n)) { susp = p.name; surfVotes.add('T'); }
      else if (/group n rally/.test(n)) { susp = p.name; surfVotes.add('D'); }
      else if (cat === 'suspension' && /suspension|springs/.test(n) && !susp) { susp = p.name; }

      if (/paddle shift gearbox/.test(n)) {
        gear = p.name; surfVotes.add('T');
        if (/long/.test(n)) ratio = 'L'; else if (/short/.test(n)) ratio = 'S';
      } else if (/rally gearbox/.test(n)) {
        gear = p.name; surfVotes.add('D');
        if (/long/.test(n)) ratio = 'L'; else if (/short/.test(n)) ratio = 'S';
      } else if (/gearbox/.test(n) && !gear) {
        gear = p.name;
        if (/long/.test(n)) ratio = 'L'; else if (/short/.test(n)) ratio = 'S';
      }

      if (/stage (three|3) turbo/.test(n)) { turbo = p.name; turboNum = Math.max(turboNum || 0, 3); }
      else if (/stage (two|2) turbo/.test(n)) { if ((turboNum || 0) < 2) { turbo = p.name; turboNum = 2; } }
      else if (/stage (one|1) turbo/.test(n)) { if ((turboNum || 0) < 1) { turbo = p.name; turboNum = 1; } }
    }

    const mixed = surfVotes.size > 1;
    const surf = mixed ? 'Mix' : surfVotes.size === 1 ? [...surfVotes][0] : '?';
    const r = ratio || '?';
    const t = turboNum ? String(turboNum) : '?';
    const code = `${surf}${r}${t}`;
    const complete = !mixed && (surf === 'T' || surf === 'D') && (r === 'L' || r === 'S') && !!turboNum;
    return { code, surf, ratio: r, turbo: t, mixed, complete, parts: { tires, susp, gear, turbo } };
  }
  function hasBetterSingleTrack(trackName) {
    if (!state.garage) return false;
    return D.builds.some(s => s.group === 'single' && s.tracks.includes(trackName) && assignedCar(s));
  }
  function effectiveTracks(b) {
    if (b.group === 'single' || !state.garage) return b.tracks;
    return b.tracks.filter(t => !hasBetterSingleTrack(t));
  }
  function tracksForCar(model, code) {
    if (!code) return { five: [], overall: [] };
    const m = norm(model);
    const five = D.tracks.filter(t => t.best && norm(t.best.car) === m && t.best.code === code && !hasBetterSingleTrack(t.name)).map(t => t.name);
    const overall = D.tracks.filter(t => t.overall && norm(t.overall.car) === m && t.overall.code === code).map(t => t.name);
    return { five, overall };
  }

  /* ---------- ownership / upgrade status (strict 1 car ↔ 1 build) ---------- */
  function ownedCarsFor(model) {
    if (!state.garage) return [];
    return state.garage.cars.filter(c => norm(c.model) === norm(model));
  }
  function assignedCar(build) {
    const cars = ownedCarsFor(build.car);
    if (!cars.length) return null;
    const id = state.assign[build.id];
    return cars.find(c => String(c.id) === String(id)) || null;
  }
  function assignedBuildForCar(carId) {
    for (const b of D.builds) if (String(state.assign[b.id]) === String(carId)) return b;
    return null;
  }
  function setAssign(buildId, carId) {
    if (carId) {
      for (const k of Object.keys(state.assign)) {
        if (String(state.assign[k]) === String(carId)) delete state.assign[k];
      }
      state.assign[buildId] = carId;
    } else {
      delete state.assign[buildId];
    }
    LS.set('assign', state.assign);
  }
  function ownedForRef(ref) {
    if (!state.garage || !ref) return null;
    const b = buildByRef(ref);
    if (b) return assignedCar(b);
    return ownedCarsFor(ref.car).find(c => !assignedBuildForCar(c.id) && (!ref.code || detectBuild(c).code === ref.code)) || null;
  }
  function fittedOn(car, names) {
    if (!car?.partIds) return new Set();
    const ids = new Set(car.partIds.map(String));
    const m = upgradeMatches();
    return new Set(names.filter(n => m[n] && ids.has(m[n].id)));
  }
  const apiFitted = build => fittedOn(assignedCar(build), build.upgrades);
  function isDone(build, name, fitted = apiFitted(build)) {
    return fitted.has(name) || !!state.checks[build.id]?.[name];
  }
  function progress(build) {
    const fitted = apiFitted(build);
    let done = 0, total = 0;
    for (const n of build.upgrades) {
      const p = upgByName[n]?.points || 0;
      total += p;
      if (isDone(build, n, fitted)) done += p;
    }
    return { done, total, pct: total ? Math.round(done / total * 100) : 0 };
  }

  /* ---------- components ---------- */
  const codeChip = code => {
    if (!code) return '';
    const cls = code.startsWith('Mix') || code.includes('?') ? 'warn' : surface(code);
    return `<span class="chip ${cls} code" title="${esc(codeLabel(code))}">${esc(code)}</span>`;
  };
  function refLink(ref) {
    if (!ref) return '<span class="label">—</span>';
    const b = buildByRef(ref);
    const car = ownedForRef(ref);
    const owned = car ? `<span class="chip ok" title="${esc(car.label)}">Owned</span>` : '';
    const inner = `${esc(ref.car)} ${codeChip(ref.code)} ${owned}`;
    return b ? `<a href="#/build/${b.id}" class="row">${inner}</a>` : `<span class="row">${inner}</span>`;
  }
  const starNote = m => m && D.notes[m] ? `<div class="star-note">${esc(m)} ${esc(D.notes[m].text)}</div>` : '';

  /* ---------- views ---------- */
  function trackStatus(t) {
    if (!state.garage) return null;
    const hasFive = !!ownedForRef(t.best);
    const hasOverall = t.overall ? !!ownedForRef(t.overall) : false;
    if (t.overall ? hasOverall : hasFive) return 'best';
    if (hasFive) return 'five';
    return 'none';
  }
  function trackCarBlock(label, ref) {
    const b = buildByRef(ref);
    const pr = b ? progress(b) : null;
    return `<div class="track-car">
      <div class="row" style="justify-content:space-between;margin-bottom:4px">
        <span class="label">${esc(label)}</span>
        ${pr ? `<span class="label mono">${pr.done}/${pr.total} pts (${pr.pct}%)</span>` : ''}
      </div>
      ${refLink(ref)}
      ${pr ? `<div class="mini-bar ${pr.pct === 100 ? 'full' : ''}" title="${pr.done}/${pr.total} pts of upgrades done"><span style="width:${pr.pct}%"></span></div>` : ''}
    </div>`;
  }
  function viewTracks() {
    const filt = LS.get('trackFilter', 'all');
    const list = D.tracks.filter(t => filt === 'all' || surface(t.best?.code) === filt);
    const counts = state.garage ? D.tracks.reduce((a, t) => { a[trackStatus(t)]++; return a; }, { best: 0, five: 0, none: 0 }) : null;
    return `
      <h1>Best Car by Track</h1>
      <p class="lede">The recommended A-Class build from "The Five" for each of the 16 tracks, plus the best car overall where it's a different one.</p>
      <div class="toolbar">
        <div class="seg" id="track-filter">
          ${[['all', 'All'], ['T', 'Tarmac'], ['D', 'Dirt']].map(([k, l]) => `<button data-f="${k}" class="${filt === k ? 'on' : ''}" id="filter-${k}">${l}</button>`).join('')}
        </div>
        ${counts ? `<div class="row" style="margin-left:auto">
          <span class="chip best">★ Best: ${counts.best}/${D.tracks.length}</span>
          ${counts.five ? `<span class="chip top5">Top 5: ${counts.five}</span>` : ''}
          ${counts.none ? `<span class="chip missing">Missing: ${counts.none}</span>` : ''}
        </div>` : ''}
      </div>
      <div class="grid">${list.map(t => {
        const st = trackStatus(t);
        const stBadge = st === 'best' ? '<span class="chip best" title="You own the best car for this track">★ Best</span>'
          : st === 'five' ? '<span class="chip top5" title="You own the Best of The Five car">Top 5</span>'
          : st === 'none' ? '<span class="chip missing" title="No assigned car for this track">Missing</span>' : '';
        return `<div class="card hover ${surface(t.best?.code) === 'T' ? 'track' : 'dirt'} ${st ? 'st-' + st : ''}" id="track-${slug(t.name)}">
          <h3><span>${esc(t.name)}</span> <span class="row">${stBadge}${t.marker ? `<span class="chip star">${esc(t.marker)}</span>` : ''}</span></h3>
          <div class="stack">
            ${trackCarBlock('Best of The Five', t.best)}
            ${t.overall ? trackCarBlock('Best Overall', t.overall) : ''}
          </div>
          ${starNote(t.marker)}
        </div>`;
      }).join('')}</div>`;
  }

  function viewBuilds() {
    const five = D.builds.filter(b => b.group !== 'single');
    const single = D.builds.filter(b => b.group === 'single');
    return `
      <h1>Builds</h1>
      <p class="lede">"The Five": the most flexible A-Class setups. Open one to track its upgrades.</p>
      <div class="grid">${five.map(buildCard).join('')}</div>
      <h2>Single-Track Cars</h2>
      <p class="lede">Cars that are the best overall on specific tracks. They use the same A-Class upgrade template for their 3-letter setup.</p>
      <div class="grid">${single.map(buildCard).join('')}</div>`;
  }
  function buildCard(b) {
    const pr = progress(b);
    const car = assignedCar(b);
    const spare = ownedCarsFor(b.car).some(c => !assignedBuildForCar(c.id));
    const badge = car ? `<span class="chip ok" title="${esc(car.label)}">Assigned${car.nick ? `: ${esc(car.nick)}` : ''}</span>`
      : state.garage ? (spare ? '<span class="chip warn">Unassigned</span>' : '<span class="chip warn">Not owned</span>') : '';
    return `<a href="#/build/${b.id}" class="card ${surface(b.code) === 'T' ? 'track' : 'dirt'}" id="build-card-${b.id}">
      <h3><span>${esc(b.car)} ${b.marker ? `<span class="chip star">${esc(b.marker)}</span>` : ''}</span> ${codeChip(b.code)}</h3>
      <div class="label">${esc(b.setup)} · ${b.points} pts</div>
      <div class="row" style="margin-top:10px">${effectiveTracks(b).map(t => `<span class="chip">${esc(t)}</span>`).join('')}</div>
      <div class="row" style="margin-top:10px">${badge}
        <span class="label" style="margin-left:auto">${pr.done}/${pr.total} pts</span></div>
      <div class="mini-bar"><span style="width:${pr.pct}%"></span></div>
      ${starNote(b.marker)}
    </a>`;
  }

  function viewBuild(id) {
    const b = D.builds.find(x => x.id === id);
    if (!b) return `<div class="notice err">Build not found.</div>`;
    const pr = progress(b);
    const fitted = apiFitted(b);
    const cars = ownedCarsFor(b.car);
    const car = assignedCar(b);
    const groups = categories.map(cat => [cat, b.upgrades.filter(n => upgByName[n]?.category === cat)]).filter(g => g[1].length);
    const missing = b.upgrades.filter(n => !isDone(b, n, fitted));
    return `
      <div class="build-hero">
        <div>
          <a href="#/builds" class="label">← All builds</a>
          <h1>${esc(b.car)} ${codeChip(b.code)}</h1>
          <p class="lede" style="margin:0">${esc(codeLabel(b.code))} · ${b.upgrades.length} upgrades · ${b.points} pts</p>
          <div class="row" style="margin-top:12px">${effectiveTracks(b).map(t => `<a class="chip" href="#/tracks" title="Best for ${esc(t)}">🏁 ${esc(t)}</a>`).join('')}</div>
        </div>
        <div class="ring" style="--p:${pr.pct}"><div><strong>${pr.pct}%</strong><small>${pr.done}/${pr.total} pts</small></div></div>
      </div>

      <div class="card" style="margin-bottom:20px">
        <div class="row">
          <span class="label">Garage car</span>
          ${!state.garage ? `<span class="label">Not connected.</span> <a class="btn ghost" href="#/garage" id="connect-link">Connect to Torn →</a>`
          : !cars.length ? `<span class="chip warn">You don't own a ${esc(b.car)}</span>`
          : `<select id="assign-select">
               <option value="">— manual tracking only —</option>
               ${cars.map(c => {
                 const det = detectBuild(c);
                 const other = assignedBuildForCar(c.id);
                 const note = other && other.id !== b.id ? ` (assigned to ${other.code})` : '';
                 return `<option value="${esc(c.id)}" ${car && String(car.id) === String(c.id) ? 'selected' : ''}>${esc(c.label)} [${esc(det.code)}]${esc(note)}</option>`;
               }).join('')}
             </select>
             ${car ? `<span class="chip ok">${fitted.size}/${b.upgrades.length} fitted · ${car.pointsSpent} pts spent</span>` : ''}
             ${car ? extraParts(car, b) : ''}`}
          <span style="margin-left:auto" class="row">
            <button class="btn ghost" id="check-all">Tick all</button>
            <button class="btn ghost" id="reset-checks">Reset manual ticks</button>
          </span>
        </div>
      </div>

      <div class="cat-grid">${groups.map(([cat, names]) => `
        <div class="card cat"><h3>${esc(cat)} <span class="label">${names.filter(n => isDone(b, n, fitted)).length}/${names.length}</span></h3>
          ${names.map(n => {
            const done = isDone(b, n, fitted), api = fitted.has(n);
            return `<label class="upg ${done ? 'done' : ''}" id="upg-${slug(n)}">
              <input type="checkbox" data-upg="${esc(n)}" ${done ? 'checked' : ''} ${api ? 'disabled' : ''}>
              <span class="name">${esc(n)}</span>${api ? '<span class="api" title="Fitted according to the Torn API">API</span>' : ''}
              <span class="pts">${upgByName[n]?.points ?? ''}</span></label>`;
          }).join('')}
        </div>`).join('')}
      </div>

      ${missing.length && missing.length < b.upgrades.length ? `<h2>Still to buy (${missing.length})</h2>
        <div class="row">${missing.map(n => `<span class="chip">${esc(n)} · ${upgByName[n]?.points}</span>`).join('')}</div>` : ''}

      ${b.alternatives.length ? `<h2>Alternatives on these tracks</h2>
        <div class="grid">${b.alternatives.map(a => `<div class="card"><div class="label">${esc(a.track)} ${a.marker ? `<span class="chip star">${esc(a.marker)}</span>` : ''}</div>
          <h3 style="margin-top:8px">${refLink(a)}</h3>${starNote(a.marker)}</div>`).join('')}</div>` : ''}`;
  }

  // Parts fitted on the car that are NOT in the build (wasted points / conflicting parts).
  function extraParts(car, b) {
    const m = upgradeMatches();
    const buildIds = new Set(b.upgrades.map(n => m[n]?.id).filter(Boolean));
    const extra = (car.partIds || []).filter(id => !buildIds.has(String(id))).map(id => catalogById(id) || { name: `Unknown part #${id}` });
    return extra.length ? `<span class="chip warn" title="${esc(extra.map(e => e.name).join(', '))}">${extra.length} fitted parts that aren't in this build: ${esc(extra.map(e => e.name).join(', '))}</span>` : '';
  }

  function viewDataCheck() {
    const g = state.garage;
    if (!g?.catalog?.length) return '';
    const m = upgradeMatches();
    const aCat = g.catalog;
    const usedIds = new Set(Object.values(m).filter(Boolean).map(x => x.id));
    const issues = D.upgrades.map(u => {
      const x = m[u.name], c = x && catalogById(x.id);
      return { u, x, c, bad: !c || c.points !== u.points || (!x.manual && x.score < 0.8) };
    });
    const fittedIds = new Set(g.cars.flatMap(c => c.partIds.map(String)));
    const unmatched = aCat.filter(c => fittedIds.has(String(c.id)) && !usedIds.has(String(c.id)));
    const nBad = issues.filter(i => i.bad).length;
    const showAll = LS.get('dcAll', false);
    const opts = sel => `<option value="">— auto —</option>` + [...g.catalog].sort((a, b) => a.name.localeCompare(b.name))
      .map(c => `<option value="${c.id}" ${String(sel) === String(c.id) ? 'selected' : ''}>${esc(c.name)} (${c.cls}, ${c.points} pts)</option>`).join('');
    return `
      <h2>Data check against Torn <span class="chip ${nBad ? 'warn' : 'ok'}">${nBad ? nBad + ' to review' : 'All verified ✓'}</span></h2>
      <p class="lede">Each spreadsheet upgrade is matched to Torn's live upgrade catalog (all classes E–A), which is needed to read the parts fitted to your cars.
        If a match is wrong, override it.</p>
      <div class="toolbar"><label class="row label"><input type="checkbox" id="dc-all" ${showAll ? 'checked' : ''}> Show all rows</label></div>
      <div class="table-wrap"><table><thead><tr><th>Spreadsheet</th><th>Pts</th><th>Torn upgrade</th><th>Torn pts</th><th>Status</th><th>Override</th></tr></thead><tbody>
      ${issues.filter(i => showAll || i.bad).map(({ u, x, c }) => `<tr>
        <td>${esc(u.name)}</td><td class="mono">${u.points}</td>
        <td>${c ? esc(c.name) + ` <span class="label">${esc(c.category)}</span>` : '<span class="chip warn">no match</span>'}</td>
        <td class="mono">${c ? c.points : ''}</td>
        <td>${!c ? '<span class="chip warn">Unmatched</span>' : c.points !== u.points ? '<span class="chip warn">Points differ</span>' : x.manual ? '<span class="chip ok">Manual</span>' : x.score >= 0.8 ? '<span class="chip ok">OK</span>' : '<span class="chip warn">Weak match</span>'}</td>
        <td><select data-map="${esc(u.name)}">${opts(state.upgMap[u.name])}</select></td></tr>`).join('') || '<tr><td colspan="6" class="label">Nothing to review.</td></tr>'}
      </tbody></table></div>
      ${unmatched.length ? `<p class="label" style="margin-top:12px">Parts fitted on your cars that the spreadsheet doesn't mention (${unmatched.length}): ${unmatched.map(c => `${esc(c.name)} (${c.cls}, ${c.points})`).join(', ')}</p>` : ''}`;
  }

  function viewUpgrades() {
    const q = LS.get('upgQuery', '');
    const cat = LS.get('upgCat', '');
    const rows = D.upgrades.filter(u => (!cat || u.category === cat) && (!q || u.name.toLowerCase().includes(q.toLowerCase())));
    const total = D.upgrades.reduce((s, u) => s + (u.points || 0), 0);
    const five = D.builds.filter(b => b.group !== 'single');
    return `
      <h1>Master Upgrade List</h1>
      <p class="lede">All ${D.upgrades.length} A-Class upgrades (${total} pts total). The ✓ columns show which of The Five use each one.</p>
      <div class="toolbar">
        <input class="text" id="upg-query" placeholder="Filter upgrades…" value="${esc(q)}">
        <select id="upg-cat"><option value="">All categories</option>${categories.map(c => `<option ${c === cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        <span class="label">${rows.length} shown</span>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>Category</th><th>Upgrade</th><th>Pts</th>
          ${five.map(b => `<th class="c" title="${esc(b.car + ' ' + b.setup)}"><a href="#/build/${b.id}">${esc(b.car.split(' ').pop())}<br>${esc(b.code)}</a></th>`).join('')}</tr></thead>
        <tbody>${rows.map(u => `<tr id="row-${slug(u.name)}"><td class="label">${esc(u.category)}</td><td>${esc(u.name)}</td><td class="mono">${u.points}</td>
          ${five.map(b => b.upgrades.includes(u.name)
            ? `<td class="yes">${isDone(b, u.name) ? '✅' : '✓'}</td>` : '<td class="no">·</td>').join('')}</tr>`).join('')}
        </tbody></table></div>
      <p class="label" style="margin-top:10px">✓ = part of the build · ✅ = part of the build and already done</p>
      ${viewDataCheck() || '<div class="notice" style="margin-top:24px">Connect on the <a href="#/garage"><u>Garage</u></a> page to check these upgrades against Torn\'s live data.</div>'}`;
  }

  function viewLegend() {
    return `
      <h1>Legend</h1>
      <p class="lede">How to read the build codes, for example <span class="code">TL3</span> or <span class="code">DS2</span>.</p>
      <div class="grid">${D.legend.map(l => `<div class="card"><h3>${esc(l.label)}</h3><p style="margin:0;color:var(--muted)">${esc(l.text)}</p></div>`).join('')}</div>
      <h2>Code examples</h2>
      <div class="grid">${['TL3', 'TS2', 'DS3', 'DL3'].map(c => `<div class="card ${surface(c) === 'T' ? 'track' : 'dirt'}"><h3>${codeChip(c)}</h3><div>${codeLabel(c)}</div></div>`).join('')}</div>
      <h2>Special notes</h2>
      <div class="grid">${Object.entries(D.notes).map(([m, n]) => `<div class="card"><h3>${esc(n.subject)} <span class="chip star">${esc(m)}</span></h3><p style="margin:0;color:var(--muted)">${esc(n.text)}</p></div>`).join('')}</div>`;
  }

  function viewGarage() {
    const g = state.garage;
    const relevant = g ? g.cars
      .filter(c => D.builds.some(b => norm(b.car) === norm(c.model)))
      .sort((a, b) => a.model.localeCompare(b.model) || detectBuild(a).code.localeCompare(detectBuild(b).code) || String(a.id).localeCompare(String(b.id))) : [];
    const nMap = Object.values(upgradeMatches()).filter(Boolean).length;
    return `
      <h1>Torn Garage</h1>
      <p class="lede">Connect a <strong>Limited Access</strong> API key to read your enlisted cars and the upgrades fitted to them.
        The key is stored only in this browser's localStorage and is only sent to <code>api.torn.com</code>.</p>
      <div class="card"><div class="row">
        <input class="text" type="password" id="api-key" placeholder="Torn API key (Limited Access)" value="${esc(state.key)}" style="flex:1;min-width:240px">
        <button class="btn primary" id="api-fetch">${g ? 'Refresh' : 'Connect'}</button>
        ${g ? '<button class="btn ghost" id="api-clear">Disconnect</button>' : ''}
        <a class="btn ghost" href="https://www.torn.com/preferences.php#tab=api" target="_blank" rel="noopener" id="api-link">Get a key ↗</a>
      </div><div id="api-status" style="margin-top:12px"></div></div>
      ${g ? `
        <div class="notice ${nMap === D.upgrades.length ? 'ok' : ''}" style="margin-top:16px">${nMap}/${D.upgrades.length} spreadsheet upgrades are matched to Torn's catalog.
          <a href="#/upgrades"><u>Review the data check →</u></a></div>
        <h2>Cars that match a build (${relevant.length})</h2>
        ${relevant.length ? `<div class="grid">${relevant.map(garageCard).join('')}</div>` : '<div class="notice">None of your enlisted cars match a guide build yet.</div>'}
        <h2>All enlisted cars (${g.cars.length})</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Car</th><th>Class</th><th>Build</th><th>Core Parts (Tires · Susp · Gearbox · Turbo)</th><th>Best Tracks</th><th>Points / Record</th></tr></thead>
          <tbody>${g.cars.map(garageRow).join('')}</tbody>
        </table></div>
        <p class="label" style="margin-top:14px">Last fetched ${new Date(g.fetched).toLocaleString()}</p>
        <details><summary>Raw API sample (for debugging field mapping)</summary><pre>${esc(JSON.stringify(g.sample, null, 2))}</pre></details>` : ''}`;
  }
  function corePartsSummary(det) {
    const p = det.parts;
    return [p.tires || 'No tires', p.susp || 'No suspension', p.gear || 'No gearbox', p.turbo || 'No turbo'].join(' · ');
  }
  function garageRow(c) {
    const det = detectBuild(c);
    const guideBuild = D.builds.find(b => norm(b.car) === norm(c.model) && b.code === det.code);
    const tr = tracksForCar(c.model, det.code);
    const allTracks = [...new Set([...tr.five, ...tr.overall])];
    return `<tr>
      <td><strong>${esc(c.model)}</strong>${c.nick ? ` <span class="label">"${esc(c.nick)}"</span>` : ''}<br><span class="label">#${esc(c.id)}</span></td>
      <td><span class="chip">${esc(c.cls)}</span></td>
      <td>${guideBuild ? `<a href="#/build/${guideBuild.id}">${codeChip(det.code)}</a>` : codeChip(det.code)}${det.mixed ? '<br><span class="label" style="color:var(--warn)">Mixed surface</span>' : ''}</td>
      <td style="font-size:.85rem;color:var(--muted)">${esc(corePartsSummary(det))}</td>
      <td>${allTracks.length ? `<div class="row">${allTracks.map(t => `<span class="chip">${esc(t)}</span>`).join('')}</div>` : '<span class="label">—</span>'}</td>
      <td class="mono" style="white-space:nowrap">${c.pointsSpent} pts<br><span class="label">${c.wins}/${c.races} wins</span></td>
    </tr>`;
  }
  function garageCard(c) {
    const det = detectBuild(c);
    const builds = D.builds.filter(b => norm(b.car) === norm(c.model));
    return `<div class="card ${surface(det.code) === 'T' ? 'track' : surface(det.code) === 'D' ? 'dirt' : ''}">
      <h3><span>${esc(c.label)}</span> ${codeChip(det.code)}</h3>
      <div class="label">${c.cls} class · ${c.partIds.length} parts · ${c.pointsSpent} pts spent · ${c.wins}/${c.races} wins</div>
      <div style="font-size:.8rem;color:var(--muted);margin-top:6px">${esc(corePartsSummary(det))}</div>
      <div class="stack" style="margin-top:10px">${builds.map(b => {
        const isA = String(state.assign[b.id]) === String(c.id);
        const m = fittedOn(c, b.upgrades).size;
        return `<div class="row"><a href="#/build/${b.id}">${codeChip(b.code)}</a>
          <span class="label">${m}/${b.upgrades.length} fitted</span>
          <button class="btn ${isA ? 'primary' : 'ghost'}" style="margin-left:auto;padding:4px 10px" data-assign="${b.id}" data-car="${esc(c.id)}">${isA ? 'Assigned ✓' : 'Assign'}</button></div>`;
      }).join('')}</div></div>`;
  }

  /* ---------- Torn API ---------- */
  async function api(path) {
    const res = await fetch(`https://api.torn.com/v2/${path}${path.includes('?') ? '&' : '?'}key=${encodeURIComponent(state.key)}`);
    const json = await res.json();
    if (json.error) throw new Error(`Torn API error ${json.error.code}: ${json.error.error}`);
    return json;
  }

  async function fetchGarage() {
    const status = $('#api-status');
    const btn = $('#api-fetch');
    state.key = $('#api-key').value.trim();
    LS.set('apiKey', state.key);
    if (!state.key) { status.innerHTML = '<div class="notice err">Enter an API key first.</div>'; return; }
    btn.disabled = true;
    status.innerHTML = '<div class="notice">Contacting Torn…</div>';
    try {
      // Schemas per Torn v2 OpenAPI: UserEnlistedCarsResponse / RacingCarUpgradesResponse
      const [carsRes, upgRes] = await Promise.all([api('user/enlistedcars'), api('racing/carupgrades')]);
      const catalog = (upgRes.carupgrades || []).map(u => ({
        id: u.id, name: u.name, category: u.category, sub: u.subcategory, cls: u.class_required, points: u.cost?.points, desc: u.description,
      }));
      const raw = (carsRes.enlistedcars || []).filter(c => !c.is_removed);
      const cars = raw.map(c => ({
        id: c.id, model: c.car_item_name, nick: c.car_name || '', cls: c.class,
        partIds: c.parts || [], pointsSpent: c.points_spent, races: c.races_entered, wins: c.races_won,
        label: `${c.car_item_name}${c.car_name ? ` "${c.car_name}"` : ''} #${c.id}`,
      }));
      state.garage = { cars, catalog, fetched: Date.now(), sample: { enlistedcars: raw.slice(0, 2), carupgrades: (upgRes.carupgrades || []).slice(0, 2) } };
      matchCache = null;
      autoAssign();
      LS.set('garage', state.garage);
      render();
      $('#api-status').innerHTML = `<div class="notice ok">Loaded ${cars.length} enlisted cars and ${catalog.length} upgrades from Torn.</div>`;
    } catch (e) {
      status.innerHTML = `<div class="notice err">${esc(e.message)}</div>`;
    } finally { const b = $('#api-fetch'); if (b) b.disabled = false; }
  }
  // Enforce 1 car ↔ at most 1 build: drop invalid/duplicate assignments, keeping the best match.
  function cleanAssignments() {
    if (!state.garage) return;
    const byCar = {};
    for (const b of D.builds) {
      const id = state.assign[b.id];
      if (!id) continue;
      const car = ownedCarsFor(b.car).find(c => String(c.id) === String(id));
      if (!car) { delete state.assign[b.id]; continue; }
      (byCar[String(car.id)] ||= []).push({ b, car });
    }
    for (const list of Object.values(byCar)) {
      if (list.length <= 1) continue;
      const score = ({ b, car }) => (detectBuild(car).code === b.code ? 100 : 0) + fittedOn(car, b.upgrades).size;
      list.sort((x, y) => score(y) - score(x));
      for (const drop of list.slice(1)) delete state.assign[drop.b.id];
    }
    LS.set('assign', state.assign);
  }
  // Auto-assign each unassigned car to at most one matching build (never reuse a car across builds).
  function autoAssign() {
    cleanAssignments();
    const usedCars = new Set(Object.values(state.assign).filter(Boolean).map(String));
    const pairs = [];
    for (const b of D.builds) {
      if (state.assign[b.id]) continue;
      const singleBuildForModel = D.builds.filter(x => x.car === b.car).length === 1;
      for (const c of ownedCarsFor(b.car)) {
        if (usedCars.has(String(c.id))) continue;
        const det = detectBuild(c);
        if (det.code !== b.code && (det.complete || !singleBuildForModel)) continue;
        pairs.push({ b, c, score: (det.code === b.code ? 100 : 0) + fittedOn(c, b.upgrades).size });
      }
    }
    pairs.sort((x, y) => y.score - x.score);
    for (const { b, c } of pairs) {
      if (state.assign[b.id] || usedCars.has(String(c.id))) continue;
      state.assign[b.id] = c.id;
      usedCars.add(String(c.id));
    }
    LS.set('assign', state.assign);
  }

  /* ---------- global search ---------- */
  const index = [
    ...D.tracks.map(t => ({ kind: 'Track', text: t.name, href: '#/tracks', anchor: 'track-' + slug(t.name), sub: t.best ? `${t.best.car} ${t.best.code}` : '' })),
    ...D.builds.map(b => ({ kind: 'Build', text: `${b.car} ${b.code}`, href: '#/build/' + b.id, sub: b.setup })),
    ...D.upgrades.map(u => ({ kind: 'Upgrade', text: u.name, href: '#/upgrades', anchor: 'row-' + slug(u.name), sub: `${u.category} · ${u.points}` })),
  ];
  const search = $('#global-search'), results = $('#search-results');
  let sel = 0, hits = [];
  function runSearch() {
    const q = search.value.trim().toLowerCase();
    if (!q) { results.hidden = true; return; }
    hits = index.filter(i => (i.text + ' ' + i.sub).toLowerCase().includes(q)).slice(0, 12);
    sel = 0;
    results.innerHTML = hits.length ? hits.map((h, i) => `<a href="${h.href}" data-i="${i}" class="${i === 0 ? 'sel' : ''}"><span>${esc(h.text)}<br><small class="label">${esc(h.sub)}</small></span><span class="kind">${h.kind}</span></a>`).join('') : '<div class="label" style="padding:10px">No matches</div>';
    results.hidden = false;
  }
  function go(h) {
    results.hidden = true; search.value = ''; search.blur();
    if (h.kind === 'Upgrade') { LS.set('upgQuery', ''); LS.set('upgCat', ''); }
    if (h.kind === 'Track') LS.set('trackFilter', 'all');
    if (location.hash === h.href) render(); else location.hash = h.href;
    if (h.anchor) setTimeout(() => { const el = document.getElementById(h.anchor); if (el) { el.scrollIntoView({ block: 'center' }); el.animate([{ outline: '2px solid hsl(12 95% 60%)' }, { outline: '2px solid transparent' }], { duration: 1800 }); } }, 60);
  }
  search.addEventListener('input', runSearch);
  search.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; [...results.children].forEach((c, i) => c.classList.toggle('sel', i === sel)); }
    else if (e.key === 'Enter' && hits[sel]) go(hits[sel]);
    else if (e.key === 'Escape') { results.hidden = true; search.blur(); }
  });
  results.addEventListener('click', e => { const a = e.target.closest('a[data-i]'); if (a) { e.preventDefault(); go(hits[+a.dataset.i]); } });
  document.addEventListener('click', e => { if (!e.target.closest('.search-wrap')) results.hidden = true; });
  document.addEventListener('keydown', e => { if (e.key === '/' && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); search.focus(); } });

  /* ---------- router & events ---------- */
  function render() {
    const [, route = 'tracks', arg] = (location.hash || '#/tracks').split('/');
    const views = { tracks: viewTracks, builds: viewBuilds, build: () => viewBuild(arg), upgrades: viewUpgrades, garage: viewGarage, legend: viewLegend };
    app.innerHTML = (views[route] || viewTracks)();
    app.style.animation = 'none'; void app.offsetWidth; app.style.animation = '';
    document.querySelectorAll('#main-nav a').forEach(a => a.classList.toggle('active', a.dataset.route === route || (route === 'build' && a.dataset.route === 'builds')));
    $('#garage-dot').classList.toggle('on', !!state.garage);
    const b = route === 'build' && D.builds.find(x => x.id === arg);
    document.title = (b ? `${b.car} ${b.code}` : route[0].toUpperCase() + route.slice(1)) + ' — Torn Racing A-Class Guide';
  }
  window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

  app.addEventListener('click', e => {
    const t = e.target;
    const f = t.closest('#track-filter button');
    if (f) { LS.set('trackFilter', f.dataset.f); render(); return; }
    if (t.id === 'api-fetch') return fetchGarage();
    if (t.id === 'api-clear') { state.garage = null; state.assign = {}; matchCache = null; LS.set('garage', null); LS.set('assign', {}); render(); return; }
    if (t.dataset.assign) {
      const already = String(state.assign[t.dataset.assign]) === String(t.dataset.car);
      setAssign(t.dataset.assign, already ? '' : t.dataset.car);
      render(); return;
    }
    const id = location.hash.split('/')[2];
    if (t.id === 'check-all' || t.id === 'reset-checks') {
      const b = D.builds.find(x => x.id === id);
      state.checks[id] = t.id === 'check-all' ? Object.fromEntries(b.upgrades.map(n => [n, true])) : {};
      LS.set('checks', state.checks); render();
    }
  });
  app.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.upg) {
      const id = location.hash.split('/')[2];
      (state.checks[id] ||= {})[t.dataset.upg] = t.checked;
      LS.set('checks', state.checks);
      const y = window.scrollY; render(); window.scrollTo(0, y);
    } else if (t.id === 'assign-select') {
      setAssign(location.hash.split('/')[2], t.value); render();
    } else if (t.id === 'upg-cat') { LS.set('upgCat', t.value); render(); }
    else if (t.id === 'dc-all') { LS.set('dcAll', t.checked); render(); }
    else if (t.dataset.map !== undefined) {
      if (t.value) state.upgMap[t.dataset.map] = t.value; else delete state.upgMap[t.dataset.map];
      LS.set('upgMap', state.upgMap); matchCache = null;
      const y = window.scrollY; render(); window.scrollTo(0, y);
    }
  });
  app.addEventListener('input', e => {
    if (e.target.id === 'upg-query') {
      LS.set('upgQuery', e.target.value);
      const pos = e.target.selectionStart; render();
      const el = $('#upg-query'); el.focus(); el.setSelectionRange(pos, pos);
    }
  });

  cleanAssignments();
  if (state.garage) autoAssign();
  render();
})();
