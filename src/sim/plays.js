// 射门结算、门将反应、常规进攻套路、定位球
import { DT, BR, PT, clamp, lerp, d2, yawTo, angDiff } from './util.js';
import { ANIMS } from './anim.js';
import { kindOf } from './kinds.js';
import { A, axOf, azOf, other, outfield, nearest, emit, say, act, go, free, glide, place, giveBall, spawn,
  wait, until, actHit, flightDone, arrive, launch, collect, pass, carry } from './engine.js';

// —— 概率 ——
export function pickW(M, tbl) {
  let sum = 0; for (const t of tbl) sum += t[1];
  let x = M.r() * sum;
  for (const t of tbl) { x -= t[1]; if (x <= 0) return t[0]; }
  return tbl[tbl.length - 1][0];
}
const FAIL = [['hold', 3], ['save', 2.6], ['wide', 2.2], ['over', 1.8], ['post', 1.2]];
export function roll(M, team, base, fail = FAIL) {
  const opp = other(M, team);
  const men = (team.men - opp.men) * 5;        // 多打一人 / 少打一人
  let pg = base * 0.58 * M.style * (1 + (team.rating.att - opp.rating.def + men) / 110) * (1 - (opp.rating.gk - 80) / 140);
  // 教练的心态指令：压上去 → 自己的机会更多更好，但身后漏人，对手打进来的机会也更好；收回来则相反
  pg *= (1 + 0.05 * team.tac.push) * (1 + 0.3 * opp.tac.push);
  // 奇招：全员冲锋 → 自己多一个人进攻、对方面对的是空了一半的球门；摆大巴 → 对方的射门多半被人堆挡住；秘密定位球 → 练过的套路成功率高
  if (team.tac.allIn) pg *= 1.12;
  if (opp.tac.allIn) pg *= 1.3;
  if (opp.tac.bus) pg *= 0.78;
  if (team.tac.bus) pg *= 0.85;
  if (M.secretNow === team.id && (M.ctx || '').startsWith('corner_')) pg *= 2.2;
  if (M.ctx === 'fin_through' || M.ctx === 'longOut') pg *= 1 + 0.22 * team.tac.direct;        // 长传冲吊：打身后的那一下更致命
  pg = clamp(pg * (0.95 + 0.1 * team.dom), 0.04, 0.92);        // 强队的机会质量更高
  return M.r() < pg ? 'goal' : pickW(M, fail);
}
function aimFor(M, out) {
  const s = M.chance(0.5) ? 1 : -1;
  if (out === 'goal') return { y: M.rnd(0.25, 2.1), az: s * M.rnd(1.9, 3.3) };
  if (out === 'hold' || out === 'save') return { y: M.rnd(0.3, 1.9), az: s * M.rnd(0.4, 2.7) };
  if (out === 'post') return { y: M.rnd(0.4, 2.0), az: s * PT.gz };
  return { y: M.rnd(0.4, 1.6), az: s * M.rnd(1, 3) };
}

// —— 门将 ——
function* keeperAct(M, gk, K, T, mode) {
  if (mode === 'frozen') return;
  const lx = Math.cos(gk.yaw), lz = -Math.sin(gk.yaw);
  const latOf = () => (K.x - gk.x) * lx + (K.z - gk.z) * lz;
  gk.scripted = true; gk.yawLock = gk.yaw; gk.tx = gk.x; gk.tz = gk.z;
  if (mode === 'lob') {         // 被吊射：后退起跳也够不着
    yield* wait(M, Math.max(0, T * 0.45));
    act(gk, 'gkCatch'); glide(gk, { x: gk.x - Math.sin(gk.yaw) * 1.6, z: gk.z - Math.cos(gk.yaw) * 1.6 }, 0.5, true);
    return;
  }
  let t = 0;
  if (mode === 'reach') {
    // 判断出球路后先小碎步横移，能站着接就不扑
    const tDec = T - 0.37;
    gk.maxV = 3.6;
    while (t < tDec) {
      if (t >= 0.1) { const l = clamp(latOf(), -2.5, 2.5); gk.tx = gk.x + lx * l; gk.tz = gk.z + lz * l; }
      t += DT; yield;
    }
    gk.tx = gk.x; gk.tz = gk.z;
  }
  let lat = latOf();
  if (mode === 'wrong') lat = lat > 0 ? -2.2 : 2.2;
  const absL = Math.abs(lat), side = lat >= 0 ? 1 : -1, left = T - t;
  if (absL < 0.9) {
    const nm = K.y > 1.75 ? 'gkCatch' : 'gkHold', a = ANIMS[nm];
    yield* wait(M, Math.max(0, left - a.hit));
    act(gk, nm); glide(gk, { x: gk.x + lx * lat, z: gk.z + lz * lat }, a.hit, true);
    return;
  }
  const nm = K.y > 1.2 ? 'gkDiveHigh' : 'gkDiveLow', a = ANIMS[nm];
  let travel = Math.max(0, absL - a.span);
  if (mode === 'beaten') travel = Math.max(0.3, travel - M.rnd(0.8, 1.5));
  if (mode === 'wrong') travel = M.rnd(1.2, 2.2);
  yield* wait(M, Math.max(0, left - a.hit + (mode === 'beaten' ? 0.07 : 0)));
  act(gk, nm, side < 0);
  glide(gk, { x: gk.x + lx * side * travel, z: gk.z + lz * side * travel }, a.hit + 0.12, true);
}

// 门将拿地面球：跑过去俯身抱起；dive = 侧身扑在球上（二次扑救）
export function* gkGather(M, gk, dive) {
  const b = M.ball;
  let n = 0;
  gk.scripted = true; gk.yawLock = null; gk.maxV = 7.4;
  const reach = dive ? 2.6 : 1.3;
  while (n++ < 480 && (d2(gk, b) > reach || b.y > 1.2)) { gk.tx = b.x; gk.tz = b.z; yield; }
  const dl = d2(gk, b) || 1, ux = (b.x - gk.x) / dl, uz = (b.z - gk.z) / dl;
  if (dive) {
    const a = ANIMS.gkDiveLow, thL = Math.atan2(-uz, ux);
    const mir = Math.abs(angDiff(gk.yaw, thL)) > Math.PI / 2;
    gk.yawLock = mir ? thL + Math.PI : thL;
    act(gk, 'gkDiveLow', mir);
    const tr = Math.max(0, dl - a.span);
    glide(gk, { x: gk.x + ux * tr, z: gk.z + uz * tr }, a.hit, true);
    yield* wait(M, a.hit);
  } else {
    const a = ANIMS.gkHold;
    gk.yawLock = yawTo(gk, b); act(gk, 'gkHold');
    glide(gk, { x: gk.x + ux * Math.max(0, dl - 0.5), z: gk.z + uz * Math.max(0, dl - 0.5) }, a.hit, true);
    yield* wait(M, a.hit);
  }
  giveBall(M, gk, true);
  emit(M, 'save');
}

// 门将没抱住 / 把球扑在禁区里：二次扑救、后卫解围，或者进攻方跟上补射
function* rebound(M, p, gk, K, sgn, dove) {
  const team = p.team, opp = gk.team, g = team.dir, gx = g * PT.hx;
  M.cnt.rebound = (M.cnt.rebound || 0) + 1;
  let R;
  if (!dove) {
    R = { x: gk.x - g * M.rnd(1.8, 2.8), z: gk.z + M.rnd(-1.2, 1.2) };
    launch(M, { x: R.x, y: BR, z: R.z }, { speed: 6, apex: 0.6 });
    say(M, '没抱住！球脱手了——', 1);
    yield* flightDone(M);
    if (M.chance(0.68)) {
      yield* gkGather(M, gk, true);
      say(M, `${gk.name}反应很快，二次扑救把球压在了身下！`, 1);
      return { type: 'hold', how: 'smother' };
    }
  } else {
    R = { x: gx - g * M.rnd(6, 12), z: clamp(K.z + sgn * M.rnd(2, 7), -15, 15) };
    launch(M, { x: R.x, y: BR, z: R.z }, { speed: 12, apex: M.rnd(0.7, 1.8) });
    say(M, `${gk.name}把球扑了出来，球还在禁区里！`, 1);
    if (M.chance(0.5)) {
      const d = nearest(outfield(opp), R);
      go(d, R, 8.7);
      yield* flightDone(M);
      yield* collect(M, d);
      const C = { x: gx - g * M.rnd(30, 45), z: clamp(d.z + (d.z >= 0 ? 1 : -1) * M.rnd(8, 18), -30, 30) };
      d.yawLock = yawTo(d, C); d.tx = d.x; d.tz = d.z;
      yield* actHit(M, d, 'kickHard');
      launch(M, { x: C.x, y: BR, z: C.z }, { speed: 21, apex: 7 });
      emit(M, 'kick', { power: 0.9 });
      free(d);
      say(M, `${d.name}大脚解围。`);
      yield* flightDone(M);
      return { type: 'loose', how: 'cleared' };
    }
  }
  const up = outfield(team).filter((q) => q.stun <= 0 && !(q.anim && ANIMS[q.anim.name].dur > 1));
  const s = nearest(up, R) || p;
  go(s, R, 8.7);
  yield* flightDone(M);
  yield* collect(M, s);
  say(M, `${s.name}跟上补射！`, 1);
  const down = !!gk.anim;
  const out = roll(M, team, down ? 0.62 : 0.4, down ? [['block', 3], ['over', 2.5], ['wide', 2], ['post', 1]] : [['hold', 3], ['block', 2.5], ['over', 2], ['wide', 2]]);
  const r = yield* finish(M, s, { outcome: out, anim: 'kick', speed: 24, apex: 0.2, setT: 0.02, noRebound: true, noKeeper: down });
  r.how = r.how || 'rebound'; r.rebound = true;
  return r;
}

