// 成套的进攻打法：从中场推进到完成射门的一整段配合。每一种都有自己的节奏（慢—慢—快）和失败的可能，
// 落点都挑在没人的地方；同一种打法不会连着出现
import { BR, PT, clamp, d2, yawTo } from './util.js';
import { ANIMS } from './anim.js';
import { A, axOf, azOf, other, outfield, nearest, emit, say, act, go, free, giveBall, spawn, wait, until, actHit, launch, collect, pass, carry } from './engine.js';
import { roll, pickW, ballToGoal, finish, airStrike, crossAndStrike, STRIKES, carryBeat, badPass, gkGather, clearSpot, chase, laneOf, maybeBox } from './plays.js';

const FAIL = [['hold', 3], ['save', 2.6], ['wide', 2.2], ['over', 1.8], ['post', 1.2], ['block', 1.2]];
const FAIL_AIR = [['hold', 3], ['save', 2.5], ['wide', 2.5], ['over', 2.5], ['post', 1.2]];
const FAIL_1V1 = [['hold', 5], ['wide', 2], ['post', 1.5], ['save', 2.5]];
const WG = (t, sg) => t.players[sg < 0 ? 8 : 10], FB = (t, sg) => t.players[sg < 0 ? 1 : 4], IM = (t, sg) => t.players[sg < 0 ? 5 : 7];
const sideOf = (M, p) => (p.n === 8 || p.n === 1 || p.n === 5 ? -1 : p.n === 10 || p.n === 4 || p.n === 7 ? 1 : Math.abs(azOf(p)) > 4 ? Math.sign(azOf(p)) : M.chance(0.5) ? 1 : -1);
const goalOf = (team) => ({ x: team.dir * PT.hx, z: 0 });
// 慢慢跑向预定位置（而不是冲过去再站着等）
const jog = (q, pt, T = 2.8) => go(q, pt, clamp(d2(q, pt) / T, 2.2, 7.6));
// 在预定位置附近挑一块没人的地方
const near = (M, team, from, ax, az, r = 3) => clearSpot(M, team, from, ax - r, ax + r, az, r, 6).pt;

// 把球交到起手的人脚下
function* feed(M, p, q, to) {
  if (p === q) { yield* carry(M, p, to, 6.4, 1.4); return; }
  const dist = d2(p, to);
  go(q, to, 7.8);
  yield* pass(M, p, q, { to, lofted: dist > 26 || (dist > 15 && laneOf(M, p.team, p, to) < 0) });
}
function* oneOnOne(M, team, q, base = 0.36) {
  const gk = other(M, team).gk, sg = azOf(q) >= 0 ? 1 : -1;
  chase(M, team, q).forEach((o, i) => go(o, { x: clamp(q.x + team.dir * (3 + i * 1.5), -51, 51), z: q.z + (i ? 2 : -2) }, 7.2));
  go(gk, { x: gk.x + (q.x - gk.x) * 0.3, z: gk.z + (q.z - gk.z) * 0.3 }, 6);
  yield* carry(M, q, A(team, Math.min(axOf(q) + 4.5, 44), azOf(q) * 0.8), 7.6, 1.3);
  const out = roll(M, team, base, FAIL_1V1);
  const r = yield* finish(M, q, { outcome: out, anim: 'kick', speed: 23, apex: 0.12, aim: out === 'goal' ? { y: 0.3, az: -sg * M.rnd(2.3, 3.2) } : undefined });
  r.how = r.how || 'oneonone';
  return r;
}

