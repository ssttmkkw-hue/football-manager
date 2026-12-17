// 比赛引擎核心：状态、每帧更新、无球跑位、脚本原语（生成器，每 yield 一次 = 一个 60Hz tick）
import { DT, S, BR, PT, clamp, lerp, d2, yawTo, angDiff, mulberry32 } from './util.js';
import { ANIMS, NK, locoPose, applyAnim } from './anim.js';
import { sigOf } from './legends.js';

export const NFIG = 23;                 // 22 名球员 + 主裁
export const PF = 4 + NK;               // 每个人物在帧里占的浮点数：x z yaw y + 姿势
export const F_BALL = NFIG * PF;        // 球：x y z roll rollYaw owner hot | 网：t y z ×2
export const FRAME_LEN = F_BALL + 14;         // 最后一格：裁判手里的牌（0 无 / 1 黄 / 2 红）
export const CLOCK_RATE = 15;           // 比赛时钟相对真实时间的倍率

// 4-3-3 基础站位（进攻坐标系：ax 朝对方球门为正，az 向右为正）。第 5 项 'dm' 表示拖后的后腰
// 经理模式可以换阵型（club.form，同样 11 项、槽位含义不变：1/4 边路后卫、8/10 两翼、9 中锋），见 mgr/data.js 的 FORMS
export const FORM = [
  ['GK', -49, 0, 1], ['DF', -30, -21, 3], ['DF', -34, -7, 4], ['DF', -34, 7, 5], ['DF', -30, 21, 2],
  ['MF', -14, -11, 8], ['MF', -19, 0, 6, 'dm'], ['MF', -14, 11, 10],
  ['FW', 2, -22, 11], ['FW', 6, 0, 9], ['FW', 2, 22, 7],
];
// 比赛中途换阵型：按槽位改每个人的角色和基础站位
export function applyForm(M, team, form) {
  const seen = new Set();
  for (const p of team.players) {
    if (seen.has(p) || p.off) continue; seen.add(p);
    const f = form[p.n]; if (!f || p.role === 'GK') continue;
    p.role = f[0]; p.home = { ax: f[1], az: f[2] }; p.dm = f[4] === 'dm'; p.run = null; p.sup = null;
  }
  team.form = form;
}

const mkStats = () => ({ kinds: {}, shots: 0, onTarget: 0, passes: 0, possTicks: 0, corners: 0, fouls: 0, offsides: 0, yellow: 0, red: 0, counters: 0 });

export function createMatch(o) {
  const seed = o.seed ?? ((Math.random() * 1e9) | 0);
  const M = {
    seed, r: mulberry32(seed), tick: 0, time: 0, clock: 0, half: 1, live: false, done: false,
    score: [0, 0], poss: 0, style: o.style ?? 1, teams: [], figs: [],
    ball: { x: 0, y: BR, z: 0, vx: 0, vy: 0, vz: 0, owner: null, held: false, flight: null, roll: 0, rollYaw: 0, hot: 0, ho: null },
    net: [{ t: 99, y: 1, z: 0 }, { t: 99, y: 1, z: 0 }],
    frame: new Float32Array(FRAME_LEN), events: [], log: [], side: [], goals: [],
    stats: [mkStats(), mkStats()], cam: { zoom: 0, focus: -1, up: 0, aim: null },
    queue: [], seen: {}, deck: [], classicCd: 1, lateDone: false, lastGoalClock: 0,
    replayFrom: 0, keyTicks: [], goalFlag: 0, script: null, stoppage: [0, 0], passTo: null, cnt: {}, possId: -1, possT0: 0, counter: null, tc: [{}, {}], card: 0,
  };
  M.rnd = (a, b) => a + (b - a) * M.r();
  M.chance = (p) => M.r() < p;
  M.pick = (arr) => arr[Math.floor(M.r() * arr.length)];
  [o.home, o.away].forEach((club, id) => {
    const team = { id, club, name: club.name, short: club.short, dir: id === 0 ? 1 : -1, rating: { ...club.rating }, players: [], men: 11, dom: 0, tiki: 0, push: 0,
      // 教练的战术指令（经理模式）：push 心态 −1 死守…+1 全攻；tiki 传球 −1 长传…+1 短传；press 逼抢 −1…+1；wing 进攻重点 −1 中路…+1 边路；direct 长传冲吊；manual 不随比分自动调整
      tac: { push: 0, tiki: 0, press: 0, wing: 0, direct: 0, manual: false, ...(club.tac || {}) } };
    team.form = club.form || FORM;
    team.form.forEach(([role, ax, az, num, flag], n) => {
      const p = mkFig(M.figs.length, team, n);
      p.role = role; p.home = { ax, az }; p.num = num; p.dm = flag === 'dm'; p.name = club.squad[n]; p.sig = sigOf(p.name);
      team.players.push(p); M.figs.push(p);
    });
    team.gk = team.players[0];
    team.gk.gkReady = true;
    M.teams.push(team);
  });
  M.ref = mkFig(22, null, 0);
  M.ref.role = 'REF'; M.ref.name = '主裁';
  M.figs.push(M.ref);
  M.stoppage = [Math.round(M.rnd(40, 150)), Math.round(M.rnd(90, 260))];
  setTactics(M);
  return M;
}

function mkFig(id, team, n) {
  return { id, team, n, role: '', name: '', num: 0, home: null, x: 0, z: 0, yaw: 0, vx: 0, vz: 0, tx: 0, tz: 0, maxV: 7,
    scripted: false, glide: null, yawLock: null, look: null, stun: 0, anim: null, phase: id * 1.7, speed: 0,
    pose: new Float32Array(NK), dm: false, gkReady: false, jock: false, offOK: false, jx: 0, jz: 0, jt: 0, run: null, runCd: (id % 5) * 0.8, sup: null, supT: 0, yel: 0, off: false, fbMode: 0, fbT: 0 };
}

// —— 坐标换算 ——
export const A = (team, ax, az) => ({ x: ax * team.dir, z: az * team.dir });
export const axOf = (p) => p.x * p.team.dir;
export const azOf = (p) => p.z * p.team.dir;
export const other = (M, team) => M.teams[1 - team.id];
export const outfield = (team) => team.players.filter((q, i) => q.role !== 'GK' && !q.off && team.players.indexOf(q) === i);