// 球离脚（或离头）之后：飞向球门并结算结果
export function* ballToGoal(M, p, o) {
  const team = p.team, opp = other(M, team), gk = opp.gk, g = team.dir, b = M.ball, gx = g * PT.hx;
  const out = o.outcome, st = M.stats[team.id];
  st.shots++; if (out === 'goal' || out === 'hold' || out === 'save') st.onTarget++;
  { const k = kindOf(M.ctx); (st.kinds[k] = st.kinds[k] || [0, 0])[0]++; }
  M.keyTicks.push(M.tick);
  M.goalFlag = 0;
  emit(M, 'kick', { power: o.soft ? 0.5 : 1 });
  emit(M, 'shot', { team: team.id });
  const aim = o.aim || aimFor(M, out);
  const wz = aim.az * g;
  const fl = { speed: o.speed ?? 28, T: o.T, apex: o.apex ?? 0.5, curve: o.curve ?? 0, skew: o.skew ?? 1, wobble: o.wobble ?? 0, hot: o.hot ?? true };
  const kp = (K, T, mode) => { if (!o.noKeeper) spawn(M, keeperAct(M, gk, K, T, mode)); };
  let T;
  if (out === 'goal') {
    if (o.viaBar) {       // 击中横梁下沿弹进
      T = launch(M, { x: gx - g * 0.12, y: PT.gh - 0.14, z: wz }, fl);
      kp({ x: gk.x, y: 2.2, z: wz }, T, o.keeper ?? 'frozen');
      yield* flightDone(M); emit(M, 'post');
      launch(M, { x: gx + g * 1.3, y: BR, z: wz * 0.9 }, { T: 0.36 });
    } else {
      T = launch(M, { x: gx + g * 1.2, y: Math.max(BR, aim.y * 0.8), z: wz * 0.97 }, fl);
      const mode = o.keeper ?? (T < 0.3 ? 'frozen' : pickW(M, [['beaten', 7], ['wrong', 1.5], ['frozen', 1]]));
      kp({ x: gk.x, y: aim.y, z: wz }, T * 0.93, mode);
    }
    yield* until(M, () => M.goalFlag || !b.flight, 7);
    if (o.postIn) emit(M, 'post');
    M.goalFlag = 0;
    return { type: 'goal', scorer: p };
  }
  if (out === 'hold' || out === 'save') {
    const K = { x: gk.x - g * 0.2, y: aim.y, z: clamp(wz, gk.z - 2.9, gk.z + 2.9) };
    T = launch(M, K, fl); kp(K, T, 'reach');
    yield* flightDone(M);
    emit(M, 'save');
    const dove = !!gk.anim && gk.anim.name.startsWith('gkDive');
    const sgn = Math.sign(K.z - gk.z) || 1;
    if (out === 'hold') {
      // 势大力沉的球偶尔抱不住
      if (!o.noRebound && !o.noKeeper && fl.speed >= 24 && M.chance(0.13)) return yield* rebound(M, p, gk, K, sgn, dove);
      giveBall(M, gk, true); return { type: 'hold' };
    }
    if (!o.noRebound && !o.noKeeper && M.chance(0.42)) return yield* rebound(M, p, gk, K, sgn, true);
    if (K.y > 1.6 && M.chance(0.5)) launch(M, { x: gx + g * 3.5, y: 3.6, z: K.z + sgn }, { speed: 13, apex: 1.4 });
    else launch(M, { x: gx + g * 1.4, y: 0.5, z: sgn * (PT.gz + 3.6) }, { speed: 13, apex: 0.7 });
    yield* flightDone(M);
    return { type: 'corner', side: sgn * g };
  }
  if (out === 'post') {
    const bar = aim.bar ?? M.chance(0.4);
    const hit = bar ? { x: gx - g * 0.1, y: PT.gh + 0.02, z: clamp(wz, -3, 3) } : { x: gx - g * 0.1, y: clamp(aim.y, 0.3, 2.2), z: (Math.sign(wz) || 1) * PT.gz };
    T = launch(M, hit, fl); kp({ x: gk.x, y: hit.y, z: hit.z }, T, 'beaten');
    yield* flightDone(M); emit(M, 'post');
    if (M.chance(0.5)) {
      launch(M, { x: gx - g * M.rnd(7, 15), y: BR, z: clamp(hit.z + M.rnd(-7, 7), -30, 30) }, { speed: 13, apex: M.rnd(1, 3) });
      yield* flightDone(M);
      return { type: 'loose', how: 'post' };
    }
    launch(M, { x: gx + g * 4, y: bar ? 4 : 0.5, z: hit.z + (Math.sign(hit.z) || 1) * 3 }, { speed: 14, apex: 1 });
    yield* flightDone(M);
    return { type: 'goalkick', how: 'post' };
  }
  if (out === 'block') {
    const d = nearest(outfield(opp), p);
    if (d && d2(d, p) < 14) {
      const dl = Math.hypot(gx - b.x, wz - b.z) || 1, ux = (gx - b.x) / dl, uz = (wz - b.z) / dl;
      const bp = { x: b.x + ux * 3, z: b.z + uz * 3 };
      d.scripted = true; d.yawLock = yawTo(d, b); act(d, 'slide'); glide(d, { x: bp.x - ux * 0.6, z: bp.z - uz * 0.6 }, 0.14);
      launch(M, { x: bp.x, y: 0.5, z: bp.z }, { T: 0.14, hot: true });
      yield* flightDone(M); emit(M, 'tackle');
      const sgn = M.chance(0.5) ? 1 : -1;
      if (M.chance(0.5)) { launch(M, { x: gx + g * 2, y: 1.2, z: sgn * (PT.gz + M.rnd(6, 14)) }, { speed: 15, apex: 2.5 }); yield* flightDone(M); return { type: 'corner', side: sgn * g, how: 'block' }; }
      launch(M, { x: b.x - g * M.rnd(4, 10), y: BR, z: b.z + M.rnd(-8, 8) }, { speed: 11, apex: 2 }); yield* flightDone(M);
      return { type: 'loose', how: 'block' };
    }
  }
  if (out === 'over') {
    T = launch(M, { x: gx + g * 5, y: M.rnd(3.3, 5), z: wz }, fl); kp({ x: gk.x, y: 2.4, z: wz }, T * 0.9, 'beaten');
    yield* flightDone(M);
    return { type: 'goalkick', how: 'over' };
  }
  // wide
  T = launch(M, { x: gx + g * 4, y: clamp(aim.y, 0.3, 1.6), z: (Math.sign(wz) || 1) * (PT.gz + M.rnd(0.8, 2.6)) }, fl);
  kp({ x: gk.x, y: aim.y, z: (Math.sign(wz) || 1) * 3.3 }, T * 0.9, 'beaten');
  yield* flightDone(M);
  if (!o.noKeeper && !o.noRebound && M.chance(0.3)) { say(M, '射门蹭了一下后卫的腿，偏出底线——角球。'); return { type: 'corner', side: (Math.sign(wz) || 1) * g, quiet: true }; }
  return { type: 'goalkick', how: 'wide' };
}

// 脚下球起脚射门
export function* finish(M, p, o) {
  const g = p.team.dir;
  o.aim = o.aim || aimFor(M, o.outcome);
  const sp = Math.hypot(p.vx, p.vz);      // 跑动中起脚：顺势再趟一步，而不是原地站住
  if (sp > 1.5) { p.tx = p.x + (p.vx / sp) * 1.6; p.tz = p.z + (p.vz / sp) * 1.6; p.maxV = Math.min(sp, 3.2); }
  else { p.tx = p.x; p.tz = p.z; p.maxV = 0; }
  p.yawLock = yawTo(p, { x: g * PT.hx, z: o.aim.az * g });
  yield* wait(M, o.setT ?? 0.06);
  yield* actHit(M, p, o.anim || 'kickHard', o.mirror);
  const r = yield* ballToGoal(M, p, o);
  p.yawLock = null; p.maxV = 7;
  return r;
}

// 迎着飞行中的球做动作（头球/凌空/倒钩…），在球到达的那一刻触球
export function* airStrike(M, s, B, yaw, animName, mirror) {
  const a = ANIMS[animName];
  const fx = Math.sin(yaw), fz = Math.cos(yaw), lx = Math.cos(yaw), lz = -Math.sin(yaw);
  const sd = (a.side || 0) * (mirror ? -1 : 1);
  const st = { x: B.x - fx * a.reach - lx * sd, z: B.z - fz * a.reach - lz * sd };
  const pre = { x: st.x - fx * (a.run || 0), z: st.z - fz * (a.run || 0) };
  go(s, pre, 8.6);
  const f = M.ball.flight;
  yield* until(M, () => !M.ball.flight || f.T - f.t <= a.hit, 9);
  s.yawLock = yaw; act(s, animName, mirror); glide(s, st, a.hit);
  yield* flightDone(M);
  if (a.slide) glide(s, { x: st.x + fx * a.slide, z: st.z + fz * a.slide }, 0.6, true);
}

export const STRIKES = {
  header: { anim: 'header', shot: { speed: 18, apex: 0.15 } },
  dive: { anim: 'diveHeader', shot: { speed: 20, apex: 0.3 } },
  volley: { anim: 'volley', sided: true, shot: { speed: 28, apex: 0.4 } },
  bicycle: { anim: 'bicycle', back: true, shot: { speed: 23, apex: 0.8 } },
  scorpion: { anim: 'scorpion', shot: { speed: 15, apex: 1.5 } },
  tap: { anim: 'kick', shot: { speed: 22, apex: 0.1 } },
  drive: { anim: 'kickHard', shot: { speed: 30, apex: 0.7 } },
};

