// 观感检测：node dev/watch.mjs [场数] [style] [主队阵型] [客队阵型]（阵型如 442、352，默认 4-3-3）
// 统计"脱戏"画面（防守人就在球旁边却干等、带球人从站着的防守人身上穿过去、瞬移、人叠人）
// 以及节奏指标（球权转换、每次进攻多长、射门间隔、进攻手段的分布）
import { newMatch } from '../src/sim/flow.js';
import { step } from '../src/sim/engine.js';
import { CLUBS } from '../src/sim/teams.js';
import { engineForm } from '../src/mgr/data.js';
const FH = process.argv[4], FA = process.argv[5];
const withForm = (c, f) => (f ? { ...c, form: engineForm(f) } : c);

const N = +(process.argv[2] || 6), style = +(process.argv[3] || 1);
const add = (o, k, v = 1) => { o[k] = (o[k] || 0) + v; };
const T = { end: {}, wait: {}, ghost: {}, tele: {}, clip: {}, stat: {}, fin: {}, goalHow: {} };
let secs = 0, poss = 0, possShot = 0, shortPoss = 0, pingpong = 0, shots = 0, goals = 0, gapMax = 0, gapSum = 0, gapN = 0, deadSecs = 0, samples = [];
for (let i = 0; i < N; i++) {
  const M = newMatch({ home: withForm(CLUBS[i % 8], FH), away: withForm(CLUBS[(i + 3) % 8], FA), style, seed: 7000 + i * 13 });
  const prev = M.figs.map((p) => ({ x: p.x, z: p.z }));
  let snap = {}, waitN = 0, endT = M.time, endWhy = '', cutT = -9, lastPoss = M.poss, possT0 = 0, lastShotT = 0, recent = [], shotInPoss = false, waitFlag = false, ghostCd = {}, clipCd = {}, idle = new Map(), g = 0;
  const closeT = new Map();
  while (!M.done && g++ < 400000) {
    step(M);
    for (const e of M.events) {
      if (e.type === 'cut' || e.type === 'replay' || e.type === 'summary' || e.type === 'intro') cutT = M.time;
      if (e.type === 'shot') { shots++; shotInPoss = true; const gp = M.time - lastShotT; gapSum += gp; gapN++; gapMax = Math.max(gapMax, gp); lastShotT = M.time; }
      if (e.type === 'goal') goals++;
    }
    M.events.length = 0;
    const b = M.ball, live = M.live;
    if (live) secs += 1 / 60; else deadSecs += 1 / 60;
    // 瞬移
    for (let k = 0; k < M.figs.length; k++) {
      const p = M.figs[k], d = Math.hypot(p.x - prev[k].x, p.z - prev[k].z);
      if (d > 1.0 && M.time - cutT > 0.4) add(T.tele, M.ctx || '?');
      prev[k].x = p.x; prev[k].z = p.z;
    }
    if (!live) continue;
    // 球权转换
    if (M.poss !== lastPoss) {
      const dur = M.time - possT0;
      poss++; if (shotInPoss) possShot++; else if (dur < 3) shortPoss++;
      if (!shotInPoss) { const now = JSON.stringify(M.cnt); let why = '其他'; for (const k of ['badPass', 'intercept', 'steal', 'poke', 'offside', 'gkPunt', 'tackleTO', 'aerialLost', 'cleared']) if ((M.cnt[k] || 0) !== (snap[k] || 0)) { why = k; break; } add(T.end, why + (M.ctx && M.ctx !== 'open' ? '' : '')); }
      snap = { ...M.cnt };
      recent.push(M.time); recent = recent.filter((t) => M.time - t < 8);
      if (recent.length >= 3) { pingpong++; recent = []; }
      lastPoss = M.poss; possT0 = M.time; shotInPoss = false;
    }
    const att = M.teams[M.poss], def = M.teams[1 - M.poss];
    // 防守人就在球旁边却干等：球在地面上无人控制，防守人离球不到 1.5 米而且比任何进攻球员都近 1 米以上，最后却是进攻方拿到
    if (!b.owner && b.y < 0.7) {
      let da = 99; for (const q of att.players) da = Math.min(da, Math.hypot(q.x - b.x, q.z - b.z));
      for (const q of def.players) {
        if (q.role === 'GK' || q.stun > 0 || q.anim) continue;
        const d = Math.hypot(q.x - b.x, q.z - b.z), bv = Math.hypot(b.vx, b.vz);
        // 慢球：防守人离球不到 1.4 米却不去拿；快球：球几乎从他脚下穿过去
        const kind = bv < 9 && d < 1.4 && d < da - 1 ? '慢球' : d < 0.7 && da > 2 ? '穿脚' : null;
        if (kind) {
          waitN = (waitN || 0) + 1;
          if (kind === '穿脚' || waitN > 8) { waitFlag = { ctx: kind + ':' + M.ctx, who: q.name, t: M.time, d, seed: M.seed }; }
          break;
        }
      }
    } else if (b.owner) {
      waitN = 0;
      if (waitFlag && b.owner.team === att && M.time - waitFlag.t < 2.5) { add(T.wait, waitFlag.ctx || '?'); if (samples.length < 8) samples.push(`wait ${waitFlag.ctx} seed ${M.seed} t=${waitFlag.t.toFixed(1)} ${waitFlag.who} d=${waitFlag.d.toFixed(1)}`); }
      waitFlag = false;
      // 带球人从站着不动的防守人身边穿过去
      const c = b.owner;
      if (c.team && c.role !== 'GK' && c.speed > 4.5) for (const q of def.players) {
        if (q.role === 'GK' || q.stun > 0 || q.anim) { closeT.delete(q); continue; }
        const d = Math.hypot(q.x - c.x, q.z - c.z);
        if (d < 1.1) { const t = (closeT.get(q) || 0) + 1 / 60; closeT.set(q, t); if (t > 0.2 && !(ghostCd[q.id] > M.time)) { add(T.ghost, (M.time < (M.duelCd || 0) ? '过人后:' : q.jock ? '上抢人:' : q.speed < 1.5 ? '站着:' : '跑着:') + (M.ctx || '?')); ghostCd[q.id] = M.time + 2; } }
        else closeT.delete(q);
      }
    }
    // 人叠人
    if (M.tick % 6 === 0) for (let a = 0; a < 22; a++) for (let c2 = a + 1; c2 < 22; c2++) {
      const p = M.figs[a], q = M.figs[c2];
      if (Math.hypot(p.x - q.x, p.z - q.z) < 0.3) { const k = a * 100 + c2; if (!(clipCd[k] > M.time)) { add(T.clip, M.ctx || '?'); clipCd[k] = M.time + 2; } }
    }
    // 球附近的人站桩：离球 15 米内、被脚本控制却站着不动超过 2.5 秒
    if (M.tick % 6 === 0) for (const p of M.figs) {
      if (!p.team || p.role === 'GK' || b.owner === p) { idle.delete(p); continue; }
      if (p.speed < 0.25 && !p.anim && p.stun <= 0 && Math.hypot(p.x - b.x, p.z - b.z) < 15) {
        const t = (idle.get(p) || 0) + 0.1; idle.set(p, t);
        if (t > 2.5 && t < 2.65) add(T.stat, (p.scripted ? 'S:' : 'F:') + (M.ctx || '?'));
      } else idle.delete(p);
    }
  }
  for (const k in M.cnt) if (/^(move_|counter_|corner_|fkCross_|fk_|combo_)/.test(k)) add(T.fin, k, M.cnt[k]);
  for (const gl of M.goals) add(T.goalHow, gl.classic ? '名场面' : (gl.how || '?'));
}
const per = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, +(v / N).toFixed(1)]));
const tot = (o) => (Object.values(o).reduce((a, b) => a + b, 0) / N).toFixed(1);
console.log(`每场：实况 ${(secs / N).toFixed(0)}s，死球/过场 ${(deadSecs / N).toFixed(0)}s，进球 ${(goals / N).toFixed(1)}，射门 ${(shots / N).toFixed(1)}，射门间隔平均 ${(gapSum / gapN).toFixed(0)}s 最长 ${gapMax.toFixed(0)}s`);
console.log(`球权：每场易手 ${(poss / N).toFixed(1)} 次，其中以射门结束 ${(possShot / N).toFixed(1)}，3 秒内就丢 ${(shortPoss / N).toFixed(1)}，8 秒内连续三次易手 ${(pingpong / N).toFixed(1)}`);
console.log(`没射门就丢球 ${tot(T.end)}/场`, JSON.stringify(per(T.end)));
console.log(`防守人干等 ${tot(T.wait)}/场`, JSON.stringify(per(T.wait)));
console.log(`穿人而过 ${tot(T.ghost)}/场`, JSON.stringify(per(T.ghost)));
console.log(`瞬移 ${tot(T.tele)}/场`, JSON.stringify(per(T.tele)));
console.log(`人叠人 ${tot(T.clip)}/场`, JSON.stringify(per(T.clip)));
console.log(`站桩 ${tot(T.stat)}/场`, JSON.stringify(per(T.stat)));
console.log('进攻手段/场', JSON.stringify(per(T.fin)));
console.log(samples.join('\n'));
