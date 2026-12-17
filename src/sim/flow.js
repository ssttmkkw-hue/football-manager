// 整场比赛流程：开球 → 一次次控球回合 → 结算 → 进球庆祝/回放 → 中场/终场
import { DT, BR, PT, clamp, lerp, d2, yawTo } from './util.js';
import { ANIMS } from './anim.js';
import { A, axOf, azOf, other, outfield, nearest, minuteOf, emit, say, logEv, act, go, free, glide, place, giveBall,
  releaseAll, wait, until, flightDone, launch, collect, pass, carry, createMatch, spawn, holdPose } from './engine.js';
import { roll, pickW, genericFinisher, tackleEvent, badPass, freeKick, penalty, airStrike, duel, through, maybeBox } from './plays.js';
import { cornerKick, freeKickCross } from './setplay.js';
import { attackMove, pressSteal } from './moves.js';
import { CLASSICS, CLASSIC_MAP } from './classics.js';
import { counterAttack } from './counter.js';
import { cardFor, book } from './cards.js';
import { kindOf, tacticLine } from './kinds.js';
import { wasteTime, diveCheck, emptyNet } from './tricks.js';

const HALF = 45 * 60;

function* kickoff(M, tid) {
  const t = M.teams[tid], b = M.ball;
  emit(M, 'cut'); M.live = false;
  yield* wait(M, 0.05);
  M.side.length = 0;
  for (const team of M.teams) {
    for (const p of team.players) {
      place(p, A(team, Math.min(p.home.ax * 0.85 - 5, -2.5), p.home.az), yawTo({ x: 0, z: 0 }, { x: team.dir, z: 0 }));
      p.scripted = false;
    }
  }
  const st = t.players[9], mf = t.players[6];
  place(st, A(t, -0.5, 0.2)); place(mf, A(t, -9, 2));
  place(M.ref, { x: 0, z: 9 }); M.ref.scripted = false;
  M.dead = true; M.counter = null;
  b.x = 0; b.z = 0; b.y = BR; b.vx = b.vy = b.vz = 0; b.flight = null;
  giveBall(M, st);
  releaseAll(M);
  yield* wait(M, 1.3);
  emit(M, 'whistle');
  yield* wait(M, 0.4);
  M.live = true;
  yield* pass(M, st, mf, { to: A(t, -9, 2), quick: true });
}

const bump = (M, k) => { M.cnt[k] = (M.cnt[k] || 0) + 1; };
const pressure = (M, p) => { let d = 99; for (const o of other(M, p.team).players) if (o.role !== 'GK') d = Math.min(d, d2(o, p)); return d; };
const bestOf = (list) => list.reduce((a, b) => (b.sc > a.sc ? b : a));

// 评估每个队友的传球线路：线路上（一个随距离变宽的锥形）有对手就不能传地面球，
// 远一点可以改挑传，近的直接放弃；跑动中的人传身前，前插的人传到跑动路线上
export function passOptions(M, p) {
  const team = p.team, opp = other(M, team), out = [];
  for (const q of outfield(team)) {
    if (q === p || q.stun > 0) continue;
    const run = !!q.run && q.run.deep && q.run.i === q.run.pts.length - 1 && !q.scripted;
    let to;
    if (run) {
      const w = q.run.pts[q.run.i], dx = w.x - q.x, dz = w.z - q.z, dl = Math.hypot(dx, dz) || 1, L = Math.min(dl, 10);
      to = { x: q.x + (dx / dl) * L, z: q.z + (dz / dl) * L };
    } else to = { x: q.x + q.vx * 0.55 + team.dir * 1.2, z: q.z + q.vz * 0.55 };
    to.x = clamp(to.x, -50, 50); to.z = clamp(to.z, -32, 32);
    const dist = d2(p, to);
    if (dist < 5 || dist > 42) continue;
    const ux = (to.x - p.x) / dist, uz = (to.z - p.z) / dist;
    let margin = 9, blocker = null, open = 9, close = false;
    for (const o of opp.players) {
      open = Math.min(open, d2(o, to));
      const rx = o.x - p.x, rz = o.z - p.z, al = rx * ux + rz * uz;
      if (al < 0.8 || al > dist + 1) continue;
      const m = Math.abs(rx * uz - rz * ux) - (al < 4.5 ? 1.7 : 0.9 + al * 0.11);      // 贴身的人要多绕开一些
      if (m < margin) { margin = m; blocker = o; close = al < 4.5; }
    }
    const gain = (to.x - p.x) * team.dir;
    let lofted = dist > 27, ok = true;
    if (margin < 0) { if (dist > 20 && open > 4 && !close) lofted = true; else ok = false; }
    if (open < (run ? 2.6 : 1.6)) ok = false;
    let sc = gain * 0.5 + open * 0.8 + Math.min(margin, 4) * 0.6 - Math.abs(dist - 15) * 0.14 + (run ? 7 : 0) - (lofted ? 9 : 0) + M.rnd(0, 6);
    if (gain < -12) sc -= 10;
    out.push({ q, to, dist, gain, margin, blocker, open, lofted, ok, sc, run });
  }
  return out;
}

// 从 a 到 b 的地面传球线路有多干净（< 0 = 有人挡着）
function lane(M, team, a, b) {
  const dist = d2(a, b) || 1, ux = (b.x - a.x) / dist, uz = (b.z - a.z) / dist;
  let m = 9;
  for (const o of other(M, team).players) {
    const rx = o.x - a.x, rz = o.z - a.z, al = rx * ux + rz * uz;
    if (al < 0.8 || al > dist + 1) continue;
    m = Math.min(m, Math.abs(rx * uz - rz * ux) - (al < 4.5 ? 1.7 : 0.9 + al * 0.11));
  }
  return m;
}
const openAt = (M, team, pt) => { let d = 9; for (const o of other(M, team).players) d = Math.min(d, d2(o, pt)); return d; };
const lead = (q, R, L) => { const dl = d2(q, R) || 1, k = Math.min(1, L / dl); return { x: q.x + (R.x - q.x) * k, z: q.z + (R.z - q.z) * k }; };

