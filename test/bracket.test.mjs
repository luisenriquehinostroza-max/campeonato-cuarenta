import { resolve, shuffle, BYE } from '../bracket.js';
let fails = 0;
for (let n = 1; n <= 64; n++) for (let trial = 0; trial < 30; trial++) {
  const seeds = shuffle(Array.from({ length: n }, (_, i) => 't' + i));
  const results = {};
  let r, guard = 0, played = 0;
  while (true) {
    r = resolve(seeds, results);
    const ready = r.matches.filter(m => m.ready);
    if (!ready.length) break;
    const m = ready[Math.floor(Math.random() * ready.length)];
    if (m.a === m.b) { console.log('same team', n, m.id); fails++; }
    results[m.id] = Math.random() < 0.5 ? m.a : m.b; played++;
    if (++guard > 1000) { console.log('loop', n); fails++; break; }
  }
  const champ = r.champion;
  if (!champ || champ === BYE) { console.log('no champ', n); fails++; continue; }
  for (const t of seeds) {
    const l = r.losses[t];
    if (t === champ ? l > 1 : l !== 2) { if (n > 1) { console.log('bad losses', n, t, l, champ); fails++; } }
  }
  if (n > 1 && (played < 2 * n - 2 || played > 2 * n - 1)) { console.log('games', n, played); fails++; }
}
console.log('fallos', fails); if (fails) process.exit(1);
