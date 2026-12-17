// 比赛日：把生涯里的两支球队接到比赛引擎上。体能随比赛消耗并实时折算成球队评分，
// 换人、场边改战术、中场训话都在这里；玩家的比赛和后台模拟的比赛用的是同一套
import { newMatch } from '../sim/flow.js';
import { step, setTactics, logEv, say, applyForm } from '../sim/engine.js';
import { clubInfo, rateXI, toEngine, engineTac, benchOf, effOvr, matchSeed, autoCaptain, aiMarkOf, MARK_COST } from './career.js';
import { TAC, GIM, FORMS, engineForm, formEdge, slotCls } from './data.js';
import { sigOf } from '../sim/legends.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const PLAYER_EDGE = { att: 2.5, mid: 1.5, def: 1.5 };
// 一方此刻的加成：主场 + 照顾玩家 + 训练 + 队长 + 阵型克制
function bonusOf(s, o, md) {
  const e = formEdge(s.tac.form, o.tac.form), on = (i, pid) => !md || md.M.teams[i].players.some((f) => f.pid === pid && !f.off);
  const capOn = s.cap && on(s.i, s.cap) ? s.capV : 0, mk = s.mark && on(o.i, s.mark) ? MARK_COST : 0;      // 派人盯防：自己中场少一个帮手
  return { att: s.bonus.att + e.att + capOn, mid: s.bonus.mid + e.mid + capOn - mk, def: s.bonus.def + e.def + capOn };
}
export function createMatchDay(C, hid, aid, o = {}) {
  const sides = [hid, aid].map((cid, i) => {
    const cl = C.clubs[cid], user = cid === C.clubId && !o.auto, mine = cid === C.clubId;
    const bonus = { att: i === 0 ? 1 : 0, mid: i === 0 ? 1 : 0, def: i === 0 ? 1 : 0 };        // 主场优势
    // 照顾玩家：自己的球队有一点看不见的主角光环（PLAYER_EDGE），胜率比同实力的电脑球队高一截
    if (mine) { bonus.att += PLAYER_EDGE.att; bonus.mid += PLAYER_EDGE.mid; bonus.def += PLAYER_EDGE.def; }
    if (mine && C.train === 'att') bonus.att += 1.5;
    if (mine && C.train === 'def') bonus.def += 1.5;
    // 队长在场：全队 +0.5（有「队长」特点的再 +0.5）
    const cap = autoCaptain(C, cid), capP = cap && C.players[cap];
    return { cid, i, user, tac: { form: '433', ...cl.tac }, xi: cl.lineup.slice(), bench: benchOf(C, cid), subs: 5, stam: {}, mins: {}, talk: 0, bonus, lastSub: 0, usedSubs: 0,
      gim: {}, used: {}, debuff: null, banUntil: -1, sick: null, cap, capV: capP ? (capP.trait === 'leader' ? 1 : 0.5) : 0, formTry: false,
      mark: mine ? (C.mark && C.clubs[i ? hid : aid].lineup.includes(C.mark) ? C.mark : null) : aiMarkOf(C, cid, i ? hid : aid) };
  });
  const clubs = sides.map((s, i) => {
    const info = clubInfo(s.cid);
    const ents = s.xi.map((pid, n) => ({ p: C.players[pid], cls: slotCls(s.tac.form, n), n }));
    const r = rateXI(ents, s.tac, { bonus: bonusOf(s, sides[1 - i]), marked: sides[1 - i].mark });
    return { id: info.id, name: info.name, short: info.short, kit: info.kit, alt: info.alt, rating: toEngine(r), squad: s.xi.map((pid) => C.players[pid].name), tac: engineTac(s.tac, s.user, r.maestro), form: engineForm(s.tac.form) };
  });
  // 经理模式：名场面是偶尔一次的 SSR（classicRate），平时的进球靠战术套路
  const M = newMatch({ home: clubs[0], away: clubs[1], style: o.style ?? 1, seed: o.seed, mgr: true, classicRate: o.classicRate ?? 0.05 });
  sides.forEach((s, i) => {
    M.teams[i].players.forEach((f, n) => { f.pid = s.xi[n]; });
    for (const pid of s.xi) { s.stam[pid] = C.players[pid].fit; s.mins[pid] = 0; }
  });
  const md = { C, M, sides, clubs, clock: 0, goalsN: 0, goals: [], lastRate: 0, dirty: true, men: [11, 11] };
  rerate(md);
  return md;
}

