// 名场面：对足球史上经典进球的编排复刻（球队与球员均为虚构，只致敬动作本身）
// 约定：m = ±1 表示左右镜像；进攻坐标系里 -az*m 一侧是"起球的那一边"
import { BR, PT, clamp, lerp, d2, yawTo } from './util.js';
import { ANIMS } from './anim.js';
import { A, axOf, azOf, other, outfield, nearest, emit, say, act, go, free, glide, giveBall, spawn,
  wait, until, actHit, flightDone, arrive, launch, pass, carry, stage } from './engine.js';
import { ballToGoal, finish, airStrike, crossAndStrike, roundKeeper, foulOn, freeKick, penalty } from './plays.js';

const sideOf = (M) => (M.chance(0.5) ? 1 : -1);
const flank = (team, m) => (m > 0 ? { back: team.players[1], mid: team.players[5], wing: team.players[8] } : { back: team.players[4], mid: team.players[7], wing: team.players[10] });
function actor(team, idxs, ...skip) { for (const i of idxs) if (!skip.includes(team.players[i])) return team.players[i]; return team.players[idxs[0]]; }
// 招牌球员：takeClassic 选中名场面时，如果场上有以它为招牌的传奇（M.hero），就由他来演；skip 里的人（已经在演别的角色）除外
const star = (M, team, def, ...skip) => { const h = M.hero; return h && h.team === team && !h.off && !skip.includes(h) ? h : def; };
// 用到边路角色的名场面：别让主角正好被分去当边路传中的人
const sideFor = (M, team) => { const m = sideOf(M); return M.hero && Object.values(flank(team, m)).includes(M.hero) ? -m : m; };
const mark = (M, back = 30) => { M.replayFrom = Math.max(0, M.tick - back); M.keyTicks.length = 0; };

// 1. 世纪奔袭 —— 中场拿球，连过数人再晃倒门将
function* soloRun(M, team, p, win) {
  const m = sideOf(M), opp = other(M, team), gk = opp.gk, g = team.dir;
  const s = star(M, team, actor(team, [7, 9, 5, 10]));
  yield* stage(M, team, s, A(team, -7, 11 * m));
  M.cam.zoom = 0.45;
  const used = new Set();
  const near = outfield(opp).sort((a, b) => d2(a, s) - d2(b, s)).slice(0, 2);
  go(near[0], { x: s.x + g * 1.6, z: s.z + 1.2 * g * m }, 8.6); go(near[1], { x: s.x - g * 1.3, z: s.z - 1.5 * g * m }, 8.6);
  near.forEach((q) => used.add(q));
  yield* wait(M, 0.55);
  say(M, `${s.name}在中圈附近拿球，身边两个人同时扑了上来——`);
  act(s, 'turn'); emit(M, 'ooh');
  near.forEach((q) => { act(q, 'stumble'); q.stun = 1.2; });
  yield* wait(M, 0.4);
  mark(M, 40);
  const marks = [[6, 13.5], [17, 12], [28, 8.5], [37.5, 5.5]];
  const defs = marks.map(([ax, az]) => {
    const pt = A(team, ax, az * m);
    const d = nearest(outfield(opp).filter((q) => !used.has(q)), pt);
    used.add(d); go(d, pt, 8.8);
    return { d, pt };
  });
  const lines = ['过了一个！', '又一个！！', '第三个！他还在带！', '第四个也被甩开了！！'];
  let sd = m;
  for (let i = 0; i < defs.length; i++) {
    const { d, pt } = defs[i];
    sd = -sd;
    const wp = { x: pt.x + g * 1.2, z: pt.z + sd * 1.9 * g };
    go(s, wp, 7.6);
    yield* until(M, () => d2(s, d) < 3.1 || d2(s, wp) < 0.9, 4);
    if (d2(d, M.ball) < 4.5) {
      d.yawLock = yawTo(d, M.ball);
      if (i % 2) { act(d, 'slide'); glide(d, { x: M.ball.x, z: M.ball.z }, 0.3); }
      else { act(d, 'stumble', sd > 0); glide(d, { x: d.x - g * 0.6, z: d.z - sd * 1.5 * g }, 0.4, true); }
      d.stun = 1.7;
    }
    emit(M, 'ooh'); say(M, lines[i], 1);
    yield* until(M, () => d2(s, wp) < 0.9, 2.5);
  }
  say(M, '只剩门将了！', 1);
  go(gk, A(team, 46.2, 3.4 * m), 6.5);
  yield* wait(M, 0.25);
  yield* roundKeeper(M, s, gk, { x: 0, z: -m * g });
  say(M, '连门将也被晃倒了！！', 1);
  const r = yield* finish(M, s, { outcome: win ? 'goal' : 'post', anim: 'kick', speed: 17, apex: 0.05, aim: { y: 0.3, az: win ? -0.4 * m : -PT.gz * m, bar: false }, noKeeper: true, hot: false });
  if (win) say(M, `${s.name}！！从中场一路杀到球门里！这是要被重播一百年的进球！`, 2);
  return r;
}