// 传中 + 第一时间攻门
export function* crossAndStrike(M, c, s, B, kind, co, so) {
  const K = STRIKES[kind], a = ANIMS[K.anim], g = c.team.dir;
  let yaw = yawTo(B, { x: g * PT.hx, z: 0 });
  if (K.back) yaw += Math.PI;
  const lx = Math.cos(yaw), lz = -Math.sin(yaw);
  const fromLeft = (c.x - B.x) * lx + (c.z - B.z) * lz > 0;
  const mirror = K.sided ? fromLeft : false;
  // 抢点的人还离得远：传球人多带半步等他到位，避免他"瞬移"到落点
  if (!(M.ctx && M.ctx.startsWith('classic_'))) {
    const Tf = co.T ?? d2(c, B) / (co.speed ?? 19);
    if (d2(s, B) > 2.5 + 7.5 * Tf) { go(s, B, 8.6); yield* until(M, () => d2(s, B) < 2.5 + 7.5 * Tf, 1.6); }
  }
  const sp = Math.hypot(c.vx, c.vz);
  if (sp > 1.5 && !co.back) { c.tx = c.x + (c.vx / sp) * 1.6; c.tz = c.z + (c.vz / sp) * 1.6; c.maxV = Math.min(sp, 3); }
  else { c.tx = c.x; c.tz = c.z; c.maxV = 0; }
  c.yawLock = co.back ? yawTo(B, c) : yawTo(c, B);
  yield* wait(M, 0.06);
  yield* actHit(M, c, co.anim || 'kickHard');
  launch(M, { x: B.x, y: a.ballY, z: B.z }, { speed: co.speed ?? 19, apex: co.apex ?? 4.5, curve: co.curve ?? 0, T: co.T });
  emit(M, 'kick', { power: 0.8 });
  M.stats[c.team.id].passes++;
  c.yawLock = null; c.maxV = 7;
  yield* airStrike(M, s, B, yaw, K.anim, mirror);
  return yield* ballToGoal(M, s, { ...K.shot, ...so });
}

// 晃过出击的门将：门将扑向一侧，持球人从 lat 方向绕过去
export function* roundKeeper(M, q, gk, lat) {
  const w1 = { x: gk.x + q.team.dir * 0.5 + lat.x * 2.4, z: gk.z + lat.z * 2.4 };
  go(q, w1, 7.6);
  yield* until(M, () => d2(q, gk) < 4.2, 3);
  const klx = Math.cos(gk.yaw), klz = -Math.sin(gk.yaw);
  const s = lat.x * klx + lat.z * klz >= 0 ? -1 : 1;     // 往持球人要走的反方向扑
  gk.scripted = true; gk.yawLock = gk.yaw;
  act(gk, 'gkDiveLow', s < 0);
  glide(gk, { x: lerp(gk.x, M.ball.x, 0.55), z: lerp(gk.z, M.ball.z, 0.55) }, 0.4, true);
  gk.stun = 1.6;
  emit(M, 'ooh');
  yield* arrive(M, q, w1, 7.6, 0.8, 2.5);
}

// —— 一对一 ——
const MOVES = [['cut', 3], ['stepover', 2.2], ['knockOn', 2.2], ['speed', 1.8], ['chop', 1.6], ['roulette', 1.2], ['elastico', 1], ['nutmeg', 0.9], ['rainbow', 0.35]];
const FANCY = { nutmeg: 1, roulette: 1, elastico: 1, rainbow: 1 };
const MOVE_SAY = {
  cut: (p, d) => `${p.name}一个变向，把${d.name}晃开了！`,
  stepover: (p, d) => `${p.name}连续踩单车——过去了！`,
  knockOn: (p, d) => `人球分过！${p.name}从${d.name}另一侧超了过去！`,
  speed: (p, d) => `${p.name}把球往前一趟，靠速度生吃${d.name}！`,
  chop: (p, d) => `${p.name}急停扣球，${d.name}铲空了！`,
  roulette: (p, d) => `马赛回旋！${p.name}转身摆脱${d.name}！`,
  elastico: (p, d) => `牛尾巴！${p.name}脚下太花了，${d.name}完全跟不上！`,
  nutmeg: (p, d) => `穿裆！！${p.name}把球从${d.name}两腿之间捅了过去！`,
  rainbow: (p, d) => `彩虹过人！！${p.name}把球从${d.name}头顶挑了过去！`,
};

