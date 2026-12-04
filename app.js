import { createStore } from './store.js';
import { shuffle, chunkGroups, groupTable, knockout, koRoundName, gameKey, validScore, BYE, MAX_SCORE } from './tournament.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const plural = (n, s, p = s + 's') => `${n} ${n === 1 ? s : p}`;

let store;
let data = { config: {}, teams: [], brackets: [] };
let auth = { user: null, isAdmin: false };
let tab = location.hash.slice(1) || 'grupos';

// ---------- datos derivados ----------
const teamMap = () => Object.fromEntries(data.teams.map((t) => [t.id, t]));
const groups = () => data.brackets.filter((b) => b.kind === 'group').sort((a, b) => a.number - b.number);
const ko = () => data.brackets.find((b) => b.kind === 'knockout');
const waiting = () => data.teams.filter((t) => !t.bracketId).sort((a, b) => a.createdAt - b.createdAt);
const members = (gid) => data.teams.filter((t) => t.bracketId === gid).sort((a, b) => a.createdAt - b.createdAt).map((t) => t.id);
const tableOf = (g) => groupTable(members(g.id), g.results || {}, g.tiebreak || null);
const koState = () => { const k = ko(); return k ? knockout(k.seeds, k.results || {}) : null; };
const hasResultsFor = (g, teamId) => Object.entries(g.results || {}).some(([key]) => key.split('__').includes(teamId));
const nextNumber = () => Math.max(0, ...groups().map((g) => g.number)) + 1;

function champion() {
  const k = koState();
  if (k) return k.champion;
  const gs = groups();
  if (gs.length === 1 && !waiting().length) return tableOf(gs[0]).winner;
  return null;
}

function finalBlockers() {
  const gs = groups();
  const why = [];
  if (gs.length < 2) why.push('Se necesitan al menos 2 grupos.');
  if (waiting().length) why.push(`Hay ${plural(waiting().length, 'pareja')} en espera sin grupo.`);
  for (const g of gs) {
    const n = members(g.id).length;
    const t = tableOf(g);
    if (n < 2) why.push(`Grupo ${g.number} tiene ${plural(n, 'pareja')}.`);
    else if (!t.complete) why.push(`Grupo ${g.number}: faltan ${plural(t.pending, 'juego')}.`);
    else if (!t.winner) why.push(`Grupo ${g.number}: empate, el admin debe elegir quién pasa.`);
  }
  return why;
}

// ---------- utilidades de UI ----------
function toast(msg, bad = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.className = 'toast'), 3200);
}
async function run(fn, ok) {
  try { await fn(); if (ok) toast(ok); } catch (e) { console.error(e); toast(e.message || 'Error', true); }
}
function go(t) { tab = t; if (location.hash.slice(1) !== t) location.hash = t; render(); if (t === 'admin') loadAdmins(); }

function teamName(id, map, withPlayers = true) {
  if (id === BYE) return `<span class="team muted">pasa directo</span>`;
  if (!id) return `<span class="team muted">por definir</span>`;
  const t = map[id];
  if (!t) return `<span class="team muted">(pareja quitada)</span>`;
  return `<span class="team"><b>${esc(t.name)}</b>${withPlayers ? `<small>${esc(t.player1)} · ${esc(t.player2)}</small>` : ''}</span>`;
}

// ---------- render ----------
function render() {
  const name = data.config.name || 'Campeonato de Cuarenta';
  document.title = name;
  $('#title').textContent = name;
  $('#status').innerHTML = statusLine();
  $('#demo').hidden = !store.demo;
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  const views = { grupos: viewGroups, final: viewFinal, inscribir: viewRegister, parejas: viewTeams, admin: viewAdmin };
  $('#view').innerHTML = (views[tab] || viewGroups)();
}

function statusLine() {
  const c = champion();
  if (c) return `🏆 Campeón: <b>${esc(teamMap()[c]?.name)}</b>`;
  const n = data.teams.length;
  if (!data.config.started) return `${plural(n, 'pareja inscrita', 'parejas inscritas')} · Los grupos se sortean el sábado`;
  const w = waiting().length;
  const phase = ko() ? 'Fase final' : 'Fase de grupos';
  return `${phase} · ${plural(n, 'pareja')} · ${plural(groups().length, 'grupo')}${w ? ` · ${w} en espera` : ''}`;
}