// 传切配合：套边 / 二过一 / 第三人插上 / 大范围转移。场上形势合适才打得出来；
// 每一脚都是真的传球，线路被卡住就打不成，也可能被断。返回 null = 眼下没有配合可打
function* combo(M, team, p) {
  const opp = other(M, team), g = team.dir, a = axOf(p), az = azOf(p);
  const W = (ax, z) => A(team, clamp(ax, -46, 47.5), clamp(z, -31, 31));
  const mates = outfield(team).filter((q) => q !== p && q.stun <= 0 && !q.anim && !q.scripted);
  const ok = { type: 'ok' };
  const lost = (r, txt) => { bump(M, 'intercept'); say(M, `${r.name}${txt}`); return { type: 'lost' }; };
  const tbl = [];
  if (Math.abs(az) > 11 && a > -20 && a < 34) {
    const sg = Math.sign(az);
    const q = [team.players[sg < 0 ? 1 : 4], team.players[sg < 0 ? 5 : 7]].find((m) => mates.includes(m) && axOf(m) < a + 2 && d2(m, p) < 24);
    if (q && openAt(M, team, W(a + 12, sg * 30)) > 2.5) tbl.push(['overlap', 3.2, q]);
  }
  const d = defenderAhead(M, p, 10);
  if (d && a < 40) {
    let q = null, bs = -1e9;
    for (const m of mates) {
      const dist = d2(m, p), gain = (m.x - p.x) * g;
      if (dist < 5 || dist > 15 || gain < -2 || lane(M, team, p, m) < 0.6) continue;
      const sc = -Math.abs(dist - 9) + gain * 0.3 + M.rnd(0, 3);
      if (sc > bs) { bs = sc; q = m; }
    }
    if (q) {
      const R = W(Math.min(a + 13, M.offAx + 5), az - (Math.sign(azOf(q) - az) || 1) * 2.5);
      if (openAt(M, team, R) > 2.8) tbl.push(['oneTwo', 3, q, R]);
    }
  }
  {
    let best = null, bs = -1e9;
    for (const q of mates) {
      const dist = d2(q, p), gain = (q.x - p.x) * g;
      if (q.role === 'DF' || gain < 7 || dist < 9 || dist > 24 || lane(M, team, p, q) < 0.6) continue;
      for (const r of mates) {
        if (r === q || r.n === 2 || r.n === 3 || d2(r, q) > 16 || (q.x - r.x) * g < 1) continue;
        const sd = Math.sign(r.z - q.z) || 1;
        const R = { x: clamp(q.x + g * 7, -47, 47), z: clamp(q.z + sd * 6, -30, 30) };
        const op = openAt(M, team, R);
        if (op < 2.6 || R.x * g > M.offAx + 6) continue;
        const sc = op + gain * 0.2 + M.rnd(0, 3);
        if (sc > bs) { bs = sc; best = [q, r, R]; }
      }
    }
    if (best) tbl.push(['third', 2.6, ...best]);
  }
  if (Math.abs(az) > 8 && a > -30) {
    let n = 0; for (const o of opp.players) if (d2(o, p) < 13) n++;
    const sg = -Math.sign(az);
    const w = [team.players[sg < 0 ? 8 : 10], team.players[sg < 0 ? 1 : 4]].find((m) => mates.includes(m) && azOf(m) * sg > 14 && (m.x - p.x) * g > -8 && d2(m, p) > 26 && d2(m, p) < 50 && openAt(M, team, m) > 7);
    if (n >= 3 && w) tbl.push(['switch', 2.4, w]);
  }
  if (!tbl.length) return null;
  let e = tbl.find((x) => x[0] === M.forceCombo);
  if (!e) { if (M.forceCombo) return null; let sum = 0; for (const x of tbl) sum += x[1]; let x = M.r() * sum; e = tbl[0]; for (const y of tbl) { x -= y[1]; if (x <= 0) { e = y; break; } } }
  const kind = e[0], rv = opp.players;
  bump(M, 'try_' + kind); M.ctx = 'combo_' + kind;
  if (kind === 'overlap') {
    const q = e[2], sg = Math.sign(az), O = W(Math.min(a + 14, 45), sg * 30.5);
    q.run = { kind: 'overlap', pts: [W(a + 1, sg * 31), O], i: 0, t: 5, v: 8.4, deep: true };
    go(p, W(a + 3, az - sg * 4.5), 3.4);       // 持球人放慢往里带，把防守人吸过来，等队友从外面插上
    yield* until(M, () => axOf(q) > axOf(p) + 1 || pressure(M, p) < 1.7, 3);
    if (axOf(q) < axOf(p) - 3 || !q.run) return ok;
    const to = lead(q, O, 7);
    if (lane(M, team, p, to) < 0) return ok;
    const r = yield* pass(M, p, q, { to, rivals: rv });
    q.run = null;
    if (r) return lost(r, '看穿了这次套边，把球断下。');
    bump(M, 'combo_overlap');
    say(M, M.pick([`${q.name}套边插上，${p.name}顺势把球分到边路。`, `${q.name}从外线高速套上，接到了${p.name}的传球。`]));
    return ok;
  }
  if (kind === 'oneTwo') {
    const q = e[2], R = e[3];
    p.run = { kind: 'oneTwo', pts: [R], i: 0, t: 3.2, v: 8.5, deep: true };
    const r1 = yield* pass(M, p, q, { to: { x: q.x + q.vx * 0.3, z: q.z + q.vz * 0.3 }, rivals: rv });
    if (r1) { p.run = null; return lost(r1, '伸脚把传球断了下来。'); }
    const to = lead(p, R, 6.5);
    if (lane(M, team, q, to) < 0 || openAt(M, team, to) < 1.8) return ok;
    p.acc = 30;
    const r2 = yield* pass(M, q, p, { to, quick: true, rivals: rv });
    p.run = null; p.acc = 0;
    if (r2) return lost(r2, '识破了这次二过一。');
    bump(M, 'combo_oneTwo');
    say(M, M.pick([`${p.name}和${q.name}打出一次漂亮的二过一！`, `撞墙配合！${p.name}传完就跑，${q.name}一脚回敲。`]));
    return ok;
  }
  if (kind === 'third') {
    const q = e[2], r = e[3], R = e[4];
    r.run = { kind: 'third', pts: [R], i: 0, t: 3.6, v: 8.3, deep: true };
    const r1 = yield* pass(M, p, q, { to: { x: q.x, z: q.z }, rivals: rv });
    if (r1) { r.run = null; return lost(r1, '抢在前面把球断了。'); }
    const to = lead(r, R, 6);
    if (r.scripted || lane(M, team, q, to) < 0 || openAt(M, team, to) < 1.8) { r.run = null; return ok; }
    const r2 = yield* pass(M, q, r, { to, quick: true, rivals: rv });
    r.run = null;
    if (r2) return lost(r2, '读懂了这次配合，把回做的球断下。');
    bump(M, 'combo_third');
    say(M, M.pick([`${q.name}一脚回做，${r.name}第三人插上拿到球！`, `三人之间的连续一脚传递，${r.name}插到了空当里。`]));
    return ok;
  }
  const w = e[2];
  say(M, `${p.name}大范围转移，找到另一侧的${w.name}。`);
  yield* pass(M, p, w, { to: { x: clamp(w.x + g * 2.5, -48, 48), z: w.z }, lofted: true });
  bump(M, 'combo_switch');
  return ok;
}

// 带球：往没人的方向趟。防守人贴上来（挡在身前，或者贴身超过半秒）就返回他——该分个胜负了
function* dribble(M, p, T, v) {
  const team = p.team, opp = other(M, team), g = team.dir;
  let best = null, bs = -1e9;
  for (const ang of [0, 0.55, -0.55, 1.15, -1.15]) {
    const dx = Math.cos(ang) * g, dz = Math.sin(ang);
    const pt = { x: p.x + dx * 6, z: p.z + dz * 6 };
    if (Math.abs(pt.z) > 31.5 || Math.abs(pt.x) > 50) continue;
    let open = 8;
    for (const o of opp.players) open = Math.min(open, d2(o, pt));
    const sc = open + Math.cos(ang) * 3 - Math.abs(pt.z) * 0.05 + M.rnd(0, 1.5);
    if (sc > bs) { bs = sc; best = { dx, dz }; }
  }
  if (!best) { const dl = Math.hypot(p.x, p.z) || 1; best = { dx: -p.x / dl, dz: -p.z / dl }; }
  const L = v * T + 2.5;
  go(p, { x: clamp(p.x + best.dx * L, -51, 51), z: clamp(p.z + best.dz * L, -32.5, 32.5) }, v);
  let t = 0, close = 0;
  while (t < T) {
    yield; t += DT;
    if (M.time < (M.duelCd || 0)) continue;
    let d = null, dd = 2.8;
    for (const o of opp.players) { if (o.role === 'GK' || o.stun > 0 || o.anim) continue; const x = d2(o, p); if (x < dd) { dd = x; d = o; } }
    if (!d) { close = Math.max(0, close - DT); continue; }
    close += DT;
    const ahead = (d.x - p.x) * best.dx + (d.z - p.z) * best.dz > 0.8;
    if ((dd < 2.2 && ahead) || close > 0.5) return d;
  }
  return null;
}

function defenderAhead(M, p, R) {
  let d = null, dd = R;
  for (const o of other(M, p.team).players) {
    if (o.role === 'GK' || o.stun > 0 || o.anim || (o.x - p.x) * p.team.dir < 1) continue;
    const x = d2(o, p); if (x < dd) { dd = x; d = o; }
  }
  return d;
}

// 高球落点的争顶：双方各上一人，赢的人把球顶给队友（有时被对方捡到第二点）
function* aerialDuel(M, B, kt) {
  const ot = other(M, kt), b = M.ball;
  const a = nearest(outfield(kt).filter((q) => q.role !== 'DF'), B), d = nearest(outfield(ot).filter((q) => q.role !== 'FW'), B);
  const win = M.chance(0.56 + 0.16 * kt.tac.direct) ? a : d, lose = win === a ? d : a;        // 练长传冲吊的球队，中锋更会争顶
  const yaw = Math.atan2(win.team.dir, M.rnd(-0.5, 0.5));
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  spawn(M, (function* () {
    const f = b.flight;
    if (!f) return;
    go(lose, { x: B.x + fx * 0.85, z: B.z + fz * 0.85 + 0.4 }, 8.4);
    yield* until(M, () => !b.flight || f.T - f.t <= ANIMS.header.hit - 0.05, 9);
    lose.yawLock = yaw + Math.PI; act(lose, 'header');
    yield* wait(M, 0.8);
    if (b.owner !== lose) free(lose);
  })());
  yield* airStrike(M, win, B, yaw, 'header');
  emit(M, 'kick', { power: 0.5 });
  const P = { x: B.x + fx * 9, z: B.z + fz * 9 + M.rnd(-4, 4) };
  const m = nearest(outfield(win.team), P, win);
  const H = { x: clamp(lerp(P.x, m.x, 0.6), -50, 50), z: clamp(lerp(P.z, m.z, 0.6), -32, 32) };
  launch(M, { x: H.x, y: BR, z: H.z }, { speed: 12, apex: 2.2, passTo: H });
  free(win);
  const c = M.chance(0.72) ? m : nearest(outfield(other(M, win.team)), H, lose);
  go(c, H, 8.4);
  yield* collect(M, c);
  say(M, c.team === win.team ? `${win.name}争到头球，摆渡给${c.name}。` : `${win.name}争到了头球，但第二落点被${c.name}拿到。`);
}