// 带球人 p 对上防守人 d：先掷结果（过掉 / 被断 / 被捅掉 / 被犯规），再演出来
// 节奏是"收速对峙 → 大幅度的假动作 → 突然启动"，靠速度差和横向位移让动作看得清
// 返回 { type: 'beat' | 'kept' | 'turnover' | 'foul', ... }
export function* duel(M, p, d, o = {}) {
  const team = p.team, opp = d.team, g = team.dir, b = M.ball;
  M.cnt.duel = (M.cnt.duel || 0) + 1;
  p.scripted = true; d.scripted = true; p.yawLock = null; d.jock = true;
  // 防守人在身前才是"过人"，在身侧/身后就是摆脱
  let dl = d2(p, d) || 1;
  const ahead = (d.x - p.x) * g > -0.6;
  if (ahead) {
    // 对峙：带球人把速度收下来，防守人压低重心倒退着跟
    const ux = (d.x - p.x) / dl, uz = (d.z - p.z) / dl;
    go(p, { x: p.x + ux * 2, z: p.z + uz * 2 }, 1.6);
    const back = clamp(3.1 - dl, 0.4, 2);      // 防守人退出两三米的对峙距离，假动作才看得清
    d.acc = 26; go(d, { x: d.x + ux * back, z: d.z + uz * back }, 3.6);
    d.yawLock = yawTo(d, p);
    yield* wait(M, 0.36);
    dl = d2(p, d) || 1;
  }
  let fx = ahead ? g * 0.45 + ((d.x - p.x) / dl) * 0.6 : g, fz = ahead ? ((d.z - p.z) / dl) * 0.6 : ((p.z - d.z) / dl) * 0.5;
  const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
  const O = ahead ? { x: d.x, z: d.z } : { x: p.x + fx * 1.6, z: p.z + fz * 1.6 };
  const rx = -fz, rz = fx;          // 突破方向的右手边
  let s = 1, bs = -1e9;
  for (const c of [1, -1]) {
    const E = { x: O.x + fx * 4.5 + rx * c * 3, z: O.z + fz * 4.5 + rz * c * 3 };
    if (Math.abs(E.z) > 32.5 || Math.abs(E.x) > 51) continue;
    let open = 6;
    for (const q of opp.players) if (q !== d) open = Math.min(open, d2(q, E));
    const sc = open - Math.abs(E.z) * 0.04 + ((p.x - d.x) * rx + (p.z - d.z) * rz) * c * 0.5 + M.rnd(0, 2);
    if (sc > bs) { bs = sc; s = c; }
  }
  const lx = rx * s, lz = rz * s;
  const P = (a, lat) => ({ x: clamp(O.x + fx * a + lx * lat, -51.5, 51.5), z: clamp(O.z + fz * a + lz * lat, -33, 33) });
  const inPitch = (pt) => Math.abs(pt.x) < 50.5 && Math.abs(pt.z) < 32;
  const passed = () => (p.x - O.x) * fx + (p.z - O.z) * fz > 2;
  const burst = (pt, v = 9.2) => { p.acc = 36; go(p, pt, v); };          // 突然启动
  d.yawLock = yawTo(d, p);
  d.tx = d.x; d.tz = d.z; d.vx *= 0.25; d.vz *= 0.25; d.maxV = 5;       // 防守人先站稳，后面的动作都围绕他此刻的位置展开
  let out = o.force || M.forceDuel;      // forceDuel / forceMove：测试用
  if (!out) {
    const pw = clamp(0.58 + (team.rating.att - opp.rating.def) / 150 + (p.role === 'FW' ? 0.06 : p.role === 'DF' ? -0.12 : 0), 0.34, 0.8);
    out = M.r() < pw ? 'beat' : pickW(M, [['steal', 5.5], ['loose', 2], ['foul', (ahead ? 4 : 5.5) * (d.yel ? 0.35 : 1)]]);        // 有牌在身的人不敢下脚
  }
  const done = (r) => { if (b.owner !== d) free(d); p.yawLock = null; p.acc = 0; return r; };

  if (out === 'beat') {
    let mv = o.move || M.forceMove || pickW(M, MOVES.filter((m) => M.style >= 1 || !FANCY[m[0]] || M.chance(0.4)));
    if (!ahead && mv !== 'cut' && mv !== 'chop') mv = M.chance(0.5) ? 'speed' : 'chop';
    if ((mv === 'speed' && !inPitch(P(10.5, 2.2))) || ((mv === 'knockOn' || mv === 'nutmeg' || mv === 'rainbow') && !inPitch(P(7, 2.2)))) mv = 'cut';
    M.cnt['mv_' + mv] = (M.cnt['mv_' + mv] || 0) + 1;
    // 防守人吃晃：整个人扑向假动作那一侧
    const bite = (lat = -2.1) => { d.yawLock = null; d.acc = 30; go(d, P(0.9, lat), 6.5); };
    if (mv === 'cut' || mv === 'elastico') {
      // 先真的往一侧带出去一大步，再突然折向另一侧
      act(p, mv === 'cut' ? 'feint' : 'flick', s > 0);
      p.acc = 30; go(p, P(-0.7, -1.9), 5.4); bite();
      yield* wait(M, 0.3);
      burst(P(4.8, 3.0));
      yield* wait(M, 0.1);
      act(d, 'stumble'); d.stun = 0.95;
      yield* until(M, passed, 1);
    } else if (mv === 'stepover') {
      // 原地连踩两下，身体晃到一侧，然后从另一侧启动
      act(p, 'stepover', s < 0);
      go(p, P(-1.3, -0.3), 1.5); go(d, P(0.4, 0), 1.5);
      yield* wait(M, 0.6);
      bite(-1.9);
      yield* wait(M, 0.08);
      burst(P(4.8, 2.9));
      yield* wait(M, 0.14);
      act(d, 'stumble'); d.stun = 0.9;
      yield* until(M, passed, 1);
    } else if (mv === 'roulette') {
      act(p, 'turn');
      p.acc = 30; go(p, P(0, 2.2), 7); go(d, P(-0.8, -0.6), 4.5);
      yield* wait(M, 0.42);
      burst(P(4.6, 1.8));
      act(d, 'stumble'); d.stun = 0.9;
      yield* until(M, passed, 1);
    } else if (mv === 'chop') {
      // 防守人一脚铲过来，带球人急停把球扣向另一边再启动
      d.yawLock = yawTo(d, p); act(d, 'slide'); glide(d, { x: p.x + fx * 1.2 - lx * 1.6, z: p.z + fz * 1.2 - lz * 1.6 }, 0.36);
      d.stun = 1.5;
      act(p, 'chop', s < 0);
      p.acc = 34; go(p, { x: p.x - fx * 0.6 + lx * 2.6, z: p.z - fz * 0.6 + lz * 2.6 }, 6.8);
      yield* wait(M, 0.4);
      burst(P(4.6, 3.2));
      yield* until(M, passed, 1);
    } else {
      // 人球分过 / 趟球加速 / 穿裆 / 彩虹：球先走，人突然启动去追
      const Bp = mv === 'speed' ? P(10, 2.2) : mv === 'knockOn' ? P(6.6, 2.2) : mv === 'nutmeg' ? P(5.2, 0) : P(5, 0.4);
      const side = mv === 'knockOn' ? -2.5 : 2.4;       // 人球分过：人走另一侧
      p.yawLock = yawTo(p, Bp);
      act(p, mv === 'rainbow' ? 'backheel' : 'flick', s < 0);
      go(p, P(-0.9, side * 0.3), 3);
      yield* wait(M, mv === 'rainbow' ? 0.18 : 0.1);
      if (mv === 'rainbow') launch(M, { x: Bp.x, y: BR, z: Bp.z }, { T: 0.82, apex: 3 });
      else launch(M, { x: Bp.x, y: BR, z: Bp.z }, { speed: mv === 'nutmeg' ? 12.5 : mv === 'speed' ? 12.5 : 11, ease: 0.45 });
      emit(M, 'kick', { power: 0.3 });
      p.yawLock = null;
      burst(P(3.2, side), 9.4);
      if (mv === 'speed') { d.stun = 0.35; d.yawLock = null; go(d, Bp, 7.0); }
      else { d.yawLock = yawTo(d, Bp) + (mv === 'nutmeg' ? 0 : Math.PI); act(d, 'confused'); d.stun = mv === 'knockOn' ? 0.9 : 1.1; }
      yield* until(M, () => (p.x - O.x) * fx + (p.z - O.z) * fz > 1, 1);
      p.acc = 36;
      yield* collect(M, p);
    }
    if (FANCY[mv]) emit(M, 'ooh');
    if (FANCY[mv] || M.chance(0.6)) say(M, MOVE_SAY[mv](p, d), FANCY[mv] ? 1 : 0);
    go(p, P(8, 2), 7.6);
    return done({ type: 'beat', move: mv });
  }

  if (out === 'foul') {
    const at = { x: p.x, z: p.z };
    M.cnt.duelFoul = (M.cnt.duelFoul || 0) + 1;
    burst(P(4, 2.4), 8);
    yield* wait(M, 0.14);
    yield* foulOn(M, p, d);
    return done({ type: 'foul', kind: 'duel', at, victim: p, by: d });
  }

  // 防守人赢：带球人刚想变向，防守人没吃晃，看准了伸脚
  act(p, 'feint', s > 0);
  p.acc = 30; go(p, P(-0.6, -1.4), 5);
  yield* wait(M, 0.26);
  go(p, P(1.5, 1.6), 6.5);
  yield* wait(M, 0.1);
  if (out === 'steal' && M.chance(0.3)) {
    // 放铲
    d.yawLock = yawTo(d, b); act(d, 'slide'); glide(d, { x: b.x + p.vx * 0.2, z: b.z + p.vz * 0.2 }, 0.28);
    yield* wait(M, 0.26);
    emit(M, 'tackle');
    act(p, 'stumble'); p.stun = 0.9; free(p);
    const m = nearest(outfield(opp), b, d);
    b.owner = null;
    launch(M, { x: lerp(b.x, m.x, 0.8), y: BR, z: lerp(b.z, m.z, 0.8) }, { speed: 11, ease: 0.3 });
    yield* collect(M, m);
    M.cnt.steal = (M.cnt.steal || 0) + 1;
    say(M, `${d.name}一脚干净的铲断！`);
    return done({ type: 'turnover', how: 'tackle', by: d });
  }
  const a = ANIMS.poke, bl = d2(d, b) || 1;
  d.yawLock = yawTo(d, b); act(d, 'poke');
  glide(d, { x: d.x + ((b.x - d.x) / bl) * Math.max(0, bl - a.reach), z: d.z + ((b.z - d.z) / bl) * Math.max(0, bl - a.reach) }, a.hit);
  yield* wait(M, a.hit);
  emit(M, 'tackle');
  act(p, 'stumble'); p.stun = out === 'steal' ? 0.8 : 0.5; free(p);
  if (out === 'steal') {
    // 直接把球断下，顺势带走
    giveBall(M, d);
    d.yawLock = null; d.jock = false;
    go(d, { x: clamp(d.x + opp.dir * 6, -50, 50), z: d.z }, 6.2);
    M.cnt.steal = (M.cnt.steal || 0) + 1;
    say(M, M.pick([`${d.name}看准时机，一脚把球断了下来。`, `${d.name}没有吃晃，干净地把球抢走。`, `${p.name}想过人，被${d.name}直接断下！`]));
    yield* wait(M, 0.25);
    return done({ type: 'turnover', how: 'steal', by: d });
  }
  // 把球捅掉，谁离得近谁拿
  const Lp = { x: clamp(b.x - fx * M.rnd(0, 3) + lx * (M.chance(0.5) ? 1 : -1) * M.rnd(4, 7), -50, 50), z: clamp(b.z - fz * M.rnd(0, 3) + lz * M.rnd(-6, 6), -32, 32) };
  b.owner = null;
  launch(M, { x: Lp.x, y: BR, z: Lp.z }, { speed: 9, apex: 0.4, ease: 0.3 });
  const c = nearest(M.figs.filter((q) => q.team && !q.off && q.role !== 'GK' && q !== p && q !== d && q.stun <= 0), Lp);
  go(c, Lp, 8.6);
  yield* collect(M, c);
  M.cnt.poke = (M.cnt.poke || 0) + 1;
  say(M, `${d.name}伸脚把球捅掉，${c.name}拿到了球。`);
  return done({ type: c.team === team ? 'kept' : 'turnover', how: 'poke', by: d });
}

// 带球去某个点；路上有防守人挡着就做个动作过掉他（进攻套路里用，必过，纯观赏）
export function* carryBeat(M, p, pt, v = 6.4, max = 8, chance = 0.65) {
  const t = { x: clamp(pt.x, -51.5, 51.5), z: clamp(pt.z, -33, 33) }, opp = other(M, p.team);
  let n = Math.round(max / DT), tried = false;
  go(p, t, v);
  while (n-- > 0 && d2(p, t) > 0.7) {
    if (!tried) {
      const dl = d2(p, t) || 1, ux = (t.x - p.x) / dl, uz = (t.z - p.z) / dl;
      for (const d of opp.players) {
        if (d.role === 'GK' || d.stun > 0 || d.anim || d2(d, p) > 2.6) continue;
        if ((d.x - p.x) * ux + (d.z - p.z) * uz < 0.6) continue;
        tried = true;
        if (dl > 5 && M.chance(chance)) { yield* duel(M, p, d, { force: 'beat' }); go(p, t, v); }
        break;
      }
    }
    yield;
  }
}

// —— 抢断 / 犯规 ——
export function* foulOn(M, s, d) {
  let n = 0;
  go(d, s, 8.8);
  while (d2(d, s) > 3.4 && n++ < 150) { d.tx = s.x; d.tz = s.z; yield; }
  d.yawLock = yawTo(d, s); act(d, 'slide'); glide(d, { x: s.x, z: s.z }, 0.28);
  yield* wait(M, 0.25);
  emit(M, 'tackle');
  const b = M.ball, vx = s.vx, vz = s.vz;
  act(s, 'fallFwd'); s.stun = 1.7;
  glide(s, { x: s.x + vx * 0.3, z: s.z + vz * 0.3 }, 0.45, true);
  if (b.owner === s) { b.owner = null; b.held = false; b.vx = vx * 0.5; b.vz = vz * 0.5; b.vy = 0; }
  M.stats[d.team.id].fouls++;
  yield* wait(M, 0.45);
  emit(M, 'whistle'); act(M.ref, 'refArm');
  M.live = false;
  yield* wait(M, 1.3);
}