function scoreForm(attrs, a, b, map, current) {
  const va = current ? current[a] : '', vb = current ? current[b] : '';
  return `<form class="score" ${attrs}>
    <p class="hint">Puntaje de la última mesa (serie al mejor de 3)</p>
    <label>${esc(map[a]?.name)}<input type="number" name="sa" min="0" max="${MAX_SCORE}" step="1" inputmode="numeric" value="${va}" required></label>
    <span class="vs">–</span>
    <label>${esc(map[b]?.name)}<input type="number" name="sb" min="0" max="${MAX_SCORE}" step="1" inputmode="numeric" value="${vb}" required></label>
    <button class="primary small">Guardar</button>
  </form>`;
}

function gameRow(g, map, attrs, { editable, undoable }) {
  const admin = auth.isAdmin;
  if (!g.score) {
    if (admin && editable) {
      return `<div class="game pending">${scoreForm(`data-b="${attrs.b}" data-key="${attrs.key}" data-a="${g.a}" data-bb="${g.b}"`, g.a, g.b, map)}</div>`;
    }
    return `<div class="game pending"><span class="side">${teamName(g.a, map, false)}</span><span class="res muted">por jugar</span><span class="side right">${teamName(g.b, map, false)}</span></div>`;
  }
  const sa = g.score[g.a], sb = g.score[g.b];
  return `<div class="game done">
    <span class="side ${g.winner === g.a ? 'win' : 'lose'}">${teamName(g.a, map, false)}</span>
    <span class="res"><b>${sa}</b><i>–</i><b>${sb}</b></span>
    <span class="side right ${g.winner === g.b ? 'win' : 'lose'}">${teamName(g.b, map, false)}</span>
    ${admin && undoable ? `<button class="link" data-clear="${attrs.key}" data-b="${attrs.b}" title="Borrar resultado">✕</button>` : ''}
  </div>`;
}

function viewGroups() {
  const gs = groups();
  if (!gs.length) {
    return `<section class="glass hero">
      <div class="big">${data.teams.length}</div>
      <p>${data.teams.length === 1 ? 'pareja inscrita' : 'parejas inscritas'}</p>
      <h2>Los grupos se sortean el sábado</h2>
      <p class="muted">Grupos de 4 parejas al azar. Todos contra todos, cada juego al mejor de 3 mesas; pasa 1 por grupo a semifinales y final.</p>
      <button class="primary" data-go="inscribir">Inscribir mi pareja</button>
    </section>`;
  }
  const map = teamMap();
  const locked = !!ko();
  let html = '';
  const w = waiting();
  if (w.length) html += `<section class="glass note">⏳ ${plural(w.length, 'pareja llegó', 'parejas llegaron')} después del sorteo. El administrador las asignará a un grupo.</section>`;
  html += `<div class="groups">`;
  for (const g of gs) {
    const ids = members(g.id);
    const t = tableOf(g);
    const badge = ids.length < 2 ? '<span class="pill wait">Esperando parejas</span>'
      : t.winner ? `<span class="pill champ">Pasa: ${esc(map[t.winner]?.name)}</span>`
      : t.complete ? '<span class="pill warn">Empate</span>'
      : `<span class="pill live">${plural(t.pending, 'juego')} por jugar</span>`;
    html += `<section class="glass group">
      <header><h2>Grupo ${g.number}</h2><span class="muted">${plural(ids.length, 'pareja')}</span>${badge}</header>`;
    if (ids.length < 3) html += `<p class="muted small">Lo estándar son 4 parejas. ${ids.length < 2 ? 'Se esperan más parejas.' : 'Se pueden esperar más parejas o jugar así.'}</p>`;
    if (ids.length) {
      html += `<table class="standings"><thead><tr><th></th><th class="l">Pareja</th><th title="Jugados">PJ</th><th title="Ganados">G</th><th title="Perdidos">P</th><th title="Tantos a favor">TF</th><th title="Tantos en contra">TC</th><th title="Diferencia">Dif</th></tr></thead><tbody>
        ${t.table.map((r, i) => `<tr class="${t.winner === r.id ? 'leader' : ''}"><td class="pos">${i + 1}</td><td class="l">${teamName(r.id, map)}</td><td>${r.played}</td><td><b>${r.won}</b></td><td>${r.lost}</td><td>${r.pf}</td><td>${r.pa}</td><td>${r.diff > 0 ? '+' : ''}${r.diff}</td></tr>`).join('')}
      </tbody></table>`;
    }
    if (t.complete && !t.winner && t.tied.length) {
      html += `<div class="tie"><p>Empate en ganados, diferencia y tantos entre: ${t.tied.map((id) => esc(map[id]?.name)).join(', ')}.</p>
        ${auth.isAdmin && !locked ? t.tied.map((id) => `<button class="small" data-tiebreak="${id}" data-b="${g.id}">Pasa ${esc(map[id]?.name)}</button>`).join(' ') : '<p class="muted small">El administrador decide quién pasa (por ejemplo, con un juego de desempate).</p>'}</div>`;
    }
    if (t.games.length) {
      html += `<div class="games">`;
      for (const round of t.rounds) {
        html += `<h4>Fecha ${round[0].round}</h4>`;
        html += round.map((gm) => gameRow(gm, map, { b: g.id, key: gm.key }, { editable: !locked, undoable: !locked })).join('');
      }
      html += `</div>`;
    }
    html += `</section>`;
  }
  return html + `</div>`;
}