// —— 战术倾向 ——
// dom：两队实力差（-1…+1）；tiki：传控倾向（中场越强越愿意短传倒脚）；push：此刻整体阵型压得多靠前
// 强队压上、主导控球，弱队收缩打反击；落后的一方到了后面会压出来，领先的一方往回收；少一个人就得收
export const ovrOf = (t) => (t.rating.att + t.rating.mid * 1.2 + t.rating.def) / 3.2 - (11 - t.men) * 2.6;
export function setTactics(M) {
  for (const t of M.teams) {
    const o = M.teams[1 - t.id];
    t.dom = clamp((ovrOf(t) - ovrOf(o)) / 4.2, -1, 1);
    t.tiki = clamp((t.rating.mid - 84) / 5 + t.tac.tiki, -1, 1);
    t.push = pushOf(M, t);
  }
}
function pushOf(M, t) {
  let v = t.dom * 0.9 + t.tac.push;
  if (t.tac.manual) return clamp(v, -1, 1);        // 玩家执教的球队：阵型高低只听教练的
  const diff = M.score[t.id] - M.score[1 - t.id], late = M.half === 2 && M.clock > 66 * 60;
  if (late && diff < 0) v += 0.5; else if (late && diff > 0) v -= 0.4; else if (diff <= -2) v += 0.3; else if (diff >= 2) v -= 0.25;
  return clamp(v, -1, 1);
}
// 红牌：被罚下的人离开阵容。左中场顶上他的位置（中场少一个人，变成 4-2-3），空出来的 5 号槽指向后腰，
// 这样按槽位取人的脚本（team.players[n]）不会拿到场下的人
export function sendOff(M, p) {
  const t = p.team, i = t.players.indexOf(p), sub = t.players[5];
  p.off = true; p.scripted = true; p.run = null; p.sup = null; p.anim = null; p.glide = null; p.stun = 0; p.vx = p.vz = 0; p.speed = 0;
  p.x = p.tx = 0; p.z = p.tz = -46 * (t.id ? -1 : 1);
  t.men--;
  if (i !== 5) { t.players[i] = sub; sub.role = p.role; sub.home = p.home; sub.n = p.n; sub.dm = p.dm; sub.run = null; sub.sup = null; }
  t.players[5] = t.players[6];
  if (i !== 6 && t.players[6].role === 'MF') t.players[6].home = { ax: -18, az: -6 };
  if (i !== 7 && t.players[7].role === 'MF') t.players[7].home = { ax: -13, az: 8 };
  setTactics(M);
}
export function nearest(list, pt, skip) {
  let best = null, bd = 1e9;
  for (const q of list) { if (q === skip) continue; const d = d2(q, pt); if (d < bd) { bd = d; best = q; } }
  return best;
}
export function minuteOf(M) {
  const m = Math.floor(M.clock / 60) + 1;
  if (M.half === 1) return m > 45 ? `45+${m - 45}` : `${m}`;
  return m > 90 ? `90+${m - 90}` : `${m}`;
}

// —— 事件 ——
export const emit = (M, type, data = {}) => { M.events.push({ type, ...data }); };
export const say = (M, text, level = 0) => emit(M, 'say', { text, level });
export function logEv(M, icon, text, team = -1) {
  const e = { min: minuteOf(M), icon, text, team };
  M.log.push(e); emit(M, 'log', e);
}

// —— 人物控制 ——
export function act(p, name, mirror = false) { if (!p.off) p.anim = { name, t: 0, mirror: !!mirror }; return ANIMS[name]; }
export function go(p, pt, v = 7) { if (p.off) return; p.scripted = true; p.tx = pt.x; p.tz = pt.z; p.maxV = v; }
export function free(p) { if (p.off) return; p.scripted = false; p.yawLock = null; p.look = null; p.maxV = 7; p.jock = false; p.acc = 0; p.offOK = false; }
export function glide(p, pt, T, ease) { if (p.off) return; p.glide = { x0: p.x, z0: p.z, x: pt.x, z: pt.z, T: Math.max(DT, T), t: 0, ease: !!ease }; p.tx = pt.x; p.tz = pt.z; p.scripted = true; }
export function place(p, pt, yaw) {
  if (p.off) return;
  p.x = pt.x; p.z = pt.z; p.tx = pt.x; p.tz = pt.z; p.vx = p.vz = 0; p.speed = 0;
  if (yaw != null) p.yaw = yaw;
  p.glide = null; p.anim = null; p.stun = 0; p.yawLock = null; p.look = null; p.scripted = true; p.maxV = 7;
  p.run = null; p.sup = null; p.jock = false; p.acc = 0; p.offOK = false;
}
export function releaseAll(M) {
  for (const p of M.figs) if (p !== M.ball.owner) free(p);
  M.cam.zoom = 0; M.cam.focus = -1; M.cam.up = 0; M.cam.aim = null; M.crowd = false; M.card = 0;
}
export function giveBall(M, p, held = false) {
  const b = M.ball;
  b.ho = null;
  if (held) {
    // 记下球相对"抱在胸前"位置的偏移，之后慢慢收回来——扑救时球先留在手套里，而不是瞬移到怀里
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), lx = Math.cos(p.yaw), lz = -Math.sin(p.yaw);
    const dx = b.x - p.x, dz = b.z - p.z, lie = Math.abs(p.pose[2]) > 0.7;
    b.ho = { f: clamp(dx * fx + dz * fz - 0.4, -2.2, 2.2), s: clamp(dx * lx + dz * lz, -2.2, 2.2), u: clamp(b.y - heldY(p), -2, 2.4),
      gf: 0, gs: 0, gu: 0, wl: lie ? 0.62 : 0.05, wu: 0.06, rate: lie ? 5 : 8 };
  }
  b.owner = p; b.held = !!held; b.flight = null; b.hot = 0;
  M.poss = p.team.id; p.scripted = true; p.tx = p.x; p.tz = p.z;
  M.passTo = null;
}
const heldY = (o) => lerp(Math.max(BR, (0.92 + o.pose[0]) * S + 0.3), 0.27, clamp(Math.abs(o.pose[2]) / 1.3, 0, 1));
// 抱球时把球移到某个相对位置（手抛球举过头、开大脚前伸出去…）
export function holdPose(M, f, u, s, rate = 12) {
  const b = M.ball;
  if (!b.ho) b.ho = { f: 0, s: 0, u: 0, gf: 0, gs: 0, gu: 0, wl: 0, wu: 0, rate };
  b.ho.gf = f; b.ho.gu = u; b.ho.gs = s; b.ho.rate = rate; b.ho.wl = 0; b.ho.wu = 0;
}
export const spawn = (M, gen) => { M.side.push(gen); };

// —— 脚本原语 ——
export function* wait(M, s) { let n = Math.max(1, Math.round(s / DT)); while (n-- > 0) yield; }
export function* until(M, fn, max = 8) { let n = Math.round(max / DT); while (n-- > 0 && !fn()) yield; }
export function* actHit(M, p, name, mirror) { const a = act(p, name, mirror); yield* wait(M, a.hit); }
export function* flightDone(M) { let n = 900; while (M.ball.flight && n-- > 0) yield; }
export function* arrive(M, p, pt, v = 7, tol = 0.6, max = 8) { go(p, pt, v); yield* until(M, () => d2(p, pt) < tol, max); }