export function* tackleEvent(M, p) {
  const team = p.team, opp = other(M, team), b = M.ball;
  const d = nearest(outfield(opp).filter((q) => q.stun <= 0), p);
  if (!d) return { type: 'none' };
  go(p, A(team, Math.min(axOf(p) + 9, 47), clamp(azOf(p), -30, 30)), 6.4);
  go(d, p, 8.7);
  let n = 0;
  while (d2(d, p) > 3.2 && n++ < 130) { d.tx = p.x + team.dir; d.tz = p.z; yield; }
  if (d2(d, p) > 4.5) { free(d); return { type: 'none' }; }
  if (M.chance(0.55)) {
    const at = { x: p.x, z: p.z };
    yield* foulOn(M, p, d);
    return { type: 'foul', kind: 'tackle', at, victim: p, by: d };
  }
  d.yawLock = yawTo(d, b); act(d, 'slide'); glide(d, { x: b.x + p.vx * 0.2, z: b.z + p.vz * 0.2 }, 0.28);
  yield* wait(M, 0.26);
  emit(M, 'tackle');
  act(p, 'stumble'); p.stun = 0.9;
  const m = nearest(outfield(opp), b, d);
  b.owner = null;
  launch(M, { x: lerp(b.x, m.x, 0.8), y: BR, z: lerp(b.z, m.z, 0.8) }, { speed: 11 });
  free(p);
  yield* flightDone(M);
  yield* collect(M, m);
  return { type: 'turnover', how: 'tackle', by: d };
}

// 传球被断：球直接传到了卡在线路上的对手脚下（blocker 不给就找离线路最近的人）
export function* badPass(M, p, q, to, blocker) {
  const opp = other(M, p.team), R = to || { x: q.x, z: q.z };
  const dx = R.x - p.x, dz = R.z - p.z, L2 = dx * dx + dz * dz || 1;
  let o = blocker, k = 0.78;
  if (!o) {
    let bd = 1e9;
    for (const c of outfield(opp)) {
      if (c.stun > 0) continue;
      const u = clamp(((c.x - p.x) * dx + (c.z - p.z) * dz) / L2, 0.3, 0.92);
      const d = Math.hypot(p.x + dx * u - c.x, p.z + dz * u - c.z);
      if (d < bd) { bd = d; o = c; k = u; }
    }
  } else k = clamp(((o.x - p.x) * dx + (o.z - p.z) * dz) / L2, 0.25, 0.95);
  const I = { x: p.x + dx * k, z: p.z + dz * k };
  go(q, R, 7);
  const sp = Math.hypot(p.vx, p.vz);
  p.scripted = true;
  if (sp > 1.2) { p.tx = p.x + (p.vx / sp) * 2.4; p.tz = p.z + (p.vz / sp) * 2.4; p.maxV = Math.min(sp, 4.8); } else { p.tx = p.x; p.tz = p.z; }
  p.yawLock = yawTo(p, R);
  M.ball.held = false;
  yield* actHit(M, p, 'kick');
  launch(M, { x: I.x, y: BR, z: I.z }, { speed: 16, ease: 0.3 });
  emit(M, 'kick', { power: 0.4 }); M.stats[p.team.id].passes++;
  free(p);
  go(o, I, 8.7);
  yield* collect(M, o);
  free(q);
  return { type: 'turnover', how: 'intercept', by: o };
}

// —— 常规进攻套路 ——
function* longShot(M, team, p) {
  const out = roll(M, team, 0.17, [['hold', 3], ['save', 3], ['wide', 2], ['over', 2], ['post', 1.3], ['block', 1.4]]);
  say(M, `${p.name}调整了一步，直接远射！`);
  yield* carry(M, p, A(team, Math.min(axOf(p) + 4, 31), azOf(p) * 0.85), 6, 1.2);
  const r = yield* finish(M, p, { outcome: out, speed: 31, apex: M.rnd(0.6, 1.5), curve: M.rnd(-1.4, 1.4), wobble: 0.12 });
  r.how = r.how || 'long';
  return r;
}

// 地面传球线路有多干净（< 0 = 有人挡着）
function laneOf(M, team, a, b, skip = 0.8) {      // skip：离出球人这么近的对手不算（贴身的人，出球时会绕开）
  const dist = d2(a, b) || 1, ux = (b.x - a.x) / dist, uz = (b.z - a.z) / dist;
  let m = 9;
  for (const o of other(M, team).players) {
    const rx = o.x - a.x, rz = o.z - a.z, al = rx * ux + rz * uz;
    if (al < skip || al > dist + 1) continue;
    m = Math.min(m, Math.abs(rx * uz - rz * ux) - (al < 4.5 ? 1.7 : 0.9 + al * 0.11));
  }
  return m;
}
// 在 (ax0..ax1, az±w) 里找一块没人的地方：离所有防守人最远、传球线路也通
export { chase, laneOf, through };
export function clearSpot(M, team, from, ax0, ax1, azc, w, n = 8, skip = 0.8) {
  const opp = other(M, team);
  let best = null, bs = -1e9;
  for (let i = 0; i < n; i++) {
    const pt = A(team, M.rnd(ax0, ax1), clamp(azc + M.rnd(-w, w), -31, 31));
    let open = 9; for (const o of opp.players) if (o.role !== 'GK') open = Math.min(open, d2(o, pt));
    const ln = from ? laneOf(M, team, from, pt, skip) : 3;
    const sc = open * 1.5 + Math.min(ln, 3) * 1.2 + M.rnd(0, 1);
    if (sc > bs) { bs = sc; best = { pt, open, lane: ln }; }
  }
  return best;
}
// 离某个点最近的几名后卫全速回追（追不上，但不会站着看）
function chase(M, team, pt, n = 2) {
  const g = team.dir, ds = outfield(other(M, team)).filter((o) => o.stun <= 0 && !o.anim).sort((a, b) => d2(a, pt) - d2(b, pt)).slice(0, n);
  ds.forEach((o, i) => { o.acc = 24; go(o, { x: clamp(pt.x + g * (2.2 + i), -51, 51), z: pt.z + (i ? 1.7 : -1.7) }, 7.5); });
  // 追到位之后交还给防守跑位逻辑，不在原地站成木桩
  spawn(M, (function* () { yield* wait(M, 1.7); for (const o of ds) if (!o.anim && !o.glide && M.ball.owner !== o) free(o); })());
  return ds;
}

function* through(M, team, p, strict) {
  const opp = other(M, team), gk = opp.gk;
  const fw = team.players.filter((q) => q !== p && q.role === 'FW');
  // 落点挑在防线身后最空的那一块，而不是固定的位置
  let q = null, cs = null;
  for (const f of fw) {
    const lo = clamp(Math.max(M.offAx + 4, axOf(f) + 4), 30, 43);
    const c = clearSpot(M, team, p, lo, Math.min(lo + 4, 44.5), clamp(azOf(f) * 0.55, -13, 13), 6);
    if (c && d2(f, c.pt) < 20 && d2(p, c.pt) > 8 && (!cs || c.open + Math.min(c.lane, 3) > cs.open + Math.min(cs.lane, 3))) { cs = c; q = f; }
  }
  if (!cs || cs.open < 3 || cs.lane < 0.2) return strict ? null : yield* (axOf(p) > 30 ? placed : longShot)(M, team, p);      // 没有空当：不硬塞
  const spot = cs.pt;
  if (M.chance(0.2)) {
    if (M.chance(0.45)) {       // 直塞力量大了，门将出击没收
      say(M, `${p.name}的直塞力量大了——`);
      chase(M, team, spot);
      yield* pass(M, p, q, { to: { x: lerp(spot.x, gk.x, 0.72), z: lerp(spot.z, gk.z, 0.6) }, speed: 21, noWait: true });
      yield* gkGather(M, gk, false);
      say(M, `${gk.name}果断出击，把球没收。`);
      return { type: 'hold', how: 'claimed' };
    }
    say(M, `${p.name}的直塞被识破了。`);
    return yield* badPass(M, p, q, spot);
  }
  if (M.chance(0.14)) {
    // 前锋启动早了：传球那一刻已经在最后一名后卫身后
    go(q, spot, 8.4);
    yield* wait(M, 0.45);
    if (axOf(q) > M.offAx + 0.9) {
      say(M, `${p.name}送出直塞——`);
      yield* pass(M, p, q, { to: spot, speed: 19, noWait: true });
      yield* wait(M, 0.55);
      return { type: 'offside', who: q };
    }
  }
  say(M, `${p.name}送出一脚手术刀直塞！`);
  chase(M, team, spot);
  yield* pass(M, p, q, { to: spot, speed: 19, ease: 0.12 });
  return yield* breakaway(M, team, q, 0.42);
}

// 单刀：回追的后卫咬在身后（偶尔在最后时刻放铲），门将出击，推射 / 挑射 / 晃过门将
export function* breakaway(M, team, q, base = 0.42, ditch = 0.14) {
  const gk = other(M, team).gk;
  chase(M, team, q).forEach((o, i) => go(o, { x: clamp(q.x + team.dir * (3 + i * 1.5), -51, 51), z: q.z + (i ? 2 : -2) }, 7.2));
  if (axOf(q) < 31) yield* carryBeat(M, q, A(team, 33, azOf(q) * 0.7), 7.9, 3.6, 0.8);      // 离球门还远：先带一段，有人挡着就过掉他
  const ld = yield* lastDitch(M, q, ditch);
  if (ld) return ld;
  const out = roll(M, team, base, [['hold', 5], ['wide', 2], ['post', 1.5], ['save', 2]]);
  const v = out === 'goal' ? pickW(M, [['low', 4], ['chip', 2.5], ['round', 2.5]]) : 'low';
  const sg = azOf(q) >= 0 ? 1 : -1;
  if (v === 'round') {
    go(gk, { x: lerp(gk.x, q.x, 0.45), z: lerp(gk.z, q.z, 0.45) }, 6.5);
    yield* roundKeeper(M, q, gk, { x: 0, z: -sg * team.dir });
    say(M, `${q.name}晃过了门将！面对空门——`, 1);
    const r = yield* finish(M, q, { outcome: 'goal', anim: 'kick', speed: 17, apex: 0.05, aim: { y: 0.3, az: -sg * 0.5 }, noKeeper: true, hot: false });
    r.how = 'round'; return r;
  }
  go(gk, { x: lerp(gk.x, q.x, 0.3), z: lerp(gk.z, q.z, 0.3) }, 6);
  yield* carry(M, q, A(team, Math.min(axOf(q) + 4.5, 44), azOf(q) * 0.85), 7.6, 1.5);
  if (v === 'chip') {
    say(M, `门将出击——${q.name}轻巧一挑！`, 1);
    const r = yield* finish(M, q, { outcome: 'goal', anim: 'chip', speed: 12.5, apex: 3.4, aim: { y: 0.9, az: M.rnd(-1.5, 1.5) }, keeper: 'lob', hot: false, soft: true });
    r.how = 'chip'; return r;
  }
  const r = yield* finish(M, q, { outcome: out, anim: 'kick', speed: 23, apex: 0.12, aim: out === 'goal' ? { y: 0.3, az: -sg * M.rnd(2.3, 3.2) } : undefined });
  r.how = r.how || 'oneonone';
  return r;
}