// 2. 鱼跃冲顶 —— 四十米长传，前锋飞身头球吊过门将
function* flyingHeader(M, team, p, win) {
  const m = sideFor(M, team), gk = other(M, team).gk, F = flank(team, m);
  const s = star(M, team, team.players[9], F.back);
  const c = F.back;
  go(s, A(team, 24, 4 * m), 7);
  yield* stage(M, team, c, A(team, 0, -22 * m));
  go(s, A(team, 28, 3 * m), 6);
  go(gk, A(team, 46.4, 0), 4);
  yield* carry(M, c, A(team, 4, -21 * m), 5.5, 2);
  mark(M, 30);
  say(M, `${c.name}抬头观察，一脚四十米开外的长传直接找禁区！`);
  M.cam.up = 1;
  const out = win ? 'goal' : M.pick(['over', 'post']);
  const B = A(team, 37.6, 0.6 * m);
  const r = yield* crossAndStrike(M, c, s, B, 'dive', { speed: 21, apex: 7.5 }, { outcome: out, speed: 12.5, apex: 3.6, aim: { y: 1.3, az: -1.2 * m, bar: true }, keeper: 'lob', hot: false });
  if (win) say(M, `${s.name}鱼跃冲顶！！皮球划出一道彩虹越过了门将！他像是在飞！`, 2);
  return r;
}

// 3. 天外飞仙 —— 高高吊起的传中，禁区弧顶转身凌空抽射
function* skyVolley(M, team, p, win) {
  const m = sideFor(M, team), F = flank(team, m);
  const w = F.wing;
  const z = star(M, team, actor(team, [7, 9, 5], w), w);
  go(z, A(team, 34.5, -4 * m), 6.5);
  yield* stage(M, team, w, A(team, 31, -27 * m));
  go(z, A(team, 36.4, -3.6 * m), 5);
  say(M, `${w.name}沿边路强行下底——`);
  yield* carry(M, w, A(team, 40.5, -28 * m), 7.2, 3);
  mark(M, 20);
  M.cam.up = 1;
  say(M, '他把球高高地吊了起来……球在空中停留了很久……');
  spawn(M, (function* () { yield* wait(M, 0.6); act(z, 'lookUp'); })());
  const out = win ? 'goal' : M.pick(['post', 'save']);
  const B = A(team, 37.2, -3 * m);
  const r = yield* crossAndStrike(M, w, z, B, 'volley', { T: 2.5, apex: 13 }, { outcome: out, speed: 29, apex: 0.5, aim: { y: win ? 2.12 : 1.9, az: (win ? -3.15 : -2.5) * m, bar: true }, keeper: win ? 'beaten' : undefined });
  if (win) say(M, `${z.name}等球下落，拧身凌空抽射——直挂死角！！这脚球应该进博物馆！`, 2);
  return r;
}

// 借一次犯规制造定位球
function* stageFoul(M, team, s, spot) {
  const opp = other(M, team);
  yield* stage(M, team, s, { x: spot.x - team.dir * 8, z: spot.z * 0.8 });
  const d = nearest(outfield(opp), spot);
  go(s, spot, 6.8); go(d, { x: spot.x + team.dir * 2, z: spot.z }, 8.6);
  yield* until(M, () => d2(s, spot) < 1.8, 4);
  yield* foulOn(M, s, d);
}