// 场上的人（红牌后槽位有重复指向，去重）
export function onPitch(md, i) {
  const t = md.M.teams[i];
  return t.players.filter((f, k) => !f.off && t.players.indexOf(f) === k);
}
export function rerate(md) {
  const { C, M } = md;
  md.sides.forEach((s, i) => {
    const ents = onPitch(md, i).map((f) => ({ p: C.players[f.pid], cls: f.role === 'GK' ? 'GK' : slotCls(s.tac.form, f.n), n: f.n }));
    const dv = s.debuff && M.clock < s.debuff.until ? s.debuff.v : 0, b0 = bonusOf(s, md.sides[1 - i], md);
    const b = { att: b0.att + s.talk - dv, mid: b0.mid + s.talk - dv, def: b0.def + s.talk - dv };
    const r = rateXI(ents, s.tac, { stam: s.stam, late: M.clock > 75 * 60, bonus: b, marked: md.sides[1 - i].mark });
    s.raw = r;
    Object.assign(M.teams[i].rating, toEngine(r));
    const et = Object.assign(M.teams[i].tac, engineTac(s.tac, s.user, r.maestro));
    et.allIn = !!s.gim.allIn; et.bus = !!s.gim.bus; et.waste = !!s.gim.waste; et.dive = !!s.gim.dive;
    if (s.gim.bus) { et.push = -1; et.press = -1; et.manual = true; }
    if (s.gim.allIn) { et.push = 1; et.manual = true; }
  });
  setTactics(M);
  md.dirty = false; md.lastRate = M.clock;
}

// 每个 tick 之后调用
export function tick(md) {
  const { C, M } = md, dc = M.clock - md.clock;
  while (md.goalsN < M.goals.length) { const g = M.goals[md.goalsN++]; md.goals.push({ side: g.team, pid: g.pid, min: g.min, kind: g.kind, ssr: g.classic }); }
  if (dc < 20) return;
  md.clock = M.clock;
  const min = dc / 60;
  md.sides.forEach((s, i) => {
    const k = (s.tac.prs === 2 ? 1.4 : s.tac.prs === 0 ? 0.8 : 1) * (s.tac.men === 4 ? 1.12 : 1) * (M.teams[i].men < 11 ? 1.15 : 1);
    for (const f of onPitch(md, i)) {
      const p = C.players[f.pid];
      const d = 0.27 * min * k * (f.role === 'GK' ? 0.3 : f.role === 'MF' ? 1.1 : 1) * (p.trait === 'iron' ? 0.6 : 1) * (p.age >= 32 ? 1.15 : 1);
      s.stam[f.pid] = Math.max(5, s.stam[f.pid] - d);
      s.mins[f.pid] = (s.mins[f.pid] || 0) + min;
    }
    if (M.teams[i].men !== md.men[i]) { md.men[i] = M.teams[i].men; md.dirty = true; }
    if (s.debuff && M.clock >= s.debuff.until && !s.debuff.done) { s.debuff.done = true; md.dirty = true; }
    if (s.sick && M.clock >= s.sick.at) {
      const cand = onPitch(md, i).filter((f) => f.role !== 'GK'), f = cand[Math.floor(M.r() * cand.length)];
      if (f) { s.stam[f.pid] = 22; say(M, `${f.name}捂着肚子跑向场边——神秘饮料喝多了！`, 1); logEv(M, '🥤', `${f.name} 闹肚子，体能见底`, i); md.dirty = true; }
      s.sick = null;
    }
    if (!s.user) { aiCoach(md, s, i); aiGim(md, s, i); }
  });
  if (md.dirty || M.clock - md.lastRate > 110) rerate(md);
}

