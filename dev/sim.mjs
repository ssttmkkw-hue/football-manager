// 无头模拟：node dev/sim.mjs [场数] ；node dev/sim.mjs classics 逐个强制上演名场面
import { newMatch } from '../src/sim/flow.js';
import { step } from '../src/sim/engine.js';
import { CLUBS } from '../src/sim/teams.js';
import { CLASSICS } from '../src/sim/classics.js';

function run(opts, hook) {
  const M = newMatch(opts);
  let guard = 0;
  const ev = {};
  while (!M.done && guard++ < 400000) {
    step(M);
    for (const e of M.events) { ev[e.type] = (ev[e.type] || 0) + 1; if (hook) hook(M, e); }
    M.events.length = 0;
    for (let i = 0; i < M.frame.length; i++) if (!Number.isFinite(M.frame[i])) throw new Error('NaN in frame @' + i + ' tick ' + M.tick);
  }
  if (!M.done) throw new Error('match did not finish, tick ' + M.tick + ' clock ' + M.clock);
  return { M, ev };
}

const arg = process.argv[2];
if (arg === 'classics') {
  for (const c of CLASSICS) {
    for (const win of [true, false]) {
      let res = [], n = 0, t0 = 0, dur = [];
      for (let seed = 1; seed <= 6; seed++) {
        const M = newMatch({ home: CLUBS[seed % 8], away: CLUBS[(seed + 3) % 8], style: 1, seed: seed * 977 });
        M.forceWin = win; M.classicCd = 99;
        let guard = 0, got = null, start = 0;
        M.queue.push(c.key);
        while (!M.done && guard++ < 60000 && !got) {
          step(M);
          for (const e of M.events) {
            if (e.type === 'classicStart') start = M.tick;
            if (e.type === 'classicEnd') { got = M.goals.length ? 'goal' : 'miss'; dur.push(((M.tick - start) / 60).toFixed(1)); }
          }
          M.events.length = 0;
          for (let i = 0; i < M.frame.length; i++) if (!Number.isFinite(M.frame[i])) throw new Error('NaN ' + c.key);
        }
        res.push(got || 'TIMEOUT');
      }
      console.log(c.key.padEnd(14), win ? 'win ' : 'fail', res.join(' '), '| secs', dur.join(' '));
    }
  }
} else {
  const N = +(arg || 10);
  let goals = 0, cls = 0, clsTry = 0, ticks = 0, shots = 0;
  const cnt = {};
  const hist = {};
  for (let i = 0; i < N; i++) {
    const { M, ev } = run({ home: CLUBS[i % 8], away: CLUBS[(i + 1 + (i >> 3)) % 8], style: +(process.argv[3] || 1), seed: 1000 + i });
    const g = M.score[0] + M.score[1];
    goals += g; ticks += M.tick; shots += M.stats[0].shots + M.stats[1].shots;
    cls += M.goals.filter((x) => x.classic).length; clsTry += ev.classicStart || 0;
    hist[g] = (hist[g] || 0) + 1;
    for (const k in M.cnt) cnt[k] = (cnt[k] || 0) + M.cnt[k];
    console.log(`#${i} ${M.teams[0].short} ${M.score[0]}-${M.score[1]} ${M.teams[1].short}  shots ${M.stats[0].shots}/${M.stats[1].shots} pass ${M.stats[0].passes}/${M.stats[1].passes} real ${(M.tick / 60).toFixed(0)}s  classics ${M.goals.filter((x) => x.classic).map((x) => x.classic).join(',')}`);
  }
  console.log(`avg goals ${(goals / N).toFixed(2)}  avg shots ${(shots / N).toFixed(1)}  classic goals/match ${(cls / N).toFixed(2)} (tries ${(clsTry / N).toFixed(2)})  avg real secs ${(ticks / N / 60).toFixed(0)}`);
  console.log('goal hist', hist);
  console.log('per match', Object.fromEntries(Object.entries(cnt).map(([k, v]) => [k, +(v / N).toFixed(1)])));
}