function viewFinal() {
  const k = ko();
  const map = teamMap();
  if (!k) {
    const gs = groups();
    const winners = gs.map((g) => tableOf(g).winner).filter(Boolean);
    return `<section class="glass hero">
      <h2>Fase final</h2>
      <p class="muted">Cuando cada grupo tenga su pareja ganadora, se sortean las semifinales y la final (eliminación simple).</p>
      ${gs.length ? `<div class="big">${winners.length}<span>/${gs.length}</span></div><p>grupos con ganador</p>` : ''}
      ${winners.length ? `<div class="chips">${winners.map((id) => `<span class="chip">${esc(map[id]?.name)}</span>`).join('')}</div>` : ''}
    </section>`;
  }
  const s = koState();
  let html = '';
  if (s.champion) html += `<section class="glass champion"><div class="trophy">🏆</div><div><small>Campeón</small>${teamName(s.champion, map)}</div></section>`;
  html += `<section class="glass"><div class="ko">`;
  for (const round of s.rounds) {
    const visible = round.filter((m) => !(m.bye && m.a === BYE && m.b === BYE));
    html += `<div class="ko-round"><h3>${koRoundName(round.length)}</h3>`;
    for (const m of visible) {
      if (m.bye) { html += `<div class="match bye">${teamName(m.winner, map)}<small>pasa directo</small></div>`; continue; }
      const row = (id) => `<div class="mrow ${m.winner === id ? 'win' : m.winner ? 'lose' : ''}">${teamName(id, map)}<span class="sc">${m.score ? m.score[id] : ''}</span></div>`;
      let inner = row(m.a) + row(m.b);
      if (auth.isAdmin && m.ready) inner += scoreForm(`data-b="${k.id}" data-key="${m.id}" data-a="${m.a}" data-bb="${m.b}"`, m.a, m.b, map);
      if (auth.isAdmin && m.score && s.canUndo(m.id)) inner += `<div class="foot"><button class="link" data-clear="${m.id}" data-b="${k.id}">borrar resultado</button></div>`;
      html += `<div class="match ${m.ready ? 'ready' : ''}">${inner}</div>`;
    }
    html += `</div>`;
  }
  return html + `</div></section>`;
}

