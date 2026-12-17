// 反击：断球之后的一整段由守转攻。线路是设计好的，不是"随便往前踢"——
//   第一脚出球   后卫断下球不自己带，马上交给身前转过身来的中场 / 回撤的前锋
//   through     直塞身后：前锋压着最后一名后卫的肩膀横向跑，出球的一瞬间加速，球传到防线身后的空当
//   switch      长传转移：一脚斜长传找弱侧无人盯防的边锋，边锋沿边路推进，中锋前点、另一人后点包抄
//   relay       三人接力：直传回撤的中锋 → 中锋背身回做 → 中场迎球一脚直塞 → 边锋第三人前插
//   drive       持球推进：带球人从中路长驱直入，两翼队友拉开，把回防的人扯开之后分球（二打一 / 三打二）
// 每条线路都可能被战术犯规拦下（黄牌）、被判越位、被门将出击没收、被回追的后卫铲掉，
// 或者单刀时被最后一名防守人放倒（红牌 / 点球）
import { clamp, lerp, d2 } from './util.js';
import { A, axOf, azOf, other, outfield, nearest, say, go, wait, until, pass, carry } from './engine.js';
import { roll, pickW, finish, crossAndStrike, carryBeat, badPass, gkGather, clearSpot, chase, laneOf, foulOn, lastDitch, breakaway } from './plays.js';

const FAIL_1V1 = [['hold', 5], ['wide', 2.2], ['post', 1.5], ['save', 2.6]];
const FAIL_AIR = [['hold', 3], ['save', 2.5], ['wide', 2.5], ['over', 2.5], ['post', 1.2]];
const bump = (M, k) => { M.cnt[k] = (M.cnt[k] || 0) + 1; };
const uniq = (list) => [...new Set(list)];
const openAt = (M, team, pt) => { let d = 9; for (const o of other(M, team).players) if (o.role !== 'GK') d = Math.min(d, d2(o, pt)); return d; };
const pressOn = (M, p) => { let d = 99; for (const o of other(M, p.team).players) if (o.role !== 'GK') d = Math.min(d, d2(o, p)); return d; };

// 被过掉 / 刚丢球的人从身后把带球人拉倒：战术犯规
function* tacticalFoul(M, c, f) {
  bump(M, 'ctr_foul');
  go(c, { x: clamp(c.x + c.team.dir * 9, -50, 50), z: c.z }, 7.6);
  yield* wait(M, 0.22);
  say(M, M.pick([`${c.name}要启动了——${f.name}从身后一把把他拉倒！`, `${f.name}眼看追不上，直接把${c.name}放倒，不让这次反击打起来。`]));
  yield* foulOn(M, c, f);
  return { type: 'foul', kind: 'tactical', at: { x: c.x, z: c.z }, victim: c, by: f };
}

// 二打一：带球人把最后一名后卫吸引过来，横传给身边插上的队友推射
function* squareTap(M, team, c, q) {
  const opp = other(M, team), g = team.dir;
  const sg = Math.sign(azOf(q) - azOf(c)) || 1, cz = clamp(azOf(c) * 0.5, -8, 8);
  say(M, `${team.short}的反击打成了二打一！`, 1);
  go(q, A(team, 40.5, clamp(cz + sg * 9, -15, 15)), 8.5);
  yield* carry(M, c, A(team, clamp(axOf(c) + 12, 31, 37), cz), 7.8, 2.6);
  const d = nearest(outfield(opp), c);
  if (d) { d.jock = true; go(d, { x: c.x + g * 1.6, z: c.z }, 7.6); }
  const spot = A(team, 42, clamp(cz + sg * 8.5, -13, 13));
  if (M.chance(0.13)) return yield* badPass(M, c, q, spot);
  say(M, '横传！');
  yield* pass(M, c, q, { to: spot, speed: 17 });
  const out = roll(M, team, 0.45, FAIL_1V1);
  const r = yield* finish(M, q, { outcome: out, anim: 'kick', speed: 24, apex: 0.1 });
  r.how = r.how || 'counter';
  return r;
}