// 边路撞墙 → 下底 → 倒三角 / 回敲弧顶
function* wingGiveGo(M, team, p) {
  const sg = sideOf(M, p), w = WG(team, sg), st = team.players[9];
  const m = IM(team, sg) === p ? team.players[6] : IM(team, sg), e = IM(team, -sg) === p ? team.players[6] : IM(team, -sg);
  if (p === st) return null;
  say(M, `${team.short}把球分到边路——`);
  const wa = clamp(axOf(p) + 6, 22, 31);
  yield* feed(M, p, w, near(M, team, p, wa, sg * 26, 2.5));
  const Wm = near(M, team, w, wa + 5, sg * 16.5, 2.5);
  go(m, Wm, 7.8);
  yield* carry(M, w, A(team, wa + 2.5, sg * 25), 4.2, 0.7);
  yield* pass(M, w, m, { to: Wm, quick: true });
  const R = near(M, team, m, 43.5, sg * 24, 2.5);
  w.acc = 30; go(w, R, 8.6);
  yield* wait(M, 0.1);
  chase(M, team, R, 1);
  yield* pass(M, m, w, { to: R, quick: true, ease: 0.15 });
  w.acc = 0; free(m);
  say(M, `撞墙配合！${w.name}插到了底线附近。`);
  jog(st, A(team, 40.5, sg * 3)); jog(e, A(team, 34, -sg * 3.5));
  yield* carryBeat(M, w, A(team, 48.6, sg * M.rnd(10, 13)), 7.4, 3, 0.5);
  const bt = yield* maybeBox(M, w, 0.12);
  if (bt) return bt;
  if (M.chance(0.15)) return yield* badPass(M, w, st, A(team, 42, sg * 1.5));
  if (M.chance(0.62)) {
    const out = roll(M, team, 0.34, [['hold', 3], ['save', 2], ['wide', 2], ['over', 2.5], ['block', 2]]);
    say(M, '倒三角回传！');
    const r = yield* crossAndStrike(M, w, st, A(team, 42, sg * 1.5), 'tap', { anim: 'kick', apex: 0, speed: 15 }, { outcome: out, speed: 25 });
    r.how = r.how || 'cutback';
    return r;
  }
  const out = roll(M, team, 0.2, FAIL);
  say(M, `回敲弧顶，${e.name}迎球怒射！`);
  go(st, A(team, 45.5, sg * 4.5), 3.6);        // 中锋往前点跑，把中卫带走
  const r = yield* crossAndStrike(M, w, e, A(team, 35.5, -sg * 3), 'drive', { anim: 'kick', apex: 0, speed: 16 }, { outcome: out });
  r.how = r.how || 'long';
  return r;
}

// 肋部直塞 → 小角度横传 → 门前包抄
function* halfSpace(M, team, p) {
  const sg = sideOf(M, p), gk = other(M, team).gk;
  const run = WG(team, sg) === p ? IM(team, sg) : WG(team, sg);
  const st = team.players[9] === p ? WG(team, -sg) : team.players[9];
  const k = team.players[7] !== run && team.players[7] !== st ? team.players[7] : team.players[6];
  yield* feed(M, p, k, near(M, team, p, clamp(axOf(p) + 4, 23, 30), sg * 5));
  go(run, A(team, 35, sg * 17), 6.5);
  yield* carry(M, k, A(team, Math.min(axOf(k) + 2, 31), azOf(k)), 3.6, 0.7);       // 持球观察
  const cs = clearSpot(M, team, k, 39.5, 45.5, sg * 12.5, 5, 16);
  if (!cs || cs.open < 2.2 || cs.lane < -0.3) return null;
  go(st, A(team, 44, -sg * 2.5), 7.2); go(WG(team, -sg) === st ? IM(team, -sg) : WG(team, -sg), A(team, 42.5, -sg * 8), 7);
  say(M, `${k.name}抬头看了一眼——一脚直塞打穿肋部！`);
  chase(M, team, cs.pt, 1);
  yield* pass(M, k, run, { to: cs.pt, speed: 18, ease: 0.12 });
  const B = A(team, 47.5, -sg * 2.5), x = M.r();
  if (x < 0.13) {
    say(M, `${run.name}横传——${gk.name}倒地把球按住了。`);
    yield* pass(M, run, st, { to: { x: gk.x - team.dir * 1.6, z: gk.z + sg * team.dir * 1.2 }, speed: 15, noWait: true });
    yield* gkGather(M, gk, true);
    return { type: 'hold', how: 'smother' };
  }
  if (x < 0.25) return yield* badPass(M, run, st, B);
  const out = roll(M, team, 0.42, [['hold', 3], ['wide', 2], ['post', 1.5], ['save', 2.5], ['over', 1.5]]);
  say(M, '横传门前——');
  const r = yield* crossAndStrike(M, run, st, B, 'tap', { anim: 'kick', apex: 0, speed: 17 }, { outcome: out, speed: 22 });
  r.how = r.how || 'tap';
  return r;
}

