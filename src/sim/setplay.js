// 定位球战术：角球 / 任意球传中。禁区里所有人都有跑位和争顶，球只是其中一条线索
import { BR, PT, clamp, lerp, d2, yawTo } from './util.js';
import { ANIMS } from './anim.js';
import { A, other, emit, say, act, go, free, glide, place, giveBall, spawn, wait, until, flightDone, launch, collect, pass } from './engine.js';
import { roll, pickW, ballToGoal, finish, airStrike, STRIKES } from './plays.js';

const HB = ANIMS.header.ballY;
const FAILS = [['hold', 3], ['save', 2.5], ['wide', 2.5], ['over', 3], ['post', 1.2]];
const bump = (M, k) => { M.cnt[k] = (M.cnt[k] || 0) + 1; };
const jit = (M, pt, r) => ({ x: pt.x + M.rnd(-r, r), z: pt.z + M.rnd(-r, r) });

function resetAll(M, spot) {
  for (const p of M.figs) { p.anim = null; p.stun = 0; p.glide = null; }
  const b = M.ball;
  b.owner = null; b.held = false; b.flight = null; b.ho = null; b.x = spot.x; b.z = spot.z; b.y = BR; b.vx = b.vy = b.vz = 0;
}

// 跑向落点并起跳（不触球）
function* dummy(M, q, Z, tHit, yaw, jump) {
  go(q, Z, clamp(d2(q, Z) / Math.max(0.3, tHit - 0.1), 3, 8.4));
  if (!jump) return;
  yield* wait(M, Math.max(0.02, tHit - ANIMS.header.hit));
  if (q.anim || M.ball.owner === q) return;
  q.yawLock = yaw; act(q, 'header');
}

// 死球开出：助跑、起脚、把球送向 to
function* kickDead(M, taker, to, y, o = {}) {
  const b = M.ball, an = ANIMS[o.anim || 'kickHard'], v = o.v ?? 5.2;
  const dl = Math.hypot(to.x - b.x, to.z - b.z) || 1, ux = (to.x - b.x) / dl, uz = (to.z - b.z) / dl;
  const st = { x: b.x - ux * an.reach, z: b.z - uz * an.reach };
  go(taker, st, v);
  yield* until(M, () => d2(taker, st) < v * an.hit + 0.2, 3);
  taker.yawLock = Math.atan2(ux, uz); act(taker, an.name); glide(taker, st, an.hit);
  yield* wait(M, an.hit);
  const T = launch(M, { x: to.x, y, z: to.z }, { speed: o.speed ?? 19, apex: o.apex ?? 5, curve: o.curve ?? 0, ease: o.ease ?? 0, passTo: o.passTo });
  emit(M, 'kick', { power: o.power ?? 0.8 });
  M.stats[taker.team.id].passes++;
  taker.yawLock = null;
  return T;
}