// AI 教练：落后时换成进攻阵型、领先一球守最后几分钟换五后卫；60 分钟后换下最累的人
function aiCoach(md, s, i) {
  const { C, M } = md;
  const d = M.score[i] - M.score[1 - i], min = M.clock / 60;
  if (!s.formTry && M.live && min > 62) {
    if (d < 0 && min < 85 && M.chance(0.004)) { s.formTry = true; const f = s.tac.form === '343' ? '433' : '343'; setTac(md, i, 'form', f); }
    else if (d === 1 && min > 80 && M.chance(0.01)) { s.formTry = true; if (s.tac.form !== '532') setTac(md, i, 'form', '532'); }
  }
  if (M.clock < 58 * 60 || s.usedSubs >= 3 || M.clock - s.lastSub < 6 * 60 || !M.live) return;
  let worst = null;
  for (const f of onPitch(md, i)) if (f.role !== 'GK' && s.stam[f.pid] < 64 && (!worst || s.stam[f.pid] < s.stam[worst.pid])) worst = f;
  if (!worst) return;
  const out = C.players[worst.pid], cur = effOvr(out, worst.role, worst.n, s.tac, { stam: s.stam });
  let best = null, bv = cur + 0.5;
  for (const pid of s.bench) { const p = C.players[pid]; if (p.pos === 'GK') continue; const v = effOvr(p, worst.role, worst.n, s.tac); if (v > bv) { bv = v; best = pid; } }
  if (best) sub(md, i, worst.pid, best);
}

