// Lógica de eliminación doble (sin dependencias, funciona en navegador y en Node).
// Un cuadro se guarda solo como: lista de parejas sorteadas (seeds) + resultados {matchId: teamId ganador}.
// Todo lo demás (quién juega con quién, byes, quién pasa a perdedores) se calcula aquí.

export const BYE = '__BYE__';

export function shuffle(arr, rnd = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Orden estándar de posiciones: los byes (seeds más altos) quedan repartidos y nunca se enfrentan entre sí.
function seedOrder(size) {
  let order = [1];
  while (order.length < size) {
    const m = order.length * 2;
    order = order.flatMap((s) => [s, m + 1 - s]);
  }
  return order;
}

// Estructura del cuadro para n parejas.
export function buildStructure(n) {
  const matches = [];
  if (n < 2) return { n, size: n, k: 0, matches, champSrc: n === 1 ? { seed: 1 } : null };
  let size = 1, k = 0;
  while (size < n) { size *= 2; k++; }
  const order = seedOrder(size);
  const add = (m) => { matches.push(m); return m.id; };

  // Ganadores
  const W = [];
  for (let r = 1; r <= k; r++) {
    const count = size / 2 ** r;
    W[r] = [];
    for (let i = 0; i < count; i++) {
      const src = r === 1
        ? [{ seed: order[2 * i] }, { seed: order[2 * i + 1] }]
        : [{ w: W[r - 1][2 * i] }, { w: W[r - 1][2 * i + 1] }];
      W[r].push(add({ id: `W${r}-${i + 1}`, side: 'W', round: r, src }));
    }
  }

  // Perdedores
  let lbChampSrc;
  if (k === 1) {
    lbChampSrc = { l: W[1][0] };
  } else {
    let lr = 1;
    let prev = [];
    for (let i = 0; i < size / 4; i++) {
      prev.push(add({ id: `L1-${i + 1}`, side: 'L', round: 1, src: [{ l: W[1][2 * i] }, { l: W[1][2 * i + 1] }] }));
    }
    for (let r = 2; r <= k; r++) {
      // Ronda en la que caen los perdedores de la ronda r de ganadores (orden alternado para evitar revanchas inmediatas)
      lr++;
      const drops = W[r].slice();
      if (r % 2 === 0) drops.reverse();
      prev = prev.map((p, i) => add({ id: `L${lr}-${i + 1}`, side: 'L', round: lr, src: [{ w: p }, { l: drops[i] }] }));
      if (r < k) {
        lr++;
        const next = [];
        for (let i = 0; i < prev.length / 2; i++) {
          next.push(add({ id: `L${lr}-${i + 1}`, side: 'L', round: lr, src: [{ w: prev[2 * i] }, { w: prev[2 * i + 1] }] }));
        }
        prev = next;
      }
    }
    lbChampSrc = { w: prev[0] };
  }

  add({ id: 'GF1', side: 'F', round: 1, src: [{ w: W[k][0] }, lbChampSrc] });
  add({ id: 'GF2', side: 'F', round: 2, src: [{ w: 'GF1' }, { l: 'GF1' }], reset: true });
  return { n, size, k, matches, champSrc: null };
}

// Calcula el estado de cada partida.
// seeds: array de teamId en el orden sorteado. results: {matchId: teamId}
export function resolve(seeds, results = {}) {
  const st = buildStructure(seeds.length);
  const byId = Object.fromEntries(st.matches.map((m) => [m.id, m]));
  const memo = {};

  const slot = (src) => {
    if (src.seed) return src.seed <= seeds.length ? seeds[src.seed - 1] : BYE;
    const s = state(src.w || src.l);
    return src.w ? s.winner : s.loser;
  };

  function state(id) {
    if (memo[id]) return memo[id];
    const m = byId[id];
    let a, b;
    if (m.reset) {
      // Final de reinicio: solo se juega si la pareja que viene de perdedores gana la primera final.
      const g = state('GF1');
      if (!g.done || g.winner !== g.b || g.a === BYE || g.b === BYE) {
        return (memo[id] = { ...m, a: null, b: null, winner: g.done ? g.winner : null, loser: null, done: g.done, notNeeded: g.done, bye: false, ready: false });
      }
      a = g.a; b = g.b;
    } else {
      a = slot(m.src[0]);
      b = slot(m.src[1]);
    }
    let s;
    if (a === BYE && b === BYE) s = { winner: BYE, loser: BYE, done: true, bye: true };
    else if (a === BYE && b) s = { winner: b, loser: BYE, done: true, bye: true };
    else if (b === BYE && a) s = { winner: a, loser: BYE, done: true, bye: true };
    else if (!a || !b) s = { winner: null, loser: null, done: false, bye: a === BYE || b === BYE };
    else {
      const r = results[id];
      if (r === a || r === b) s = { winner: r, loser: r === a ? b : a, done: true, bye: false };
      else s = { winner: null, loser: null, done: false, bye: false };
    }
    s.ready = !!(a && b && a !== BYE && b !== BYE && !s.done);
    return (memo[id] = { ...m, a, b, ...s });
  }

  const matches = st.matches.map((m) => state(m.id));
  let champion = null;
  if (st.champSrc) champion = seeds[0];
  else if (st.matches.length) {
    const gf2 = memo.GF2;
    champion = gf2.notNeeded ? memo.GF1.winner : gf2.done ? gf2.winner : null;
  }

  // Dependencias para saber si un resultado se puede deshacer
  const dependents = {};
  for (const m of st.matches) {
    for (const s of m.src) {
      const ref = s.w || s.l;
      if (ref) (dependents[ref] ||= []).push(m.id);
    }
  }

  const canUndo = (id) => {
    const m = memo[id];
    if (!m || !results[id] || m.bye) return false;
    return (dependents[id] || []).every((d) => !results[d] || memo[d].bye || memo[d].notNeeded);
  };

  // Derrotas por pareja (no cuentan los byes)
  const losses = {};
  for (const t of seeds) losses[t] = 0;
  for (const m of matches) if (m.done && !m.bye && !m.notNeeded && m.loser && m.loser !== BYE) losses[m.loser]++;

  return { ...st, matches, champion, canUndo, losses };
}

export function roundName(side, round, k, lbRounds) {
  if (side === 'F') return round === 1 ? 'Gran Final' : 'Final (desempate)';
  if (side === 'W') {
    const left = k - round;
    if (left === 0) return 'Final de ganadores';
    if (left === 1) return 'Semifinal de ganadores';
    return `Ganadores · Ronda ${round}`;
  }
  if (round === lbRounds) return 'Final de perdedores';
  return `Perdedores · Ronda ${round}`;
}