// 防守人放铲把球铲走（干净的）：铲出底线 / 铲到一边
function* slideClear(M, q, d) {
  const g = q.team.dir, b = M.ball;
  d.yawLock = yawTo(d, b); act(d, 'slide'); glide(d, { x: b.x + q.vx * 0.2, z: b.z + q.vz * 0.2 }, 0.28);
  yield* wait(M, 0.26);
  emit(M, 'tackle'); emit(M, 'ooh');
  act(q, 'stumble'); q.stun = 0.9; free(q);
  b.owner = null;
  const sg = b.z >= 0 ? 1 : -1;
  if (b.x * g > 30 && M.chance(0.55)) {
    launch(M, { x: g * (PT.hx + 2.5), y: 0.5, z: clamp(b.z + sg * M.rnd(5, 11), -33, 33) }, { speed: 15, apex: 1.2 });
    yield* flightDone(M);
    return { type: 'corner', side: sg * g, quiet: true };
  }
  launch(M, { x: clamp(b.x - g * M.rnd(3, 9), -50, 50), y: BR, z: clamp(b.z + sg * M.rnd(6, 13), -32, 32) }, { speed: 13, apex: 1.4 });
  yield* flightDone(M);
  return { type: 'loose', how: 'cleared' };
}

// 单刀时回追的后卫在最后时刻放铲：干净地把球破坏掉，或者把人放倒——
// 禁区外是破坏明显进球机会（红牌），禁区里是点球。没有后卫追得上就什么都不发生（返回 null）
export function* lastDitch(M, q, chance = 0.14) {
  if (!(M.forceDitch || M.chance(chance))) return null;
  const team = q.team, opp = other(M, team);
  const d = nearest(outfield(opp).filter((o) => o.stun <= 0 && !o.anim && !o.glide), q);
  if (!d || d2(d, q) > 7.5) return null;
  const foul = M.forceDitch ? M.forceDitch === 'foul' : M.chance(0.3);
  M.cnt.box_ditch = (M.cnt.box_ditch || 0) + 1;
  go(q, A(team, Math.min(axOf(q) + 8, 46), azOf(q) * 0.75), 6.3);
  d.acc = 30;
  if (foul) {
    say(M, `${d.name}拼命回追，从身后伸脚——`);
    yield* foulOn(M, q, d);
    d.acc = 0;
    say(M, `${q.name}被放倒了！${d.name}是最后一名防守球员！`, 1);
    return { type: 'foul', kind: 'dogso', at: { x: q.x, z: q.z }, victim: q, by: d };
  }
  let n = 0;
  go(d, q, 8.9);
  while (d2(d, q) > 3.1 && n++ < 80) { d.tx = q.x + q.vx * 0.2; d.tz = q.z + q.vz * 0.2; yield; }
  d.acc = 0;
  if (d2(d, q) > 4) { free(d); return null; }
  const r = yield* slideClear(M, q, d);
  say(M, M.pick([`${d.name}回追到位，一脚干净的滑铲把球破坏！`, `关键的回追！${d.name}在最后时刻把球铲走了。`]), 1);
  return r;
}

// 带球人此刻在禁区里：有一定概率遭遇放铲（进攻套路里在杀进禁区之后调用）
export function* maybeBox(M, p, chance = 0.12) {
  const a = axOf(p);
  if (a < 36.8 || Math.abs(azOf(p)) > 19 || !(M.forceBox || M.chance(chance))) return null;
  const r = yield* boxTackle(M, p);
  if (r) M.forceBox = null;
  return r;
}

// 禁区里拿球时防守人直接放铲：铲到球是一次精彩的防守，铲到人就是点球
export function* boxTackle(M, p) {
  const team = p.team, opp = other(M, team);
  const d = nearest(outfield(opp).filter((o) => o.stun <= 0 && !o.anim && !o.glide), p);
  if (!d || d2(d, p) > 7) return null;
  const foul = M.forceBox ? M.forceBox === 'foul' : M.chance(0.4);
  M.cnt.box_tackle = (M.cnt.box_tackle || 0) + 1;
  say(M, `${p.name}在禁区里拿球，${d.name}直接放铲——`);
  go(p, A(team, Math.min(axOf(p) + 4, 47.5), azOf(p) * 0.85), 5.2);
  d.acc = 30;
  if (foul) {
    yield* foulOn(M, p, d);
    d.acc = 0;
    return { type: 'foul', kind: 'box', at: { x: clamp(p.x, -PT.hx + 4, PT.hx - 4), z: p.z }, victim: p, by: d };
  }
  let n = 0;
  go(d, p, 8.8);
  while (d2(d, p) > 3.1 && n++ < 70) { d.tx = p.x; d.tz = p.z; yield; }
  d.acc = 0;
  if (d2(d, p) > 4) { free(d); return null; }
  const r = yield* slideClear(M, p, d);
  say(M, M.pick([`漂亮的铲球！${d.name}干干净净地把球铲走。`, `${d.name}这脚铲球又准又狠，只碰到了球。`]), 1);
  return r;
}

function* crossCleared(M, team, w, B) {
  const opp = other(M, team);
  const d = nearest(opp.players.filter((q) => q.role === 'DF'), B);
  const yaw = yawTo(B, { x: 0, z: B.z * 0.5 });
  w.tx = w.x; w.tz = w.z; w.yawLock = yawTo(w, B);
  yield* actHit(M, w, 'kickHard');
  launch(M, { x: B.x, y: ANIMS.header.ballY, z: B.z }, { speed: 18, apex: 4.5 });
  emit(M, 'kick', { power: 0.8 }); M.stats[team.id].passes++;
  w.yawLock = null;
  yield* airStrike(M, d, B, yaw, 'header');
  emit(M, 'kick', { power: 0.5 });
  launch(M, { x: team.dir * M.rnd(14, 28), y: BR, z: clamp(B.z + M.rnd(-14, 14), -28, 28) }, { speed: 15, apex: 5 });
  say(M, `传中被${d.name}抢先一步顶出禁区。`);
  yield* flightDone(M);
  return { type: 'loose', how: 'cleared' };
}
function* crossClaimed(M, team, w, B) {
  const gk = other(M, team).gk, a = ANIMS.gkCatch;
  const K = { x: lerp(gk.x, B.x, 0.75), z: lerp(gk.z, B.z, 0.75) };
  w.tx = w.x; w.tz = w.z; w.yawLock = yawTo(w, K);
  yield* actHit(M, w, 'kickHard');
  const T = launch(M, { x: K.x, y: 2.85, z: K.z }, { speed: 18, apex: 3.5 });
  emit(M, 'kick', { power: 0.8 }); M.stats[team.id].passes++;
  w.yawLock = null;
  go(gk, K, 7);
  yield* wait(M, Math.max(0.02, T - a.hit));
  gk.yawLock = gk.yaw; act(gk, 'gkCatch'); glide(gk, K, a.hit);
  yield* flightDone(M);
  giveBall(M, gk, true); emit(M, 'save');
  say(M, `传中有点靠近门将，${gk.name}出击摘下高球。`);
  return { type: 'hold', how: 'claimed' };
}

function* crossBlocked(M, team, w, B, d) {
  const g = team.dir, sg = azOf(w) >= 0 ? 1 : -1;
  const dl = d2(w, B) || 1, ux = (B.x - w.x) / dl, uz = (B.z - w.z) / dl;
  const bp = { x: w.x + ux * 2.6, z: w.z + uz * 2.6 };
  d.yawLock = yawTo(d, w); go(d, { x: bp.x - ux * 0.4, z: bp.z - uz * 0.4 }, 8.4);
  w.tx = w.x; w.tz = w.z; w.yawLock = yawTo(w, B);
  yield* actHit(M, w, 'kickHard');
  act(d, 'slide'); glide(d, { x: bp.x - ux * 0.5, z: bp.z - uz * 0.5 }, 0.14);
  launch(M, { x: bp.x, y: 0.5, z: bp.z }, { T: 0.14 });
  emit(M, 'kick', { power: 0.8 }); M.stats[team.id].passes++;
  yield* flightDone(M); emit(M, 'tackle');
  launch(M, { x: g * (PT.hx + 2.5), y: 0.6, z: clamp(w.z + sg * g * 2, -32, 32) }, { speed: 14, apex: 1.4 });
  w.yawLock = null;
  say(M, `传中被${d.name}挡出了底线，角球。`);
  yield* flightDone(M);
  return { type: 'corner', side: sg, quiet: true };
}