// —— 无厘头奇招 ——
export const banned = (md, i) => md.M.clock < md.sides[i].banUntil;
export function useGim(md, i, key) {
  const { M } = md, s = md.sides[i], o = md.sides[1 - i], T = M.teams[i], g = GIM[key];
  if (!g) return '没有这一招。';
  if (M.done) return '比赛已经结束了。';
  if (banned(md, i)) return '你被赶上看台了，暂时不能指挥。';
  if (g.type === 'once' && s.used[key]) return '这一招本场已经用过了。';
  if (g.type === 'toggle') {
    const on = !s.gim[key];
    s.gim[key] = on;
    if (on) s.used[key] = true;          // 记一笔：战报里列出本场用过的奇招
    if (on && key === 'allIn') s.gim.bus = false;
    if (on && key === 'bus') s.gim.allIn = false;
    const lines = {
      allIn: on ? `${T.short}全员压上！连门将都跑到了中线附近——这是要拼命了！` : `${T.short}的门将赶紧往回跑。`,
      bus: on ? `${T.short}十个人全部退到禁区前沿——大巴停好了。` : `${T.short}把大巴开走了，阵型重新往前提。`,
      waste: on ? `${T.short}的主教练做了个往下压的手势：慢点，再慢点。` : `${T.short}不再磨蹭了。`,
      dive: on ? `${T.short}的主教练在场边做了一个……跳水的动作？` : `${T.short}的球员们重新站稳了脚跟。`,
    };
    say(M, lines[key], 1);
    logEv(M, '🃏', `奇招「${g.name}」${on ? '开启' : '关闭'}`, i);
    rerate(md);
    return null;
  }
  s.used[key] = true;
  if (key === 'secret') {
    T.tac.secret = 1;
    say(M, `${T.short}的主教练朝场上比了个神秘的手势，几个球员心照不宣地点了点头。`, 1);
    logEv(M, '🃏', '奇招「秘密角球」准备就绪', i);
  } else if (key === 'drink') {
    for (const f of onPitch(md, i)) s.stam[f.pid] = clamp(s.stam[f.pid] + 18, 0, 100);
    if (M.chance(0.3)) s.sick = { at: M.clock + (3 + M.r() * 4) * 60 };
    say(M, `${T.short}的队医抱来一箱颜色可疑的饮料，球员们一饮而尽——跑起来明显轻快了！`, 1);
    logEv(M, '🥤', '奇招「神秘饮料」：全队体能 +18', i);
    md.dirty = true;
  } else if (key === 'taunt') {
    o.debuff = { until: M.clock + 15 * 60, v: 3 };
    say(M, `${T.short}的主教练冲着对方教练席一通输出，对方球员显然被激怒了，动作都变形了！`, 1);
    logEv(M, '🗯️', `奇招「场边挑衅」：${M.teams[1 - i].short} 15 分钟内能力 −3`, i);
    if (M.chance(0.3)) {
      s.banUntil = M.clock + 12 * 60;
      say(M, `${T.short}的主教练在场边一通输出……第四官员看不下去了：裁判把他请上了看台！`, 1);
      logEv(M, '🚫', '主教练被赶上看台（12 分钟不能指挥）', i);
    }
    md.dirty = true;
  }
  rerate(md);
  return null;
}
// AI 教练也会用：落后拼命、领先磨时间，偶尔来点别的
function aiGim(md, s, i) {
  const { M } = md, min = M.clock / 60, d = M.score[i] - M.score[1 - i];
  if (!M.live || banned(md, i)) return;
  if (s.gim.allIn && d >= 0) return useGim(md, i, 'allIn');
  if (s.gim.waste && d <= 0) return useGim(md, i, 'waste');
  if (s.gim.bus && d <= 0) return useGim(md, i, 'bus');
  if (!s.gim.allIn && d < 0 && d >= -2 && min > 82 && M.chance(0.06)) return useGim(md, i, 'allIn');
  if (!s.gim.waste && d > 0 && min > 72 && M.chance(0.012)) return useGim(md, i, 'waste');
  if (!s.gim.bus && d === 1 && min > 84 && M.chance(0.025)) return useGim(md, i, 'bus');
  if (!s.used.drink && min > 55 && min < 78 && M.chance(0.006)) {
    const on = onPitch(md, i); if (on.reduce((a, f) => a + s.stam[f.pid], 0) / on.length < 74) return useGim(md, i, 'drink');
  }
  if (!s.used.secret && min > 15 && M.chance(0.0013)) return useGim(md, i, 'secret');
  if (!s.used.taunt && min > 25 && min < 80 && M.chance(0.0005)) return useGim(md, i, 'taunt');
  if (!s.gim.dive && !s.used.diveTry && min > 30) { s.used.diveTry = true; if (M.chance(0.12)) return useGim(md, i, 'dive'); }
}

