// 战术统计：node dev/tactics.mjs [场数] [模式 mixed|gap|even] [style]
// 看强弱两队的控球率/传球/反击/越位/红黄牌，以及阵型高度（进攻时后卫线压到哪、边后卫有没有套上去、弱队防线多深）
import { newMatch } from '../src/sim/flow.js';
import { step, axOf } from '../src/sim/engine.js';
import { CLUBS } from '../src/sim/teams.js';

const N = +(process.argv[2] || 12), mode = process.argv[3] || 'mixed', style = +(process.argv[4] || 1);
const ovr = (c) => (c.rating.att + c.rating.mid * 1.2 + c.rating.def) / 3.2;
const dbg = {};
const order = CLUBS.map((c, i) => i).sort((a, b) => ovr(CLUBS[b]) - ovr(CLUBS[a]));
const pairs = [];
for (let i = 0; i < N; i++) {
  let h, a;
  if (mode === 'gap') { h = order[i % 3]; a = order[7 - ((i >> 1) % 3)]; if (i % 2) [h, a] = [a, h]; }      // 前三 vs 后三
  else if (mode === 'even') { h = order[(i * 2) % 8]; a = order[(i * 2 + 1) % 8]; }
  else { h = i % 8; a = (i + 1 + (i >> 3)) % 8; }
  pairs.push([h, a]);
}
const mk = () => ({ fb3: 0, fb3N: 0, n: 0, poss: 0, pass: 0, shots: 0, goals: 0, off: 0, fouls: 0, yel: 0, red: 0, counter: 0, cbAx: 0, cbN: 0, fbAx: 0, fbN: 0, fbHigh: 0, dlAx: 0, dlN: 0, opt: 0, opt2: 0, optN: 0, win: 0 });
const S = { strong: mk(), weak: mk() };
const cnt = {};
let goals = 0, secs = 0, draws = 0, reds = 0;
const hist = {};
for (let i = 0; i < N; i++) {
  const [h, a] = pairs[i];
  const M = newMatch({ home: CLUBS[h], away: CLUBS[a], style, seed: 4200 + i * 7 });
  const sIdx = ovr(CLUBS[h]) >= ovr(CLUBS[a]) ? 0 : 1;
  const acc = [mk(), mk()];
  let g = 0;
  while (!M.done && g++ < 500000) {
    step(M);
    M.events.length = 0;
    if (!M.live || M.tick % 6) continue;
    const b = M.ball;
    for (const t of M.teams) {
      const A = acc[t.id], bax = b.x * t.dir, att = M.poss === t.id;
      const on = (p) => !p.off;
      if (att && bax > 12) {
        for (const k of [2, 3]) if (on(t.players[k])) { A.cbAx += axOf(t.players[k]); A.cbN++; }
        const sd = b.z * t.dir < 0 ? 1 : 4, fb = t.players[sd];
        if (on(fb) && Math.abs(b.z) > 6) { A.fbAx += axOf(fb) - bax; A.fbN++; if (axOf(fb) > bax - 2) A.fbHigh++; }
        if (on(fb) && bax > 22) { A.fb3N++; if (axOf(fb) > 20) A.fb3++; }
      }
      if (!att && bax > -15 && bax < 15) { for (const k of [1, 2, 3, 4]) if (on(t.players[k])) { A.dlAx += axOf(t.players[k]); A.dlN++; } }
    }
  }
  if (!M.done) throw new Error('match did not finish');
  const tot = M.stats[0].possTicks + M.stats[1].possTicks;
  for (const t of M.teams) {
    const k = t.id === sIdx ? 'strong' : 'weak', s = S[k], st = M.stats[t.id], A = acc[t.id], tc = (M.tc && M.tc[t.id]) || {};
    s.n++; s.poss += st.possTicks / tot; s.pass += st.passes; s.shots += st.shots; s.goals += M.score[t.id]; s.off += st.offsides; s.fouls += st.fouls;
    s.yel += st.yellow || 0; s.red += st.red || 0; s.counter += st.counters || 0;
    s.opt += tc.opt || 0; s.opt2 += tc.opt2 || 0; s.optN += tc.optN || 0;
    for (const f of ['cbAx', 'cbN', 'fbAx', 'fbN', 'fbHigh', 'dlAx', 'dlN', 'fb3', 'fb3N']) s[f] += A[f];
    if (M.score[t.id] > M.score[1 - t.id]) s.win++;
  }
  if (M.score[0] === M.score[1]) draws++;
  const gg = M.score[0] + M.score[1]; goals += gg; hist[gg] = (hist[gg] || 0) + 1; secs += M.tick / 60;
  reds += (M.stats[0].red || 0) + (M.stats[1].red || 0);
  for (const k in M.cnt) cnt[k] = (cnt[k] || 0) + M.cnt[k];
  for (const k in M.cnt) if (k.startsWith('dbg_')) dbg[k] = (dbg[k] || 0) + M.cnt[k];
  const sp = (t) => `${(M.stats[t].possTicks / tot * 100).toFixed(0)}%`;
  console.log(`#${i} ${M.teams[0].short}(${ovr(CLUBS[h]).toFixed(0)}) ${M.score[0]}-${M.score[1]} ${M.teams[1].short}(${ovr(CLUBS[a]).toFixed(0)})  控球 ${sp(0)}/${sp(1)} 传球 ${M.stats[0].passes}/${M.stats[1].passes} 射门 ${M.stats[0].shots}/${M.stats[1].shots} 越位 ${M.stats[0].offsides}/${M.stats[1].offsides} 黄 ${M.stats[0].yellow || 0}/${M.stats[1].yellow || 0} 红 ${M.stats[0].red || 0}/${M.stats[1].red || 0}`);
}
const f1 = (x) => x.toFixed(1);
for (const k of ['strong', 'weak']) {
  const s = S[k], n = s.n;
  console.log(`${k === 'strong' ? '强队' : '弱队'}：控球 ${(s.poss / n * 100).toFixed(1)}%  传球 ${f1(s.pass / n)}  射门 ${f1(s.shots / n)}  进球 ${(s.goals / n).toFixed(2)}  胜 ${s.win}/${n}  反击 ${f1(s.counter / n)}  越位 ${f1(s.off / n)}  犯规 ${f1(s.fouls / n)}  黄 ${f1(s.yel / n)}  红 ${(s.red / n).toFixed(2)}`);
  console.log(`      进攻时中卫 ax ${f1(s.cbAx / (s.cbN || 1))}（0=中线）  球侧边后卫相对球 ${f1(s.fbAx / (s.fbN || 1))} m，压到球前的比例 ${(s.fbHigh / (s.fbN || 1) * 100).toFixed(0)}%，球在前场时进入前场 30 米的比例 ${(s.fb3 / (s.fb3N || 1) * 100).toFixed(0)}%  防守时后卫线 ax ${f1(s.dlAx / (s.dlN || 1))}  出球选择 平均 ${(s.opt / (s.optN || 1)).toFixed(2)} 个，≥2 个 ${(s.opt2 / (s.optN || 1) * 100).toFixed(0)}%`);
}
console.log(`场均进球 ${(goals / N).toFixed(2)}  平局 ${draws}/${N}  红牌场均 ${(reds / N).toFixed(2)}  实况 ${(secs / N).toFixed(0)}s  比分分布`, hist);
const keys = ['counter', 'offside', 'pass', 'runPass', 'lofted', 'oneTouch', 'intercept', 'badPass', 'steal', 'duel', 'duelFoul', 'takeOn'];
const show = Object.fromEntries(Object.entries(cnt).filter(([k]) => keys.includes(k) || /^(counter_|combo_|move_|card_|ctr_|build|box_|pen|long|over)/.test(k)).map(([k, v]) => [k, +(v / N).toFixed(1)]));
console.log('每场', JSON.stringify(show));

if (Object.keys(dbg).length) console.log('dbg/场', JSON.stringify(Object.fromEntries(Object.entries(dbg).sort().map(([k, v]) => [k.slice(4), +(v / N).toFixed(1)]))));