function* gkDistribute(M, gk) {
  const t = gk.team, opp = other(M, t), b = M.ball;
  const long = () => { const q = M.pick(t.players.slice(5)); return A(t, M.rnd(-6, 10), clamp(azOf(q) + M.rnd(-4, 4), -24, 24)); };
  if (!b.held) {
    // 脚下球（回传）：不能用手，稳一下再出球
    yield* wait(M, 0.3);
    const opts = passOptions(M, gk).filter((o) => o.ok && !o.lofted && o.margin > 0.8 && o.dist < 32);
    if (opts.length && M.chance(0.88)) { const o = bestOf(opts); yield* pass(M, gk, o.q, { to: o.to, rivals: opp.players }); return; }
    const B = long();
    say(M, `${gk.name}大脚解围。`);
    yield* pass(M, gk, t.players[9], { to: B, lofted: true, noWait: true, y: ANIMS.header.ballY, apex: d2(gk, B) * 0.19, speed: 21 });
    yield* aerialDuel(M, B, t);
    return;
  }
  // 抱着球：先起身，往前走几步观察
  yield* until(M, () => !gk.anim, 2.2);
  gk.yawLock = null;
  // 打反击的球队：门将拿到球不等，马上找前面的人
  const fast = M.chance(0.35 + 0.35 * Math.max(0, -t.push) + 0.2 * Math.max(0, opp.push));
  go(gk, A(t, clamp(axOf(gk) + M.rnd(4, 8), -50, -39), clamp(azOf(gk) * 0.7 + M.rnd(-3, 3), -13, 13)), fast ? 4.6 : 3.2);
  yield* wait(M, fast ? M.rnd(0.5, 0.8) : M.rnd(1.2, 1.9));
  let opts = passOptions(M, gk).filter((o) => o.ok && !o.lofted && o.dist < (fast ? 38 : 30) && o.margin > 0.6 && o.open > 5 && (fast || o.q.role !== 'FW'));
  if (fast) { const fwd = opts.filter((o) => o.dist > 16); if (fwd.length) opts = fwd; }
  if (opts.length && M.chance(0.82)) {
    const o = bestOf(opts), low = o.dist < 14, an = ANIMS[low ? 'gkRoll' : 'gkThrow'];
    gk.tx = gk.x; gk.tz = gk.z;
    gk.yawLock = yawTo(gk, o.to);
    yield* wait(M, 0.22);
    holdPose(M, low ? 0.15 : -0.3, low ? -0.8 : 0.75, -0.28, 14);
    act(gk, an.name);
    go(o.q, o.to, 6);
    yield* wait(M, an.hit);
    launch(M, { x: o.to.x, y: BR, z: o.to.z }, { speed: low ? 12.5 : 16.5, apex: low ? 0 : o.dist * 0.07, ease: low ? 0.35 : 0.15, passTo: o.to, live: true });
    emit(M, 'kick', { power: 0.2 });
    M.stats[t.id].passes++;
    free(gk);
    say(M, low ? `${gk.name}把球滚给了${o.q.name}。` : `${gk.name}手抛球找到${o.q.name}，快速发动进攻。`);
    if (!low) M.breakAt = M.time + o.dist / 16.5;
    bump(M, 'gkThrow');
    yield* collect(M, o.q, { rivals: opp.players });
    return;
  }
  // 开大脚：助跑两步，球离手后凌空踢出
  const B = long();
  const dl = d2(gk, B) || 1, ux = (B.x - gk.x) / dl, uz = (B.z - gk.z) / dl;
  gk.yawLock = yawTo(gk, B);
  go(gk, { x: gk.x + ux * 3, z: gk.z + uz * 3 }, 4);
  yield* wait(M, 0.35);
  holdPose(M, 0.35, -0.45, -0.12, 12);
  act(gk, 'gkPunt');
  yield* wait(M, ANIMS.gkPunt.hit - 0.12);
  launch(M, { x: gk.x + ux * 1.0 + gk.vx * 0.12, y: 0.45, z: gk.z + uz * 1.0 + gk.vz * 0.12 }, { T: 0.12 });
  yield* wait(M, 0.12);
  launch(M, { x: B.x, y: ANIMS.header.ballY, z: B.z }, { speed: 21, apex: d2(b, B) * 0.2 });
  emit(M, 'kick', { power: 1 });
  free(gk);
  say(M, `${gk.name}大脚开向中场。`);
  bump(M, 'gkPunt');
  yield* aerialDuel(M, B, t);
}

// 球门球：球摆在小禁区线上，门将助跑开球——短传给拉开的中卫，或者大脚找前场
function* goalKick(M, team) {
  const gk = team.gk, b = M.ball, opp = other(M, team);
  yield* wait(M, 0.9);
  emit(M, 'cut');
  yield* wait(M, 0.05);
  for (const p of M.figs) { p.anim = null; p.stun = 0; p.glide = null; }
  for (const t of M.teams) for (const p of t.players) { place(p, A(t, clamp(p.home.ax + (t === team ? -4 : 12), -50, 30), p.home.az)); p.scripted = false; }
  place(team.players[2], A(team, -43, -14)); team.players[2].scripted = false;
  place(team.players[3], A(team, -43, 14)); team.players[3].scripted = false;
  const sg = M.chance(0.5) ? 1 : -1, spot = A(team, -47, sg * 3.5);
  const short = M.chance(0.68), tgt = short ? team.players[sg < 0 ? 2 : 3] : M.pick(team.players.slice(5));
  const B = short ? { x: tgt.x, z: tgt.z } : A(team, M.rnd(-4, 10), clamp(azOf(tgt) + M.rnd(-4, 4), -24, 24));
  const dl = Math.hypot(B.x - spot.x, B.z - spot.z) || 1, ux = (B.x - spot.x) / dl, uz = (B.z - spot.z) / dl;
  b.owner = null; b.held = false; b.flight = null; b.ho = null; b.x = spot.x; b.z = spot.z; b.y = BR; b.vx = b.vy = b.vz = 0;
  place(gk, { x: spot.x - ux * 3.2, z: spot.z - uz * 3.2 }, Math.atan2(ux, uz));
  M.poss = team.id; M.dead = true; M.counter = null;
  releaseAll(M);
  gk.scripted = true;
  M.live = true;
  yield* wait(M, 1.0);
  const an = ANIMS[short ? 'kick' : 'kickHard'];
  const st = { x: spot.x - ux * an.reach, z: spot.z - uz * an.reach };
  go(gk, st, 5);
  yield* until(M, () => d2(gk, st) < 5 * an.hit + 0.2, 3);
  gk.yawLock = Math.atan2(ux, uz); act(gk, an.name); glide(gk, st, an.hit);
  yield* wait(M, an.hit);
  if (short) {
    launch(M, { x: B.x, y: BR, z: B.z }, { speed: 15, ease: 0.35, passTo: B, live: true });
    emit(M, 'kick', { power: 0.4 }); M.stats[team.id].passes++;
    free(gk);
    yield* collect(M, tgt, { rivals: opp.players });
  } else {
    launch(M, { x: B.x, y: ANIMS.header.ballY, z: B.z }, { speed: 21, apex: dl * 0.19 });
    emit(M, 'kick', { power: 1 });
    free(gk);
    say(M, `${gk.name}球门球开向中场。`);
    yield* aerialDuel(M, B, team);
  }
}

function* looseBall(M, favor) {
  const b = M.ball;
  if (b.owner) return;
  if (Math.abs(b.x) > PT.hx - 0.5 || Math.abs(b.z) > PT.hz - 0.5) {
    b.x = clamp(b.x, -PT.hx + 2, PT.hx - 2); b.z = clamp(b.z, -PT.hz + 2, PT.hz - 2); b.vx = b.vy = b.vz = 0; b.y = BR; b.flight = null;
  }
  // 谁离得近谁拿；两边差不多远时才有偏向
  const ok = (p) => p.stun <= 0 && !p.anim;
  const qa = nearest(outfield(M.teams[favor]).filter(ok), b) || M.teams[favor].players[6];
  const qb = nearest(outfield(M.teams[1 - favor]).filter(ok), b) || M.teams[1 - favor].players[6];
  const da = d2(qa, b), db = d2(qb, b);
  const q = Math.abs(da - db) < 2.5 ? (M.chance(0.72) ? qa : qb) : da < db ? qa : qb;
  if (q !== (da < db ? qa : qb)) { const o = da < db ? qa : qb; o.scripted = true; o.tx = o.x; o.tz = o.z; o.stun = Math.max(o.stun, 0.5); }      // 慢了半拍
  yield* collect(M, q);
}