// 中路三脚一脚传递 → 打穿防线 → 单刀
function* tikiTaka(M, team, p) {
  const st = team.players[9], sg = M.chance(0.5) ? 1 : -1, w = WG(team, sg);
  if (p === st || p === w) return null;
  const c = team.players[7] === p ? team.players[5] : team.players[7];
  const s1 = clamp(axOf(p) + 9, 26, 32), S1 = near(M, team, p, s1, 0), S2 = near(M, team, S1, s1 - 4.5, -sg * 6, 2.5);
  go(st, S1, 6.5); go(c, { x: S2.x - team.dir * 2, z: S2.z }, 7);
  say(M, `${team.short}在中路连续一脚传递——`);
  yield* pass(M, p, st, { to: S1 });
  yield* pass(M, st, c, { to: S2, quick: true, speed: 13 });
  const cs = clearSpot(M, team, c, Math.max(M.offAx + 4, 36), 44, sg * 9, 6, 16);
  if (!cs || cs.open < 2.6 || cs.lane < 0) return null;
  go(w, cs.pt, 8.5); chase(M, team, cs.pt);
  yield* pass(M, c, w, { to: cs.pt, quick: true, speed: 19, ease: 0.12 });
  say(M, `打穿了！${w.name}形成单刀！`, 1);
  return yield* oneOnOne(M, team, w);
}

// 大范围转移 → 边锋一对一内切 → 兜射远角
function* switchCutIn(M, team, p) {
  const sg = -sideOf(M, p), w = WG(team, sg);
  if (w === p) return null;
  const T = near(M, team, null, clamp(axOf(p) + 10, 27, 34), sg * 26, 3);
  go(w, T, 7.5);
  say(M, `${p.name}抬头观察，大范围转移！`);
  yield* pass(M, p, w, { to: T, lofted: true });
  say(M, `${w.name}拿球内切——`);
  yield* carryBeat(M, w, A(team, M.rnd(33, 36), sg * M.rnd(10, 13)), 7.2, 4, 0.9);
  const out = roll(M, team, 0.24);
  const r = yield* finish(M, w, { outcome: out, mirror: sg > 0, speed: 24, apex: 2.0, curve: -sg * 2.2, aim: out === 'goal' ? { y: M.rnd(1.5, 2.15), az: -sg * M.rnd(2.6, 3.3) } : undefined });
  r.how = r.how || 'curl';
  return r;
}