// 身后球传出去那一下：前锋先压着防线横向跑，出球的瞬间再启动；启动早了就是越位。
// 返回 { type: 'offside' } / 'go'（可以传了）
function* timedRun(M, team, r, spot, from) {
  const line = M.offAx;
  go(r, A(team, Math.min(line - 0.4, axOf(r) + 5), lerp(azOf(r), spot.z * team.dir, 0.35)), 6.2);
  yield* wait(M, M.rnd(0.4, 0.7));
  const early = M.forceCounter === 'offside' || M.chance(0.1 + (line < 16 ? 0.08 : 0));
  if (early) {
    r.acc = 30; go(r, spot, 8.7);
    yield* until(M, () => axOf(r) > M.offAx + 1.2, M.forceCounter === 'offside' ? 3 : 0.9);
    if (axOf(r) > M.offAx + 0.9) {
      say(M, `${from.name}送出身后球——`);
      yield* pass(M, from, r, { to: spot, speed: 19, noWait: true, lofted: d2(from, spot) > 30 });
      yield* wait(M, 0.55);
      r.acc = 0;
      bump(M, 'ctr_offside');
      return { type: 'offside', who: r };
    }
  }
  r.acc = 30; go(r, spot, 8.7);
  return 'go';
}

function* viaThrough(M, team, c, runners) {
  const opp = other(M, team), gk = opp.gk, line = M.offAx;
  // 接球的人和落点：前锋身前二十米左右、最空的那条通道（中卫和边后卫之间 / 防线身后）。
  // 防线压得高时落点就在防线身后；防线退得快时落点在防线身前，让前锋带着速度去冲击它
  let r = null, cs = null;
  for (const q of runners) {
    if (q.role !== 'FW' && axOf(q) < axOf(c) + 4) continue;
    const lo = clamp(Math.max(axOf(q) + 14, axOf(c) + 12, Math.min(line + 6, axOf(q) + 22)), 4, 40);
    const s = clearSpot(M, team, c, lo, Math.min(lo + 7, 44), clamp(azOf(q) * 0.8, -22, 22), 8, 14, 3.6);
    if (s && d2(q, s.pt) < 36 && (!cs || s.open + Math.min(s.lane, 3) > cs.open + Math.min(cs.lane, 3))) { cs = s; r = q; }
  }
  if (!r || cs.open < 3 || cs.lane < -0.3) return null;
  const spot = cs.pt, behind = spot.x * team.dir > line + 2;
  go(c, { x: clamp(c.x + team.dir * 7, -50, 50), z: c.z }, 7.2);       // 带两步把身前的人吸引过来
  if ((behind && axOf(r) > line - 14) || M.forceCounter === 'offside') {
    const t = yield* timedRun(M, team, r, spot, c);
    if (t !== 'go') return t;
  } else { r.acc = 30; go(r, spot, 8.7); yield* wait(M, M.rnd(0.3, 0.55)); }
  const x = M.r(), far = d2(c, spot) > 30;
  if (x < 0.12) {
    say(M, `${c.name}的直塞力量大了——`);
    chase(M, team, spot);
    yield* pass(M, c, r, { to: { x: lerp(spot.x, gk.x, 0.72), z: lerp(spot.z, gk.z, 0.6) }, speed: 21, noWait: true });
    yield* gkGather(M, gk, false);
    r.acc = 0;
    say(M, `${gk.name}果断出击，把球没收。`);
    return { type: 'hold', how: 'claimed' };
  }
  if (x < 0.21) { r.acc = 0; say(M, `${c.name}想打身后，被识破了。`); return yield* badPass(M, c, r, spot); }
  say(M, behind ? M.pick([`${c.name}一脚直塞打到${opp.short}防线身后，${r.name}反越位成功！`, `身后球！${r.name}压着最后一名后卫启动，${c.name}的传球恰到好处！`])
    : M.pick([`${c.name}把球送到${r.name}身前的空当里，${r.name}全速冲了上去！`, `${c.name}一脚长传找到通道里的${r.name}，${opp.short}的后卫只能掉头回追！`]), 1);
  chase(M, team, spot, 2);
  yield* pass(M, c, r, { to: spot, speed: 19.5, ease: 0.12, lofted: far });
  r.acc = 0;
  bump(M, 'counter_through');
  return yield* breakaway(M, team, r, 0.36, 0.16);
}