// 球的飞行轨迹（参数化）：直线 + 抛物线高度 + 侧向弧线
export function launch(M, to, o = {}) {
  const b = M.ball;
  const dist = Math.hypot(to.x - b.x, to.z - b.z);
  const T = o.T ?? Math.max(0.1, dist / (o.speed ?? 16));
  const n = o.skew ?? 1;
  let norm = 0.25;
  if (n !== 1) { const s0 = Math.pow(1 / (n + 1), 1 / n); norm = s0 * n / (n + 1); }
  b.owner = null; b.held = false; b.ho = null;
  M.passTo = o.passTo || null; M.passLive = !!o.live;
  b.flight = { x0: b.x, y0: b.y, z0: b.z, x1: to.x, y1: Math.max(BR, to.y ?? BR), z1: to.z, T, t: 0,
    apex: o.apex ?? 0, curve: o.curve ?? 0, n, norm, wobble: o.wobble ?? 0, dist: Math.max(0.01, dist), ease: o.ease ?? 0 };
  b.hot = o.hot ? 1 : 0;
  return T;
}
function flightPos(f, t, out) {
  let s = clamp(t / f.T, 0, 1);
  if (f.ease) s += f.ease * s * (1 - s);      // 地面球：出脚快、越滚越慢
  let x = lerp(f.x0, f.x1, s), z = lerp(f.z0, f.z1, s);
  let y = lerp(f.y0, f.y1, s) + 4 * f.apex * s * (1 - s);
  if (f.curve || f.wobble) {
    const px = -(f.z1 - f.z0) / f.dist, pz = (f.x1 - f.x0) / f.dist;
    const g = f.n === 1 ? 4 * s * (1 - s) : (s * (1 - Math.pow(s, f.n))) / f.norm;
    const off = f.curve * g + f.wobble * Math.sin(s * 19) * 4 * s * (1 - s);
    x += px * off; z += pz * off;
    if (f.wobble) y += f.wobble * 0.5 * Math.sin(s * 13 + 1) * 4 * s * (1 - s);
  }
  out.x = x; out.y = Math.max(BR, y); out.z = z;
}

// 接球：迎着来球跑，球到脚边就停下来；rivals 里的对手如果先碰到地面球就是抢断
export function* collect(M, q, o = {}) {
  const b = M.ball, x0 = b.x, z0 = b.z;
  let n = 0;
  q.scripted = true;
  while (n++ < 280) {
    const d = d2(q, b);
    if (d < 1.1 && b.y < 1.35) break;
    if (o.rivals && b.y < 0.75 && d > 2.2 && Math.hypot(b.x - x0, b.z - z0) > 4) {     // 刚离脚的那几米不算：传球人会绕开贴身的人
      for (const r of o.rivals) {
        const rd = d2(r, b);
        // 贴着脚边过的球会被断；力量小了的球，防守人比接球人近一大截也会被断
        if (r.stun > 0 || r.anim || r.role === 'GK' || !(rd <= 0.85 || (rd < 1.3 && d > rd + 1.2 && Math.hypot(b.vx, b.vz) < 8))) continue;
        giveBall(M, r); act(r, 'trap');
        return r;
      }
    }
    if (!b.flight || d < 3.5) { q.tx = b.x; q.tz = b.z; q.maxV = 8.6; }
    yield;
  }
  const hard = Math.hypot(b.vx, b.vz) > 9 || b.y > 0.45;
  giveBall(M, q);
  if (hard && !q.anim) act(q, 'trap');
  return null;
}

// 传球：传球人不停步，顺势一脚出球；接球人按"球到人到"的节奏跑向落点
export function* pass(M, p, q, o = {}) {
  const b = M.ball;
  let to = o.to || { x: clamp(q.x + q.team.dir * (o.lead ?? 2.5), -51, 51), z: q.z };
  let dist0 = d2(p, to);
  const lofted = o.lofted ?? dist0 > 27;
  const an = ANIMS[o.anim || (lofted ? 'kickHard' : 'kick')];
  const speed = o.speed ?? (lofted ? 20 : clamp(12.5 + dist0 * 0.3, 14, 19.5));
  // 球到人到：接球人赶不到的落点，往他这边收一收，不让球停在那儿等人
  if (!o.noWait && !(M.ctx && M.ctx.startsWith('classic_'))) {      // 名场面的落点是排练好的，不动
    const reach = 8 * (an.hit + dist0 / speed) + 1, dq = d2(q, to);
    if (dq > reach) { const k = reach / dq; to = { x: q.x + (to.x - q.x) * k, z: q.z + (to.z - q.z) * k }; dist0 = d2(p, to); }
  }
  go(q, to, clamp(d2(q, to) / Math.max(0.3, an.hit + dist0 / speed - 0.2), 3.4, 8.4));
  M.passTo = { x: to.x, z: to.z };
  const sp = Math.hypot(p.vx, p.vz);
  p.scripted = true;
  if (sp > 1.2 && !b.held) { p.tx = p.x + (p.vx / sp) * 2.4; p.tz = p.z + (p.vz / sp) * 2.4; p.maxV = Math.min(sp, lofted ? 3 : 4.8); }
  else { p.tx = p.x; p.tz = p.z; p.maxV = 0; }
  p.yawLock = yawTo(p, to);
  b.held = false;
  const turn = Math.abs(angDiff(p.yaw, p.yawLock));
  if (!o.quick && turn > 1.6) yield* wait(M, Math.min(0.18, (turn - 1.6) * 0.12));   // 背身才需要多调整一下
  yield* actHit(M, p, an.name);
  const dist = d2(b, to);
  launch(M, { x: to.x, y: o.y ?? BR, z: to.z }, { speed, apex: o.apex ?? (lofted ? dist * 0.15 : 0), curve: o.curve ?? 0,
    ease: o.ease ?? (lofted ? 0 : d2(q, to) > 4 && !(M.ctx && M.ctx.startsWith('classic_')) ? 0.22 : 0.4), passTo: { x: to.x, z: to.z }, live: !!o.rivals });      // 传到空当里的球保持速度，让接球人追上去
  emit(M, 'kick', { power: lofted ? 0.8 : 0.4 });
  M.stats[p.team.id].passes++;
  free(p);
  if (o.noWait) return null;
  return yield* collect(M, q, { rivals: o.rivals });
}

export function* carry(M, p, pt, v = 6.4, max = 8) {
  const t = { x: clamp(pt.x, -51.5, 51.5), z: clamp(pt.z, -33, 33) };
  yield* arrive(M, p, t, v, 0.7, max);
}