// 后场任意球 / 越位后的重新开球：全队按球的位置站好，离得最近的人把球发出来
function* restart(M, team, spot) {
  const b = M.ball, sax = spot.x * team.dir;
  emit(M, 'cut'); M.live = false;
  yield* wait(M, 0.05);
  M.side.length = 0;
  for (const p of M.figs) { p.anim = null; p.stun = 0; p.glide = null; }
  for (const t of M.teams) for (const p of t.players) {
    const sh = (t === team ? sax : -sax) * 0.62 + (t === team ? 6 : -5);
    place(p, p.role === 'GK' ? A(t, -46, 0) : A(t, clamp(p.home.ax + sh, -45, 42), p.home.az * 0.9));
    p.scripted = false;
  }
  const k = nearest(outfield(team).filter((p) => p.role !== 'FW'), spot);
  b.owner = null; b.held = false; b.flight = null; b.ho = null; b.x = spot.x; b.z = spot.z; b.y = BR; b.vx = b.vy = b.vz = 0;
  place(k, { x: spot.x - team.dir * 0.9, z: spot.z }, yawTo({ x: 0, z: 0 }, { x: team.dir, z: 0 }));
  for (const p of other(M, team).players) if (p.role !== 'GK' && d2(p, spot) < 9) { const dl = d2(p, spot) || 1; place(p, { x: spot.x + ((p.x - spot.x) / dl) * 9.5 + team.dir * (dl < 0.1 ? 9.5 : 0), z: spot.z + ((p.z - spot.z) / dl) * 9.5 }); p.scripted = false; }
  place(M.ref, { x: spot.x - team.dir * 3, z: clamp(spot.z + (spot.z > 0 ? -8 : 8), -28, 28) }); M.ref.scripted = false;
  giveBall(M, k);
  releaseAll(M);
  M.counter = null; M.dead = true;
  yield* wait(M, 0.9);
  M.live = true;
}

function* offside(M, team, q) {
  const opp = other(M, team);
  M.stats[team.id].offsides++;
  bump(M, 'offside');
  emit(M, 'whistle'); M.live = false;
  say(M, M.pick([`边裁举旗——${q.name}越位了。`, `${q.name}启动早了半步，越位。`, `越位！${q.name}压在了最后一名后卫身后。`]));
  logEv(M, '⚑', `${q.name} 越位`, team.id);
  for (const p of M.figs) if (p.team && p.role !== 'GK' && p !== q) { p.scripted = true; p.tx = p.x + p.vx * 0.3; p.tz = p.z + p.vz * 0.3; p.maxV = 2.5; }
  q.scripted = true; q.tx = q.x + q.vx * 0.4; q.tz = q.z + q.vz * 0.4; q.maxV = 2.5; q.yawLock = null;
  if (!q.anim) act(q, 'despair');
  yield* wait(M, 1.5);
  yield* restart(M, opp, { x: clamp(q.x, -44, 44), z: clamp(q.z, -29, 29) });
}

function* goalSequence(M, team, r) {
  const sc = r.scorer, g = team.dir, opp = other(M, team);
  M.live = false;
  M.score[team.id]++; M.lastGoalClock = M.clock;
  const min = minuteOf(M), goalTick = M.tick;
  const c = r.classic || null;
  const tag = c ? c.title : r.move || null;
  const kind = r.atk || kindOf(M.ctx), ks = M.stats[team.id].kinds;
  (ks[kind] = ks[kind] || [0, 0])[1]++;
  M.goals.push({ team: team.id, name: sc.name, pid: sc.pid, min, classic: c ? c.title : null, how: r.move || r.how || '', kind });
  logEv(M, c ? '★' : '⚽', `${sc.name} 破门${tag ? `（${tag}）` : ''}　${M.score[0]} - ${M.score[1]}`, team.id);
  emit(M, 'goal', { team: team.id, scorer: sc.name, num: sc.num, min, classic: c ? { title: c.title, sub: c.sub, key: c.key } : null, score: [...M.score] });
  if (c) M.seen[c.key] = (M.seen[c.key] || 0) + 1;
  yield* until(M, () => !sc.anim, 2.2);
  yield* wait(M, 0.25);
  releaseAll(M);
  yield* celebrate(M, team, sc, opp);
  emit(M, 'replay', { from: Math.max(M.replayFrom, goalTick - 900), to: goalTick + 80, keys: M.keyTicks.slice(-3), shooter: sc.id, dir: g, classic: !!c, cams: r.cams || null });
  yield;
  yield* wait(M, 0.05);
}

