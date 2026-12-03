import { createStore } from './store.js';
import { resolve, shuffle, roundName, BYE } from './bracket.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let store;
let data = { config: {}, teams: [], brackets: [] };
let auth = { user: null, isAdmin: false };
let tab = location.hash.slice(1) || 'cuadros';

// ---------- utilidades ----------
const teamById = () => Object.fromEntries(data.teams.map((t) => [t.id, t]));
const grupoBrackets = () => data.brackets.filter((b) => b.kind !== 'final').sort((a, b) => a.number - b.number);
const finalBracket = () => data.brackets.find((b) => b.kind === 'final');
const waitingTeams = () => data.teams.filter((t) => !t.bracketId).sort((a, b) => a.createdAt - b.createdAt);
const bracketLabel = (b) => b.kind === 'final' ? 'Final de campeones' : grupoBrackets().length > 1 ? `Cuadro ${b.number}` : 'Cuadro principal';

function resolved(b) { return resolve(b.seeds, b.results || {}); }

function toast(msg, bad = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.className = 'toast'), 3500);
}

async function run(fn, ok) {
  try { await fn(); if (ok) toast(ok); } catch (e) { console.error(e); toast(e.message || 'Error', true); }
}

function teamLabel(id, map, cls = '') {
  if (id === BYE) return `<span class="team bye ${cls}">— libre —</span>`;
  if (!id) return `<span class="team tbd ${cls}">por definir</span>`;
  const t = map[id];
  if (!t) return `<span class="team tbd ${cls}">(pareja eliminada)</span>`;
  return `<span class="team ${cls}"><b>${esc(t.name)}</b><small>${esc(t.player1)} · ${esc(t.player2)}</small></span>`;
}

// ---------- render ----------
function render() {
  document.title = data.config.name || 'Campeonato de Cuarenta';
  $('#title').textContent = data.config.name || 'Campeonato de Cuarenta';
  $('#status').innerHTML = statusLine();
  $('#demo').hidden = !store.demo;
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  const views = { cuadros: viewBrackets, inscribir: viewRegister, parejas: viewTeams, admin: viewAdmin };
  $('#view').innerHTML = (views[tab] || viewBrackets)();
}

function statusLine() {
  const n = data.teams.length;
  const champ = overallChampion();
  if (champ) return `🏆 Campeón: <b>${esc(teamById()[champ]?.name)}</b>`;
  if (!data.config.started) return `${n} pareja${n === 1 ? '' : 's'} inscrita${n === 1 ? '' : 's'} · El sorteo se hace el sábado`;
  const w = waitingTeams().length;
  return `En juego · ${n} parejas${w ? ` · ${w} esperando cuadro adicional` : ''}`;
}

function overallChampion() {
  const f = finalBracket();
  if (f) return resolved(f).champion;
  const g = grupoBrackets();
  if (g.length === 1 && !waitingTeams().length) return resolved(g[0]).champion;
  return null;
}

function viewBrackets() {
  const list = [...grupoBrackets(), ...(finalBracket() ? [finalBracket()] : [])];
  if (!list.length) {
    return `<section class="card center">
      <h2>Los cuadros aún no se han sorteado</h2>
      <p>Las partidas se sortean al azar cuando el administrador dé <b>Start</b> el sábado.</p>
      <p class="big">${data.teams.length}</p><p>parejas inscritas</p>
      <button class="primary" data-go="inscribir">Inscribir mi pareja</button>
    </section>`;
  }
  const map = teamById();
  const w = waitingTeams();
  let html = '';
  if (data.config.started && w.length) {
    html += `<section class="card note">⏳ ${w.length} pareja${w.length === 1 ? '' : 's'} inscrita${w.length === 1 ? '' : 's'} después del Start. ${w.length >= 2 ? 'El administrador generará un cuadro adicional.' : 'Se necesita al menos una pareja más para un cuadro adicional.'}</section>`;
  }
  const pending = [];
  for (const b of list) {
    const r = resolved(b);
    r.matches.filter((m) => m.ready).forEach((m) => pending.push({ b, r, m }));
  }
  if (pending.length) {
    html += `<section class="card"><h2>Partidas por jugar (${pending.length})</h2><div class="pending">`;
    html += pending.map(({ b, r, m }) => matchCard(b, r, m, map, `${bracketLabel(b)} · ${roundLabel(r, m)}`)).join('');
    html += `</div></section>`;
  }
  for (const b of list) html += bracketSection(b, map);
  return html;
}