function* wingCross(M, team, p) {
  let w = p;
  let sg = Math.abs(azOf(p)) > 6 ? Math.sign(azOf(p)) : (M.chance(0.5) ? 1 : -1);
  if (Math.abs(azOf(p)) < 14) {
    w = team.players[sg < 0 ? 8 : 10];
    if (w === p) w = team.players[sg < 0 ? 1 : 4];
    yield* pass(M, p, w, { to: A(team, clamp(axOf(p) + 8, 26, 40), sg * M.rnd(24, 29)) });
  }
  sg = azOf(w) >= 0 ? 1 : -1;
  const cands = [team.players[9], team.players[sg < 0 ? 10 : 8], team.players[7], team.players[5]].filter((q) => q !== w);
  const s = cands[0];
  const kind = pickW(M, [['header', 5], ['volley', 2], ['bicycle', 1.4], ['dive', 1.6]]);
  const B = A(team, M.rnd(42.5, 46), -sg * M.rnd(-2, 3));
  go(s, A(team, 38.5, -sg * 2), 7.6);
  go(cands[1], A(team, 41, -sg * 8), 7.4);
  say(M, `${w.name}沿边路下底……`);
  yield* carryBeat(M, w, A(team, M.rnd(43, 47), sg * M.rnd(25, 30)), 7.3, 4);
  const x = M.r();
  const bd = nearest(outfield(other(M, team)), w);
  if (x < 0.22 && bd && d2(bd, w) < 12 && !bd.anim && bd.stun <= 0) return yield* crossBlocked(M, team, w, B, bd);
  if (x < 0.34) return yield* crossCleared(M, team, w, B);
  if (x < 0.41) return yield* crossClaimed(M, team, w, B);
  const base = { header: 0.3, volley: 0.32, bicycle: 0.46, dive: 0.38 }[kind];
  const out = roll(M, team, base, [['hold', 3], ['save', 2.5], ['wide', 2.5], ['over', 2.5], ['post', 1.2]]);
  say(M, '传中！');
  const r = yield* crossAndStrike(M, w, s, B, kind, { apex: M.rnd(3.5, 6), speed: 18 }, { outcome: out });
  r.how = r.how || kind;
  return r;
}

function* cutInside(M, team, p) {
  const sg = azOf(p) >= 0 ? 1 : -1;
  say(M, `${p.name}内切！`);
  yield* carryBeat(M, p, A(team, M.rnd(32.5, 35.5), sg * M.rnd(11, 15)), 7.2, 4);
  const out = roll(M, team, 0.27);
  const aim = out === 'goal' ? { y: M.rnd(1.5, 2.15), az: -sg * M.rnd(2.6, 3.3) } : undefined;
  const r = yield* finish(M, p, { outcome: out, mirror: sg > 0, speed: 24, apex: 2.0, curve: -sg * 2.2, aim });
  r.how = r.how || 'curl';
  return r;
}

function* cutback(M, team, p) {
  const sg = azOf(p) >= 0 ? 1 : -1;
  const s = team.players[9] !== p ? team.players[9] : team.players[7];
  go(s, A(team, 38, sg * 3), 7.4);
  say(M, `${p.name}杀入禁区肋部——`);
  yield* carryBeat(M, p, A(team, 48.5, sg * M.rnd(9, 12)), 7.4, 4, 0.5);
  const bt = yield* maybeBox(M, p, 0.13);
  if (bt) return bt;
  if (M.chance(0.18)) return yield* badPass(M, p, s, A(team, 42, sg * 1.5));
  const out = roll(M, team, 0.44, [['hold', 3], ['save', 2], ['wide', 2], ['over', 2.5], ['block', 2]]);
  say(M, '倒三角回传！');
  const r = yield* crossAndStrike(M, p, s, A(team, 42, sg * 1.5), 'tap', { anim: 'kick', apex: 0, speed: 15 }, { outcome: out, speed: 25 });
  r.how = r.how || 'cutback';
  return r;
}

function* placed(M, team, p) {
  const bt = yield* maybeBox(M, p, 0.16);
  if (bt) return bt;
  const out = roll(M, team, 0.3, [['hold', 3], ['save', 2.5], ['wide', 2], ['block', 2.5], ['post', 1]]);
  say(M, `${p.name}禁区前沿起脚！`);
  const r = yield* finish(M, p, { outcome: out, anim: 'kick', speed: 25, apex: 0.25 });
  r.how = r.how || 'placed';
  return r;
}

// 回做远射：前锋背身拿球，回敲给后排插上的中场，中场迎球抽射
function* layoff(M, team, p) {
  const sg = azOf(p) >= 0 ? 1 : -1;
  const m = nearest(team.players.filter((q) => q !== p && q.role === 'MF'), { x: p.x - team.dir * 8, z: p.z });
  const E = A(team, clamp(axOf(p) - 6.5, 24, 31), clamp(azOf(p) * 0.6 - sg * 3, -12, 12));
  go(m, { x: E.x - team.dir * 3, z: E.z }, 7.6);
  say(M, `${p.name}背身拿住球，回做——`);
  yield* carry(M, p, { x: p.x - team.dir * 1.2, z: p.z }, 2.6, 0.5);
  if (M.chance(0.12)) return yield* badPass(M, p, m, E);
  yield* pass(M, p, m, { to: E, speed: 13 });
  const out = roll(M, team, 0.2, [['hold', 3], ['save', 3], ['wide', 2], ['over', 2.5], ['post', 1.3], ['block', 1.6]]);
  say(M, `${m.name}跟上就是一脚！`);
  const r = yield* finish(M, m, { outcome: out, speed: 31, apex: M.rnd(0.5, 1.4), curve: M.rnd(-1.2, 1.2), wobble: 0.1 });
  r.how = r.how || 'long';
  return r;
}

const FIN = { long: longShot, through, cross: wingCross, cutin: cutInside, cutback, placed, layoff };
export function* genericFinisher(M, team, p) {
  const a = axOf(p), wide = Math.abs(azOf(p)) > 15;
  M.replayFrom = Math.max(0, M.tick - 150); M.keyTicks.length = 0;
  let k;
  if (wide) k = pickW(M, [['cross', 5], ['cutin', 2.5], ['cutback', 2.2], ['through', 1.5]]);
  else if (a > 31) k = pickW(M, [['placed', 5], ['through', 2], ['cross', 2.5], ['layoff', p.role === 'FW' && a < 41 ? 2.5 : 0]]);
  else k = pickW(M, [['long', 3], ['through', 4], ['cross', 4], ['layoff', p.role === 'FW' && a > 26 ? 2.5 : 0]]);
  M.ctx = 'fin_' + k;
  return yield* FIN[k](M, team, p);
}

// —— 定位球 ——
function spread(M, list, team, ax0, ax1, zr) { for (const q of list) place(q, A(team, M.rnd(ax0, ax1), M.rnd(-zr, zr))); }