// 布置禁区：五名进攻球员各有一个要冲的区域，各有一名盯人后卫；外加门柱、弧顶、留守的人
// sg = 球从进攻坐标系的哪一侧送进来（±1）；line = 任意球时进攻球员先排成一线的位置
function boxSetup(M, team, sg, taker, o = {}) {
  const opp = other(M, team), g = team.dir, T = team.players, O = opp.players;
  const pool = [T[9], T[2], T[3], T[sg < 0 ? 10 : 8], T[5], T[sg < 0 ? 8 : 10]].filter((q) => q !== taker).slice(0, 5);
  const Z = { near: [47.4, sg * 3.4], mid: [46.2, sg * 0.3], far: [46.5, -sg * 4], lurk: [44.8, -sg * 7.5], spot: [41.5, -sg * 0.5] };
  const S = o.line
    ? { near: [o.line, sg * 5], mid: [o.line, sg * 1.5], far: [o.line, -sg * 2], lurk: [o.line, -sg * 6], spot: [o.line - 2.5, -sg * 10] }
    : { near: [41.5, sg * 1.5], mid: [40.5, -sg * 1], far: [42, -sg * 3.5], lurk: [41, -sg * 8.5], spot: [36.5, sg * 0.5] };
  const who = { mid: pool[0], near: pool[1], far: pool[2], lurk: pool[3], spot: pool[4] };
  const mark = { mid: O[3], near: O[2], far: O[1], lurk: O[4], spot: O[6] };
  const goal = { x: g * PT.hx, z: 0 };
  const R = {};
  for (const k in Z) {
    const zone = A(team, Z[k][0], Z[k][1]), start = A(team, S[k][0] + M.rnd(-0.6, 0.6), S[k][1] + M.rnd(-0.7, 0.7));
    const q = who[k], m = mark[k];
    place(q, start, yawTo(start, goal));
    place(m, { x: start.x + g * 1.2, z: start.z + (k === 'spot' ? 0.4 : 0.5) * sg * g }, yawTo(goal, start));
    R[k] = { k, q, m, Z: zone, start };
  }
  const used = new Set([taker, ...Object.values(who), ...Object.values(mark)]);
  const put = (q, ax, az) => { if (!q || used.has(q)) return null; used.add(q); place(q, A(team, ax, az)); return q; };
  const c = { team, opp, g, sg, taker, R, goal, gk: opp.gk };
  M.crowd = true;
  c.post = o.wall ? null : put(O[5], 51.6, sg * 3.3);              // 守近门柱的人
  c.edge1 = put(T[7], 33.5, sg * 5); c.edge2 = put(T[6], 30, -sg * 7);
  c.shortMan = o.short ? put(T[sg < 0 ? 1 : 4], 46, sg * 27.5) : put(T[sg < 0 ? 1 : 4], 24, sg * 22);
  put(T[sg < 0 ? 4 : 1], 2, -sg * 9);
  if (!o.wall) { put(O[7], 35.5, sg * 3); put(O[8], 31, -sg * 8); put(O[5], 38, sg * 9); }
  put(O[9], 16, sg * 8); put(O[10], 21, -sg * 12);
  for (const q of T) if (!used.has(q) && q.role !== 'GK') put(q, 8, sg * 6);
  for (const q of O) if (!used.has(q) && q.role !== 'GK') put(q, 30, sg * 12);
  place(team.gk, A(team, -44, 0));
  place(opp.gk, { x: g * (PT.hx - 0.8), z: 0 }, yawTo(goal, M.ball));
  return c;
}

// 开球前的卡位：进攻球员小范围挪动，盯人的跟着
function jostle(M, c) {
  for (const k in c.R) {
    const r = c.R[k], pt = jit(M, r.start, 1.1);
    go(r.q, pt, 1.8); go(r.m, { x: pt.x + c.g * 1.1, z: pt.z + 0.4 }, 2);
  }
}

// 球开出后，禁区外的人不再站着等：交还给跑位逻辑（进攻方压上接应第二点，防守方盯人/准备反击）
function loosen(M, c, keep = []) {
  const hold = new Set([c.taker, c.gk, c.post, M.ball.owner, ...keep]);
  for (const k in c.R) { hold.add(c.R[k].q); hold.add(c.R[k].m); }
  for (const q of M.figs) if (!hold.has(q) && !q.anim) free(q);
}

// 球开出后：所有人冲向自己的区域，落点附近的人起跳；skip 里的人由调用方单独安排
function crash(M, c, B, tHit, skip = []) {
  loosen(M, c);
  for (const k in c.R) {
    const r = c.R[k], near = d2(r.Z, B) < 3.6;
    const Zq = jit(M, r.Z, 0.5);
    if (!skip.includes(r.q)) spawn(M, dummy(M, r.q, Zq, tHit + M.rnd(0, 0.1), yawTo(Zq, c.goal), near));
    if (!skip.includes(r.m)) spawn(M, dummy(M, r.m, { x: Zq.x + c.g * 0.9, z: Zq.z + 0.3 }, tHit + M.rnd(0.02, 0.12), yawTo(c.goal, Zq), near && M.chance(0.75)));
  }
  if (c.post && d2(c.post, B) < 4.5) spawn(M, dummy(M, c.post, c.post, tHit + 0.05, yawTo(c.goal, B), true));
}