function roundLabel(r, m) {
  const lbRounds = Math.max(0, ...r.matches.filter((x) => x.side === 'L').map((x) => x.round));
  return roundName(m.side, m.round, r.k, lbRounds);
}

function bracketSection(b, map) {
  const r = resolved(b);
  let html = `<section class="card bracket"><h2>${esc(bracketLabel(b))} <small>${b.seeds.length} parejas</small></h2>`;
  if (r.champion) html += `<div class="champ">🏆 Ganador: ${teamLabel(r.champion, map)}</div>`;
  if (b.seeds.length < 2) return html + `<p>Una sola pareja: pasa directo.</p></section>`;

  const byes = r.matches.filter((m) => m.side === 'W' && m.round === 1 && m.bye).map((m) => (m.a === BYE ? m.b : m.a));
  if (byes.length) html += `<p class="muted">Pasan directo a la ronda 2 (sorteo): ${byes.map((id) => esc(map[id]?.name)).join(', ')}</p>`;

  const sides = [['W', 'Cuadro de ganadores'], ['L', 'Cuadro de perdedores (una derrota)'], ['F', 'Final']];
  for (const [side, title] of sides) {
    const ms = r.matches.filter((m) => m.side === side && !(m.bye) && !m.notNeeded);
    if (!ms.length) continue;
    const rounds = [...new Set(ms.map((m) => m.round))].sort((a, b) => a - b);
    html += `<h3>${title}</h3><div class="rounds">`;
    for (const rd of rounds) {
      const rm = ms.filter((m) => m.round === rd);
      html += `<div class="round"><h4>${esc(roundLabel(r, rm[0]))}</h4>${rm.map((m) => matchCard(b, r, m, map)).join('')}</div>`;
    }
    html += `</div>`;
  }
  return html + `</section>`;
}

function matchCard(b, r, m, map, caption) {
  const admin = auth.isAdmin;
  const row = (id) => {
    const won = m.done && m.winner === id;
    const lost = m.done && m.loser === id;
    const clickable = admin && m.ready && id && id !== BYE;
    const inner = teamLabel(id, map);
    return clickable
      ? `<button class="row pick" data-win="${esc(id)}" data-b="${b.id}" data-m="${m.id}" title="Marcar como ganador">${inner}<span class="tag">ganó</span></button>`
      : `<div class="row ${won ? 'won' : ''} ${lost ? 'lost' : ''}">${inner}${won ? '<span class="tag">✔</span>' : ''}</div>`;
  };
  const undo = admin && m.done && r.canUndo(m.id) ? `<button class="link" data-undo="${m.id}" data-b="${b.id}">deshacer</button>` : '';
  return `<div class="match ${m.ready ? 'ready' : ''}">
    ${caption ? `<div class="cap">${esc(caption)}</div>` : ''}
    ${row(m.a)}${row(m.b)}
    ${undo ? `<div class="foot">${undo}</div>` : ''}
  </div>`;
}