// 直接任意球：o = { spot(世界坐标), taker, kind: 'curl'|'banana'|'knuckle', m, outcome }
export function* freeKick(M, team, o) {
  const opp = other(M, team), g = team.dir, gx = g * PT.hx, gk = opp.gk, b = M.ball, m = o.m ?? 1;
  const spot = o.spot, taker = o.taker || team.players[7];
  const tac = o.tactic || 'direct';       // direct 直接打门 / dummy 假跑 / layoff 拨给队友抽射
  const t2 = tac === 'direct' ? null : team.players[taker === team.players[6] ? 5 : 6];
  if (!(M.ctx || '').startsWith('classic_')) M.ctx = 'fk_' + tac;
  emit(M, 'cut'); M.live = false;
  yield* wait(M, 0.05);
  for (const p of M.figs) { p.anim = null; p.stun = 0; p.glide = null; }
  b.owner = null; b.held = false; b.flight = null; b.x = spot.x; b.z = spot.z; b.y = BR; b.vx = b.vy = b.vz = 0;
  const dl = Math.hypot(gx - spot.x, -spot.z) || 1, ux = (gx - spot.x) / dl, uz = -spot.z / dl;   // 指向球门中心
  const px = -uz, pz = ux;
  // 人墙
  const wall = [opp.players[5], opp.players[6], opp.players[7], opp.players[9]];
  const sh = o.kind === 'banana' ? -m * g * 0.9 : (spot.z * g > 0 ? 0.6 : -0.6) * g;
  wall.forEach((q, i) => place(q, { x: spot.x + ux * 9.15 + px * ((i - 1.5) * 0.78 + sh), z: spot.z + uz * 9.15 + pz * ((i - 1.5) * 0.78 + sh) }, yawTo({ x: gx, z: 0 }, spot)));
  place(gk, { x: gx - g * 0.9, z: clamp(-sh * 1.2, -1.6, 1.6) }, yawTo({ x: gx, z: 0 }, spot));
  // 禁区内的攻防球员
  const atk = [team.players[9], team.players[8], team.players[10], team.players[2], team.players[3]].filter((q) => q !== taker && q !== t2);
  const def = [opp.players[1], opp.players[2], opp.players[3], opp.players[4], opp.players[8], opp.players[10]];
  atk.forEach((q, i) => place(q, { x: gx - g * M.rnd(11, 15), z: (i - 2) * 4.2 + M.rnd(-1, 1) }, yawTo({ x: 0, z: 0 }, { x: -g, z: 0 })));
  def.forEach((q, i) => place(q, { x: gx - g * M.rnd(9.5, 13), z: (i - 2.5) * 3.8 + M.rnd(-1, 1) }));
  [team.players[5], team.players[6], team.players[7], team.players[1], team.players[4]].filter((q) => q !== taker && q !== t2 && !atk.includes(q))
    .forEach((q, i) => place(q, { x: spot.x - g * (4 + i * 5), z: spot.z + (i % 2 ? 7 : -7) }));
  place(team.gk, A(team, -46, 0));
  const run = o.kind === 'banana' ? 8.5 : 5;
  const off = o.kind === 'banana' ? 0 : (o.mirror ? -1 : 1) * 1.6;
  place(taker, { x: spot.x - ux * run + px * off, z: spot.z - uz * run + pz * off }, yawTo({ x: 0, z: 0 }, { x: ux, z: uz }));
  // 拨球的方向：往中路那一侧
  const sl = Math.abs(spot.z + pz * 3.8) < Math.abs(spot.z - pz * 3.8) ? 1 : -1;
  const L = { x: spot.x + px * sl * 3.8 + ux * 0.7, z: spot.z + pz * sl * 3.8 + uz * 0.7 };
  if (tac === 'dummy') place(t2, { x: spot.x - ux * 4.6 - px * (off || 1.6) * 1.2, z: spot.z - uz * 4.6 - pz * (off || 1.6) * 1.2 }, Math.atan2(ux, uz));
  if (tac === 'layoff') {
    place(t2, { x: L.x - ux * 3.6, z: L.z - uz * 3.6 }, Math.atan2(ux, uz));
    place(taker, { x: spot.x - px * sl * 2.2 - ux * 0.6, z: spot.z - pz * sl * 2.2 - uz * 0.6 }, Math.atan2(px * sl, pz * sl));
  }
  place(M.ref, { x: spot.x - ux * 3 + px * 7, z: spot.z - uz * 3 + pz * 7 });
  M.cam.zoom = 0.1; M.cam.aim = { x: gx - g * 5, z: 0, w: 0.45 };
  yield* wait(M, 1.7);
  emit(M, 'whistle');
  yield* wait(M, 0.6);
  M.live = true;
  M.replayFrom = M.tick - 20; M.keyTicks.length = 0;
  // 开球后禁区里的人往门前压，准备补射/解围
  const crash = () => {
    atk.forEach((q) => go(q, { x: gx - g * M.rnd(5, 9), z: q.z * 0.55 + M.rnd(-1, 1) }, 7.4));
    def.forEach((q) => go(q, { x: gx - g * M.rnd(4, 8), z: q.z * 0.55 + M.rnd(-1, 1) }, 7.2));
  };
  if (tac === 'layoff') {
    const ak = ANIMS.kick, st = { x: spot.x - px * sl * ak.reach, z: spot.z - pz * sl * ak.reach };
    go(taker, st, 4.2);
    yield* until(M, () => d2(taker, st) < 4.2 * ak.hit + 0.2, 3);
    taker.yawLock = Math.atan2(px * sl, pz * sl); act(taker, 'kick'); glide(taker, st, ak.hit);
    yield* wait(M, ak.hit);
    launch(M, { x: L.x, y: BR, z: L.z }, { T: 0.75, ease: 0.25 });
    emit(M, 'kick', { power: 0.3 }); M.stats[team.id].passes++;
    say(M, `${taker.name}轻轻一拨——${t2.name}跟上就是一脚！`);
    go(wall[sl > 0 ? 3 : 0], { x: lerp(spot.x + ux * 9, L.x, 0.6), z: lerp(spot.z + uz * 9, L.z, 0.6) }, 7.6);     // 人墙里冲出一个人封堵
    crash();
    yield* airStrike(M, t2, L, yawTo(L, { x: gx, z: 0 }), 'kickHard');
    const r = yield* ballToGoal(M, t2, { outcome: o.outcome, speed: 31, apex: M.rnd(0.5, 1.3), wobble: 0.15 });
    taker.yawLock = null; r.how = r.how || 'long';
    return r;
  }
  if (tac === 'dummy') {
    // 第一个人从球上跨过去，把人墙骗起来
    go(t2, { x: spot.x + ux * 2.6 - px * (off || 1.6) * 0.5, z: spot.z + uz * 2.6 - pz * (off || 1.6) * 0.5 }, 6.4);
    yield* until(M, () => (t2.x - spot.x) * ux + (t2.z - spot.z) * uz > -0.5, 1.6);
    wall.forEach((q) => act(q, 'wallJump'));
    say(M, `${t2.name}假跑——人墙被骗得跳了起来！`);
    yield* wait(M, 0.12);
  }
  const a = ANIMS.kickHard;
  const st = { x: spot.x - ux * a.reach, z: spot.z - uz * a.reach };
  go(taker, st, 6.6);
  yield* until(M, () => d2(taker, st) < 6.6 * a.hit + 0.2, 4);
  taker.yawLock = yawTo(taker, { x: gx, z: 0 });
  act(taker, 'kickHard', o.mirror); glide(taker, st, a.hit);
  yield* wait(M, a.hit);
  if (tac !== 'dummy') wall.forEach((q) => act(q, 'wallJump'));
  crash();
  let shot;
  if (o.kind === 'banana') shot = { speed: 31, apex: 2.2, curve: 5.4 * m, skew: 3, aim: { y: 0.9, az: (o.outcome === 'goal' ? 3.38 : PT.gz) * m, bar: false }, keeper: 'frozen', postIn: o.outcome === 'goal' };
  else if (o.kind === 'curl') shot = { speed: 23.5, apex: 3.5, curve: -2.2 * m, aim: { y: o.outcome === 'goal' ? 2.12 : 1.9, az: (o.outcome === 'goal' ? -3.2 : -2.4) * m }, keeper: o.outcome === 'goal' ? 'beaten' : undefined };
  else shot = { speed: 27, apex: 3.2, wobble: 0.45 };
  if (tac === 'dummy') shot = { speed: 28, apex: 0.5, curve: M.rnd(-0.8, 0.8) };       // 人墙已经落地，贴着地皮打
  const r = yield* ballToGoal(M, taker, { outcome: o.outcome, ...shot });
  taker.yawLock = null;
  r.how = r.how || 'fk';
  return r;
}

export function* penalty(M, team, o = {}) {
  const opp = other(M, team), g = team.dir, gx = g * PT.hx, gk = opp.gk, b = M.ball;
  const taker = o.taker || team.players[9];
  if (!(M.ctx || '').startsWith('classic_')) M.ctx = 'pen';
  emit(M, 'cut'); M.live = false;
  yield* wait(M, 0.05);
  for (const p of M.figs) { p.anim = null; p.stun = 0; p.glide = null; }
  const spot = { x: g * PT.penX, z: 0 };
  b.owner = null; b.held = false; b.flight = null; b.x = spot.x; b.z = 0; b.y = BR; b.vx = b.vy = b.vz = 0;
  const rest = M.figs.filter((p) => p !== taker && p !== gk && p.role !== 'REF' && p !== team.gk);
  rest.forEach((p, i) => place(p, { x: g * (PT.boxX - 1.5 - (i % 3) * 2.2), z: (i - rest.length / 2) * 2.6 + (Math.abs(i - rest.length / 2) < 2 ? (i % 2 ? 6 : -6) : 0) }, yawTo({ x: 0, z: 0 }, { x: g, z: 0 })));
  place(team.gk, A(team, -46, 0));
  place(gk, { x: gx - g * 0.3, z: 0 }, yawTo({ x: gx, z: 0 }, spot));
  place(taker, { x: spot.x - g * 5, z: 1.4 }, yawTo({ x: 0, z: 0 }, { x: g, z: 0 }));
  place(M.ref, { x: spot.x - g * 2, z: -9 });
  M.cam.zoom = 0.3; M.cam.aim = { x: gx - g * 5, z: 0, w: 0.6 };
  say(M, `${taker.name}站在了点球点前。`);
  yield* wait(M, 1.9);
  emit(M, 'whistle');
  yield* wait(M, 0.7);
  M.live = true;
  M.replayFrom = M.tick - 20; M.keyTicks.length = 0;
  const nm = o.panenka ? 'chip' : 'kickHard', a = ANIMS[nm];
  const st = { x: spot.x - g * a.reach, z: 0 };
  go(taker, st, 5.2);
  yield* until(M, () => d2(taker, st) < 5.2 * a.hit + 0.2, 4);
  taker.yawLock = yawTo(taker, { x: gx, z: 0 });
  act(taker, nm); glide(taker, st, a.hit);
  let out = o.outcome;
  if (o.panenka) {
    if (out === 'goal') {   // 门将提前扑向一侧
      const s = M.chance(0.5) ? 1 : -1;
      gk.yawLock = gk.yaw; act(gk, 'gkDiveLow', s < 0);
      glide(gk, { x: gk.x + Math.cos(gk.yaw) * s * 2.6, z: gk.z - Math.sin(gk.yaw) * s * 2.6 }, 0.5, true);
    }
    yield* wait(M, a.hit);
    const r = yield* ballToGoal(M, taker, { outcome: out, speed: 10.5, apex: 2.3, aim: { y: 1.1, az: 0 }, noKeeper: out === 'goal', hot: false, soft: true });
    taker.yawLock = null; r.how = 'pen';
    return r;
  }
  yield* wait(M, a.hit);
  out = out || roll(M, team, 0.78, [['hold', 5], ['save', 2], ['post', 2], ['wide', 1.5]]);
  const sgn = M.chance(0.5) ? 1 : -1;
  const aim = out === 'goal' ? { y: M.rnd(0.3, 1.9), az: sgn * M.rnd(2.2, 3.2) } : out === 'post' ? { y: 1, az: sgn * PT.gz, bar: false } : undefined;
  const r = yield* ballToGoal(M, taker, { outcome: out, speed: 26, apex: 0.2, aim, keeper: out === 'goal' ? pickW(M, [['wrong', 5], ['beaten', 5]]) : undefined });
  taker.yawLock = null; r.how = r.how || 'pen';
  return r;
}