// 下底传中找后点 → 头球回敲 → 中路抢点
function* farPostKnock(M, team, p) {
  const sg = sideOf(M, p), w = Math.abs(azOf(p)) > 14 && p.role !== 'DF' ? p : WG(team, sg);
  const far = WG(team, -sg) === w ? IM(team, -sg) : WG(team, -sg), st = team.players[9] === w ? team.players[7] : team.players[9];
  if (far === p || st === p || far === st) return null;
  if (p !== w) yield* feed(M, p, w, near(M, team, p, clamp(axOf(p) + 8, 30, 38), sg * 26.5, 2.5));
  go(far, A(team, 43.5, -sg * 9), 7.4); go(st, A(team, 40.5, sg * 1), 7);
  say(M, `${w.name}沿边路下底……`);
  yield* carryBeat(M, w, A(team, M.rnd(42, 46), sg * M.rnd(26, 30)), 7.3, 4);
  const B1 = A(team, 46.5, -sg * 6.5), B2 = A(team, 46, sg * 0.5), goal = goalOf(team);
  const kind = pickW(M, [['header', 5], ['volley', 3], ['bicycle', 1]]), K = STRIKES[kind];
  const out = roll(M, team, 0.3, FAIL_AIR);
  w.tx = w.x; w.tz = w.z; w.maxV = 0; w.yawLock = yawTo(w, B1);
  yield* actHit(M, w, 'kickHard');
  launch(M, { x: B1.x, y: ANIMS.header.ballY, z: B1.z }, { speed: 18, apex: 6 });
  emit(M, 'kick', { power: 0.8 }); M.stats[team.id].passes++;
  w.yawLock = null; w.maxV = 7;
  say(M, '传中找后点——');
  yield* airStrike(M, far, B1, yawTo(B1, B2), 'header');
  emit(M, 'kick', { power: 0.4 }); M.stats[team.id].passes++;
  say(M, `${far.name}后点把球顶回门前！`);
  launch(M, { x: B2.x, y: ANIMS[K.anim].ballY, z: B2.z }, { speed: 11, apex: 1.3 });
  let yaw = yawTo(B2, goal); if (K.back) yaw += Math.PI;
  const lx = Math.cos(yaw), lz = -Math.sin(yaw);
  yield* airStrike(M, st, B2, yaw, K.anim, K.sided ? (B1.x - B2.x) * lx + (B1.z - B2.z) * lz > 0 : false);
  const r = yield* ballToGoal(M, st, { ...K.shot, outcome: out });
  r.how = r.how || 'relay';
  return r;
}

// 漏球：传向回撤的中锋，中锋一漏，身后插上的人拿球打门
function* dummyPlay(M, team, p) {
  const st = team.players[9], sg = M.chance(0.5) ? 1 : -1, r = WG(team, sg);
  if (p === st || p === r || axOf(p) > 28) return null;
  const D = A(team, clamp(axOf(p) + 11, 29, 34), M.rnd(-2, 2));
  go(st, D, 6.5);
  yield* carry(M, p, { x: p.x + team.dir * 2, z: p.z }, 4, 0.6);
  const dl = d2(p, D) || 1, ux = (D.x - p.x) / dl, uz = (D.z - p.z) / dl;
  const T = { x: clamp(D.x + ux * 7.5, -47, 47), z: clamp(D.z + uz * 7.5, -16, 16) };
  let open = 9; for (const o of other(M, team).players) if (o.role !== 'GK') open = Math.min(open, d2(o, T));
  if (open < 2.2) return null;
  go(r, T, 8.3);
  say(M, `${p.name}一脚直传找${st.name}——`);
  spawn(M, (function* () {
    yield* until(M, () => !M.ball.owner && d2(M.ball, st) < 2.6, 3);
    st.tx = st.x; st.tz = st.z; st.yawLock = yawTo(st, p); act(st, 'stepover');
    say(M, `${st.name}一漏！`, 1);
    yield* wait(M, 0.8); st.yawLock = null;
  })());
  yield* pass(M, p, r, { to: T, speed: 19, ease: 0.1 });
  say(M, `${r.name}从身后插上拿到了球！`);
  const out = roll(M, team, 0.28, FAIL);
  const res = yield* finish(M, r, { outcome: out, anim: 'kick', speed: 26, apex: 0.3 });
  res.how = res.how || 'placed';
  return res;
}