function* viaSwitch(M, team, c, w, runners) {
  const sg = w.n === 8 ? -1 : w.n === 10 ? 1 : azOf(w) >= 0 ? 1 : -1;
  const ta = clamp(Math.max(axOf(w) + 8, axOf(c) + 14), 6, 30);
  const T = clearSpot(M, team, null, ta - 3, ta + 3, sg * 25, 3, 6).pt;
  w.acc = 26; go(w, T, 8.6);
  say(M, M.pick([`${c.name}抬头一看——弱侧的${w.name}身前一片开阔，长传转移！`, `${c.name}一脚斜长传，找另一侧高速插上的${w.name}！`]));
  yield* carry(M, c, { x: c.x + team.dir * 3, z: c.z }, 5, 0.4);
  if (M.chance(0.08)) { w.acc = 0; return yield* badPass(M, c, w, T); }
  yield* pass(M, c, w, { to: T, lofted: true });
  w.acc = 0;
  bump(M, 'counter_switch');
  // 包抄：中锋前点，另一个人后点，出球的中场跟到弧顶
  const rest = runners.filter((q) => q !== w);
  const stR = rest.find((q) => q.n === 9) || rest[0], farR = rest.find((q) => q !== stR);
  if (stR) go(stR, A(team, 41, sg * 3), 8.4);
  if (farR) go(farR, A(team, 39.5, -sg * 6.5), 8.2);
  if (c !== w && c.role !== 'DF' && c !== stR && c !== farR) go(c, A(team, 30, -sg * 2), 7.6);
  say(M, `${w.name}沿边路全速推进！`);
  yield* carryBeat(M, w, A(team, M.rnd(40, 43.5), sg * M.rnd(15, 19)), 7.9, 5, 0.6);
  const x = M.r();
  if (stR && x < 0.13) return yield* badPass(M, w, stR, A(team, 43, sg * 2));
  if (stR && x < 0.6) {
    const out = roll(M, team, 0.46, [['hold', 3], ['save', 2.2], ['wide', 2], ['over', 2], ['block', 1.6], ['post', 1]]);
    say(M, '低平球横扫门前——');
    const r = yield* crossAndStrike(M, w, stR, A(team, 46, sg * 2), 'tap', { anim: 'kick', apex: 0, speed: 17 }, { outcome: out, speed: 23 });
    r.how = r.how || 'counter';
    return r;
  }
  if (farR && x < 0.76) {
    const out = roll(M, team, 0.3, FAIL_AIR);
    say(M, '传中找后点！');
    const r = yield* crossAndStrike(M, w, farR, A(team, 45.5, -sg * 5), 'header', { apex: M.rnd(3.5, 5), speed: 18 }, { outcome: out });
    r.how = r.how || 'header';
    return r;
  }
  const out = roll(M, team, 0.27);
  say(M, `${w.name}自己内切——起脚！`);
  const r = yield* finish(M, w, { outcome: out, mirror: sg > 0, speed: 24, apex: 1.6, curve: -sg * 2, aim: out === 'goal' ? { y: M.rnd(1.2, 2.1), az: -sg * M.rnd(2.6, 3.3) } : undefined });
  r.how = r.how || 'curl';
  return r;
}