// 4. 逆天香蕉球 —— 三十五米外脚背任意球，绕过人墙外侧再拐回门里
function* bananaFK(M, team, p, win) {
  const m = sideOf(M);
  const spot = A(team, 17.5, 2.5 * m);
  const taker = star(M, team, team.players[1]);
  yield* stageFoul(M, team, actor(team, [7, 5, 6], taker), spot);
  say(M, `三十五米开外的任意球。${taker.name}把球摆好，退了很远、很远……`);
  const r = yield* freeKick(M, team, { spot, taker, kind: 'banana', m, mirror: m > 0, outcome: win ? 'goal' : 'post' });
  if (win) say(M, '球明明朝着界外飞去——它拐回来了！！擦着立柱进了！门将一步都没动！', 2);
  return r;
}

// 5. 三十米倒钩 —— 门将出禁区头球解围，前锋背对球门远距离倒挂金钩
function* longOverhead(M, team, p, win) {
  const m = sideOf(M), opp = other(M, team), gk = opp.gk, g = team.dir, b = M.ball;
  const s = star(M, team, team.players[9]);
  const f = actor(team, [6, 5, 7], s);
  go(s, A(team, 22, 8 * m), 7);
  yield* stage(M, team, f, A(team, 2, -6 * m));
  go(s, A(team, 26, 8.5 * m), 6.5);
  go(gk, A(team, 39, 4 * m), 6.5);
  yield* wait(M, 0.35);
  say(M, `${f.name}起长传打身后！对方门将弃门出击——`);
  const K0 = A(team, 34.5, 5 * m);
  f.tx = f.x; f.tz = f.z; f.yawLock = yawTo(f, K0);
  yield* actHit(M, f, 'kickHard');
  launch(M, { x: K0.x, y: ANIMS.header.ballY, z: K0.z }, { speed: 20, apex: 7 });
  emit(M, 'kick', { power: 0.8 }); M.stats[team.id].passes++;
  free(f);
  const B = A(team, 24.5, 8.5 * m);
  yield* airStrike(M, gk, K0, yawTo(K0, B), 'header');
  emit(M, 'kick', { power: 0.5 });
  mark(M, 50);
  launch(M, { x: B.x, y: ANIMS.bicycle.ballY, z: B.z }, { T: 1.5, apex: 6 });
  say(M, `解围不远……等等，${s.name}这是要干什么？！`, 1);
  M.cam.up = 1;
  spawn(M, (function* () { yield* wait(M, 0.7); gk.yawLock = null; go(gk, A(team, 49.5, 2 * m), 7.2); })());
  const d = nearest(opp.players.filter((q) => q.role === 'DF'), A(team, 46, 0));
  go(d, A(team, 51.2, -1.4 * m), 8.8);
  yield* airStrike(M, s, B, yawTo(B, { x: g * PT.hx, z: 0 }) + Math.PI, 'bicycle', false);
  spawn(M, (function* () { yield* wait(M, 1.75); d.yawLock = yawTo(d, { x: g * PT.hx, z: 0 }); act(d, 'slide'); glide(d, A(team, 52.6, -0.4 * m), 0.4); })());
  const r = yield* ballToGoal(M, s, { outcome: win ? 'goal' : 'over', T: 2.3, apex: 9.5, aim: { y: 0.6, az: -0.6 * m }, noKeeper: true, hot: false });
  if (win) say(M, '倒钩！！！三十米外的倒挂金钩！球越过了所有人的头顶！这不合理！！', 2);
  return r;
}