// 把球"安排"到某个球员脚下的指定位置，用作名场面的起手
export function* stage(M, team, starter, P0) {
  let p = M.ball.owner;
  go(starter, P0, 8.2);
  if (!p || p.team !== team) return;
  if (p === starter) { yield* arrive(M, p, P0, 7, 0.9, 9); return; }
  go(p, { x: clamp(p.x + team.dir * 2.5, -50, 50), z: p.z }, 3.2);
  yield* until(M, () => d2(starter, P0) < 9, 3.5);
  yield* pass(M, p, starter, { to: P0 });
}

// —— 每帧更新 ——
// 无球跑动路线：一串路点；deep = 终点在防线身后，可以传身后球
function startRun(M, p, car, offAx) {
  const t = p.team, pax = axOf(p), paz = azOf(p), cax = axOf(car), caz = azOf(car);
  const W = (ax, az) => A(t, clamp(ax, -48, 48), clamp(az, -30, 30));
  const deepAx = Math.min(offAx + 10, 48);
  const os = Math.sign(paz - caz) || (M.r() < 0.5 ? 1 : -1);          // 我在持球人的哪一侧
  const tbl = [];
  if (pax < cax + 3) {
    // 在持球人身后或平行：套边、内插、靠近要球
    if (p.role !== 'FW') tbl.push(['overlap', Math.abs(p.home.az) > 12 ? 4 : 2], ['underlap', p.role === 'MF' ? 2.5 : 1]);
    tbl.push(['short', 2]);
    if (p.role !== 'DF') tbl.push(['behind', 1.5]);
  } else {
    tbl.push(['behind', 3], ['diagonal', 2.6], ['checkSpin', 2], ['short', 1.2], ['between', 1.6]);
    if (p.role === 'FW') tbl.push(['decoy', 1.4]);
  }
  let sum = 0; for (const e of tbl) sum += e[1];
  let x = M.r() * sum, kind = tbl[0][0];
  for (const e of tbl) { x -= e[1]; if (x <= 0) { kind = e[0]; break; } }
  let pts, v = 7.6, T = 2.2 + M.r(), deep = true;
  if (kind === 'overlap') pts = [W(cax + 2, caz + os * 7), W(Math.min(cax + 15, deepAx), caz + os * 10)];
  else if (kind === 'underlap') { const is = -Math.sign(caz) || -os; pts = [W(cax + 4, caz + is * 4.5), W(Math.min(cax + 16, deepAx), caz + is * 8)]; }
  else if (kind === 'behind') {
    const wing = p.role === 'FW' && Math.abs(p.home.az) > 10;
    pts = [W(deepAx, wing ? p.home.az * (0.3 + M.r() * 0.5) : paz + (M.r() - 0.5) * 12)]; T = 1.8 + M.r();
  } else if (kind === 'diagonal') {
    const sd = Math.abs(paz) > 9 ? -Math.sign(paz) : (M.r() < 0.5 ? 1 : -1);     // 边锋斜插肋部，中锋拉向边路
    pts = [W(pax + 5, paz + sd * 5), W(deepAx, paz + sd * 12)];
  } else if (kind === 'checkSpin') { pts = [W(pax - 5.5, paz + (caz - paz) * 0.15), W(deepAx, paz + (M.r() - 0.5) * 10)]; T = 3 + M.r() * 0.6; }   // 假回撤真前插
  else if (kind === 'between') {
    // 回撤到对方中场和后卫线之间的空当要球
    pts = [W(Math.min(offAx - 7, Math.max(cax + 7, pax - 6)), caz + (paz - caz) * 0.35 + (M.r() - 0.5) * 6)]; v = 6.6; T = 1.6 + M.r() * 0.6; deep = false;
  } else if (kind === 'decoy') {
    // 拉边扯空当：把盯自己的后卫带走，给身后插上的人让出通道
    const aw = Math.sign(paz - caz) || os;
    pts = [W(pax + 2, paz + aw * 10)]; v = 7; T = 1.5 + M.r() * 0.5; deep = false;
  } else { pts = [{ x: lerp(p.x, car.x, 0.45), z: clamp(lerp(p.z, car.z, 0.45) + (M.r() - 0.5) * 7, -30, 30) }]; v = 6; T = 1.2 + M.r() * 0.6; deep = false; }
  p.run = { kind, pts, i: 0, t: T, v, deep };
  // 交叉换位：我斜插的同时，旁边的前锋反方向跑，两个人换线
  if (kind === 'diagonal' && p.role === 'FW') {
    let m = null, md = 26;
    for (const q of t.players) { if (q === p || q === car || q.role !== 'FW' || q.run || q.scripted) continue; const d = d2(q, p); if (d < md) { md = d; m = q; } }
    if (m) {
      m.run = { kind: 'cross', pts: [A(t, clamp(axOf(m) + 4, -48, 48), clamp(azOf(m) + (paz - azOf(m)) * 0.5, -30, 30)), W(deepAx, paz)], i: 0, t: T, v, deep: true };
      M.cnt.run_cross = (M.cnt.run_cross || 0) + 1;
    }
  }
  M.cnt['run_' + kind] = (M.cnt['run_' + kind] || 0) + 1;
}