function viewRegister() {
  if (data.config.registrationOpen === false) {
    return `<section class="card center"><h2>Inscripciones cerradas</h2><p>Consulta con el administrador del campeonato.</p></section>`;
  }
  const late = data.config.started;
  return `<section class="card form">
    <h2>Inscribir pareja</h2>
    ${late ? `<p class="note">El campeonato ya empezó. Tu pareja entrará en un <b>cuadro adicional</b> (también de eliminación doble) que el administrador genera con las parejas que se inscriban tarde.</p>` : `<p class="muted">Los cuadros se sortean al azar el sábado, cuando el administrador dé Start.</p>`}
    <form id="reg">
      <label>Nombre de la pareja<input name="name" maxlength="40" required placeholder="Ej. Los del Barrio"></label>
      <label>Jugador 1<input name="player1" maxlength="40" required></label>
      <label>Jugador 2<input name="player2" maxlength="40" required></label>
      <button class="primary" type="submit">Inscribir</button>
    </form>
  </section>`;
}

function teamStatus(t) {
  if (!t.bracketId) return data.config.started ? '<span class="pill wait">Esperando cuadro adicional</span>' : '<span class="pill wait">Inscrita</span>';
  const b = data.brackets.find((x) => x.id === t.bracketId);
  if (!b) return '';
  const r = resolved(b);
  const label = esc(bracketLabel(b));
  const champOverall = overallChampion();
  if (champOverall === t.id) return `<span class="pill champ">🏆 Campeón</span>`;
  if (r.champion === t.id) {
    const f = finalBracket();
    if (f && f.seeds.includes(t.id)) {
      const fr = resolved(f);
      const l = fr.losses[t.id];
      return `<span class="pill ${l >= 2 ? 'out' : 'live'}">Final de campeones · ${l >= 2 ? 'eliminada' : l + ' derrota' + (l === 1 ? '' : 's')}</span>`;
    }
    return `<span class="pill champ">Ganó ${label}</span>`;
  }
  const l = r.losses[t.id] || 0;
  if (l >= 2) return `<span class="pill out">Eliminada · ${label}</span>`;
  return `<span class="pill live">${label} · ${l} derrota${l === 1 ? '' : 's'}</span>`;
}

function viewTeams() {
  if (!data.teams.length) return `<section class="card center"><h2>Aún no hay parejas</h2><button class="primary" data-go="inscribir">Inscribir la primera</button></section>`;
  const teams = data.teams.slice().sort((a, b) => a.createdAt - b.createdAt);
  return `<section class="card"><h2>Parejas inscritas (${teams.length})</h2><ul class="teams">
    ${teams.map((t, i) => `<li><span class="num">${i + 1}</span>${teamLabel(t.id, { [t.id]: t })}${teamStatus(t)}
      ${auth.isAdmin && !t.bracketId ? `<button class="link danger" data-del="${t.id}">quitar</button>` : ''}</li>`).join('')}
  </ul></section>`;
}