export function sub(md, i, outPid, inPid) {
  const { C, M } = md, s = md.sides[i];
  if (s.subs <= 0) return '换人名额用完了。';
  if (s.user && banned(md, i)) return '你被赶上看台了，暂时不能换人。';
  const f = onPitch(md, i).find((x) => x.pid === outPid), k = s.bench.indexOf(inPid);
  if (!f || k < 0) return '换不了。';
  const pin = C.players[inPid], pout = C.players[outPid];
  s.bench.splice(k, 1); s.subs--; s.usedSubs++; s.lastSub = M.clock;
  f.pid = inPid; f.name = pin.name; f.sig = sigOf(pin.name);
  s.stam[inPid] = pin.fit; s.mins[inPid] = s.mins[inPid] || 0;
  const xi = s.xi.indexOf(outPid); if (xi >= 0) s.xi[xi] = inPid;
  logEv(M, '⇄', `${pin.name} 换下 ${pout.name}`, i);
  say(M, `${M.teams[i].short}换人：${pin.name} 上场，${pout.name} 下场。`);
  md.dirty = true; rerate(md);
  return null;
}
export function setTac(md, i, key, v) {
  const s = md.sides[i], M = md.M;
  if (s.user && banned(md, i)) return '你被赶上看台了，暂时不能指挥。';
  if (s.tac[key] === v) return;
  s.tac[key] = v;
  if (key === 'form') {
    applyForm(M, M.teams[i], engineForm(v));
    say(M, `${M.teams[i].short}变阵了——改打 ${FORMS[v].name}！`, 1);
    logEv(M, '📋', `阵型 → ${FORMS[v].name}`, i);
  } else {
    say(M, `${M.teams[i].short}的主教练在场边大喊——${TAC[key].name}改为「${TAC[key].opts[v][0]}」！`, 1);
    logEv(M, '📣', `${TAC[key].name} → ${TAC[key].opts[v][0]}`, i);
  }
  rerate(md);
}
// 中场训话。kind: praise 表扬 / calm 冷静布置 / rage 怒吼
export function teamTalk(md, i, kind) {
  const s = md.sides[i], M = md.M, d = M.score[i] - M.score[1 - i];
  let v = 0, msg = '';
  if (kind === 'rage') {
    if (d < 0) { if (M.chance(0.7)) { v = 2; msg = '更衣室的门被你踹得直响。球员们红着眼睛走了出去——下半场全队能力 +2。'; } else { v = -1; msg = '你吼得太凶了，几个年轻人被骂懵了——下半场全队能力 −1。'; } }
    else { v = -1.5; msg = d > 0 ? '领先还挨骂？球员们面面相觑——下半场全队能力 −1.5。' : '平局而已，你的怒火让大家有点莫名其妙——下半场全队能力 −1.5。'; }
  } else if (kind === 'praise') {
    if (d > 0) { v = 1.5; msg = '“就这么踢！”球员们信心十足——下半场全队能力 +1.5。'; }
    else if (d === 0) { v = 0.5; msg = '你肯定了大家的表现——下半场全队能力 +0.5。'; }
    else { v = -1; msg = '落后还夸？球员们觉得你没看比赛——下半场全队能力 −1。'; }
  } else {
    v = 0.5; for (const f of onPitch(md, i)) s.stam[f.pid] = clamp(s.stam[f.pid] + 5, 0, 100);
    msg = '你在战术板上画了几笔，让大家喝水、放松——下半场全队能力 +0.5，体能 +5。';
  }
  s.talk = v; rerate(md);
  return msg;
}
export function result(md) {
  const { M } = md, mins = {}, stam = {}, reds = [];
  md.sides.forEach((s, i) => {
    Object.assign(mins, s.mins);
    for (const pid in s.mins) stam[pid] = s.stam[pid];
    for (const f of M.teams[i].players) if (f.off && !reds.includes(f.pid)) reds.push(f.pid);
  });
  const cls = {};
  md.sides.forEach((s, i) => { for (const f of M.teams[i].players) if (f.pid && s.mins[f.pid] > 0) cls[f.pid] = f.role === 'GK' ? 'GK' : slotCls(s.tac.form, f.n); });
  return { h: md.sides[0].cid, a: md.sides[1].cid, score: [...M.score], goals: md.goals.slice(), reds, mins, stam, cls, stats: M.stats.map((x) => ({ ...x, kinds: { ...x.kinds } })), gims: md.sides.map((s) => Object.keys(s.used).filter((k) => GIM[k] && s.used[k])) };
}
// 一口气模拟到终场（后台场次 / 快速模拟）
export function runToEnd(md, maxTicks = 500000) {
  const M = md.M; let n = 0;
  while (!M.done && n++ < maxTicks) { step(M); M.events.length = 0; tick(md); }
  if (!M.done) throw new Error('match did not finish');
  tick(md);
  return result(md);
}
// 本轮所有比赛（用于后台模拟）：only = 'others' 只跑别人的，'all' 连玩家的也代打
export function roundList(C, only = 'others') {
  return C.fixtures[C.round].map(([h, a], i) => ({ h, a, seed: matchSeed(C, i), mine: h === C.clubId || a === C.clubId })).filter((m) => only === 'all' || !m.mine);
}