// 无球跑位：阵型随球移动 + 防守方上抢/补位/盯人/回追/抢线路 + 进攻方接应/各种跑动路线 + 不越位
function think(M) {
  const b = M.ball, car = b.owner;
  const attT = M.teams[M.poss], defT = M.teams[1 - M.poss];
  for (const t of M.teams) t.push = pushOf(M, t);
  // 球在传向接球人的路上时，防守方提前压向落点
  const F = !car && b.flight && M.passTo ? M.passTo : b;
  const gkHeld = !!car && b.held;
  const dup = (t, i) => i === 5 && t.men < 11;        // 少一个人时 5 号槽和后腰是同一个人
  let p1 = null, p2 = null, d1 = 1e9, d2nd = 1e9;
  let offAx = 0;
  for (let i = 0; i < 11; i++) {
    const q = defT.players[i];
    if (q.role === 'GK' || dup(defT, i)) continue;
    offAx = Math.max(offAx, q.x * attT.dir);
    if (q.scripted || q.stun > 0 || gkHeld) continue;      // 门将手里有球时没人上抢，全队退回阵型
    const d = d2(q, F);
    if (d < d1) { p2 = p1; d2nd = d1; p1 = q; d1 = d; } else if (d < d2nd) { p2 = q; d2nd = d; }
  }
  offAx = Math.max(offAx, b.x * attT.dir) - 0.7;
  M.offAx = offAx;
  // 逼抢的起点：压上的球队在对方半场就开始抢，收缩的球队等对方过了中线才上人
  if (!M.counter && F.x * defT.dir > 13 + defT.push * 24) { p1 = null; p2 = null; d1 = 1e9; }
  // 抢线路：地面传球飞行途中，离球路最近的防守人会斜插上去伸脚
  let icp = null, ix = 0, iz = 0;
  if (!car && b.flight && M.passTo && M.passLive && b.y < 1 && b.flight.t > 0.25) {
    const f = b.flight, ex = f.x1 - b.x, ez = f.z1 - b.z, el = Math.hypot(ex, ez);
    if (el > 5) {
      const ux = ex / el, uz = ez / el;
      let bp = 3.6;
      for (const q of defT.players) {
        if (q.role === 'GK' || q.scripted || q.stun > 0 || q === p1) continue;
        const rx = q.x - b.x, rz = q.z - b.z, al = rx * ux + rz * uz;
        if (al < 3 || al > el - 1.5) continue;
        const perp = Math.abs(rx * uz - rz * ux);
        if (perp < bp) { bp = perp; icp = q; const a2 = Math.min(el, al + perp * 1.2); ix = b.x + ux * a2; iz = b.z + uz * a2; }
      }
    }
  }
  const carA = car && car.team === attT && car.role !== 'GK' ? car : null;
  // 控球多久了：刚拿到球时阵型还没展开，控住之后防线才整体压上（压上的球队展开得更快）
  if (M.possId !== M.poss) { M.possId = M.poss; M.possT0 = M.time; }
  const settle = clamp((M.time - M.possT0) / (3.6 - attT.push * 1.4), 0, 1);
  if (M.counter && (M.time > M.counter.t || M.counter.team !== M.poss)) M.counter = null;
  const counter = !!M.counter;
  let nRun = 0;
  for (let i = 0; i < 11; i++) if (attT.players[i].run && !dup(attT, i)) nRun++;
  let s1 = null, s2 = null, e1 = 1e9, e2 = 1e9;
  if (carA) for (let i = 0; i < 11; i++) {
    const q = attT.players[i];
    if (q.role === 'GK' || q.scripted || q === car || q.stun > 0 || q.run || q.fbGo || dup(attT, i)) continue;      // 正在套边 / 内插的边后卫不回头做接应点
    const d = d2(q, car);
    if (d < e1) { s2 = s1; e2 = e1; s1 = q; e1 = d; } else if (d < e2) { s2 = q; e2 = d; }
  }
  for (const p of M.figs) {
    if (p.scripted || p.off) continue;
    if (p.role === 'REF') {
      p.tx = clamp(b.x * 0.8 - 4, -38, 38); p.tz = clamp(b.z * 0.6 + (b.z > 0 ? -9 : 9), -28, 28); p.maxV = 5.5;
      continue;
    }
    const t = p.team, bax = b.x * t.dir, baz = b.z * t.dir, att = M.poss === t.id, push = t.push;
    p.jock = p === p1 && d1 < 5.5;        // 贴近持球人时压低重心、张开手臂
    let ax, az, v = 0;
    if (p.role === 'GK') {
      // 站在球与球门中心的连线上，球越近越靠前封角度；球在前场时站到禁区前沿当清道夫
      const gxw = bax + 52.5, D = Math.hypot(gxw, baz) || 1;
      const r = clamp(1.0 + (D - 6) * 0.13, 0.9, 5);
      const far = clamp((bax + 5) / 30, 0, 1);
      ax = Math.max(-52, -52.5 + (gxw / D) * r) + far * (6.5 + Math.max(0, push) * 3);
      az = clamp((baz / D) * r, -3.3, 3.3) * (1 - far * 0.6);
      if (t.tac.allIn && att) { ax = Math.min(bax - 8, -6); az = baz * 0.3; }        // 奇招「全员冲锋」：门将也压到中线附近
    } else {
      p.jt -= DT;
      if (p.jt <= 0) { p.jt = 1.5 + M.r() * 2.5; p.jx = (M.r() - 0.5) * 4; p.jz = (M.r() - 0.5) * 4; }
      ax = p.home.ax + (gkHeld && !att ? Math.min(bax, 22) : bax) * 0.62 + (att ? 9 + push * 3 : -5) + p.jx;
      az = p.home.az * (att ? 1 : 0.8) + baz * (att ? 0.22 : 0.38) + p.jz;
      if (p.role === 'DF') ax = clamp(ax, -47, att ? 14 + push * 6 : 2);
      else if (p.role === 'MF') ax = clamp(ax, -40, 36);
      else ax = clamp(ax, -22, 45);
      if (att) {
        const wideHome = Math.abs(p.home.az) > 15, hs = Math.sign(p.home.az), ballSide = baz * hs > 4;
        if (p.role === 'DF' && !wideHome) {
          // 中卫：控住球之后整体压上，球到前场时站过中线，把对手压在半场里（远离球的那名中卫拖后几米做保护）；
          // 持球人在后场出球时两个中卫拉开
          const cover = baz * hs < -3 ? 3.5 : 0;
          ax = Math.max(ax, lerp(ax, clamp(bax - (21 - push * 5) - cover, -40, 12 + push * 7 - cover), settle));
          if (bax < -18) az = hs * (12 + settle * 4);
        } else if (p.role === 'DF') {
          // 边后卫：每隔几秒决定这一段怎么跑——套边（从外线插到持球人前面）/ 内插肋部 / 拖后接应；压上的球队更爱套边
          p.fbT -= DT;
          if (p.fbT <= 0 || p.fbP !== M.possT0) {
            p.fbP = M.possT0; p.fbT = 3.5 + M.r() * 3;
            const x = M.r(), po = 0.56 + push * 0.26;
            p.fbMode = x < po ? 1 : x < po + 0.2 ? 2 : 0;
          }
          p.fbGo = false;
          if (bax > -22) {
            let high;
            const st2 = p.fbMode ? Math.max(settle, 0.8) : settle, fbx = clamp(bax + clamp(b.vx * t.dir, 0, 8) * 0.8, -52, 52);      // 提前量：球往前走的时候朝它一秒后的位置跑
            if (!ballSide) {
              // 球在另一侧：收到肋部，站得比球低一些；压上的球队弱侧边后卫也站得高、拉得开，随时接转移球
              const up = p.fbMode === 1 ? 3 + Math.max(0, push) * 4 : 0, k = clamp(bax / 35, 0, 1);
              high = clamp(bax - (13 - push * 4) + up, -16, 22 + push * 6 + up);
              az = hs * (p.fbMode === 1 && push > 0.2 ? lerp(22, 27, k) : lerp(19, 14, k));
            }
            else if (p.fbMode === 1 || counter) { high = clamp(fbx + 6, -6, 43); az = hs * (bax > 30 && Math.abs(baz) > 22 ? 24 : 30.5); }
            else if (p.fbMode === 2 && Math.abs(baz) > 17) { high = clamp(fbx + 5, -6, 40); az = hs * clamp(Math.abs(baz) - 9, 9, 17); }
            else { high = clamp(bax - 7, -16, 30); az = hs * 27; }
            ax = lerp(ax, Math.max(ax, high), st2);
            p.fbGo = ballSide && (p.fbMode > 0 || counter) && bax > -16 && p !== car;
            if (p.fbGo && high - axOf(p) > 4) v = 8.4;      // 套边是冲刺，不是慢跑
          } else az = hs * 27;
        } else if (p.dm) {
          // 后腰：始终留在球的后面，做回传接应点和反击的第一道屏障
          ax = Math.min(ax, bax - 7);
          if (bax > 28) { ax = clamp(bax - 13, 14, 26); az = baz * 0.3; }
        } else if (bax > 27 && Math.abs(baz) > 11) {
          // 球到了边路进攻三区：其余的人往禁区里包抄——前点、后点、点球点、弧顶各有人
          const sb = Math.sign(baz);
          if (p.n === 9) { ax = 46; az = sb * 3; }
          else if (p.role === 'FW' && !ballSide) { ax = 44.5; az = -sb * 5; }
          else if (p.n === 7 && !ballSide) { ax = 39.5; az = -sb * 1.5; }
          else if (p.n === 7 || p.n === 5) { if (!ballSide) { ax = 33; az = -sb * 7; } }
        } else if (p.role === 'FW' && wideHome) {
          // 边锋：远端的拉开宽度等转移；球在本侧时看边后卫——他套边上来了就收进肋部把边路让出来，他内插就贴着边线拉开
          const fb = t.players[hs < 0 ? 1 : 4];
          if (!ballSide) az = hs * 26;
          else if (fb.role === 'DF' && fb.fbMode === 1 && axOf(fb) > bax - 10) az = hs * 15.5;
          else az = hs * (fb.fbMode === 2 ? 29 : 25);
        } else if (p.role === 'MF' && bax > 2) {
          // 两名中前卫：球侧的靠近肋部做接应，另一侧的往禁区弧顶插
          if (ballSide || Math.abs(baz) < 4) az = hs * clamp(Math.abs(baz) - 8, 4, 13);
          else { ax = Math.max(ax, Math.min(bax + 2, 34)); az = hs * 6; }
        }
        // 前锋压在对方最后一名后卫身上（中锋顶在最前面），把防线往后压、随时准备反越位
        if (p.role === 'FW' && bax > -15) ax = Math.max(ax, offAx - (p.n === 9 ? 0.8 : 3.5));
        if (counter && p.role !== 'DF' && !p.dm) { ax += 12; v = 7.8; }      // 打反击：前场的人全速往前压
        p.runCd -= DT;
        if (p.run) {
          const r = p.run;
          r.t -= DT;
          let w = r.pts[r.i], dw = Math.hypot(w.x - p.x, w.z - p.z);
          if (r.i < r.pts.length - 1 && dw < 1.8) { w = r.pts[++r.i]; dw = 9; }
          if (r.t <= 0 || dw < 1.2) { p.run = null; p.runCd = 2 + M.r() * 2.5; }
        } else if (carA && p !== car && p.runCd <= 0 && nRun < (counter ? 4 : 3) && !(p.role === 'DF' && Math.abs(p.home.az) <= 15) && !p.dm && bax > -25
          && M.r() < DT * (counter ? 2.5 : d2(p, car) < 20 ? 0.8 : 0.3)) {
          nRun++;
          startRun(M, p, car, offAx);
        }
        if (p.run) { const w = p.run.pts[p.run.i]; ax = w.x * t.dir; az = w.z * t.dir; v = p.run.v; p.sup = null; }
        else if (p === s1 || p === s2) {
          // 离持球人最近的两名队友拉开角度做接应点
          p.supT -= DT;
          if (!p.sup || p.supT <= 0) {
            p.supT = 0.6 + M.r() * 0.5;
            const ahead = axOf(p) > axOf(car) - 1, R = 9 + M.r() * 3, mate = p === s1 ? s2 : s1;
            let best = null, bs = -1e9;
            for (const ang of ahead ? [0.5, -0.5, 1.2, -1.2] : [1.9, -1.9, 2.6, -2.6]) {
              const pt = { x: car.x + Math.cos(ang) * R * t.dir, z: car.z + Math.sin(ang) * R };
              if (Math.abs(pt.z) > 31 || Math.abs(pt.x) > 49) continue;
              let open = 8;
              for (const o of defT.players) open = Math.min(open, d2(o, pt));
              // 接应点要"看得见球"：持球人到这个点的线路上别站着对手
              const dl = d2(car, pt) || 1, ux = (pt.x - car.x) / dl, uz = (pt.z - car.z) / dl;
              let ln = 4;
              for (const o of defT.players) { const rx = o.x - car.x, rz = o.z - car.z, al = rx * ux + rz * uz; if (al > 0.8 && al < dl + 1) ln = Math.min(ln, Math.abs(rx * uz - rz * ux)); }
              const sc = open + Math.min(ln, 3) * 1.6 - 0.3 * d2(p, pt) - (mate && mate.sup && d2(mate.sup, pt) < 7 ? 5 : 0);
              if (sc > bs) { bs = sc; best = pt; }
            }
            p.sup = best;
          }
          if (p.sup) { ax = p.sup.x * t.dir; az = p.sup.z * t.dir; v = 6.4; }
        } else p.sup = null;
        az = clamp(az, -31, 31);
        if (ax > offAx && !p.offOK) ax = offAx;        // 不越位：压着最后一名后卫的肩膀
        if (v === 7.8 && ax - axOf(p) < 3) v = 0;
      } else {
        p.fbGo = false;
        az = clamp(az, -31, 31);
        // 防守阵型：后卫线随球的位置整体前压/后撤（球在中场时站在离球门三十多米处，球进了三区才退到禁区），中场线在它前面十米。
        // 压上的球队防线更靠前（身后空当大，容易被打身后、也更容易造越位）；收缩的球队两条线退得深、贴得紧
        const fade = clamp((bax + 40) / 26, 0, 1);
        const L = clamp(-20 + (gkHeld ? Math.min(bax, 22) : bax) * 0.68 + push * 6 * fade, -44, -5 + push * 5);
        if (p.role === 'DF') ax = L + (Math.abs(p.home.az) > 15 ? 1.5 : 0) + p.jx * 0.2;
        else if (p.role === 'MF') ax = L + (p.dm ? 7 : 11) + Math.min(0, push) * 3 + p.jx * 0.6;
        else if (p.home.ax < -4 && p.n !== 9) { ax = Math.min(ax, L + 12); }                  // 4-4-2 之类的边前卫：防守时退回中场线
        else if (p.n === 9) { ax = Math.max(ax, push < -0.2 ? -4 : -12); az *= 0.6; }      // 中锋留在前面，做反击的支点
        else if (push < -0.2) ax = Math.min(ax, L + 19);                                    // 收缩时两个边锋回到中场线两侧
        p.run = null; p.sup = null;
        if (p === icp) { ax = ix * t.dir; az = iz * t.dir; v = 7.6; }
        else if (p === p1 || p === p2) {
          // 第一人上抢：预判持球人的去向，卡在他和球门之间；第二人在身后补位，球进了危险区就上去夹击
          const lead = p === p1 && car ? 0.3 : 0;
          const fax = (F.x + (car ? car.vx * lead : 0)) * t.dir, faz = (F.z + (car ? car.vz * lead : 0)) * t.dir;
          const dx = -52.5 - fax, dz = -faz, dl = Math.hypot(dx, dz) || 1;
          const off = p === p1 ? 1.9 : fax < -26 || push > 0.4 ? 3.2 : 5.5;
          ax = fax + (dx / dl) * off; az = faz + (dz / dl) * off + (p === p2 ? 2 : 0);
          v = p === p1 ? 7.7 : 0;
        } else if (p.role !== 'FW') {
          // 盯人：防区里有对方球员就卡在他和球门之间；前插的人和危险区里的人贴得更紧、全速跟
          const wx = ax * t.dir, wz = az * t.dir;
          let m = null, md = 9;
          for (const o of attT.players) {
            if (o.role === 'GK' || o === car) continue;
            const d = Math.hypot(o.x - wx, o.z - wz) - (o.run && o.run.deep ? 2.5 : 0);
            if (d < md) { md = d; m = o; }
          }
          if (m) {
            const runner = !!m.run && m.run.deep, danger = runner || m.x * t.dir < -28;
            const k = danger ? 0.88 : 0.65, off = danger ? 1.5 : 2.1;
            const gx = -52.5 * t.dir, dx = gx - m.x, dz = -m.z, dl = Math.hypot(dx, dz) || 1;
            ax = lerp(ax, (m.x + (dx / dl) * off) * t.dir, k); az = lerp(az, (m.z + (dz / dl) * off) * t.dir, k);
            if (runner) v = 7.5;
          }
        }
        // 球已经过了自己（比自己更靠近本方球门）：全速回追
        if (!v && p.role !== 'FW' && axOf(p) > bax + 3 && (bax < 12 || counter)) v = counter ? 7.6 : 7.3;
      }
    }
    p.tx = ax * t.dir; p.tz = az * t.dir;
    const d = Math.hypot(p.tx - p.x, p.tz - p.z);
    p.maxV = v || (att || p.role === 'GK' ? clamp(2.2 + d * 0.55, 2.2, 7.2) : clamp(3 + d * 0.75, 3, 7.4));
  }
}