// 长传找中锋 → 头球摆渡 → 后插上的中场凌空抽射
function* targetKnock(M, team, p) {
  const st = team.players[9], opp = other(M, team);
  if (p === st || axOf(p) > 20 || axOf(st) < axOf(p) + 15 || st.stun > 0) return null;      // 中锋得在前面等着，才有长传可打
  const bx = Math.min(axOf(st) + M.rnd(2, 5), 39), B = A(team, bx, clamp(azOf(st) * 0.8 + M.rnd(-2, 2), -14, 14));      // 往中锋所在的位置吊
  const k = nearest(team.players.filter((q) => q.role === 'MF' && q !== p), B), sg = azOf(k) >= 0 ? 1 : -1, L = A(team, bx - 6.5, sg * 5);
  go(k, { x: L.x - team.dir * 3, z: L.z }, 8);
  say(M, `${p.name}长传找前场的${st.name}——`);
  yield* pass(M, p, st, { to: B, lofted: true, noWait: true, y: ANIMS.header.ballY, apex: d2(p, B) * 0.17, speed: 20 });
  const d = nearest(outfield(opp), B);
  spawn(M, (function* () {
    const f = M.ball.flight; if (!f) return;
    go(d, { x: B.x + team.dir * 0.9, z: B.z + 0.4 }, 8.4);
    yield* until(M, () => !M.ball.flight || f.T - f.t <= ANIMS.header.hit - 0.05, 9);
    d.yawLock = yawTo(d, p); act(d, 'header');
    yield* wait(M, 0.8); if (M.ball.owner !== d) free(d);
  })());
  yield* airStrike(M, st, B, yawTo(B, L), 'header');
  emit(M, 'kick', { power: 0.4 }); M.stats[team.id].passes++;
  say(M, `${st.name}力压后卫，头球摆渡！`);
  launch(M, { x: L.x, y: BR, z: L.z }, { speed: 11, apex: 1.2 });
  const out = roll(M, team, 0.2, FAIL);
  let r;
  if (d2(k, L) < 3.6) {
    yield* airStrike(M, k, L, yawTo(L, goalOf(team)), 'kickHard');
    say(M, `${k.name}迎球就是一脚！`);
    r = yield* ballToGoal(M, k, { outcome: out, speed: 31, apex: M.rnd(0.6, 1.4), wobble: 0.12 });
  } else {
    // 离得远：先把球接下来再打
    yield* collect(M, k);
    say(M, `${k.name}拿到第二点，调整一步起脚！`);
    r = yield* finish(M, k, { outcome: out, speed: 30, apex: M.rnd(0.6, 1.4), wobble: 0.1 });
  }
  r.how = r.how || 'long';
  return r;
}

// 边锋拿球等一拍 → 边后卫套边 → 一脚传中 → 前点 / 后点抢点
function* overlapCross(M, team, p) {
  const sg = sideOf(M, p), w = WG(team, sg), fb = FB(team, sg), st = team.players[9], far = WG(team, -sg);
  if (p === fb || p === st || p === far) return null;
  const wa = clamp(axOf(p) + 6, 26, 33);
  if (p !== w) yield* feed(M, p, w, near(M, team, p, wa, sg * 24, 2.5));
  const O = A(team, 43.5, sg * 30);
  fb.acc = 24; go(fb, O, 8.5);
  say(M, `${w.name}拿球等了一拍——${fb.name}从身后高速套上！`);
  yield* carry(M, w, A(team, axOf(w) + 2.5, sg * 19.5), 3.2, 1.5);
  yield* until(M, () => axOf(fb) > axOf(w) + 1.5, 2.5);
  yield* pass(M, w, fb, { to: O, ease: 0.15 });
  fb.acc = 0;
  go(far, A(team, 43.5, -sg * 6), 7.5); go(st, A(team, 41, sg * 3), 7.5);
  const tgt = M.chance(0.6) ? st : far, B = tgt === st ? A(team, 46, sg * 2.5) : A(team, 45, -sg * 5);
  if (M.chance(0.14)) return yield* badPass(M, fb, tgt, B);
  const kind = pickW(M, [['header', 5], ['volley', 2.5], ['dive', 1.5], ['bicycle', 0.8]]);
  const out = roll(M, team, 0.27, FAIL_AIR);
  say(M, '一脚传中！');
  const r = yield* crossAndStrike(M, fb, tgt, B, kind, { apex: M.rnd(3.5, 5.5), speed: 18 }, { outcome: out });
  r.how = r.how || kind;
  return r;
}