function* viaRelay(M, team, c, runners) {
  const opp = other(M, team), g = team.dir, st = team.players[9];
  const third = runners.find((q) => q !== st && q.role === 'MF') || runners.find((q) => q !== st && q.role !== 'FW');
  const wings = runners.filter((q) => q !== st && q !== third);
  if (!third || !wings.length) return null;
  const run = wings.sort((x, y) => openAt(M, team, y) - openAt(M, team, x))[0], sgR = azOf(run) >= 0 ? 1 : -1;
  // 中锋回撤要球的位置：在带球人身前十来米，挑一条传得过去的线路
  const s1 = clearSpot(M, team, c, clamp(axOf(c) + 10, -14, 22), clamp(axOf(c) + 16, -8, 27), clamp(azOf(st) * 0.5 + azOf(c) * 0.3, -14, 14), 6, 12), S1 = s1.pt;
  if (laneOf(M, team, c, S1, 3.6) < -0.3) return null;
  // 中锋回撤要球，中卫贴在他身后
  go(st, S1, 7);
  const mk = nearest(outfield(opp).filter((o) => o.role === 'DF' && o.stun <= 0), st);
  if (mk) { mk.jock = true; go(mk, { x: S1.x + g * 1.6, z: S1.z }, 7.4); }
  const L = { x: S1.x - g * 6.5, z: clamp(S1.z + (Math.sign(third.z - S1.z) || 1) * 5.5, -28, 28) };
  go(third, { x: L.x - g * 2.5, z: L.z }, 8);
  say(M, `${c.name}直传回撤的${st.name}——`);
  if (M.chance(0.1)) return yield* badPass(M, c, st, S1, mk || undefined);
  yield* pass(M, c, st, { to: S1, speed: 16 });
  const cs = clearSpot(M, team, L, clamp(M.offAx + 8, 16, 38), clamp(M.offAx + 14, 22, 44), sgR * 13, 7, 10);
  if (!cs || cs.open < 2.6) return null;
  yield* pass(M, st, third, { to: L, quick: true, speed: 13 });
  say(M, `${st.name}背身一脚回做，${third.name}迎球——`);
  const t = yield* timedRun(M, team, run, cs.pt, third);
  if (t !== 'go') return t;
  chase(M, team, cs.pt, 2);
  go(st, A(team, 40, -sgR * 4), 8.4);        // 中锋转身前插，准备接应横传
  if (M.chance(0.09)) { run.acc = 0; say(M, `${third.name}的直塞被${opp.short}的后卫伸脚挡了下来。`); return yield* badPass(M, third, run, cs.pt); }
  yield* pass(M, third, run, { to: cs.pt, quick: true, speed: 20, ease: 0.12, lofted: d2(third, cs.pt) > 30 });
  run.acc = 0;
  say(M, `直塞！${run.name}第三人插上，${team.short}三脚传递打穿了整条防线！`, 1);
  bump(M, 'counter_relay');
  if (axOf(st) > axOf(run) - 16 && M.chance(0.4)) return yield* squareTap(M, team, run, st);
  return yield* breakaway(M, team, run, 0.36, 0.16);
}