function updFig(M, p) {
  if (p.off) return;
  if (p.stun > 0) p.stun -= DT;
  if (p.glide) {
    const g = p.glide; g.t += DT;
    const u = clamp(g.t / g.T, 0, 1), e = g.ease ? 1 - (1 - u) * (1 - u) : u;
    const nx = lerp(g.x0, g.x, e), nz = lerp(g.z0, g.z, e);
    p.vx = (nx - p.x) / DT; p.vz = (nz - p.z) / DT; p.x = nx; p.z = nz;
    if (u >= 1) { p.glide = null; p.vx = p.vz = 0; }
    p.speed = 0;      // 滑行时不播放跑步腿部
  } else {
    let wx = 0, wz = 0;
    if (p.stun <= 0) {
      const dx = p.tx - p.x, dz = p.tz - p.z, d = Math.hypot(dx, dz);
      if (d > 0.12) { const v = Math.min(p.maxV, d * 3.2 + 0.4); wx = (dx / d) * v; wz = (dz / d) * v; }
    }
    const ax = wx - p.vx, az = wz - p.vz, al = Math.hypot(ax, az), amax = (p.acc || 16) * DT;
    if (al > amax) { p.vx += (ax / al) * amax; p.vz += (az / al) * amax; } else { p.vx = wx; p.vz = wz; }
    p.x += p.vx * DT; p.z += p.vz * DT;
    p.speed = Math.hypot(p.vx, p.vz);
  }
  let want;
  if (p.yawLock != null) want = p.yawLock;
  else if (p.speed > (!p.scripted && p.team && (p.role === 'GK' || M.poss !== p.team.id) ? 4.3 : 1.2)) want = Math.atan2(p.vx, p.vz);
  else want = yawTo(p, p.look || M.ball);
  p.yaw += clamp(angDiff(p.yaw, want), -13 * DT, 13 * DT);
  p.phase += p.speed * DT * 2.9;
  locoPose(p.pose, p.phase, p.speed, M.time + p.id, p.gkReady && M.ball.owner !== p);
  if (p.jock) { const P = p.pose; P[0] -= 0.07; P[1] += 0.14; P[4] += 0.2; P[5] += 0.2; P[8] += 0.35; P[9] += 0.35; P[12] += 0.4; P[13] += 0.4; }
  if (p.anim) {
    const a = p.anim, d = ANIMS[a.name];
    a.t += DT;
    if (!d.loop && a.t >= d.dur) p.anim = null; else applyAnim(p.pose, a);
  }
}