// 边路三角：中场给边锋 → 边锋回做边后卫 → 边后卫一脚打身后，传完球的中场从肋部插上（第三人）→ 下底倒三角 / 横传后点
function* wingTriangle(M, team, p) {
  const sg = sideOf(M, p), w = WG(team, sg), fb = FB(team, sg), st = team.players[9], m = IM(team, sg), far = WG(team, -sg);
  if (p === w || p === fb || p === st || p === far || m === fb) return null;
  const wa = clamp(axOf(p) + 5, 20, 29);
  say(M, `${team.short}在边路形成三角——`);
  if (p !== m) yield* feed(M, p, m, near(M, team, p, wa, sg * 14, 2.5));
  // 边锋回撤到脚下要球，边后卫在他身后接应
  const Wf = A(team, wa - 1.5, sg * 28.5);
  jog(fb, Wf, 1.4);
  yield* carry(M, m, A(team, axOf(m) + 1.5, azOf(m)), 3.6, 0.5);
  const Ww = clearSpot(M, team, m, wa + 3, wa + 8, sg * 26, 3, 12).pt;       // 边锋要球的位置：挑一条传得过去的线路
  if (laneOf(M, team, m, Ww) < -0.7) return null;
  go(w, Ww, 7);
  yield* pass(M, m, w, { to: Ww, speed: 15 });
  // 中场传完就从肋部往身后插
  m.acc = 28; go(m, A(team, wa + 9, sg * 17), 8.3);
  yield* pass(M, w, fb, { to: Wf, quick: true, speed: 13 });
  say(M, `${w.name}回做给${fb.name}——`);
  const cs = clearSpot(M, team, fb, 38.5, 45.5, sg * 15.5, 5.5, 20);
  if (!cs || cs.open < 2 || laneOf(M, team, fb, cs.pt, 3.6) < -0.5) { m.acc = 0; return null; }
  go(m, cs.pt, 8.6); chase(M, team, cs.pt, 1);
  go(w, A(team, wa + 12, sg * 30), 7.5);          // 边锋转身沿边线前插，带走盯他的人
  if (M.chance(0.1)) { m.acc = 0; return yield* badPass(M, fb, m, cs.pt); }
  yield* pass(M, fb, m, { to: cs.pt, quick: true, speed: 18.5, ease: 0.12 });
  m.acc = 0;
  say(M, `${fb.name}一脚打身后，${m.name}从肋部插上——三角配合撕开了边路！`, 1);
  jog(st, A(team, 41, sg * 2.5), 1.6); jog(far, A(team, 43, -sg * 6), 1.8);
  yield* carryBeat(M, m, A(team, 48.3, sg * M.rnd(9.5, 12)), 7.4, 2.6, 0.4);
  const bt = yield* maybeBox(M, m, 0.12);
  if (bt) return bt;
  const x = M.r();
  if (x < 0.15) return yield* badPass(M, m, st, A(team, 42, sg * 1.5));
  if (x < 0.68) {
    const out = roll(M, team, 0.36, [['hold', 3], ['save', 2], ['wide', 2], ['over', 2.5], ['block', 2]]);
    say(M, '倒三角回传！');
    const r = yield* crossAndStrike(M, m, st, A(team, 42, sg * 1.5), 'tap', { anim: 'kick', apex: 0, speed: 15 }, { outcome: out, speed: 25 });
    r.how = r.how || 'cutback';
    return r;
  }
  const out = roll(M, team, 0.4, FAIL_1V1);
  say(M, '横传后点——');
  const r = yield* crossAndStrike(M, m, far, A(team, 47, -sg * 4), 'tap', { anim: 'kick', apex: 0, speed: 17 }, { outcome: out, speed: 22 });
  r.how = r.how || 'tap';
  return r;
}