function viewRegister() {
  if (data.config.registrationOpen === false) {
    return `<section class="glass hero"><h2>Inscripciones cerradas</h2><p class="muted">Consulta con el administrador del campeonato.</p></section>`;
  }
  return `<section class="glass form">
    <h2>Inscribir pareja</h2>
    ${data.config.started
      ? `<p class="note-inline">El sorteo ya se hizo. Tu pareja quedará en espera y el administrador la asignará a un grupo.</p>`
      : `<p class="muted">Los grupos de 4 se sortean al azar el sábado, cuando el administrador dé Start.</p>`}
    <form id="reg">
      <label>Nombre de la pareja<input name="name" maxlength="40" required placeholder="Ej. Los del Barrio"></label>
      <label>Jugador 1<input name="player1" maxlength="40" required></label>
      <label>Jugador 2<input name="player2" maxlength="40" required></label>
      <button class="primary wide" type="submit">Inscribir</button>
    </form>
  </section>`;
}

function teamStatus(t, ks) {
  if (champion() === t.id) return '<span class="pill champ">🏆 Campeón</span>';
  if (!t.bracketId) return data.config.started ? '<span class="pill wait">En espera de grupo</span>' : '<span class="pill wait">Inscrita</span>';
  const g = data.brackets.find((b) => b.id === t.bracketId);
  if (!g) return '';
  const tb = tableOf(g);
  if (ks && ko().seeds.includes(t.id)) {
    const lost = ks.rounds.flat().some((m) => m.score && m.winner !== t.id && (m.a === t.id || m.b === t.id));
    return `<span class="pill ${lost ? 'out' : 'live'}">Fase final${lost ? ' · eliminada' : ''}</span>`;
  }
  if (tb.winner === t.id) return `<span class="pill champ">Ganó Grupo ${g.number}</span>`;
  if (tb.complete) return `<span class="pill out">Grupo ${g.number} · eliminada</span>`;
  return `<span class="pill live">Grupo ${g.number}</span>`;
}

function viewTeams() {
  if (!data.teams.length) return `<section class="glass hero"><h2>Aún no hay parejas</h2><button class="primary" data-go="inscribir">Inscribir la primera</button></section>`;
  const teams = data.teams.slice().sort((a, b) => a.createdAt - b.createdAt);
  const map = teamMap();
  const ks = koState();
  return `<section class="glass"><h2>Parejas inscritas (${teams.length})</h2><ul class="teams">
    ${teams.map((t, i) => `<li><span class="num">${i + 1}</span>${teamName(t.id, map)}${teamStatus(t, ks)}
      ${auth.isAdmin && !t.bracketId ? `<button class="link danger" data-del="${t.id}">quitar</button>` : ''}</li>`).join('')}
  </ul></section>`;
}