function viewAdmin() {
  if (!auth.user) {
    return `<section class="card center"><h2>Administración</h2>
      <p>Solo los administradores pueden sortear cuadros y registrar resultados.</p>
      <button class="primary" id="login">${store.demo ? 'Entrar como admin (demo)' : 'Entrar con Google'}</button></section>`;
  }
  if (!auth.isAdmin) {
    return `<section class="card center"><h2>Sin permiso</h2><p>${esc(auth.user.email)} no es administrador. Pide a un administrador que te agregue.</p><button id="logout">Salir</button></section>`;
  }
  const w = waitingTeams();
  const g = grupoBrackets();
  const champs = g.map((b) => resolved(b).champion).filter(Boolean);
  const allDone = g.length >= 2 && champs.length === g.length;
  const canFinal = allDone && !finalBracket() && !w.length;
  const c = data.config;
  let html = `<section class="card"><h2>Administración <small>${esc(auth.user.email)} · <button class="link" id="logout">salir</button></small></h2>
    <label>Nombre del campeonato<input id="cname" value="${esc(c.name || '')}" maxlength="60"></label>
    <label class="check"><input type="checkbox" id="regopen" ${c.registrationOpen !== false ? 'checked' : ''}> Inscripciones abiertas</label>
  </section>`;

  html += `<section class="card"><h2>Sorteo</h2>`;
  if (!c.started) {
    html += `<p>${w.length} parejas inscritas. Al dar Start se sortean al azar en un cuadro de eliminación doble. Las inscripciones siguen abiertas para un cuadro adicional.</p>
      <button class="primary big-btn" id="start" ${w.length < 2 ? 'disabled' : ''}>▶ Start: sortear ${w.length} parejas</button>`;
  } else {
    html += `<p>${w.length} pareja${w.length === 1 ? '' : 's'} esperando cuadro adicional.</p>
      <button class="primary" id="extra" ${w.length < 2 ? 'disabled' : ''}>Sortear cuadro adicional (${w.length} parejas)</button>`;
    if (g.length >= 2) {
      html += `<p class="muted">Cuando todos los cuadros tengan ganador (y no haya parejas esperando), los ganadores juegan la <b>Final de campeones</b> en eliminación doble.</p>
        <button class="primary" id="final" ${canFinal ? '' : 'disabled'}>Sortear final de campeones (${champs.length} de ${g.length} listos)</button>`;
    }
  }
  html += `</section>`;

  const redo = data.brackets.filter((b) => !Object.keys(b.results || {}).length);
  if (redo.length) {
    html += `<section class="card"><h2>Corregir sorteo</h2><p class="muted">Un cuadro sin resultados se puede anular: sus parejas vuelven a la lista de espera.</p>
      ${redo.map((b) => `<button class="danger" data-delb="${b.id}">Anular ${esc(bracketLabel(b))}</button>`).join(' ')}</section>`;
  }

  if (!store.demo) {
    html += `<section class="card"><h2>Administradores</h2><ul id="admins" class="admins"><li class="muted">cargando…</li></ul>
      <form id="addadmin" class="inline"><input type="email" name="email" placeholder="correo@gmail.com" required><button>Agregar</button></form></section>`;
  } else {
    html += `<section class="card"><h2>Demo</h2><button id="seed">Agregar 10 parejas de prueba</button> <button class="danger" id="reset">Borrar todo</button></section>`;
  }
  return html;
}

async function loadAdmins() {
  const ul = $('#admins');
  if (!ul) return;
  try {
    const list = await store.listAdmins();
    ul.innerHTML = list.map((e) => `<li>${esc(e)} ${e !== auth.user.email.toLowerCase() ? `<button class="link danger" data-rmadmin="${esc(e)}">quitar</button>` : '(tú)'}</li>`).join('');
  } catch (e) { ul.innerHTML = `<li class="muted">${esc(e.message)}</li>`; }
}

// ---------- acciones ----------
function nextNumber() { return Math.max(0, ...grupoBrackets().map((b) => b.number)) + 1; }