// 边后卫内插：边锋贴着边线拿球把人吸过来，边后卫从他内侧的肋部高速插上，接直塞下底，倒三角给弧顶的中场 / 前点的中锋
function* underlapCutback(M, team, p) {
  const sg = sideOf(M, p), w = WG(team, sg), fb = FB(team, sg), st = team.players[9];
  const e = IM(team, sg) === p ? team.players[6] : IM(team, sg);
  if (p === fb || p === st || e === fb || e === w) return null;
  const wa = clamp(axOf(p) + 6, 25, 32);
  if (p !== w) yield* feed(M, p, w, near(M, team, p, wa, sg * 27, 2.5));
  else if (axOf(w) < wa - 3) yield* carryBeat(M, w, A(team, wa, sg * 27), 6.6, 2.4, 0.5);
  fb.acc = 24; go(fb, A(team, wa + 3, sg * 17), 8.5);
  say(M, `${w.name}贴着边线拿球——${fb.name}从内侧的肋部高速插上！`);
  yield* carry(M, w, A(team, axOf(w) + 2, sg * 28.5), 3, 1.4);
  yield* until(M, () => axOf(fb) > axOf(w) - 1.5, 2.2);
  const cs = clearSpot(M, team, w, 39, 45.5, sg * 14.5, 5.5, 20);
  if (!cs || cs.open < 2 || laneOf(M, team, w, cs.pt, 3.6) < -0.5) { fb.acc = 0; return null; }
  go(fb, cs.pt, 8.6); chase(M, team, cs.pt, 1);
  if (M.chance(0.1)) { fb.acc = 0; return yield* badPass(M, w, fb, cs.pt); }
  yield* pass(M, w, fb, { to: cs.pt, speed: 17.5, ease: 0.12 });
  fb.acc = 0;
  jog(st, A(team, 43.5, sg * 1.5), 1.5); jog(e, A(team, 35.5, sg * 2.5), 1.6);
  yield* carryBeat(M, fb, A(team, 48.4, sg * M.rnd(9, 11.5)), 7.4, 2.4, 0.4);
  const bt = yield* maybeBox(M, fb, 0.12);
  if (bt) return bt;
  const x = M.r();
  if (x < 0.14) return yield* badPass(M, fb, st, A(team, 43, sg * 1.5));
  if (x < 0.56) {
    const out = roll(M, team, 0.2, FAIL);
    say(M, `倒三角回敲弧顶，${e.name}迎球怒射！`);
    const r = yield* crossAndStrike(M, fb, e, A(team, 35.5, sg * 2), 'drive', { anim: 'kick', apex: 0, speed: 16 }, { outcome: out });
    r.how = r.how || 'long';
    return r;
  }
  const out = roll(M, team, 0.36, [['hold', 3], ['save', 2], ['wide', 2], ['over', 2.5], ['block', 2]]);
  say(M, '倒三角找前点！');
  const r = yield* crossAndStrike(M, fb, st, A(team, 44.5, sg * 2.5), 'tap', { anim: 'kick', apex: 0, speed: 15 }, { outcome: out, speed: 24 });
  r.how = r.how || 'cutback';
  return r;
}