// 落点上的人完成攻门
function* strike(M, c, q, B, kind, from, out, extra = {}) {
  const K = STRIKES[kind];
  let yaw = yawTo(B, c.goal);
  if (K.back) yaw += Math.PI;
  const lx = Math.cos(yaw), lz = -Math.sin(yaw);
  const mirror = K.sided ? (from.x - B.x) * lx + (from.z - B.z) * lz > 0 : false;
  yield* airStrike(M, q, B, yaw, K.anim, mirror);
  // 球攻向球门的同时，其他人跟进抢第二点 / 回防门线
  for (const k in c.R) {
    const r = c.R[k];
    for (const f of [r.q, r.m]) if (f !== q && !f.anim) go(f, { x: lerp(f.x, c.goal.x, 0.35) + M.rnd(-0.8, 0.8), z: lerp(f.z, 0, 0.3) + M.rnd(-0.8, 0.8) }, 5.5);
  }
  return yield* ballToGoal(M, q, { ...K.shot, ...extra, outcome: out });
}

// —— 各种战术 ——（kick(B, y, opts) 由角球/任意球各自提供，返回球的飞行时间）
function* rDirect(M, c, kick) {
  const r = c.R[pickW(M, [['near', 2], ['mid', 4], ['far', 3]])];
  const kind = pickW(M, r.k === 'near' ? [['header', 6], ['dive', 1]] : [['header', 7], ['dive', 1.4], ['bicycle', 0.8], ['volley', 1]]);
  const B = jit(M, r.Z, 0.7), out = roll(M, c.team, 0.3, FAILS), from = { x: M.ball.x, z: M.ball.z };
  const T = yield* kick(B, ANIMS[STRIKES[kind].anim].ballY);
  crash(M, c, B, T, [r.q, r.m]);
  spawn(M, dummy(M, r.m, { x: B.x + c.g * 0.9, z: B.z + 0.3 }, T + 0.05, yawTo(c.goal, B), true));
  const res = yield* strike(M, c, r.q, B, kind, from, out);
  res.how = res.how || kind;
  return res;
}

function* rCleared(M, c, kick) {
  const r = c.R[pickW(M, [['near', 3], ['mid', 4], ['far', 2]])];
  const B = jit(M, r.Z, 0.6);
  const T = yield* kick(B, HB);
  crash(M, c, B, T, [r.q, r.m]);
  spawn(M, dummy(M, r.q, { x: B.x - c.g * 0.7, z: B.z - 0.3 }, T + 0.03, yawTo(B, c.goal), true));
  yield* airStrike(M, r.m, B, yawTo(B, { x: 0, z: B.z * 0.5 }), 'header');
  emit(M, 'kick', { power: 0.5 });
  for (const k in c.R) for (const f of [c.R[k].q, c.R[k].m]) if (!f.anim) free(f);       // 球解围出去了：禁区里的人跟着往外压
  const e = c.edge1 || c.edge2;
  if (e && M.chance(0.3)) {
    // 解围不远，落到弧顶
    const E = A(c.team, M.rnd(29.5, 33.5), c.sg * M.rnd(-6, 8));
    launch(M, { x: E.x, y: BR, z: E.z }, { speed: 13, apex: 4 });
    go(e, E, 8);
    say(M, `${r.m.name}把球顶了出来，但没有顶远——`);
    yield* collect(M, e);
    say(M, `${e.name}在弧顶直接起脚！`);
    bump(M, 'sp_secondBall');
    const out = roll(M, c.team, 0.17, [['hold', 3], ['save', 3], ['wide', 2], ['over', 3], ['block', 2], ['post', 1]]);
    const res = yield* finish(M, e, { outcome: out, speed: 31, apex: M.rnd(0.6, 1.4), curve: M.rnd(-1.2, 1.2), wobble: 0.12 });
    res.how = res.how || 'long';
    return res;
  }
  launch(M, { x: c.g * M.rnd(14, 28), y: BR, z: clamp(B.z + M.rnd(-14, 14), -28, 28) }, { speed: 15, apex: 5 });
  say(M, `${r.m.name}力压${r.q.name}，把球顶出了禁区。`);
  yield* flightDone(M);
  return { type: 'loose', how: 'cleared' };
}

