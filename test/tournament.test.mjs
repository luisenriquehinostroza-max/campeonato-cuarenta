import { roundRobin, groupTable, knockout, chunkGroups, gameKey, shuffle } from '../tournament.js';
let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.log('FALLO:', msg); } };

for (const n of [2, 3, 4, 5]) {
  const ids = Array.from({ length: n }, (_, i) => 't' + i);
  const games = roundRobin(ids).flat();
  ok(games.length === n * (n - 1) / 2, `round robin ${n}`);
  ok(new Set(games.map(([a, b]) => gameKey(a, b))).size === games.length, `sin repetidos ${n}`);
  const res = {};
  for (const [a, b] of games) res[gameKey(a, b)] = { [a]: 40, [b]: Math.floor(Math.random() * 40) };
  const t = groupTable(ids, res);
  ok(t.complete && (t.winner || t.tied.length > 1), `ganador o empate ${n}`);
}
// empate y desempate del admin
const ids = ['a', 'b', 'c'];
const res = { [gameKey('a', 'b')]: { a: 40, b: 10 }, [gameKey('b', 'c')]: { b: 40, c: 10 }, [gameKey('a', 'c')]: { c: 40, a: 10 } };
let t = groupTable(ids, res);
ok(!t.winner && t.tied.length === 3, 'triple empate');
t = groupTable(ids, res, 'b');
ok(t.winner === 'b', 'desempate admin');
// puntajes inválidos se ignoran
ok(!groupTable(['a', 'b'], { [gameKey('a', 'b')]: { a: 41, b: 0 } }).complete, '41 inválido');
ok(!groupTable(['a', 'b'], { [gameKey('a', 'b')]: { a: 20, b: 20 } }).complete, 'empate en juego inválido');
// grupos
ok(JSON.stringify(chunkGroups([1,2,3,4,5,6,7,8,9,10]).map(g => g.length)) === '[4,4,2]', 'chunk');
// fase final
for (let n = 1; n <= 16; n++) {
  const seeds = shuffle(Array.from({ length: n }, (_, i) => 'g' + i));
  const r = {};
  let k, played = 0;
  for (let guard = 0; guard < 100; guard++) {
    k = knockout(seeds, r);
    const ready = k.rounds.flat().filter(m => m.ready);
    if (!ready.length) break;
    for (const m of ready) { r[m.id] = { [m.a]: 40, [m.b]: 12 }; played++; }
  }
  ok(k.champion && seeds.includes(k.champion), `campeón ko ${n}`);
  ok(played === Math.max(0, n - 1), `juegos ko ${n}: ${played}`);
}
console.log('fallos', fails); if (fails) process.exit(1);