const MOVES = [
  ['wingTriangle', wingTriangle, '边路三角配合', 3.6], ['underlapCutback', underlapCutback, '边后卫内插', 2.6],
  ['wingGiveGo', wingGiveGo, '边路撞墙', 3], ['halfSpace', halfSpace, '肋部渗透', 3], ['tikiTaka', tikiTaka, '中路连续传递', 2.6], ['switchCutIn', switchCutIn, '转移内切', 2.4],
  ['farPostKnock', farPostKnock, '后点回敲', 2.2], ['dummyPlay', dummyPlay, '漏球配合', 1.8], ['targetKnock', targetKnock, '长传摆渡', 1.8], ['overlapCross', overlapCross, '套边传中', 2.8],
];
const CENTRAL = { halfSpace: 1, tikiTaka: 1, dummyPlay: 1, targetKnock: 1 };
export function* attackMove(M, team, p) {
  const hist = M.moveHist || (M.moveHist = []);
  const tbl = MOVES.filter((m) => !M.forcePlay || m[0] === M.forcePlay);
  // 教练的进攻重点：打边路 / 打中路 / 长传找中锋
  const tw = team.tac.wing, wt = (y) => y[3] * (hist.includes(y[0]) ? 0.15 : 1) * Math.max(0.15, CENTRAL[y[0]] ? 1 - 0.75 * tw : 1 + 0.75 * tw) * (y[0] === 'targetKnock' ? 1 + 2 * team.tac.direct : 1);
  let sum = 0; for (const m of tbl) sum += wt(m);
  let x = M.r() * sum, m = tbl[0];
  for (const y of tbl) { x -= wt(y); if (x <= 0) { m = y; break; } }
  M.ctx = 'move_' + m[0];
  M.replayFrom = Math.max(0, M.tick - 90); M.keyTicks.length = 0;
  const r = yield* m[1](M, team, p);
  if (!r) return null;
  hist.push(m[0]); if (hist.length > 3) hist.shift();
  M.cnt['move_' + m[0]] = (M.cnt['move_' + m[0]] || 0) + 1;
  if (r.type === 'goal' && !r.rebound) r.move = m[2];
  return r;
}

// 前场抢断：前锋扑向后场拿球的后卫，断下来直接打门。team = 抢球的一方
export function* pressSteal(M, team, v) {
  const f = nearest(team.players.filter((q) => q.role === 'FW' && q.stun <= 0), v);
  if (!f || d2(f, v) > 17) return null;
  M.ctx = 'move_press';
  say(M, `${f.name}高位逼抢——`);
  f.acc = 30;
  go(v, { x: v.x, z: v.z + (v.z > 0 ? -3 : 3) }, 2.6);       // 后卫想横向摆脱
  // 冲到后卫身前一步的位置出脚，不撞进人里
  yield* until(M, () => { const d = d2(f, v) || 1; go(f, { x: v.x + (f.x - v.x) / d * 1.3, z: v.z + (f.z - v.z) / d * 1.3 }, 8.6); return d < 1.9; }, 2.3);
  if (d2(f, v) > 2.4) { free(f); return null; }
  f.yawLock = yawTo(f, M.ball); act(f, 'poke');
  yield* wait(M, ANIMS.poke.hit);
  emit(M, 'tackle'); act(v, 'stumble'); v.stun = 1.2;
  giveBall(M, f); f.yawLock = null; f.acc = 0;
  M.cnt.move_press = (M.cnt.move_press || 0) + 1;
  say(M, `断下来了！${f.name}直接杀向球门！`, 1);
  M.replayFrom = Math.max(0, M.tick - 120); M.keyTicks.length = 0;
  const sd = f.z >= v.z ? 1 : -1;
  yield* carry(M, f, { x: v.x + team.dir * 1.5, z: v.z + sd * 2.6 }, 7.2, 0.9);       // 从后卫身侧绕过去
  yield* carry(M, f, A(team, clamp(axOf(f) + 7, 36, 42), azOf(f) * 0.5), 7.8, 1.4);
  const out = roll(M, team, 0.33, [['hold', 4], ['save', 3], ['wide', 2.5], ['post', 1.5]]);
  const r = yield* finish(M, f, { outcome: out, anim: 'kick', speed: 24, apex: 0.15 });
  r.how = r.how || 'oneonone';
  if (r.type === 'goal' && !r.rebound) r.move = '前场抢断';
  return r;
}