// 6. 冰王子转身 —— 背身一脚把球拨向一边，人从另一边转过后卫
function* iceTurn(M, team, p, win) {
  const m = sideOf(M), opp = other(M, team), gk = opp.gk, g = team.dir;
  const s = star(M, team, team.players[9]);
  const f = actor(team, [7, 5, 6], s);
  const S0 = A(team, 35.5, 3 * m);
  go(s, S0, 7);
  const d = nearest(opp.players.filter((q) => q.role === 'DF'), S0);
  go(d, A(team, 37.2, 3 * m), 8.6);
  yield* stage(M, team, f, A(team, 21, -5 * m));
  go(d, A(team, 37.2, 3 * m), 8.6);
  yield* until(M, () => d2(s, S0) < 1.2, 3);
  mark(M, 20);
  say(M, `${f.name}一脚贴地直塞打到${s.name}脚下，后卫紧紧贴在他身后……`);
  s.look = f;
  yield* pass(M, f, s, { to: S0, speed: 20, noWait: true });
  yield* flightDone(M);
  act(s, 'flick'); emit(M, 'kick', { power: 0.3 });
  const meet = A(team, 40.8, 3.5 * m);
  launch(M, { x: meet.x, y: BR, z: meet.z }, { T: 0.95, apex: 0.3, curve: 2.4 * m });
  const D = { x: d.x, z: d.z };
  spawn(M, (function* () {
    yield* wait(M, 0.08);
    act(s, 'turn'); glide(s, { x: D.x - g * 0.1, z: D.z - 1.8 * m * g }, 0.42);
    yield* wait(M, 0.42);
    glide(s, { x: meet.x - g * 0.7, z: meet.z }, 0.42);
  })());
  d.yawLock = d.yaw; act(d, 'confused'); d.stun = 1.5;
  emit(M, 'ooh');
  say(M, '他把球拨向一边，人从另一边转了过去——后卫完全找不到北！', 1);
  yield* flightDone(M);
  s.look = null;
  giveBall(M, s);
  go(gk, { x: lerp(gk.x, s.x, 0.25), z: lerp(gk.z, s.z, 0.25) }, 5);
  yield* carry(M, s, A(team, 43.2, 2.6 * m), 6.5, 1.5);
  const r = yield* finish(M, s, { outcome: win ? 'goal' : 'hold', anim: 'kick', speed: 19, apex: 0.1, aim: win ? { y: 0.25, az: -3.1 * m } : { y: 0.4, az: -1.4 * m }, keeper: win ? 'beaten' : undefined, hot: false });
  if (win) say(M, `然后冷静地推向远角。${s.name}，冰一样的冷静，诗一样的转身。`, 2);
  return r;
}

// 7. 行云流水 —— 连续十几脚传递，最后脚后跟一磕、队友迎球爆射
function* teamMove(M, team, p, win) {
  const m = sideOf(M);
  const pts = [[-12, -9], [-5, 7], [3, -11], [9, 3], [15, -9], [21, 6], [26, -5], [31, 9], [35, -2], [38.5, 9], [42.6, 4.2]];
  const fin = star(M, team, team.players[9]);
  const squad = [5, 6, 7, 8, 10, 1, 4, 9].map((i) => team.players[i]).filter((q) => q !== fin).slice(0, 7);
  const order = pts.map((_, i) => squad[i % squad.length]);
  const P = (i) => A(team, pts[i][0], pts[i][1] * m);
  order.slice(0, 7).forEach((q, i) => go(q, P(i), 8));
  go(fin, A(team, 30, -6 * m), 6);
  yield* stage(M, team, order[0], P(0));
  emit(M, 'passCount', { n: 0 });
  say(M, `${team.short}开始倒脚……`);
  let cur = order[0], n = 0;
  for (let i = 1; i < pts.length; i++) {
    const q = order[i];
    yield* pass(M, cur, q, { to: P(i), speed: 19, quick: true });
    n++; emit(M, 'passCount', { n });
    const j = order.indexOf(cur, i + 1);
    if (j > 0) go(cur, P(j), 8.4);
    cur = q;
    if (n === 4) say(M, '一脚，两脚，三脚，四脚……对手完全碰不到球。');
    if (n === 8) { say(M, '还在传！八脚了！防线被一点点撕开——', 1); go(fin, A(team, 36, -3 * m), 7); }
  }
  mark(M, 170);
  const B = A(team, 40.4, -1.2 * m);
  go(fin, { x: B.x - team.dir * 3.5, z: B.z - team.dir * m * 1.5 }, 8);
  yield* wait(M, 0.2);
  say(M, '脚后跟一磕！', 1);
  emit(M, 'passCount', { n: n + 1 });
  const out = win ? 'goal' : M.pick(['save', 'over']);
  const r = yield* crossAndStrike(M, cur, fin, B, 'drive', { anim: 'backheel', back: true, apex: 0, speed: 13 }, { outcome: out, aim: { y: win ? 2.05 : 1.9, az: (win ? -2.9 : -2.2) * m }, keeper: win ? 'beaten' : undefined });
  emit(M, 'passCount', { n: -1 });
  if (win) say(M, `${fin.name}迎球怒射破门！！${n + 1} 脚传递，一气呵成！这是足球最美的样子！`, 2);
  return r;
}