function* viaDrive(M, team, c, runners) {
  const opp = other(M, team), g = team.dir;
  const cz = clamp(azOf(c) * 0.6, -10, 10);
  // 两翼拉开：左右各一个人沿着肋部往前冲
  const byAx = (x, y) => axOf(y) - axOf(x);
  const L = runners.filter((q) => azOf(q) < azOf(c)).sort(byAx)[0], R = runners.filter((q) => azOf(q) >= azOf(c)).sort(byAx)[0];
  const sideOf = (q) => (q === L ? -1 : 1);
  if (L) go(L, A(team, 39, clamp(cz - 13, -24, -6)), 8.5);
  if (R) go(R, A(team, 39, clamp(cz + 13, 6, 24)), 8.5);
  say(M, M.pick([`${c.name}带球长驱直入，两翼的队友同时拉开！`, `${c.name}从中路全速推进，${opp.short}的后卫在不断后退。`]));
  if (M.forceCounter === 'foul' || M.chance(0.2 + 0.06 * Math.max(0, opp.push))) {
    // 身后追他的人眼看追不上
    const f = nearest(outfield(opp).filter((o) => o.stun <= 0 && !o.anim && (o.x - c.x) * g < 7), c);
    if (f && d2(f, c) < 13) {
      yield* carry(M, c, A(team, axOf(c) + 6, cz), 7.6, 0.8);
      return yield* tacticalFoul(M, c, f);
    }
  }
  yield* carryBeat(M, c, A(team, clamp(axOf(c) + 22, 22, 31), cz), 7.8, 3.6, 0.7);
  bump(M, 'counter_drive');
  // 哪一侧的人更空就分给哪一侧
  let q = null, spot = null, bs = 2.5;
  for (const m of [L, R]) {
    if (!m || axOf(m) < axOf(c) - 4) continue;
    const s = A(team, 40.5, clamp(azOf(m) * 0.75, -15, 15)), op = openAt(M, team, s);
    if (laneOf(M, team, c, s) > 0 && op > bs) { bs = op; q = m; spot = s; }
  }
  if (q && M.chance(0.78)) {
    if (M.chance(0.12)) return yield* badPass(M, c, q, spot);
    say(M, `${c.name}吸引了防守，一脚分给插上的${q.name}！`);
    yield* pass(M, c, q, { to: spot, speed: 17, ease: 0.15 });
    const o2 = q === L ? R : L;
    if (o2 && axOf(o2) > 30 && M.chance(0.35)) {
      // 三打二：再横敲给另一侧的人推空门
      const out = roll(M, team, 0.5, FAIL_1V1);
      say(M, '再横敲——门前还有人！', 1);
      const r = yield* crossAndStrike(M, q, o2, A(team, 45.5, -sideOf(q) * 3), 'tap', { anim: 'kick', apex: 0, speed: 16 }, { outcome: out, speed: 22 });
      r.how = r.how || 'counter';
      return r;
    }
    const ld = yield* lastDitch(M, q, 0.12);
    if (ld) return ld;
    const sg = azOf(q) >= 0 ? 1 : -1, out = roll(M, team, 0.38, FAIL_1V1);
    const r = yield* finish(M, q, { outcome: out, anim: 'kick', speed: 24, apex: 0.12, aim: out === 'goal' ? { y: 0.3, az: -sg * M.rnd(2.3, 3.2) } : undefined });
    r.how = r.how || 'counter';
    return r;
  }
  // 没有传球线路：自己来
  yield* carryBeat(M, c, A(team, M.rnd(36, 39), cz * 0.6), 7.8, 2.5, 0.7);
  const ld = yield* lastDitch(M, c, 0.14);
  if (ld) return ld;
  const sg = azOf(c) >= 0 ? 1 : -1, out = roll(M, team, 0.32, FAIL_1V1);
  const r = yield* finish(M, c, { outcome: out, anim: 'kick', speed: 24, apex: 0.12, aim: out === 'goal' ? { y: 0.3, az: -sg * M.rnd(2.3, 3.2) } : undefined });
  r.how = r.how || 'oneonone';
  return r;
}