function* rClaimed(M, c, kick) {
  const gk = c.gk, a = ANIMS.gkCatch, B = jit(M, c.R.mid.Z, 0.6);
  const K = { x: lerp(gk.x, B.x, 0.7), z: lerp(gk.z, B.z, 0.7) };
  const T = yield* kick(K, 2.85, { apex: 3.6 });
  crash(M, c, K, T + 0.05);
  go(gk, K, 7);
  yield* wait(M, Math.max(0.02, T - a.hit));
  gk.yawLock = gk.yaw; act(gk, 'gkCatch'); glide(gk, K, a.hit);
  yield* flightDone(M);
  giveBall(M, gk, true); emit(M, 'save');
  say(M, `${gk.name}出击，在人群里把球摘了下来。`);
  return { type: 'hold', how: 'claimed' };
}

function* rMiss(M, c, kick) {
  // 球横穿门前，所有人都扑了但没人碰到
  const X = A(c.team, 47.6, -c.sg * 10.5), far = c.R.far;
  const T = yield* kick(X, 0.9, { apex: 4.4 });
  crash(M, c, c.R.mid.Z, T * 0.8, [far.q]);
  spawn(M, (function* () {
    const a = ANIMS.diveHeader, Zf = far.Z;
    go(far.q, { x: Zf.x - c.g * 2.2, z: Zf.z }, 8);
    yield* wait(M, Math.max(0.02, T * 0.93 - a.hit));
    far.q.yawLock = yawTo(far.q, c.goal); act(far.q, 'diveHeader'); glide(far.q, { x: Zf.x - c.g * 0.4, z: Zf.z }, a.hit);
  })());
  yield* flightDone(M);
  emit(M, 'ooh');
  say(M, M.pick(['皮球横穿整个门前——可惜没有人包抄到位！', '这球谁碰一下就进了！可惜所有人都差了半步。']), 1);
  { const E = A(c.team, 51, -c.sg * 22); launch(M, { x: E.x, y: BR, z: E.z }, { speed: 13, apex: 0.8 }); }
  yield* flightDone(M);
  return { type: 'goalkick', how: 'missed' };
}

// 前点后蹭 / 后点头球摆渡：第一个人把球顶向第二个人，第二个人攻门
function* rRelay(M, c, kick, mode) {
  const s1 = mode === 'flick' ? c.R.near : c.R.lurk;
  const s2 = mode === 'flick' ? c.R[M.chance(0.65) ? 'far' : 'mid'] : c.R[M.chance(0.6) ? 'mid' : 'spot'];
  const kind = pickW(M, mode === 'flick' ? [['header', 5], ['tap', 2.5], ['volley', 1.5], ['dive', 1.5]] : [['header', 4], ['volley', 2.5], ['tap', 2], ['bicycle', 0.8]]);
  const B1 = jit(M, s1.Z, 0.5), B2 = jit(M, s2.Z, 0.6), a2 = ANIMS[STRIKES[kind].anim];
  const out = roll(M, c.team, 0.36, FAILS);
  const T = yield* kick(B1, HB, mode === 'flick' ? {} : { apex: 6.5 });
  crash(M, c, B1, T, [s1.q, s2.q, s1.m]);
  spawn(M, dummy(M, s1.m, { x: B1.x + c.g * 0.9, z: B1.z + 0.3 }, T + 0.06, yawTo(c.goal, B1), true));
  go(s2.q, { x: B2.x - c.g * 1.6, z: B2.z }, clamp(d2(s2.q, B2) / Math.max(0.4, T), 3, 8));
  yield* airStrike(M, s1.q, B1, yawTo(B1, B2), 'header');
  emit(M, 'kick', { power: 0.4 });
  M.stats[c.team.id].passes++;
  say(M, mode === 'flick' ? `${s1.q.name}前点一蹭——` : `${s1.q.name}后点把球顶回中路——`);
  launch(M, { x: B2.x, y: a2.ballY, z: B2.z }, { speed: mode === 'flick' ? 12 : 11, apex: mode === 'flick' ? 0.6 : 1.3 });
  const res = yield* strike(M, c, s2.q, B2, kind, B1, out);
  res.how = res.how || mode;
  return res;
}

