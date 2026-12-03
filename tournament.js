// Formato: fase de grupos (todos contra todos, pasa 1) + fase final de eliminación simple.
// Sin dependencias: funciona en el navegador y en Node.

export const BYE = '__BYE__';
export const MAX_SCORE = 40;

export function shuffle(arr, rnd = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const gameKey = (a, b) => [a, b].sort().join('__');

export function validScore(s) {
  return Number.isInteger(s) && s >= 0 && s <= MAX_SCORE;
}

// Reparte parejas en grupos de 4. Las que sobran (1 a 3) quedan en un último grupo incompleto.
export function chunkGroups(teamIds, size = 4) {
  const out = [];
  for (let i = 0; i < teamIds.length; i += size) out.push(teamIds.slice(i, i + size));
  return out;
}

// Calendario todos contra todos (método del círculo), agrupado por fecha.
export function roundRobin(teamIds) {
  const ids = teamIds.slice();
  if (ids.length < 2) return [];
  if (ids.length % 2) ids.push(null);
  const n = ids.length;
  const rounds = [];
  let arr = ids.slice();
  for (let r = 0; r < n - 1; r++) {
    const games = [];
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i], b = arr[n - 1 - i];
      if (a && b) games.push([a, b]);
    }
    rounds.push(games);
    arr = [arr[0], arr[n - 1], ...arr.slice(1, n - 1)];
  }
  return rounds;
}

// Tabla de un grupo. results: {gameKey: {teamId: score, teamId: score}}
export function groupTable(teamIds, results = {}, tiebreak = null) {
  const rows = Object.fromEntries(teamIds.map((id) => [id, { id, played: 0, won: 0, lost: 0, pf: 0, pa: 0, diff: 0 }]));
  const rounds = roundRobin(teamIds).map((games, ri) => games.map(([a, b]) => {
    const key = gameKey(a, b);
    const r = results[key];
    const score = r && validScore(r[a]) && validScore(r[b]) && r[a] !== r[b] ? { [a]: r[a], [b]: r[b] } : null;
    return { key, a, b, round: ri + 1, score, winner: score ? (score[a] > score[b] ? a : b) : null };
  }));
  const games = rounds.flat();
  for (const g of games) {
    if (!g.score) continue;
    for (const [me, op] of [[g.a, g.b], [g.b, g.a]]) {
      const row = rows[me];
      row.played++; row.pf += g.score[me]; row.pa += g.score[op];
      if (g.winner === me) row.won++; else row.lost++;
    }
  }
  const table = Object.values(rows).map((r) => ({ ...r, diff: r.pf - r.pa }));
  table.sort((x, y) => y.won - x.won || y.diff - x.diff || y.pf - x.pf);
  const complete = teamIds.length >= 2 && games.every((g) => g.score);
  let winner = null, tied = [];
  if (complete) {
    const top = table[0];
    tied = table.filter((r) => r.won === top.won && r.diff === top.diff && r.pf === top.pf).map((r) => r.id);
    if (tied.length === 1) { winner = top.id; tied = []; }
    else if (tiebreak && tied.includes(tiebreak)) winner = tiebreak;
  }
  return { table, rounds, games, complete, winner, tied, pending: games.filter((g) => !g.score).length };
}

function seedOrder(size) {
  let order = [1];
  while (order.length < size) {
    const m = order.length * 2;
    order = order.flatMap((s) => [s, m + 1 - s]);
  }
  return order;
}

export function koRoundName(matchesInRound) {
  return { 1: 'Final', 2: 'Semifinales', 4: 'Cuartos de final', 8: 'Octavos de final' }[matchesInRound] || `Ronda de ${matchesInRound * 2}`;
}

// Fase final de eliminación simple. seeds: teamIds sorteados. results: {matchId: {teamId: score, ...}}
export function knockout(seeds, results = {}) {
  const n = seeds.length;
  if (n === 0) return { rounds: [], champion: null, canUndo: () => false };
  if (n === 1) return { rounds: [], champion: seeds[0], canUndo: () => false };
  let size = 1;
  while (size < n) size *= 2;
  const order = seedOrder(size);
  const rounds = [];
  let prev = null;
  for (let r = 1; size / 2 ** r >= 1; r++) {
    const count = size / 2 ** r;
    const cur = [];
    for (let i = 0; i < count; i++) {
      let a, b;
      if (r === 1) {
        const sa = order[2 * i], sb = order[2 * i + 1];
        a = sa <= n ? seeds[sa - 1] : BYE;
        b = sb <= n ? seeds[sb - 1] : BYE;
      } else {
        a = prev[2 * i].winner;
        b = prev[2 * i + 1].winner;
      }
      const id = `K${r}-${i + 1}`;
      const m = { id, round: r, a, b, score: null, winner: null, bye: false, ready: false };
      if (a === BYE && b === BYE) Object.assign(m, { winner: BYE, bye: true });
      else if (a === BYE && b) Object.assign(m, { winner: b, bye: true });
      else if (b === BYE && a) Object.assign(m, { winner: a, bye: true });
      else if (a && b) {
        const s = results[id];
        if (s && validScore(s[a]) && validScore(s[b]) && s[a] !== s[b]) {
          m.score = { [a]: s[a], [b]: s[b] };
          m.winner = s[a] > s[b] ? a : b;
        } else m.ready = true;
      }
      cur.push(m);
    }
    rounds.push(cur);
    prev = cur;
  }
  const champion = rounds[rounds.length - 1][0].winner;
  const byId = Object.fromEntries(rounds.flat().map((m) => [m.id, m]));
  const canUndo = (id) => {
    const m = byId[id];
    if (!m || !m.score) return false;
    const next = byId[`K${m.round + 1}-${Math.ceil(Number(id.split('-')[1]) / 2)}`];
    return !next || !next.score;
  };
  return { rounds, champion: champion === BYE ? null : champion, canUndo };
}