// 返回射门/犯规/越位等结果（交给 resolve），{ type: 'turnover' } = 被断，null = 没打起来（继续正常控球）
export function* counterAttack(M, team, p) {
  const opp = other(M, team), g = team.dir, P = team.players;
  M.replayFrom = Math.max(0, M.tick - 40); M.keyTicks.length = 0;
  M.ctx = 'counter';
  const fwds = uniq([P[9], P[8], P[10], P[7], P[5]]).filter((q) => q !== p && q.role !== 'DF' && q.n !== 6 && q.stun <= 0 && !q.off);
  if (fwds.length < 2) return null;
  say(M, M.pick([`${team.short}断球后立刻打反击！`, `机会！${opp.short}的防线还压在前面，${team.short}快速反击。`, `${p.name}拿球就往前送，${team.short}由守转攻。`]));
  // 刚丢球的人就在身边：直接拉人
  const nr = nearest(outfield(opp).filter((o) => o.stun <= 0 && !o.anim), p);
  if (typeof M.forceCounter !== 'string' && nr && d2(nr, p) < 4.5 && p.role !== 'DF' && M.chance(0.1 + 0.05 * Math.max(0, opp.push))) return yield* tacticalFoul(M, p, nr);
  let c = p;
  // 第一脚出球
  if (p.role === 'DF' || pressOn(M, p) < 3 || axOf(p) < -22) {
    let o = null, bs = -1e9;
    for (const q of uniq([P[7], P[6], P[5], P[9], P[8], P[10]])) {
      if (q === p || q.stun > 0 || q.off) continue;
      const dist = d2(q, p), gain = (q.x - p.x) * g;
      if (dist < 6 || dist > 24 || gain < 2) continue;
      const ln = laneOf(M, team, p, q);
      if (ln < 0.5) continue;
      const sc = gain * 0.5 + openAt(M, team, q) + Math.min(ln, 3) - Math.abs(dist - 13) * 0.2 + (q.role === 'MF' ? 2 : 0) + M.rnd(0, 2);
      if (sc > bs) { bs = sc; o = q; }
    }
    if (o) {
      const r = yield* pass(M, p, o, { to: { x: clamp(o.x + g * 2.5, -50, 50), z: o.z }, quick: true, rivals: opp.players });
      if (r) { bump(M, 'intercept'); say(M, `${r.name}把这脚出球断了下来，反击没打起来。`); return { type: 'turnover' }; }
      bump(M, 'ctr_outlet');
      if (M.chance(0.6)) say(M, M.pick([`${p.name}第一脚就交给了${o.name}，${o.name}转过身面对进攻方向！`, `${p.name}断球后马上出球，${o.name}拿球就走。`]));
      c = o;
    } else if (p.role === 'DF') yield* carry(M, p, { x: clamp(p.x + g * 8, -50, 50), z: p.z }, 7, 1.0);
  }
  const runners = fwds.filter((q) => q !== c);
  if (runners.length < 2) return null;
  const a = axOf(c), line = M.offAx, st = P[9];
  const wings = [P[8], P[10]].filter((q) => runners.includes(q)).sort((x, y) => Math.abs(azOf(y) - azOf(c)) - Math.abs(azOf(x) - azOf(c)));
  const far = wings[0];
  const tbl = [
    ['through', runners.some((q) => q.role === 'FW') && a > -34 && a < 16 ? 3 + (line < 16 ? 1.5 : 0) : 0],
    ['switch', far && Math.abs(azOf(far) - azOf(c)) > 15 && a < 22 ? 2.4 : 0],
    ['relay', runners.includes(st) && axOf(st) > a + 3 && a < 12 ? 2.6 : 0],
    ['drive', c.role !== 'DF' ? 2.2 : 0.4],
  ];
  const want = typeof M.forceCounter === 'string' ? M.forceCounter : null;
  let k = want === 'offside' ? 'through' : want === 'foul' ? 'drive' : want && tbl.some((e) => e[0] === want) ? want : pickW(M, tbl);
  M.ctx = 'counter_' + k;
  let r = null;
  if (k === 'through') r = yield* viaThrough(M, team, c, runners);
  else if (k === 'switch') r = yield* viaSwitch(M, team, c, far, runners);
  else if (k === 'relay') r = yield* viaRelay(M, team, c, runners);
  if (!r) {
    if (M.ball.owner && M.ball.owner.team === team && M.ball.owner.role !== 'GK') { M.ctx = 'counter_drive'; r = yield* viaDrive(M, team, M.ball.owner, fwds.filter((q) => q !== M.ball.owner)); }
    else return M.ball.owner && M.ball.owner.team !== team ? { type: 'turnover' } : null;
  }
  return r;
}