document.addEventListener('click', async (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.tab) { tab = t.dataset.tab; location.hash = tab; render(); if (tab === 'admin') loadAdmins(); return; }
  if (t.dataset.go) { tab = t.dataset.go; location.hash = tab; render(); return; }
  if (t.id === 'login') return run(() => store.login());
  if (t.id === 'logout') return run(() => store.logout());
  if (t.dataset.win) {
    const name = teamById()[t.dataset.win]?.name;
    if (!confirm(`¿Confirmas que ganó "${name}"?`)) return;
    return run(() => store.setResult(t.dataset.b, t.dataset.m, t.dataset.win), 'Resultado guardado');
  }
  if (t.dataset.undo) {
    if (!confirm('¿Deshacer este resultado?')) return;
    return run(() => store.setResult(t.dataset.b, t.dataset.undo, null), 'Resultado borrado');
  }
  if (t.dataset.del) {
    if (!confirm('¿Quitar esta pareja?')) return;
    return run(() => store.deleteTeam(t.dataset.del), 'Pareja quitada');
  }
  if (t.dataset.delb) {
    if (!confirm('¿Anular este cuadro? Sus parejas vuelven a la lista de espera.')) return;
    const b = data.brackets.find((x) => x.id === t.dataset.delb);
    return run(async () => {
      await store.deleteBracket(b.id);
      if (b.kind !== 'final' && grupoBrackets().length <= 1) await store.updateConfig({ started: false });
    }, 'Cuadro anulado');
  }
  if (t.dataset.rmadmin) {
    if (!confirm(`¿Quitar a ${t.dataset.rmadmin} como administrador?`)) return;
    return run(async () => { await store.removeAdmin(t.dataset.rmadmin); loadAdmins(); }, 'Administrador quitado');
  }
  if (t.id === 'start' || t.id === 'extra') {
    const w = waitingTeams();
    if (!confirm(`Se sortearán ${w.length} parejas al azar en eliminación doble. ¿Continuar?`)) return;
    const seeds = shuffle(w.map((x) => x.id));
    return run(() => store.createBracket({ kind: 'grupo', number: nextNumber(), seeds }, seeds, t.id === 'start' ? { started: true } : null), 'Cuadro sorteado').then(() => { tab = 'cuadros'; location.hash = tab; render(); });
  }
  if (t.id === 'final') {
    const champs = grupoBrackets().map((b) => resolved(b).champion);
    if (!confirm(`Se sorteará la final de campeones con ${champs.length} parejas. ¿Continuar?`)) return;
    return run(() => store.createBracket({ kind: 'final', number: 999, seeds: shuffle(champs) }, []), 'Final sorteada');
  }
  if (t.id === 'seed') {
    const names = ['Los Ases', 'Caída y Limpia', 'Los Perros', 'Ronda Fija', 'El Cuarenta', 'Los Treinta', 'Mesa 7', 'Las Carta Alta', 'Los Socios', 'Barrio Sur'];
    return run(async () => { for (const n of names) await store.registerTeam({ name: n, player1: 'Jugador A', player2: 'Jugador B' }); }, '10 parejas agregadas');
  }
  if (t.id === 'reset') { if (confirm('¿Borrar todos los datos de la demo?')) return run(() => store.resetAll(), 'Demo reiniciada'); }
});

document.addEventListener('change', (e) => {
  if (e.target.id === 'regopen') run(() => store.updateConfig({ registrationOpen: e.target.checked }), e.target.checked ? 'Inscripciones abiertas' : 'Inscripciones cerradas');
  if (e.target.id === 'cname') run(() => store.updateConfig({ name: e.target.value.trim() || 'Campeonato de Cuarenta' }), 'Nombre guardado');
});

document.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'reg') {
    const v = Object.fromEntries(new FormData(f));
    for (const k of ['name', 'player1', 'player2']) v[k] = v[k].trim().slice(0, 40);
    if (data.teams.some((t) => t.name.toLowerCase() === v.name.toLowerCase())) return toast('Ya existe una pareja con ese nombre.', true);
    run(async () => { await store.registerTeam(v); f.reset(); tab = 'parejas'; location.hash = tab; render(); }, `¡Pareja "${v.name}" inscrita!`);
  }
  if (f.id === 'addadmin') run(async () => { await store.addAdmin(f.email.value); f.reset(); loadAdmins(); }, 'Administrador agregado');
});

window.addEventListener('hashchange', () => { tab = location.hash.slice(1) || 'cuadros'; render(); if (tab === 'admin') loadAdmins(); });

// ---------- inicio ----------
(async () => {
  try {
    store = await createStore();
  } catch (e) {
    $('#view').innerHTML = `<section class="card center"><h2>No se pudo conectar</h2><p>${esc(e.message)}</p></section>`;
    return;
  }
  store.subscribe((d) => {
    data = d;
    // No redibujar mientras alguien escribe en un formulario
    const a = document.activeElement;
    if (a && (a.tagName === 'INPUT') && a.type !== 'checkbox' && a.closest('#view')) { $('#status').innerHTML = statusLine(); return; }
    render();
  });
  store.onAuth((s) => { auth = s; render(); if (tab === 'admin') loadAdmins(); });
})();