function netHit(M, i, y, z) { const n = M.net[i]; if (n.t > 0.25) { n.t = 0; n.y = y; n.z = z; emit(M, 'net', { side: i }); } }

const _fp = { x: 0, y: 0, z: 0 };
function updBall(M) {
  const b = M.ball, px = b.x;
  if (b.owner) {
    const o = b.owner, fx = Math.sin(o.yaw), fz = Math.cos(o.yaw);
    if (b.held) {
      let ty = heldY(o), tx = o.x + fx * 0.4, tz = o.z + fz * 0.4;
      const h = b.ho;
      if (h) {
        const k = Math.min(1, h.rate * DT);
        if (h.wl > 0) h.wl -= DT; else { h.f += (h.gf - h.f) * k; h.s += (h.gs - h.s) * k; }
        if (h.wu > 0) h.wu -= DT; else h.u += (h.gu - h.u) * k;
        tx += fx * h.f + fz * h.s; tz += fz * h.f - fx * h.s; ty = Math.max(BR, ty + h.u);
      }
      b.x += (tx - b.x) * 0.55; b.z += (tz - b.z) * 0.55; b.y += (ty - b.y) * 0.55;
    } else {
      const d = 0.5 + 0.5 * (0.5 + 0.5 * Math.sin(o.phase)) * Math.min(1, o.speed / 5);
      b.x += (o.x + fx * d - b.x) * 0.5; b.z += (o.z + fz * d - b.z) * 0.5; b.y += (BR - b.y) * 0.5;
      b.roll += (o.speed * DT) / BR; b.rollYaw = o.yaw;
    }
    b.vx = b.vy = b.vz = 0;
  } else if (b.flight) {
    const f = b.flight; f.t += DT;
    flightPos(f, f.t, _fp);
    b.vx = (_fp.x - b.x) / DT; b.vy = (_fp.y - b.y) / DT; b.vz = (_fp.z - b.z) / DT;
    b.x = _fp.x; b.y = _fp.y; b.z = _fp.z;
    b.roll += (Math.hypot(b.vx, b.vz) * DT) / BR * 0.6; b.rollYaw = Math.atan2(b.vx, b.vz);
    if (f.t >= f.T) {
      b.flight = null;
      if (f.y1 <= BR + 0.05 && f.apex < 0.6) { const k = f.ease ? 0.75 : 0.3; b.vx *= k; b.vz *= k; b.vy = 0; }
    }
  } else {
    b.vy -= 9.8 * DT;
    b.x += b.vx * DT; b.y += b.vy * DT; b.z += b.vz * DT;
    if (b.y < BR) {
      b.y = BR;
      if (b.vy < -1.2) { b.vy = -b.vy * 0.45; b.vx *= 0.8; b.vz *= 0.8; } else b.vy = 0;
      const k = 1 - 1.4 * DT; b.vx *= k; b.vz *= k;
    }
    const sp = Math.hypot(b.vx, b.vz);
    b.roll += (sp * DT) / BR; if (sp > 0.3) b.rollYaw = Math.atan2(b.vx, b.vz);
    // 球网：进了门就被网兜住
    for (let i = 0; i < 2; i++) {
      const g = i ? 1 : -1, gx = b.x * g;
      if (gx > PT.hx && gx < PT.hx + PT.netD + 0.5 && Math.abs(b.z) < PT.gz + 0.1 && b.y < PT.gh + 0.1) {
        if (gx > PT.hx + PT.netD - BR) { netHit(M, i, b.y, b.z); b.x = g * (PT.hx + PT.netD - BR); b.vx *= -0.08; b.vz *= 0.3; b.vy *= 0.4; }
        if (Math.abs(b.z) > PT.gz - BR) { netHit(M, i, b.y, b.z); b.z = Math.sign(b.z) * (PT.gz - BR); b.vz *= -0.1; b.vx *= 0.4; }
        if (b.y > PT.gh - BR) { b.y = PT.gh - BR; b.vy = -Math.abs(b.vy) * 0.1; b.vx *= 0.4; }
        b.vx *= 0.96; b.vz *= 0.96;
      }
    }
    if (Math.abs(b.x) > 59) { b.x = Math.sign(b.x) * 59; b.vx *= -0.2; }
    if (Math.abs(b.z) > 38.5) { b.z = Math.sign(b.z) * 38.5; b.vz *= -0.2; }
  }
  for (let i = 0; i < 2; i++) {
    const g = i ? 1 : -1;
    if (px * g < PT.hx && b.x * g >= PT.hx && Math.abs(b.z) < PT.gz && b.y < PT.gh) M.goalFlag = g;
    M.net[i].t += DT;
  }
}