// 8. 中圈吊射 —— 发现门将站位靠前，半场直接起脚
function* halfwayLob(M, team, p, win) {
  const m = sideOf(M), gk = other(M, team).gk;
  const s = star(M, team, actor(team, [7, 6, 5]));
  yield* stage(M, team, s, A(team, -4.5, 7 * m));
  go(gk, A(team, 39.5, 1 * m), 5);
  yield* carry(M, s, A(team, -1.5, 6 * m), 4.2, 2);
  say(M, `${s.name}抬头看了一眼——门将站得太靠前了！`);
  mark(M, 40);
  M.cam.up = 1; M.cam.zoom = -0.7;
  spawn(M, (function* () {
    yield* wait(M, 1.1);
    gk.yawLock = gk.yaw; go(gk, A(team, 51.4, 0.8 * m), 6.4);
    yield* wait(M, 1.85);
    act(gk, 'fall'); glide(gk, A(team, 53, 0.9 * m), 0.5, true); gk.stun = 2;
  })());
  const r = yield* finish(M, s, { outcome: win ? 'goal' : M.pick(['over', 'post']), anim: 'kickHard', T: 3.1, apex: 14, aim: { y: 0.7, az: 0.5 * m, bar: true }, noKeeper: true, hot: false, setT: 0.35 });
  if (win) say(M, '从本方半场！！门将拼命后退，连人带球一起摔进了网里！', 2);
  return r;
}

// 9. 蝎子摆尾 —— 传中落在身后，前锋腾空用脚后跟把球磕向球门
function* scorpion(M, team, p, win) {
  const m = sideFor(M, team), F = flank(team, m);
  const w = F.wing;
  const s = star(M, team, actor(team, [9, 7], w), w);
  go(s, A(team, 30, 1 * m), 7);
  yield* stage(M, team, w, A(team, 28, -24 * m));
  go(s, A(team, 38, 0), 7.6);
  say(M, `快速反击！${w.name}边路带球疾进——`);
  yield* carry(M, w, A(team, 40, -21 * m), 7.6, 3);
  mark(M, 20);
  say(M, '传中球落在了前锋的身后……');
  const B = A(team, 43.5, -1.5 * m);
  const r = yield* crossAndStrike(M, w, s, B, 'scorpion', { speed: 17, apex: 3.2 }, { outcome: win ? 'goal' : 'post', viaBar: true, aim: { y: 2.3, az: -0.8 * m, bar: true }, keeper: 'frozen', hot: false });
  if (win) say(M, `${s.name}腾空，脚后跟一勾——蝎子摆尾！！球砸在横梁下沿弹进了球门！`, 2);
  return r;
}

// 10. 零角度抽射 —— 远端几乎贴着底线，凌空抽射越过门将打进远角
function* zeroAngle(M, team, p, win) {
  const m = sideFor(M, team), F = flank(team, m);
  const c = F.mid;
  const s = star(M, team, team.players[9], c);
  go(s, A(team, 40, 7 * m), 7);
  yield* stage(M, team, c, A(team, 26, -25 * m));
  go(s, A(team, 44, 9 * m), 7);
  yield* carry(M, c, A(team, 29, -25 * m), 6, 2);
  mark(M, 20);
  M.cam.up = 0.7;
  say(M, `${c.name}起球转移到远端——这球是不是传大了？`);
  const B = A(team, 46.8, 9.6 * m);
  const out = win ? 'goal' : M.pick(['wide', 'post']);
  const r = yield* crossAndStrike(M, c, s, B, 'volley', { speed: 20, apex: 9 }, { outcome: out, speed: 27, apex: 1.3, aim: { y: 1.95, az: -3.0 * m, bar: false }, keeper: 'beaten' });
  if (win) say(M, `${s.name}几乎站在底线上，不等球落地直接抽射——零角度！球越过门将钻进了远角！`, 2);
  return r;
}