// 战术角球：短传给接应的人，他带两步再传中，或者回敲弧顶远射
function* rShort(M, c) {
  const S = c.shortMan, e = c.edge1 || c.edge2, b = M.ball;
  const P1 = { x: S.x, z: S.z };
  yield* kickDead(M, c.taker, P1, BR, { anim: 'kick', speed: 11, apex: 0, ease: 0.3, power: 0.4, v: 3.5, passTo: P1 });
  say(M, '战术角球，短传配合。');
  loosen(M, c, [S, e]);
  yield* collect(M, S);
  go(S, A(c.team, 44, c.sg * 21), 6);
  jostle(M, c);
  yield* wait(M, 0.4);
  jostle(M, c);
  yield* wait(M, 0.4);
  if (e && M.chance(0.42)) {
    const E = A(c.team, 32.5, c.sg * 11);
    yield* pass(M, S, e, { to: E, speed: 15 });
    say(M, `回敲弧顶，${e.name}起脚！`);
    const out = roll(M, c.team, 0.2, [['hold', 3], ['save', 3], ['wide', 2], ['over', 3], ['block', 2.5], ['post', 1]]);
    const res = yield* finish(M, e, { outcome: out, speed: 27, apex: 1.8, curve: M.rnd(-1.6, 1.6) });
    res.how = res.how || 'long';
    return res;
  }
  // 角度更好的内旋传中
  const kick = function* (B, y, o = {}) {
    const an = ANIMS.kickHard;
    S.tx = S.x; S.tz = S.z; S.maxV = 3; S.yawLock = yawTo(S, B);
    yield* wait(M, 0.08);
    act(S, 'kickHard');
    yield* wait(M, an.hit);
    const T = launch(M, { x: B.x, y, z: B.z }, { speed: 18, apex: o.apex ?? 4.2, curve: -c.sg * c.g * 1.2 });
    emit(M, 'kick', { power: 0.8 }); M.stats[c.team.id].passes++;
    S.yawLock = null;
    return T;
  };
  b.held = false;
  return yield* (M.chance(0.3) ? rRelay(M, c, kick, 'flick') : rDirect(M, c, kick));
}

const ROUTINES = { direct: rDirect, cleared: rCleared, claimed: rClaimed, miss: rMiss, flick: (M, c, k) => rRelay(M, c, k, 'flick'), relay: (M, c, k) => rRelay(M, c, k, 'relay') };

export function* cornerKick(M, team, side) {
  const g = team.dir, sg = side >= 0 ? 1 : -1;
  emit(M, 'cut'); M.live = false;
  M.stats[team.id].corners++;
  yield* wait(M, 0.05);
  const cp = A(team, 52.1, sg * 33.6);
  resetAll(M, cp);
  const taker = team.players[sg < 0 ? 8 : 10];
  // 奇招「秘密定位球」：练了一周的套路，用掉就没了
  const sec = !M.forceSP && team.tac.secret > 0;
  if (sec) {
    team.tac.secret = 0; M.secretNow = team.id; bump(M, 'gim_secret');
    say(M, M.pick([`${team.short}的球员突然在禁区里排成了一列火车——这是什么阵型？！`, `${team.short}六个人围成一圈抱在一起，像在开会……然后同时散开！`, `${team.short}的中卫蹲在点球点系鞋带——显然是故意的！`]), 1);
  }
  const tac = M.forceSP || (sec ? pickW(M, [['flick', 4], ['relay', 4], ['direct', 3]]) : pickW(M, [['direct', 26], ['cleared', 22], ['claimed', 9], ['miss', 9], ['flick', 11], ['relay', 9], ['short', 14]]));
  bump(M, 'corner_' + tac); M.ctx = 'corner_' + tac;
  const c = boxSetup(M, team, sg, taker, { short: tac === 'short' });
  place(taker, A(team, 53.6, sg * 35.4), yawTo(cp, c.goal));
  place(M.ref, A(team, 38, -sg * 14));
  M.cam.aim = { x: g * (PT.hx - 9), z: 0, w: 0.62 };
  M.poss = team.id;
  say(M, `${team.short}获得角球，${taker.name}主罚。`);
  for (let i = 0; i < 3; i++) { jostle(M, c); yield* wait(M, 0.55); }
  emit(M, 'whistle');
  jostle(M, c);
  yield* wait(M, 0.4);
  M.live = true;
  M.replayFrom = M.tick - 10; M.keyTicks.length = 0;
  let r;
  if (tac === 'short') r = yield* rShort(M, c);
  else {
    const kick = (B, y, o = {}) => kickDead(M, taker, B, y, { speed: 19, apex: o.apex ?? M.rnd(4.5, 6), curve: -sg * 1.5, v: 4.2 });
    r = yield* ROUTINES[tac](M, c, kick);
  }
  r.corner = true;
  return r;
}