// —— 进球庆祝：十种花样，每个球员有自己的招牌动作（按名字固定），偶尔换一个 ——
const CELEB = ['slide', 'belly', 'backflip', 'spin', 'shush', 'cradle', 'robot', 'corner', 'sky', 'pile', 'plane'];
const CELEB_SAY = {
  belly: (n) => `${n}一个鱼跃，肚皮贴着草皮滑出去好几米！`,
  backflip: (n) => `后空翻！！${n}用一个后空翻点燃了全场！`,
  spin: (n) => `${n}高高跃起、空中转体一周，落地张开双臂——全场一起喊！`,
  shush: (n) => `${n}冲着看台，把手指竖在嘴边：安静！`,
  cradle: (n) => `${n}做出摇篮的动作——这个进球献给刚出生的孩子！`,
  robot: (n) => `${n}和队友在场边跳起了机器人舞……动作还挺整齐！`,
  corner: (n) => `${n}冲到角旗旁边跳起了舞，队友们也加入了！`,
  sky: (n) => `${n}跪在草皮上，双手指向天空。`,
  pile: (n) => `${n}被冲上来的队友压在了最底下——叠罗汉！`,
  plane: (n) => `${n}张开双臂，像飞机一样绕着场边"飞"了一圈！`,
};
const hashName = (s) => { let h = 7; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
function* celebrate(M, team, sc, opp) {
  const g = team.dir;
  const kind = M.forceCeleb || (M.chance(0.6) ? CELEB[hashName(sc.name) % CELEB.length] : M.pick(CELEB));
  M.lastCeleb = kind;
  const corner = kind === 'corner';
  const spot = corner ? { x: g * 50.5, z: 32 } : { x: g * M.rnd(36, 45), z: 26.5 };
  const toCam = { x: spot.x, z: 60 };
  go(sc, spot, 7.6); act(sc, kind === 'plane' ? 'airplane' : 'armsOut');
  M.cam.focus = sc.id; M.cam.zoom = 1;
  const mates = outfield(team).filter((p) => p !== sc).sort((a, b) => d2(a, sc) - d2(b, sc)).slice(0, 6);
  const slot = (i, r = 1) => ({ x: spot.x - g * (1.5 + (i % 3) * 1.6) * r, z: spot.z - 1.5 - Math.floor(i / 3) * 1.8 * r });
  mates.forEach((p, i) => { go(p, slot(i), 7.2); act(p, 'armsUp'); });
  for (const p of opp.players) if (!p.anim) act(p, 'slump');
  if (kind === 'plane') {
    // 绕一个弧线飞过去
    const mid = { x: spot.x - g * 9, z: 18 };
    go(sc, mid, 7.8); yield* until(M, () => d2(sc, mid) < 3, 2.5);
    go(sc, spot, 7.4);
  }
  yield* until(M, () => d2(sc, spot) < (kind === 'slide' || kind === 'belly' ? 6.5 : 1.6), 4.5);
  const line = CELEB_SAY[kind]; if (line) say(M, line(sc.name), 1);
  const dl = d2(sc, spot) || 1;
  const stopFace = (p, at) => { p.tx = p.x; p.tz = p.z; p.yawLock = yawTo(p, at); };
  switch (kind) {
    case 'slide': case 'belly':
      sc.yawLock = yawTo(sc, spot);
      act(sc, kind === 'slide' ? 'kneeSlide' : 'bellySlide');
      glide(sc, { x: sc.x + ((spot.x - sc.x) / dl) * (kind === 'belly' ? 6 : 5), z: sc.z + ((spot.z - sc.z) / dl) * (kind === 'belly' ? 6 : 5) }, kind === 'belly' ? 1.4 : 1.7, true);
      yield* wait(M, 2.4); break;
    case 'backflip':
      stopFace(sc, toCam); yield* wait(M, 0.15); act(sc, 'backflip'); yield* wait(M, 1.45); act(sc, 'fistPump'); yield* wait(M, 0.9); break;
    case 'spin':
      stopFace(sc, toCam); yield* wait(M, 0.15); act(sc, 'spinJump'); yield* wait(M, 2.5); break;
    case 'shush':
      stopFace(sc, toCam); act(sc, 'shush'); yield* wait(M, 2.4); break;
    case 'sky':
      stopFace(sc, toCam); act(sc, 'kneelSky');
      mates.slice(0, 3).forEach((p, i) => go(p, { x: sc.x + (i - 1) * 1.4, z: sc.z - 1.6 }, 6));
      yield* wait(M, 2.6); break;
    case 'cradle': case 'robot': {
      stopFace(sc, toCam); act(sc, kind);
      const crew = mates.slice(0, kind === 'robot' ? 3 : 2);
      crew.forEach((p, i) => { const at = { x: sc.x + (i % 2 ? 1 : -1) * (1.3 + Math.floor(i / 2) * 1.2), z: sc.z - 0.4 }; go(p, at, 7.5); });
      yield* until(M, () => crew.every((p) => d2(p, p.tx != null ? { x: p.tx, z: p.tz } : sc) < 0.8), 2);
      crew.forEach((p) => { stopFace(p, toCam); act(p, kind); });
      yield* wait(M, 2.2); break;
    }
    case 'corner': {
      stopFace(sc, toCam); act(sc, 'dance');
      const crew = mates.slice(0, 3);
      crew.forEach((p, i) => go(p, { x: sc.x - g * (1.4 + i * 1.3), z: sc.z - 1 - (i % 2) * 1.2 }, 7.6));
      yield* wait(M, 1.1);
      crew.forEach((p) => { stopFace(p, toCam); act(p, 'dance', M.chance(0.5)); });
      yield* wait(M, 1.8); break;
    }
    case 'pile': {
      stopFace(sc, toCam); act(sc, 'fall');
      const crew = mates.slice(0, 4);
      crew.forEach((p, i) => go(p, { x: sc.x + (i - 1.5) * 0.7, z: sc.z - 0.6 - (i % 2) * 0.6 }, 7.8));
      yield* wait(M, 0.6);
      for (const p of crew) { yield* until(M, () => d2(p, sc) < 2.2, 0.6); p.yawLock = yawTo(p, sc); act(p, 'fallFwd'); }
      yield* wait(M, 1.3); break;
    }
    case 'plane':
      stopFace(sc, toCam); act(sc, 'armsUp'); yield* wait(M, 1.4); break;
  }
}

const HOW = {
  long: '世界波', curl: '弧线球', header: '头球', volley: '凌空抽射', bicycle: '倒挂金钩', dive: '鱼跃冲顶', cutback: '倒三角推射',
  placed: '禁区前推射', oneonone: '单刀', chip: '挑射', round: '过掉门将', fk: '任意球', pen: '点球', rebound: '补射', counter: '反击推射',
  flick: '前点后蹭', relay: '头球接力', tap: '门前推射',
};
function sayResult(M, team, r) {
  const gk = other(M, team).gk;
  if (r.classicTry && r.type !== 'goal') { say(M, `差一点！差一点就上演了「${r.classicTry.title}」！`, 1); logEv(M, '✧', `「${r.classicTry.title}」功亏一篑`, team.id); return; }
  if (r.type === 'goal') {
    if (r.classic) return;
    const h = HOW[r.how] || '射门';
    const lines = {
      bicycle: `倒挂金钩！！${r.scorer.name}！不可思议的进球！`,
      long: `世界波！！${r.scorer.name}一脚远射洞穿球门！`,
      volley: `${r.scorer.name}凌空抽射——球进了！！`,
      dive: `${r.scorer.name}鱼跃冲顶，球进了！！`,
      chip: `轻巧的挑射！${r.scorer.name}戏耍了门将！`,
      round: `${r.scorer.name}推射空门得手！`,
      curl: `漂亮的弧线！${r.scorer.name}兜射远角破门！`,
      counter: `教科书般的反击！${r.scorer.name}轻松推射破门！`,
      flick: `前点一蹭、后点跟进！${r.scorer.name}把球送进球门！`,
      relay: `头球接力！${r.scorer.name}门前抢点得手！`,
    };
    const tl = M.mgr ? tacticLine(M, team, r.atk) : '';
    say(M, (r.move ? `漂亮的${r.move}！` : '') + (lines[r.how] || `球进了！！${r.scorer.name}${h}破门！`) + (tl ? ' ' + tl : ''), 2);
    if (tl) logEv(M, '📋', tl, team.id);
    return;
  }
  if (r.quiet || r.type === 'offside' || r.type === 'foul') return;
  if (r.type === 'hold' && r.how !== 'claimed' && r.how !== 'smother') say(M, M.pick([`${gk.name}稳稳把球抱住。`, `正中门将下怀，${gk.name}没收了皮球。`]));
  else if (r.type === 'corner' && r.how !== 'block') say(M, M.pick([`${gk.name}飞身把球扑出底线！精彩的扑救！`, `被门将指尖碰了一下！角球。`]), 1);
  else if (r.type === 'corner') say(M, '射门被后卫用身体挡出了底线。');
  else if (r.how === 'post') say(M, M.pick(['击中门框！！就差那么几厘米！', '哐！球重重地砸在门柱上！']), 1);
  else if (r.how === 'over') say(M, M.pick(['打高了，球飞上了看台。', '皮球越过横梁。']));
  else if (r.how === 'wide') say(M, M.pick(['稍稍偏出立柱。', '打偏了，球擦着立柱出了底线。']));
  else if (r.how === 'block') say(M, '射门被封堵。');
  if (r.type !== 'turnover' && r.type !== 'loose' && r.how !== 'claimed' && r.how !== 'cleared') {
    const icon = r.type === 'corner' ? '🧤' : r.how === 'post' ? '🥅' : '·';
    if (r.how === 'post') logEv(M, icon, `${team.short} 击中门框`, team.id);
  }
}

function* resolve(M, team, r, depth = 0) {
  const opp = other(M, team);
  if (r.type === 'goal') r.atk = r.classic ? 'ssr' : kindOf(M.ctx);
  sayResult(M, team, r);
  if (r.type === 'goal') {
    yield* goalSequence(M, team, r);
    yield* kickoff(M, opp.id);
    return;
  }
  if (r.type !== 'turnover' && r.type !== 'none') {
    // 射门没进：进攻方抱头
    for (const p of team.players) if (p.role === 'FW' && !p.anim && M.chance(0.6) && (r.how === 'post' || r.type === 'corner')) act(p, 'despair');
  }
  M.live = true;
  switch (r.type) {
    case 'hold': yield* wait(M, 1.4); releaseAll(M); break;
    case 'goalkick': releaseAll(M); yield* goalKick(M, opp); break;
    case 'corner':
      releaseAll(M);
      if (depth < 2) { yield* wait(M, 0.8); const r2 = yield* cornerKick(M, team, r.side); yield* resolve(M, team, r2, depth + 1); }
      else yield* goalKick(M, opp);
      break;
    case 'loose': releaseAll(M); yield* looseBall(M, opp.id); break;
    case 'offside': yield* offside(M, team, r.who); break;
    case 'foul': if (!(yield* foulRestart(M, team, r, depth))) return; break;
    default: releaseAll(M);
  }
  if (!M.ball.owner) yield* looseBall(M, opp.id);
}

// 场上的传奇和他们的招牌名场面（同一场里每个招牌最多优先一次，免得看腻）
function heroKeys(M, team) {
  const out = [];
  for (const p of team.players) if (p.sig && !p.off) for (const k of p.sig) if (CLASSIC_MAP[k] && !(M.heroUsed && M.heroUsed[team.id + k])) out.push(k);
  return out;
}
function withHero(M, team, tc) {
  M.hero = null;
  if (!tc) return tc;
  const h = team.players.find((p) => p.sig && !p.off && p.role !== 'GK' && p.sig.includes(tc.c.key));
  if (h) { M.hero = h; (M.heroUsed = M.heroUsed || {})[team.id + tc.c.key] = 1; tc.pw = Math.min(0.95, tc.pw + 0.06); }
  return tc;
}
function takeClassic(M, team) { return withHero(M, team, pickClassic(M, team)); }
function pickClassic(M, team) {
  const opp = other(M, team);
  if (team.men < 11) return null;        // 少一个人的球队不演名场面（脚本按满员编排）
  if (M.queue.length) return { c: CLASSIC_MAP[M.queue.shift()], pw: 0.93 };
  const late = !M.lateDone && M.half === 2 && M.clock > 85.5 * 60 && M.score[team.id] <= M.score[opp.id] && M.score[opp.id] - M.score[team.id] <= 1;
  if (late && M.classicRate < 1 && !M.chance(M.classicRate)) { M.lateDone = true; return null; }
  if (late) {
    M.lateDone = true;
    say(M, '比赛进入最后时刻！', 1);
    const hk = heroKeys(M, team);
    return { c: CLASSIC_MAP[hk.length ? M.pick(hk) : M.pick(['curlFK', 'soloRun', 'skyVolley', 'bananaFK'])], pw: 0.8, late: true };
  }
  // 太久没进球时，提高名场面出现的概率，避免闷场
  const dry = M.clock - M.lastGoalClock > 20 * 60;
  if (M.classicCd > 0 && !dry) { M.classicCd--; return null; }
  const hk0 = heroKeys(M, team);
  if (!M.chance((dry ? 0.34 : 0.11) * Math.min(1.5, M.style) * M.classicRate * (hk0.length && M.classicRate < 1 ? 1.6 : 1))) return null;
  if (!M.deck.length) { M.deck = CLASSICS.map((c) => c.key); for (let i = M.deck.length - 1; i > 0; i--) { const j = Math.floor(M.r() * (i + 1)); [M.deck[i], M.deck[j]] = [M.deck[j], M.deck[i]]; } }
  const pw = M.style >= 1.4 ? 0.86 : M.style >= 1 ? 0.72 : 0.58;
  const hk = heroKeys(M, team);
  if (hk.length && M.chance(M.classicRate < 1 ? 0.8 : 0.55)) return { c: CLASSIC_MAP[M.pick(hk)], pw };        // 有传奇在场：多半是他来演自己的招牌
  return { c: CLASSIC_MAP[M.deck.pop()], pw };
}

const halfOver = (M) => M.clock >= (M.half === 1 ? HALF : HALF * 2) + M.stoppage[M.half - 1];

// 犯规之后：出牌 → 点球 / 直接任意球 / 吊禁区 / 重新开球。team = 被犯规的一方。返回 true = 本回合到此结束
function* foulRestart(M, team, r, depth = 0) {
  const opp = other(M, team);
  const fa = r.at.x * team.dir, fz = r.at.z * team.dir;
  const inBox = fa > 36.5 && Math.abs(fz) < 19.5;
  const pen = inBox && (r.kind === 'dogso' || r.kind === 'box' || M.chance(0.7));
  logEv(M, '▮', `${r.by.name} 犯规${pen ? '（点球）' : ''}`, opp.id);
  if (pen) say(M, '禁区内犯规！点球！！', 1);
  const col = cardFor(M, r);
  const carded = col ? yield* book(M, r.by, col, inBox && r.kind === 'duel' ? 'box' : r.kind) : null;
  if (pen) {
    bump(M, 'penalty');
    const r2 = yield* penalty(M, team, {});
    yield* resolve(M, team, r2, depth + 1);
    return true;
  }
  const spot = { x: clamp(r.at.x, -44, 44), z: clamp(r.at.z, -31, 31) };
  const shootable = fa > 17 && fa < 34 && Math.abs(fz) < 16;
  let tac = M.forceFK || (shootable ? pickW(M, [['direct', 5], ['dummy', 1.7], ['layoff', 1.7], ['cross', 2]]) : fa > 4 && fa < 42 && M.chance(0.8) ? 'cross' : 'quick');
  if (tac !== 'cross' && tac !== 'quick' && !shootable) tac = 'cross';
  if (tac !== 'quick') {
    bump(M, 'fk_' + tac);
    let r2;
    if (tac === 'cross') r2 = yield* freeKickCross(M, team, spot);
    else {
      say(M, `${team.short}获得一个位置不错的任意球。`);
      const out = roll(M, team, tac === 'direct' ? 0.24 : 0.28, [['hold', 3], ['save', 3], ['over', 3], ['wide', 2], ['post', 1.3]]);
      const taker = team.players[M.chance(0.5) ? 7 : 10];
      const kind = tac !== 'direct' ? 'knuckle' : M.chance(0.6) ? 'curl' : 'knuckle';
      const m = fz >= 0 ? -1 : 1;
      r2 = yield* freeKick(M, team, { spot, taker, kind, m, mirror: m < 0, outcome: out, tactic: tac });
    }
    yield* resolve(M, team, r2, depth + 1);
    return true;
  }
  if (carded) { yield* restart(M, team, spot); return false; }       // 出过牌之后大家都站定了：摆好球重新开
  M.live = true;
  yield* until(M, () => r.victim.stun <= 0, 2);
  releaseAll(M);
  yield* collect(M, r.victim);
  return false;
}

// 被压在半场出不来：一脚长传找前场的中锋，争第一落点
function* longOut(M, team, p) {
  const st = team.players[9];
  const B = A(team, clamp(Math.max(axOf(st), axOf(p) + 22) + M.rnd(0, 4), -4, 30), clamp(azOf(st) * 0.7 + M.rnd(-4, 4), -20, 20));
  bump(M, 'longOut'); M.ctx = 'longOut';
  say(M, M.pick([`${p.name}不做停留，长传找前场的${st.name}。`, `${team.short}被压在半场，${p.name}一脚长传打到前场。`]));
  yield* pass(M, p, st, { to: B, lofted: true, noWait: true, y: ANIMS.header.ballY, apex: d2(p, B) * 0.18, speed: 20.5 });
  yield* aerialDuel(M, B, team);
}

// 耐心倒脚：几个人之间连续的短传（三角传递、回传再转移），把对方的阵型调动起来再往前打。
// 每一脚都是真的传球——线路不通就不传，防守人贴上来了就停，也可能被断。返回 'lost' 或传了几脚（0 = 没打成）
function* buildUp(M, team, p) {
  const opp = other(M, team), rv = opp.players, g = team.dir;
  const want = 3 + Math.round(M.rnd(0, 1.6) + Math.max(0, team.tiki) * 1.6 + Math.max(0, team.dom));
  const used = new Set([p]);
  let n = 0, prev = null, c = p, sw = false;
  M.ctx = 'build';
  while (n < want) {
    const all = passOptions(M, c);
    // 被围住了：回传之后找另一侧的空当，大范围转移
    if (n >= 1 && !sw) {
      let crowd = 0; for (const o of opp.players) if (d2(o, c) < 13) crowd++;
      const far = all.filter((o) => o.ok && Math.abs(o.to.z - c.z) > 22 && o.open > 6 && o.gain > -6);
      if (crowd >= 3 && far.length && M.chance(0.6)) {
        const o = bestOf(far);
        say(M, M.pick([`${c.name}一看这边人多，转移到另一侧找${o.q.name}。`, `回传之后再转移！${c.name}把球交到弱侧的${o.q.name}脚下。`]));
        const r = yield* pass(M, c, o.q, { to: o.to, lofted: o.lofted, rivals: o.lofted ? undefined : rv });
        if (r) { bump(M, 'intercept'); say(M, `${r.name}断下了这脚转移。`); return 'lost'; }
        bump(M, 'build_switch');
        n++; used.add(o.q); sw = true;
        break;
      }
    }
    const opts = all.filter((o) => o.ok && !o.lofted && o.dist < 19 && o.margin > 0.7 && o.open > 2.6 && o.gain > -13);
    if (!opts.length) break;
    // 机会出现了：身前的空当里有人，直接打过去，倒脚到此为止
    const kill = n >= 2 ? opts.find((o) => o.gain > 9 && o.open > 5 && o.margin > 1.2) : null;
    let o = kill;
    if (!o) {
      for (const x of opts) x.sc = (used.has(x.q) ? 0 : 3.5) + (x.q === prev ? -3 : 0) + x.open * 0.5 + Math.min(x.margin, 3) + (x.gain > -3 ? 1.5 : 0) - Math.abs(x.dist - 10) * 0.2 + M.rnd(0, 3);
      o = bestOf(opts);
    }
    const r = yield* pass(M, c, o.q, { to: o.to, rivals: rv, quick: n > 0 });
    if (r) { bump(M, 'intercept'); say(M, M.pick([`${r.name}预判到了这脚短传，把球断下！`, `倒脚被${r.name}抢断了。`])); return 'lost'; }
    n++;
    // 传完就动：往斜前方跑开，给下一脚做接应点（三角形一直在转）
    if (c.role !== 'DF' || Math.abs(c.home.az) > 15) {
      const sd = Math.sign(c.z - o.q.z) || 1;
      c.run = { kind: 'short', pts: [{ x: clamp(c.x + g * 8, -46, 46), z: clamp(c.z + sd * 5, -30, 30) }], i: 0, t: 1.8, v: 6.8, deep: false };
    }
    prev = c; c = o.q; used.add(c);
    if (kill) break;
    const ch = yield* dribble(M, c, M.rnd(0.22, 0.5), 4.4);       // 带半步观察；防守人贴上来就交还给常规流程
    if (ch) break;
  }
  if (n >= 2) {
    bump(M, 'build'); M.cnt.build_pass = (M.cnt.build_pass || 0) + n; M.cnt.build_men = (M.cnt.build_men || 0) + used.size;
    if (n >= 3 && M.chance(0.55)) say(M, M.pick([
      `${team.short}连续 ${n} 脚短传，${used.size} 个人参与，把${opp.short}的阵型调动了起来。`,
      `${team.short}耐心地倒脚，寻找空当。`,
      `三角传递！${team.short}的球在几个人脚下转得飞快。`,
    ]));
  }
  return n;
}

function* possession(M) {
  const team = M.teams[M.poss], opp = other(M, team), tcn = M.tc[team.id];
  const dead = M.dead, won = M.prevPoss === opp.id;
  M.dead = false; M.prevPoss = team.id;
  releaseAll(M);
  let p = M.ball.owner, steps = 0, built = 0;
  if (!p) { yield* looseBall(M, team.id); return; }
  if (p.role === 'GK') { yield* gkDistribute(M, p); return; }
  M.secretNow = -1;
  if (opp.tac.allIn && team.men >= 11 && axOf(p) < 20 && M.chance(0.2)) { const r = yield* emptyNet(M, team, p); yield* resolve(M, team, r); return; }
  if (team.tac.waste && M.chance(0.5)) { const at = { x: p.x, z: p.z }; if (yield* wasteTime(M, team, p)) { yield* restart(M, team, at); return; } if (M.ball.owner !== p) return; }
  const tc = takeClassic(M, team);
  if (tc) {
    M.classicCd = 2;
    M.keyTicks.length = 0; M.replayFrom = M.tick;
    emit(M, 'classicStart', { key: tc.c.key }); M.ctx = 'classic_' + tc.c.key;
    const win = M.forceWin ?? M.chance(tc.pw * (1 + 0.14 * team.dom));
    const r = yield* tc.c.run(M, team, p, win);
    if (r.type === 'goal' && !r.rebound) { r.classic = tc.c; r.cams = tc.c.cams; } else if (r.type !== 'goal') r.classicTry = tc.c;
    emit(M, 'classicEnd', {});
    yield* resolve(M, team, r);
    return;
  }
  const settle = () => { for (const q of M.figs) if (q !== M.ball.owner && q.scripted && !q.glide) free(q); };
  // 在本方半场断球、对方大半个队还压在前面：打反击。对方压得越靠前、留在身后的人越少，越容易打起来
  const quick = M.breakAt != null && M.time - M.breakAt < 2;        // 门将手抛球发动的快攻也算
  M.breakAt = null;
  if ((won || quick) && !dead && axOf(p) < 8 && axOf(p) > -44) {
    let back = 0;
    for (const o of outfield(opp)) if ((o.x - p.x) * team.dir > 4) back++;
    // 身后留的人少、防线压得高（身后空当大）就打得起来；收缩反击的球队抓得更坚决
    const pc = [0.92, 0.92, 0.92, 0.92, 0.9, 0.8, 0.62, 0.42, 0.16, 0.05, 0][Math.min(back, 10)] * (1 + 0.35 * opp.push) * (1 + 0.25 * Math.max(0, -team.push)) * (M.offAx < 12 ? 1.2 : 1);
    if (M.forceCounter || M.chance(pc)) {
      M.counter = { team: team.id, t: M.time + 10 };
      bump(M, 'counter'); M.stats[team.id].counters++;
      const r = yield* counterAttack(M, team, p);
      M.counter = null; M.forceCounter = null;
      if (r) { if (r.type === 'turnover') return; yield* resolve(M, team, r); return; }
      settle();
    }
  }
  const midAdv = (team.rating.mid - opp.rating.def) / 400, dom = team.dom, tiki = team.tiki;
  const patience = clamp(1 - 0.3 * tiki - 0.2 * dom, 0.55, 1.35);            // 传控的球队不急着打最后一脚
  const pBuild = clamp(0.2 + 0.2 * tiki + 0.14 * dom, 0.05, 0.55);
  // 防守人贴上来了：有人可传就可能直接出球，否则一对一。返回 'end' | 'pass' | 'go'
  function* challenge(p, d, canPass) {
    if (canPass && M.chance(0.56)) return 'pass';
    const r = yield* duel(M, p, d);
    M.duelCd = M.time + 1.7;
    if (r.type === 'turnover') {
      const at = { x: p.x, z: p.z }, f = yield* diveCheck(M, team, p, d);
      if (f === 'caught') { yield* restart(M, opp, at); return 'end'; }
      return f ? ((yield* foulRestart(M, team, f)) ? 'end' : 'go') : 'end';
    }
    if (r.type === 'foul') return (yield* foulRestart(M, team, r)) ? 'end' : 'go';
    return 'go';
  }
  while (true) {
    M.ctx = 'open';
    p = M.ball.owner;
    if (!p || p.team !== team) return;
    if (p.role === 'GK') { yield* gkDistribute(M, p); steps++; continue; }
    const a = axOf(p);
    if (halfOver(M) && a < 22) return;
    // 前场抢断：对方后卫在自家门前拿球，前锋扑上去（压上的球队抢得更凶）
    if (p.role === 'DF' && a < -22 && (M.forcePress || M.chance(Math.max(0.01, 0.07 + 0.1 * Math.max(0, opp.push) + 0.08 * opp.tac.press)))) {
      const t0 = M.tick, r = yield* pressSteal(M, opp, p);
      if (r) { M.forcePress = false; yield* resolve(M, opp, r); return; }
      if (M.tick > t0) { steps++; settle(); continue; }       // 扑了但没扑到：后卫摆脱，继续出球（没人可扑时不耗时间，直接往下走）
    }
    // 被压制的一方不在后场多倒：长传找中锋
    if (a < -6 && steps <= 2 && pressure(M, p) < 7 && M.chance(team.push < -0.3 ? 0.26 : 0.13 * Math.max(0, team.tac.direct))) {
      yield* longOut(M, team, p);
      steps++; settle(); continue;
    }
    // 成套打法：推进到中前场之后，打一段有设计的配合
    if (a > -2 && a < 34 && steps > 0 && (M.forcePlay || M.chance((0.2 + 0.07 * steps) * (1 + 0.45 * team.tac.push)))) {
      const t0 = M.tick, r = yield* attackMove(M, team, p);
      if (r) { yield* resolve(M, team, r); return; }
      if (M.tick > t0) { steps++; settle(); continue; }       // 打到一半没打成：接着正常控球；一步都没走（条件不具备）就直接往下
    }
    // 对方防线压得高：身后一大片空当，直接打身后（单刀 / 越位 / 门将出击）
    if (steps > 0 && a > -20 && a < 14 && M.offAx < 24 && M.offAx > a + 9 && (M.forceOver || M.chance(0.08 + 0.14 * Math.max(0, opp.push) + team.tac.direct * (0.1 + 0.22 * Math.max(0, opp.push))))) {
      M.ctx = 'fin_through'; M.replayFrom = Math.max(0, M.tick - 120); M.keyTicks.length = 0;
      const r = yield* through(M, team, p, true);
      if (r) { M.forceOver = false; bump(M, 'overTop'); yield* resolve(M, team, r); return; }
    }
    if (a > 16 && (a > 40 || M.chance((0.15 + 0.09 * steps) * patience * (1 + 0.45 * team.tac.push)))) {
      // 禁区里拿球：防守人可能直接放铲
      const rb = yield* maybeBox(M, p, 0.12);
      if (rb) { yield* resolve(M, team, rb); return; }
      const r = yield* genericFinisher(M, team, p);
      yield* resolve(M, team, r);
      return;
    }
    if (steps > 0 && M.chance(Math.max(0.02, 0.075 - midAdv * 0.5 - dom * 0.012 + (a > 12 && opp.push < -0.2 ? 0.02 : 0) + 0.025 * opp.tac.press))) {
      const r = yield* tackleEvent(M, p);
      if (r.type === 'turnover') {
        const at = { x: p.x, z: p.z }, f = yield* diveCheck(M, team, p, r.by);
        if (f === 'caught') { yield* restart(M, opp, at); return; }
        if (f) { if (yield* foulRestart(M, team, f)) return; continue; }
        say(M, M.pick([`${r.by.name}一脚干净的铲断！`, `${r.by.name}把球断了下来。`])); return;
      }
      if (r.type === 'foul') { if (yield* foulRestart(M, team, r)) return; continue; }
    }
    // 倒脚：传控的球队、占优的球队更愿意多传几脚
    if (built < 2 && a > -34 && a < 30 && pressure(M, p) > 2.4 && (M.forceBuild || M.chance(pBuild))) {
      const n = yield* buildUp(M, team, p);
      if (n === 'lost') return;
      if (n) { M.forceBuild = false; built++; steps++; settle(); continue; }
    }
    // 拿球后带一两步观察（有时一脚出球）
    let ch = null, force = false;
    if (steps === 0 || !M.chance(pressure(M, p) < 4 ? 0.5 : 0.2)) ch = yield* dribble(M, p, M.rnd(0.3, 0.85), 5.6);
    else bump(M, 'oneTouch');                                        // 有人逼上来：不停球，一脚出
    const all = passOptions(M, p), opts = all.filter((o) => o.ok);
    tcn.optN = (tcn.optN || 0) + 1; tcn.opt = (tcn.opt || 0) + opts.length; if (opts.length >= 2) tcn.opt2 = (tcn.opt2 || 0) + 1;
    if (ch) {
      const c = yield* challenge(p, ch, opts.length > 0);
      if (c === 'end') return;
      if (c === 'go') { steps++; settle(); continue; }
      force = true;
    }
    const press = pressure(M, p);
    // 攻击手主动找人一对一
    if (!force && M.time >= (M.duelCd || 0) && p.role !== 'DF' && a > -12 && M.chance(p.role === 'FW' ? 0.26 : 0.15)) {
      const d = defenderAhead(M, p, 6.5);
      if (d) {
        bump(M, 'takeOn');
        go(p, d, 6.2);
        yield* until(M, () => d2(p, d) < 2.5, 1.2);
        if ((yield* challenge(p, d, false)) === 'end') return;
        steps++; settle(); continue;
      }
    }
    // 越位：前锋压在防线上，启动早了半步，传球那一刻已经在最后一名后卫身后。对方防线压得越高、越爱造越位，越容易中招
    if (!force && a > -14 && a < 34 && (M.forceOffside || M.chance(0.17 + 0.12 * Math.max(0, opp.push)))) {
      const fw = team.players.filter((q) => q.role === 'FW' && q !== p && !q.scripted && q.stun <= 0 && axOf(q) > M.offAx - 3.5 && axOf(q) > a + 6 && d2(q, p) < 38);
      if (fw.length) {
        const q = M.pick(fw);
        const tgt = A(team, Math.min(M.offAx + 13, 47.5), clamp(azOf(q) * 0.7 + M.rnd(-4, 4), -26, 26));
        go(q, tgt, 8.5); q.acc = 30;
        go(p, { x: clamp(p.x + team.dir * 2.5, -50, 50), z: p.z }, 4.5);
        yield* until(M, () => axOf(q) > M.offAx + 1.3, 0.9);
        if (axOf(q) > M.offAx + 1) {
          say(M, `${p.name}送出身后球——`);
          yield* pass(M, p, q, { to: lead(q, tgt, 9), noWait: true, lofted: d2(p, q) > 24 });
          yield* wait(M, 0.55);
          yield* offside(M, team, q);
          return;
        }
        free(q);
      }
    }
    // 传切配合
    if (!force && (M.forceCombo || M.chance(0.36))) {
      const c = yield* combo(M, team, p);
      if (c) { if (c.type === 'lost') return; steps++; settle(); continue; }
    }
    if (opts.length && (force || press < 3.2 || M.chance(0.8))) {
      // 面对收缩的密集防守，在前场的冒险传球更容易被断——久攻不下，反击的机会就来了
      if (M.chance(Math.max(0.006, 0.035 - midAdv + (a > 5 ? 0.015 : 0) - dom * 0.014 + (a > 12 && opp.push < -0.2 ? 0.045 : 0) + 0.012 * opp.tac.press))) {
        // 冒险的一脚：传向线路最悬的那个人，被卡位的对手断下
        let w = null;
        for (const o of all) if (o.gain > -4 && o.blocker && (!w || o.margin < w.margin)) w = o;
        w = w || bestOf(opts);
        const r = yield* badPass(M, p, w.q, w.to, w.margin < 1.5 ? w.blocker : undefined);
        bump(M, 'badPass');
        say(M, M.pick([`传球被${r.by.name}断下。`, `${r.by.name}预判到了这脚传球！`, `${opp.short}完成抢断，转守为攻。`]));
        return;
      }
      const o = bestOf(opts);
      bump(M, o.lofted ? 'lofted' : o.run ? 'runPass' : 'pass');
      const r = yield* pass(M, p, o.q, { to: o.to, lofted: o.lofted, rivals: opp.players });
      if (r) { bump(M, 'intercept'); say(M, M.pick([`${r.name}伸脚把球拦了下来。`, `${r.name}抢在前面，把传球断了！`])); return; }
      if (o.run && M.chance(0.4)) say(M, M.pick([`${o.q.name}反越位成功，拿到了身后球！`, `好球！${o.q.name}插到了防线身后。`]));
      // 传跑：传完球接着往前插
      if (p.role !== 'DF' && !p.run && M.chance(0.35)) {
        p.run = { kind: 'oneTwo', pts: [{ x: clamp(axOf(p) + 14, -40, 47) * team.dir, z: clamp(p.z + M.rnd(-6, 6), -28, 28) }], i: 0, t: 2, v: 7.5, deep: true };
      }
    } else if (!opts.length && a < -24 && press < 4.5 && M.chance(0.6)) {
      const gk = team.gk;
      bump(M, 'backGK');
      say(M, `${p.name}回传门将。`);
      yield* pass(M, p, gk, { to: { x: gk.x, z: gk.z } });
      yield* gkDistribute(M, gk);
    } else {
      bump(M, opts.length ? 'dribble' : 'noOption');
      ch = yield* dribble(M, p, M.rnd(0.7, 1.3), 6.5);
      if (ch && (yield* challenge(p, ch, false)) === 'end') return;
    }
    steps++;
    settle();
  }
}

function summary(M, type) {
  return { kind: type, score: [...M.score], goals: M.goals.slice(), stats: M.stats.map((s) => ({ ...s })), names: M.teams.map((t) => t.name) };
}

export function* matchFlow(M) {
  emit(M, 'intro', {});
  yield* kickoff(M, 0);
  logEv(M, '▶', '比赛开始');
  say(M, `比赛开始！${M.teams[0].name} 对阵 ${M.teams[1].name}。`);
  while (!halfOver(M)) yield* possession(M);
  emit(M, 'whistle'); emit(M, 'whistle2');
  M.live = false; releaseAll(M);
  logEv(M, '⏸', `中场休息　${M.score[0]} - ${M.score[1]}`);
  say(M, '上半场结束。');
  yield* wait(M, 1.2);
  emit(M, 'summary', summary(M, 'half'));
  yield;
  M.half = 2; M.clock = HALF;
  for (const t of M.teams) t.dir *= -1;
  M.ball.owner = null;
  yield* kickoff(M, 1);
  logEv(M, '▶', '下半场开始');
  say(M, '易边再战，下半场开始。');
  while (!halfOver(M)) yield* possession(M);
  emit(M, 'whistle'); emit(M, 'whistle2');
  M.live = false; releaseAll(M);
  logEv(M, '■', `全场结束　${M.score[0]} - ${M.score[1]}`);
  say(M, `全场比赛结束！${M.teams[0].short} ${M.score[0]} - ${M.score[1]} ${M.teams[1].short}。`, 1);
  const w = M.score[0] === M.score[1] ? -1 : M.score[0] > M.score[1] ? 0 : 1;
  if (w >= 0) for (const p of M.teams[w].players) act(p, 'armsUp');
  yield* wait(M, 2.5);
  emit(M, 'summary', summary(M, 'full'));
  yield;
}

export function newMatch(opts) {
  const M = createMatch(opts);
  M.mgr = !!opts.mgr;                          // 经理模式：名场面变成偶尔一次的 SSR，进球解说会点出战术
  M.classicRate = opts.classicRate ?? 1;
  M.script = matchFlow(M);
  return M;
}