function viewAdmin() {
  if (!auth.user) {
    return `<section class="glass hero"><h2>Administración</h2>
      <p class="muted">Solo los administradores sortean los grupos y registran los resultados.</p>
      <button class="primary" id="login">${store.demo ? 'Entrar como admin (demo)' : 'Entrar con Google'}</button></section>`;
  }
  if (!auth.isAdmin) {
    return `<section class="glass hero"><h2>Sin permiso</h2><p>${esc(auth.user.email)} no es administrador. Pide a un administrador que te agregue.</p><button id="logout">Salir</button></section>`;
  }
  const c = data.config;
  const w = waiting();
  const gs = groups();
  const map = teamMap();
  const k = ko();
  let html = `<section class="glass"><h2>Administración <small>${esc(auth.user.email)} · <button class="link" id="logout">salir</button></small></h2>
    <label>Nombre del campeonato<input id="cname" value="${esc(c.name || '')}" maxlength="60"></label>
    <label class="check"><input type="checkbox" id="regopen" ${c.registrationOpen !== false ? 'checked' : ''}><span>Inscripciones abiertas</span></label>
  </section>`;

  // Sorteo
  html += `<section class="glass"><h2>Sorteo de grupos</h2>`;
  if (!c.started) {
    const sizes = chunkGroups(w.map((x) => x.id)).map((g) => g.length);
    const full = sizes.filter((s) => s === 4).length, rest = sizes.find((s) => s < 4);
    html += `<p>${plural(w.length, 'pareja inscrita', 'parejas inscritas')}. Al dar Start se sortean al azar en grupos de 4${w.length ? `: quedarán <b>${plural(full, 'grupo')} de 4</b>${rest ? ` y <b>1 grupo de ${rest}</b> que podrá esperar a los atrasados` : ''}` : ''}.</p>
      <button class="primary big-btn" id="start" ${w.length < 2 ? 'disabled' : ''}>▶ Start: sortear ${plural(w.length, 'pareja')}</button>`;
  } else {
    const incomplete = gs.filter((g) => members(g.id).length < 4);
    html += `<p>${plural(w.length, 'pareja')} en espera.${incomplete.length ? ` Grupos con menos de 4: ${incomplete.map((g) => `Grupo ${g.number} (${members(g.id).length})`).join(', ')}.` : ''}</p>
      <button class="primary" id="assign" ${w.length && !k ? '' : 'disabled'}>Asignar parejas en espera al azar</button>
      <p class="muted small">Primero completa los grupos que tienen menos de 4; con el resto arma grupos nuevos de 4. Para grupos de 3 o 5, mueve parejas abajo.</p>`;
  }
  html += `</section>`;

  // Armado manual de grupos
  if (gs.length || (c.started && w.length)) {
    const options = (cur) => [
      ...gs.map((g) => `<option value="${g.id}" ${cur === g.id ? 'selected' : ''}>Grupo ${g.number} (${members(g.id).length})</option>`),
      `<option value="__new">Grupo nuevo</option>`,
      `<option value="__wait" ${!cur ? 'selected' : ''}>En espera</option>`,
    ].join('');
    html += `<section class="glass"><h2>Armar grupos</h2><p class="muted small">Lo estándar son 4 parejas; puedes dejar grupos de 3 o de 5. Una pareja con resultados ya registrados no se puede mover.</p><div class="arrange">`;
    const blocks = [...gs.map((g) => ({ g, ids: members(g.id) })), ...(w.length ? [{ g: null, ids: w.map((x) => x.id) }] : [])];
    for (const { g, ids } of blocks) {
      html += `<div class="arr-group"><h4>${g ? `Grupo ${g.number}` : 'En espera'} <span class="muted">(${ids.length})</span>
        ${g && !ids.length ? `<button class="link danger" data-delgroup="${g.id}">eliminar grupo vacío</button>` : ''}</h4>`;
      html += ids.map((id) => {
        const lockedT = !!k || (g && hasResultsFor(g, id));
        return `<div class="arr-row">${teamName(id, map, false)}<select data-move="${id}" ${lockedT ? 'disabled' : ''}>${options(g ? g.id : null)}</select></div>`;
      }).join('') || '<p class="muted small">vacío</p>';
      html += `</div>`;
    }
    html += `</div></section>`;
  }

  // Fase final
  if (c.started) {
    const why = finalBlockers();
    html += `<section class="glass"><h2>Fase final</h2>`;
    if (k) {
      const started = Object.keys(k.results || {}).length;
      html += `<p>La fase final ya está sorteada.</p>${started ? '' : `<button class="danger" id="delko">Anular sorteo de la fase final</button>`}`;
    } else {
      html += `<p class="muted">Los ganadores de cada grupo se sortean en eliminación simple (semifinales y final; si no son 4, algunas pasan directo).</p>
        ${why.length ? `<ul class="why">${why.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        <button class="primary" id="mkko" ${why.length ? 'disabled' : ''}>Sortear fase final</button>`;
    }
    html += `</section>`;
  }

  // Corregir
  const undoable = gs.length && !k && gs.every((g) => !Object.keys(g.results || {}).length);
  if (undoable) html += `<section class="glass"><h2>Corregir sorteo</h2><p class="muted small">Mientras no haya resultados, puedes deshacer el sorteo: todas las parejas vuelven a la lista de espera.</p><button class="danger" id="undostart">Deshacer sorteo de grupos</button></section>`;

  if (!store.demo) {
    html += `<section class="glass"><h2>Administradores</h2><ul id="admins" class="admins"><li class="muted">cargando…</li></ul>
      <form id="addadmin" class="inline"><input type="email" name="email" placeholder="correo@gmail.com" required><button>Agregar</button></form></section>
      <section class="glass"><h2>Reiniciar campeonato</h2><p class="muted small">Borra todas las parejas, grupos y resultados, y deja las inscripciones abiertas. Los administradores se conservan. No se puede deshacer.</p><button class="danger" id="reset">Borrar todos los datos</button></section>`;
  } else {
    html += `<section class="glass"><h2>Demo</h2><button id="seed">Agregar 10 parejas de prueba</button> <button class="danger" id="reset">Borrar todo</button></section>`;
  }
  return html;
}

async function loadAdmins() {
  const ul = $('#admins');
  if (!ul) return;
  try {
    const list = await store.listAdmins();
    ul.innerHTML = list.map((e) => `<li>${esc(e)} ${e !== auth.user.email.toLowerCase() ? `<button class="link danger" data-rmadmin="${esc(e)}">quitar</button>` : '<span class="muted">(tú)</span>'}</li>`).join('');
  } catch (e) { ul.innerHTML = `<li class="muted">${esc(e.message)}</li>`; }
}

// ---------- acciones ----------
document.addEventListener('click', async (e) => {
  const t = e.target.closest('button');
  if (!t || t.type === 'submit' && t.closest('form')) return;
  const d = t.dataset;
  if (d.tab) return go(d.tab);
  if (d.go) return go(d.go);
  if (t.id === 'login') return run(() => store.login());
  if (t.id === 'logout') return run(() => store.logout());
  if (d.clear) {
    if (!confirm('¿Borrar este resultado?')) return;
    return run(() => store.setScore(d.b, d.clear, null), 'Resultado borrado');
  }
  if (d.tiebreak) {
    if (!confirm(`¿Pasa "${teamMap()[d.tiebreak]?.name}"?`)) return;
    return run(() => store.updateBracket(d.b, { tiebreak: d.tiebreak }), 'Desempate guardado');
  }
  if (d.del) { if (!confirm('¿Quitar esta pareja?')) return; return run(() => store.deleteTeam(d.del), 'Pareja quitada'); }
  if (d.delgroup) return run(() => store.deleteBracket(d.delgroup), 'Grupo eliminado');
  if (d.rmadmin) {
    if (!confirm(`¿Quitar a ${d.rmadmin} como administrador?`)) return;
    return run(async () => { await store.removeAdmin(d.rmadmin); loadAdmins(); }, 'Administrador quitado');
  }
  if (t.id === 'start') {
    const ids = shuffle(waiting().map((x) => x.id));
    const chunks = chunkGroups(ids);
    if (!confirm(`Se sortearán ${ids.length} parejas en ${plural(chunks.length, 'grupo')}. ¿Continuar?`)) return;
    return run(() => store.createGroups(chunks.map((teamIds, i) => ({ number: i + 1, teamIds })), { started: true }), 'Grupos sorteados').then(() => go('grupos'));
  }
  if (t.id === 'assign') {
    let pool = shuffle(waiting().map((x) => x.id));
    const plan = [];
    for (const g of groups()) {
      const free = 4 - members(g.id).length;
      if (free > 0 && pool.length) plan.push({ existingId: g.id, teamIds: pool.splice(0, free) });
    }
    let num = nextNumber();
    for (const teamIds of chunkGroups(pool)) plan.push({ number: num++, teamIds });
    const desc = plan.map((p) => p.existingId ? `${p.teamIds.length} al Grupo ${groups().find((g) => g.id === p.existingId).number}` : `${p.teamIds.length} al Grupo ${p.number} (nuevo)`).join(', ');
    if (!confirm(`Se asignarán: ${desc}. ¿Continuar?`)) return;
    return run(() => store.createGroups(plan), 'Parejas asignadas');
  }
  if (t.id === 'mkko') {
    const winners = shuffle(groups().map((g) => tableOf(g).winner));
    if (!confirm(`Se sortea la fase final con ${winners.length} parejas. ¿Continuar?`)) return;
    return run(() => store.createKnockout(winners), 'Fase final sorteada').then(() => go('final'));
  }
  if (t.id === 'delko') { if (!confirm('¿Anular el sorteo de la fase final?')) return; return run(() => store.deleteBracket(ko().id), 'Fase final anulada'); }
  if (t.id === 'undostart') {
    if (!confirm('¿Deshacer el sorteo? Todas las parejas vuelven a la lista de espera.')) return;
    return run(async () => {
      for (const g of groups()) await store.deleteBracket(g.id);
      await store.updateConfig({ started: false });
    }, 'Sorteo deshecho');
  }
  if (t.id === 'seed') {
    const names = ['Los Ases', 'Caída y Limpia', 'Los Perros', 'Ronda Fija', 'El Cuarenta', 'Los Treinta', 'Mesa 7', 'Carta Alta', 'Los Socios', 'Barrio Sur'];
    return run(async () => { for (const n of names) await store.registerTeam({ name: n + ' ' + Math.floor(Math.random() * 90 + 10), player1: 'Jugador A', player2: 'Jugador B' }); }, '10 parejas agregadas');
  }
  if (t.id === 'reset') {
    if (store.demo) { if (confirm('¿Borrar todos los datos de la demo?')) return run(() => store.resetAll(), 'Demo reiniciada'); return; }
    const n = data.teams.length;
    if (!confirm(`¿Borrar las ${n} parejas, todos los grupos y resultados? No se puede deshacer.`)) return;
    if (prompt('Para confirmar escribe BORRAR') !== 'BORRAR') return toast('No se borró nada.');
    return run(() => store.resetAll(), 'Campeonato reiniciado');
  }
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.id === 'regopen') run(() => store.updateConfig({ registrationOpen: el.checked }), el.checked ? 'Inscripciones abiertas' : 'Inscripciones cerradas');
  if (el.id === 'cname') run(() => store.updateConfig({ name: el.value.trim() || 'Campeonato de Cuarenta' }), 'Nombre guardado');
  if (el.dataset.move) {
    const teamId = el.dataset.move, v = el.value;
    el.blur();
    if (v === '__new') return run(() => store.createGroups([{ number: nextNumber(), teamIds: [teamId] }]), 'Grupo nuevo creado');
    run(() => store.moveTeam(teamId, v === '__wait' ? null : v), 'Pareja movida');
  }
});

document.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'reg') {
    const v = Object.fromEntries(new FormData(f));
    for (const k of ['name', 'player1', 'player2']) v[k] = v[k].trim().slice(0, 40);
    if (data.teams.some((t) => t.name.toLowerCase() === v.name.toLowerCase())) return toast('Ya existe una pareja con ese nombre.', true);
    f.querySelector('input')?.blur();
    return run(async () => { await store.registerTeam(v); f.reset(); go('parejas'); }, `¡Pareja "${v.name}" inscrita!`);
  }
  if (f.classList.contains('score')) {
    const sa = Number(f.sa.value), sb = Number(f.sb.value);
    if (!validScore(sa) || !validScore(sb)) return toast(`El puntaje de la mesa va de 0 a ${MAX_SCORE}.`, true);
    if (sa === sb) return toast('No puede haber empate: anota la última mesa, la que definió al ganador.', true);
    f.querySelectorAll('input').forEach((i) => i.blur());
    const { b, key, a, bb } = f.dataset;
    return run(() => store.setScore(b, key, { [a]: sa, [bb]: sb }), 'Resultado guardado');
  }
  if (f.id === 'addadmin') run(async () => { await store.addAdmin(f.email.value); f.reset(); loadAdmins(); }, 'Administrador agregado');
});

window.addEventListener('hashchange', () => { const h = location.hash.slice(1) || 'grupos'; if (h !== tab) go(h); });

// ---------- inicio ----------
(async () => {
  try {
    store = await createStore();
  } catch (e) {
    $('#view').innerHTML = `<section class="glass hero"><h2>No se pudo conectar</h2><p>${esc(e.message)}</p></section>`;
    return;
  }
  store.subscribe((d) => {
    data = d;
    // No redibujar mientras alguien escribe
    const a = document.activeElement;
    if (a && (a.tagName === 'INPUT' || a.tagName === 'SELECT') && a.type !== 'checkbox' && a.closest('#view')) { $('#status').innerHTML = statusLine(); return; }
    render();
  });
  store.onAuth((s) => { auth = s; render(); if (tab === 'admin') loadAdmins(); });
})();