function writeFrame(M) {
  const f = M.frame;
  for (let i = 0; i < NFIG; i++) {
    const p = M.figs[i], o = i * PF;
    f[o] = p.x; f[o + 1] = p.z; f[o + 2] = p.yaw; f[o + 3] = p.off ? -1 : 0;
    f.set(p.pose, o + 4);
  }
  const b = M.ball, o = F_BALL;
  f[o] = b.x; f[o + 1] = b.y; f[o + 2] = b.z; f[o + 3] = b.roll; f[o + 4] = b.rollYaw;
  f[o + 5] = b.owner && !b.held ? b.owner.id : -1; f[o + 6] = b.hot;
  for (let i = 0; i < 2; i++) { f[o + 7 + i * 3] = M.net[i].t; f[o + 8 + i * 3] = M.net[i].y; f[o + 9 + i * 3] = M.net[i].z; }
  f[o + 13] = M.card;
}

export function step(M) {
  if (M.done) return;
  const r = M.script.next();
  if (r.done) M.done = true;
  for (let i = M.side.length - 1; i >= 0; i--) if (M.side[i].next().done) M.side.splice(i, 1);
  think(M);
  for (const p of M.figs) updFig(M, p);
  // 球从防守人脚边滚过：他至少会伸脚去够（没够着），而不是站着看
  const b0 = M.ball;
  if (M.live && !b0.owner && b0.y < 0.6 && Math.hypot(b0.vx, b0.vz) > 4) {
    for (const q of M.teams[1 - M.poss].players) {
      if (q.role === 'GK' || q.stun > 0 || q.anim || q.glide) continue;
      const dx = b0.x - q.x, dz = b0.z - q.z, d = Math.hypot(dx, dz);
      if (d > 1.05 || d < 0.2) continue;
      q.yawLock = Math.atan2(dx, dz); act(q, 'poke'); q.stun = 0.4; q.whiff = true;
      M.cnt.whiff = (M.cnt.whiff || 0) + 1;
    }
  }
  for (const q of M.figs) if (q.whiff && q.stun <= 0) { q.whiff = false; q.yawLock = null; }
  // 带球人身边留出一步的距离：贴身之后的胜负交给一对一去演，不让防守人和他叠在一起跑
  const car = b0.owner;
  if (car && car.team && !b0.held) for (const q of M.teams[1 - car.team.id].players) {
    if (q.scripted || q.glide || q.role === 'GK') continue;
    const dx = q.x - car.x, dz = q.z - car.z, d = Math.hypot(dx, dz);
    if (d < 1.45 && d > 0.001) { q.x += (dx / d) * (1.45 - d) * 0.5; q.z += (dz / d) * (1.45 - d) * 0.5; }
  }
  // 简单的人挤人分离（一般不处理脚本控制的人；定位球的人堆里例外）
  for (let i = 0; i < NFIG; i++) {
    const a = M.figs[i]; if ((a.scripted && !(M.crowd && !a.anim)) || a.glide || a.off) continue;
    for (let j = 0; j < NFIG; j++) {
      if (i === j) continue;
      const c = M.figs[j], dx = a.x - c.x, dz = a.z - c.z, d = Math.hypot(dx, dz);
      if (d < 0.9 && d > 0.001) { a.x += (dx / d) * (0.9 - d) * 0.3; a.z += (dz / d) * (0.9 - d) * 0.3; }
    }
  }
  updBall(M);
  if (M.live) { M.clock += DT * CLOCK_RATE; M.stats[M.poss].possTicks++; }
  writeFrame(M);
  M.tick++; M.time += DT;
}