// 11. 圆月弯刀 —— 越过人墙直挂死角的弧线任意球
function* curlFK(M, team, p, win) {
  const m = sideOf(M);
  const spot = A(team, 25.5, -5 * m);
  const taker = star(M, team, team.players[10]);
  yield* stageFoul(M, team, actor(team, [9, 5, 6], taker), spot);
  const late = M.half === 2 && M.clock > 84 * 60;
  say(M, late ? `比赛所剩无几。${taker.name}站在球前，全场都安静了。` : `位置绝佳的任意球，${taker.name}主罚。`);
  const r = yield* freeKick(M, team, { spot, taker, kind: 'curl', m, mirror: m < 0, outcome: win ? 'goal' : 'save' });
  if (win) say(M, '弧线！越过人墙！急速下坠！！门将飞身也只能目送——圆月弯刀！', 2);
  return r;
}

// 12. 勺子点球 —— 等门将倒地，轻轻一勺吊向球门正中
function* panenka(M, team, p, win) {
  const m = sideOf(M), opp = other(M, team);
  const taker = star(M, team, team.players[7]);
  const s = M.hero === taker ? taker : team.players[9];        // 招牌球员自己造点、自己罚
  yield* stage(M, team, s, A(team, 30, 5 * m));
  const d = nearest(opp.players.filter((q) => q.role === 'DF'), s);
  go(s, A(team, 42, 3.5 * m), 7);
  go(d, s, 8.6);
  yield* until(M, () => axOf(s) > 38.5, 4);
  yield* foulOn(M, s, d);
  say(M, '点球！！裁判毫不犹豫地指向了点球点！', 1);
  const r = yield* penalty(M, team, { taker, panenka: true, outcome: win ? 'goal' : 'hold' });
  if (win) say(M, `门将早早倒地——${taker.name}只是轻轻一勺！球慢悠悠地飘进了球门正中！太嚣张了！`, 2);
  else say(M, `${taker.name}想玩勺子，可门将根本没动……这下尴尬了。`, 1);
  return r;
}

export const CLASSICS = [
  { key: 'soloRun', title: '世纪奔袭', sub: '致敬 1986 / 2007 · 连过五人的世纪进球', run: soloRun, cams: ['high', 'low'] },
  { key: 'flyingHeader', title: '飞翔的鱼跃', sub: '致敬 2014 · 飞身鱼跃头球吊射', run: flyingHeader, cams: ['low', 'behind'] },
  { key: 'skyVolley', title: '天外飞仙', sub: '致敬 2002 · 欧冠决赛的凌空抽射', run: skyVolley, cams: ['behind', 'low'] },
  { key: 'bananaFK', title: '逆天香蕉球', sub: '致敬 1997 · 违反物理的任意球', run: bananaFK, cams: ['follow', 'behind'] },
  { key: 'longOverhead', title: '三十米倒钩', sub: '致敬 2012 · 远距离倒挂金钩', run: longOverhead, cams: ['low', 'follow'] },
  { key: 'iceTurn', title: '冰王子转身', sub: '致敬 2002 · 人球分过的转身', run: iceTurn, cams: ['low', 'behind'] },
  { key: 'teamMove', title: '行云流水', sub: '致敬 2006 · 二十余脚传递的团队进球', run: teamMove, cams: ['high', 'behind'] },
  { key: 'halfwayLob', title: '中圈吊射', sub: '致敬 1996 · 半场开外的吊射', run: halfwayLob, cams: ['follow', 'behind'] },
  { key: 'scorpion', title: '蝎子摆尾', sub: '致敬 2017 · 脚后跟蝎子摆尾破门', run: scorpion, cams: ['low', 'behind'] },
  { key: 'zeroAngle', title: '零角度抽射', sub: '致敬 1988 · 欧洲杯决赛的零角度凌空', run: zeroAngle, cams: ['behind', 'low'] },
  { key: 'curlFK', title: '圆月弯刀', sub: '致敬 2001 · 最后时刻的任意球', run: curlFK, cams: ['follow', 'behind'] },
  { key: 'panenka', title: '勺子点球', sub: '致敬 2000–2012 · 大赛里的勺子点球', run: panenka, cams: ['behind', 'low'] },
];
export const CLASSIC_MAP = Object.fromEntries(CLASSICS.map((c) => [c.key, c]));