// 任意球吊入禁区：进攻球员在禁区前沿排成一线，开球瞬间一起往里冲
export function* freeKickCross(M, team, spot) {
  const g = team.dir, T = team.players, opp = other(M, team);
  const saz = spot.z * g, sg = Math.abs(saz) > 4 ? Math.sign(saz) : (M.chance(0.5) ? 1 : -1);
  emit(M, 'cut'); M.live = false;
  yield* wait(M, 0.05);
  resetAll(M, spot);
  const taker = T[7];
  const tac = M.forceSP || pickW(M, [['direct', 30], ['cleared', 24], ['claimed', 10], ['miss', 8], ['flick', 10], ['relay', 10], ['offside', 8]]);
  bump(M, 'fkCross_' + tac); M.ctx = 'fkCross_' + tac;
  const line = clamp(spot.x * g + 13, 34.5, 38.5);
  const c = boxSetup(M, team, sg, taker, { line, wall: true });
  // 两人人墙
  const dl = Math.hypot(c.goal.x - spot.x, -spot.z) || 1, ux = (c.goal.x - spot.x) / dl, uz = -spot.z / dl;
  [opp.players[7], opp.players[8]].forEach((q, i) => place(q, { x: spot.x + ux * 9.15 - uz * (i - 0.5) * 0.8, z: spot.z + uz * 9.15 + ux * (i - 0.5) * 0.8 }, yawTo(c.goal, spot)));
  place(taker, { x: spot.x - ux * 3.4, z: spot.z - uz * 3.4 + 1.2 }, Math.atan2(ux, uz));
  place(M.ref, { x: spot.x - ux * 2 - uz * 7, z: spot.z - uz * 2 + ux * 7 });
  M.cam.aim = { x: g * (PT.hx - 12), z: spot.z * 0.3, w: 0.5 };
  M.poss = team.id;
  say(M, `${team.short}的任意球，${taker.name}准备把球吊入禁区。`);
  for (let i = 0; i < 3; i++) { jostle(M, c); yield* wait(M, 0.55); }
  emit(M, 'whistle');
  yield* wait(M, 0.4);
  M.live = true;
  M.replayFrom = M.tick - 10; M.keyTicks.length = 0;
  const kick = (B, y, o = {}) => kickDead(M, taker, B, y, { speed: 19, apex: o.apex ?? M.rnd(4.5, 6), curve: -sg * 1.2, v: 4.6 });
  if (tac === 'offside') {
    // 抢点的人启动早了
    const r = c.R[M.chance(0.5) ? 'mid' : 'far'];
    go(r.q, r.Z, 7.8);
    yield* wait(M, 0.25);
    const Tf = yield* kick(jit(M, r.Z, 0.6), HB);
    crash(M, c, r.Z, Tf);
    yield* wait(M, Math.min(0.7, Tf * 0.5));
    return { type: 'offside', who: r.q };
  }
  return yield* ROUTINES[tac](M, c, kick);
}
