// 经理生涯：纯逻辑，状态 C 可直接 JSON 存档。球员、阵容评分、赛程积分、财务、转会谈判、每周事件、赛季更替
import { CLUBS } from '../sim/teams.js';
import { EXTRA, FREE_NAMES, TRAITS, IDENT, SLOT_POS } from './data.js';
import { LEGENDS, LEG } from '../sim/legends.js';

export const ROUNDS = 14, GAIN = 1.5, MAX_SQUAD = 22, MIN_SQUAD = 14;
export const clubInfo = (id) => CLUBS.find((c) => c.id === id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r10 = (v) => Math.max(10, Math.round(v / 10) * 10);

// —— 随机数（状态存在 C.rs 里，读档后接着走） ——
export function rnd(C) { let t = (C.rs = (C.rs + 0x6D2B79F5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
const ri = (C, a, b) => a + Math.floor(rnd(C) * (b - a + 1));
const pick = (C, arr) => arr[Math.floor(rnd(C) * arr.length)];
const chance = (C, p) => rnd(C) < p;
function shuffle(C, arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd(C) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// —— 球员 ——
export function value(p) {
  const base = 30 * Math.pow(1.17, p.ovr - 60);
  const af = p.age <= 21 ? 1.3 : p.age <= 27 ? 1.15 : p.age <= 30 ? 1 : p.age <= 32 ? 0.7 : 0.4;
  return r10(base * af * (1 + Math.max(0, p.pot - p.ovr) * 0.06));
}
export const wage = (p) => Math.max(1, Math.round(value(p) / 150));
export const avail = (p) => !(p.inj > 0 || p.ban > 0 || p.away > 0);
export const squad = (C, cid) => Object.values(C.players).filter((p) => p.club === cid);
export const freeAgents = (C) => Object.values(C.players).filter((p) => p.club === null);
function takeName(C) { return C.names.length ? C.names.pop() : '新秀' + C.nid; }
function rollTrait(C, pos, age, p = 0.3) {
  if (!chance(C, p)) return null;
  const ks = Object.keys(TRAITS).filter((k) => TRAITS[k].pos.includes(pos) && (!TRAITS[k].young || age <= 21));
  return pick(C, ks);
}
function mkPlayer(C, o) {
  const p = { id: 'p' + C.nid++, name: o.name || takeName(C), pos: o.pos, age: o.age, ovr: o.ovr, pot: Math.max(o.ovr, o.pot || o.ovr), trait: o.trait !== undefined ? o.trait : rollTrait(C, o.pos, o.age),
    club: o.club ?? null, fit: 100, mor: 60, inj: 0, ban: 0, away: 0, g: 0, apps: 0, listed: false, noTalk: -1, exp: o.exp ?? 0 };
  C.players[p.id] = p;
  return p;
}
function mkYouth(C, club, pos, lo = 62, hi = 72) {
  const ovr = ri(C, lo, hi);
  return mkPlayer(C, { pos: pos || pick(C, ['DF', 'MF', 'FW', 'FW', 'MF', 'DF', 'GK']), age: ri(C, 17, 19), ovr, pot: clamp(ovr + ri(C, 8, 20), 70, 94), club });
}
function mkFreeAgent(C) {
  const age = ri(C, 18, 34), ovr = clamp(Math.round(69 + rnd(C) * 10 + rnd(C) * 8), 64, 87);
  return mkPlayer(C, { pos: pick(C, ['GK', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW']), age, ovr, pot: age <= 23 ? ovr + ri(C, 2, 10) : ovr, exp: C.season * 100 + C.round + ri(C, 3, 6) });
}

// —— 阵容评分 ——
// 位置不对口的惩罚
const PEN = { GK: { DF: 20, MF: 20, FW: 20 }, DF: { GK: 25, MF: 6, FW: 10 }, MF: { GK: 25, DF: 6, FW: 6 }, FW: { GK: 25, DF: 10, MF: 6 } };
export function effOvr(p, cls, n, tac, ctx = {}) {
  let v = p.ovr;
  if (p.pos !== cls) v -= PEN[p.pos][cls];
  const st = ctx.stam && ctx.stam[p.id] != null ? ctx.stam[p.id] : p.fit;
  v -= Math.max(0, 70 - st) / 4;                       // 体能掉到 70 以下开始打折
  v += (p.mor - 60) / 20;
  if (p.trait === 'striker' && n === 9) v += 3;
  if (p.trait === 'wall' && cls === 'DF') v += 2;
  if (p.trait === 'clutch' && ctx.late) v += 3;
  if (p.trait === 'speed' && cls === 'FW' && tac.men <= 1) v += 3;
  return v;
}
// entries: [{ p, cls, n }] 场上的人；返回未放大的四条线评分
export function rateXI(entries, tac, ctx = {}) {
  const acc = { GK: [0, 0], DF: [0, 0], MF: [0, 0], FW: [0, 0] };
  let maestro = false;
  for (const e of entries) {
    let w = 1;
    if (e.cls === 'FW') {
      const st = e.n === 9;
      w = tac.foc === 2 ? (st ? 0.8 : 1.3) : tac.foc === 0 ? (st ? 1.6 : 0.75) : st ? 1.2 : 1;
      if (tac.pas === 0 && st) w *= 1.3;
    }
    if (e.cls === 'MF' && e.p.trait === 'maestro') maestro = true;
    acc[e.cls][0] += effOvr(e.p, e.cls, e.n, tac, ctx) * w; acc[e.cls][1] += w;
  }
  const av = (k, fb) => (acc[k][1] ? acc[k][0] / acc[k][1] : fb);
  const b = ctx.bonus || {};
  const mid = av('MF', 70), def = av('DF', 70);
  return { att: av('FW', mid - 6) + (b.att || 0), mid: mid + (b.mid || 0), def: def + (b.def || 0), gk: av('GK', 55) + (b.def || 0) * 0.5, maestro };
}
export const toEngine = (r) => ({ att: clamp(84 + (r.att - 84) * GAIN, 58, 99), mid: clamp(84 + (r.mid - 84) * GAIN, 58, 99), def: clamp(84 + (r.def - 84) * GAIN, 58, 99), gk: clamp(84 + (r.gk - 84) * GAIN, 58, 99) });
export function engineTac(tac, manual, maestro) {
  return { push: [-0.7, -0.35, 0, 0.35, 0.7][tac.men], tiki: [-0.7, 0, 0.6][tac.pas] + (maestro ? 0.25 : 0), direct: tac.pas === 0 ? 1 : 0, press: tac.prs - 1, wing: tac.foc - 1, manual: !!manual };
}
export function lineupEntries(C, cid, lineup) {
  const out = [];
  (lineup || C.clubs[cid].lineup).forEach((pid, n) => { const p = C.players[pid]; if (p) out.push({ p, cls: SLOT_POS[n], n }); });
  return out;
}
export function lineRatings(C, cid, ctx) { return rateXI(lineupEntries(C, cid), C.clubs[cid].tac, ctx); }
export function strength(C, cid) { const r = lineRatings(C, cid); return (r.att + r.mid * 1.2 + r.def + r.gk * 0.6) / 3.8; }

// 自动排阵：每个位置挑当前能力最高的可用球员
export function autoLineup(C, cid) {
  const cl = C.clubs[cid], pool = squad(C, cid).filter(avail), used = new Set(), xi = new Array(11).fill(null);
  const best = (cls, n) => {
    let b = null, bv = -1e9;
    for (const p of pool) { if (used.has(p.id)) continue; const v = effOvr(p, cls, n, cl.tac) + (p.pos === cls ? 0.01 : 0); if (v > bv) { bv = v; b = p; } }
    if (b) used.add(b.id);
    return b ? b.id : null;
  };
  for (const n of [0, 9, 2, 3, 6, 7, 8, 10, 1, 4, 5]) xi[n] = best(SLOT_POS[n], n);
  cl.lineup = xi;
  return xi;
}
// 阵容里的问题（空位、伤停、停赛）
export function lineupIssues(C, cid) {
  const out = [], seen = new Set();
  C.clubs[cid].lineup.forEach((pid, n) => {
    const p = C.players[pid];
    if (!p || p.club !== cid || seen.has(pid)) out.push({ n, why: '空位' });
    else if (!avail(p)) out.push({ n, why: p.inj > 0 ? `${p.name} 受伤` : p.ban > 0 ? `${p.name} 停赛` : `${p.name} 外出特训` });
    seen.add(pid);
  });
  return out;
}
export function fixLineup(C, cid) {
  const cl = C.clubs[cid], pool = squad(C, cid).filter(avail), used = new Set();
  cl.lineup.forEach((pid, n) => { const p = C.players[pid]; if (p && p.club === cid && avail(p) && !used.has(pid)) used.add(pid); else cl.lineup[n] = null; });
  cl.lineup.forEach((pid, n) => {
    if (pid) return;
    let b = null, bv = -1e9;
    for (const p of pool) { if (used.has(p.id)) continue; const v = effOvr(p, SLOT_POS[n], n, cl.tac); if (v > bv) { bv = v; b = p; } }
    if (b) { cl.lineup[n] = b.id; used.add(b.id); }
  });
}
export function benchOf(C, cid, lineup) {
  const xi = new Set(lineup || C.clubs[cid].lineup);
  return squad(C, cid).filter((p) => !xi.has(p.id) && avail(p)).sort((a, b) => b.ovr - a.ovr).slice(0, 7).map((p) => p.id);
}

// —— 新生涯 ——
export function newCareer(clubId, seed = (Math.random() * 1e9) | 0) {
  const C = { v: 1, seed, rs: seed | 0, nid: 1, season: 1, round: 0, clubId, players: {}, clubs: {}, names: [], fixtures: [], results: [], news: [], bids: [], talk: null, event: null, lastEvent: '',
    train: 'rest', boast: false, board: { goal: 4, conf: 60 }, history: [], phase: 'play', report: null, tmp: null, summary: null, bidN: 1 };
  C.names = shuffle(C, FREE_NAMES);
  for (const club of CLUBS) {
    const R = club.rating;
    const off = { DF: shuffle(C, [2, 0, -1, -1]), MF: shuffle(C, [2, -1, -1]), FW: [-1, 2, -1] };
    const idx = { DF: 0, MF: 0, FW: 0 };
    const lineup = club.squad.map((name, n) => {
      const pos = SLOT_POS[n], base = pos === 'GK' ? R.gk : pos === 'DF' ? R.def : pos === 'MF' ? R.mid : R.att;
      const L = LEG[name], d = pos === 'GK' ? 0 : off[pos][idx[pos]++];
      if (L) { const ovr = L.ovr; return mkPlayer(C, { name, pos, age: L.age, ovr, pot: L.age <= 23 ? ovr + ri(C, 2, 3) : ovr, club: club.id, trait: L.trait || null }).id; }
      const ovr = Math.round(base + d), age = ri(C, 21, 32);
      return mkPlayer(C, { name, pos, age, ovr, pot: age <= 23 ? ovr + ri(C, 2, 7) : ovr, club: club.id, trait: n === 9 && chance(C, 0.5) ? 'striker' : undefined }).id;
    });
    const bp = ['GK', 'DF', 'MF', 'FW', pick(C, ['DF', 'MF', 'FW'])];
    EXTRA[club.id].forEach((name, i) => {
      const pos = bp[i], base = pos === 'GK' ? R.gk : pos === 'DF' ? R.def : pos === 'MF' ? R.mid : R.att;
      const young = chance(C, 0.45), ovr = Math.round(base - ri(C, 4, 8) - (young ? 2 : 0)), age = young ? ri(C, 17, 20) : ri(C, 26, 34);
      mkPlayer(C, { name, pos, age, ovr, pot: young ? clamp(ovr + ri(C, 6, 14), 60, 94) : ovr, club: club.id });
    });
    const ov = (R.att + R.mid + R.def + R.gk) / 4;
    C.clubs[club.id] = { id: club.id, money: Math.round(500 + (ov - 78) * 120), lineup, tac: club.id === clubId ? { men: 2, pas: 1, prs: 1, foc: 1 } : { ...IDENT[club.id] }, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0, last: [] };
  }
  for (let i = 0; i < 12; i++) mkFreeAgent(C);
  for (const L of LEGENDS) if (!L.club) mkPlayer(C, { name: L.name, pos: L.pos, age: L.age, ovr: L.ovr, club: null, trait: L.trait || null, exp: 99999 });        // 传奇自由球员：一直挂在市场上，直到有人签下
  C.fixtures = mkFixtures(C);
  C.board.goal = goalFor(C, clubId);
  C.tmp = newTmp();
  news(C, `你接手了${clubInfo(clubId).name}。董事会的赛季目标：${goalText(C.board.goal)}。`, 'board');
  return C;
}
const newTmp = () => ({ reds: [], played: {}, fin: [], notes: [], res: [] });
function mkFixtures(C) {
  const arr = shuffle(C, CLUBS.map((c) => c.id)), n = arr.length, rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const ms = [];
    for (let i = 0; i < n / 2; i++) { const a = arr[i], b = arr[n - 1 - i]; ms.push((r + i) % 2 ? [a, b] : [b, a]); }
    rounds.push(ms);
    arr.splice(1, 0, arr.pop());
  }
  return rounds.concat(rounds.map((ms) => ms.map(([h, a]) => [a, h])));
}
export function goalFor(C, cid) {
  const order = CLUBS.map((c) => c.id).sort((a, b) => strength(C, b) - strength(C, a));
  return [2, 2, 4, 4, 5, 6, 7, 7][order.indexOf(cid)];
}
export const goalText = (g) => (g <= 2 ? '争冠（至少前二）' : g <= 4 ? '打进前四' : g <= 6 ? `稳居中游（前 ${g}）` : '别垫底（前七）');
export function news(C, t, k = '') { C.news.unshift({ s: C.season, r: C.round + 1, t, k }); if (C.news.length > 60) C.news.length = 60; }

// —— 积分榜 ——
export function table(C) {
  return Object.values(C.clubs).map((c) => ({ ...c, gd: c.gf - c.ga, name: clubInfo(c.id).name, short: clubInfo(c.id).short }))
    .sort((a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf || (a.id < b.id ? -1 : 1)).map((c, i) => ({ ...c, rank: i + 1 }));
}
export const rankOf = (C, cid) => table(C).find((c) => c.id === cid).rank;
export function nextFixture(C, cid = C.clubId) {
  if (C.round >= ROUNDS) return null;
  const m = C.fixtures[C.round].find((x) => x[0] === cid || x[1] === cid);
  return { h: m[0], a: m[1], home: m[0] === cid, opp: m[0] === cid ? m[1] : m[0] };
}
export const matchSeed = (C, i) => ((C.seed ^ (C.season * 7919 + C.round * 104729 + i * 15485863)) >>> 0) % 1000000007;
// 对手情报：看对手的战术，给一句克制建议
export function scoutTip(C, opp) {
  const t = C.clubs[opp].tac, tips = [];
  if (t.men >= 3) tips.push('对手阵型压得很靠前，身后空当大——防守反击或长传打身后会有机会。');
  if (t.men <= 1) tips.push('对手收缩打反击——别压得太狠，丢球后小心被偷袭。');
  if (t.prs === 2) tips.push('对手高位逼抢——后场少倒脚，长传能绕过去；他们下半场体能会掉。');
  if (t.pas === 2) tips.push('对手喜欢短传渗透——高位逼抢有机会在前场断球。');
  if (t.pas === 0) tips.push('对手长传找中锋——中后卫的能力很关键。');
  if (t.foc === 2) tips.push('对手主打边路。');
  if (t.foc === 0) tips.push('对手主打中路。');
  return tips;
}

// —— 一场比赛的结果入账 ——
// res: { h, a, score, goals:[{side,pid,min}], reds:[pid], mins:{pid:分钟}, stam:{pid:终场体能}, stats }
export function applyMatch(C, res) {
  const tb = table(C);
  [[res.h, 0], [res.a, 1]].forEach(([cid, i]) => {
    const cl = C.clubs[cid], f = res.score[i], a = res.score[1 - i], user = cid === C.clubId;
    cl.gf += f; cl.ga += a;
    const wdl = f > a ? 'w' : f === a ? 'd' : 'l';
    cl[wdl]++; cl.pts += wdl === 'w' ? 3 : wdl === 'd' ? 1 : 0; cl.last.push(wdl); if (cl.last.length > 5) cl.last.shift();
    const fin = [];
    if (i === 0) { const rk = tb.find((c) => c.id === cid).rank; fin.push(['主场门票', 90 + 22 * (9 - rk)]); }
    fin.push(['转播分成', 80]);
    if (wdl === 'w') fin.push(['赢球奖金', 50]); else if (wdl === 'd') fin.push(['平局奖金', 20]);
    for (const [, v] of fin) cl.money += v;
    if (user) C.tmp.fin.push(...fin);
    // 士气
    const sq = squad(C, cid), xi = new Set(Object.keys(res.mins).filter((k) => res.mins[k] > 0));
    let d = wdl === 'w' ? 5 : wdl === 'd' ? 0 : -5;
    if (d < 0 && sq.some((p) => p.trait === 'leader' && xi.has(p.id))) d /= 2;
    if (user && C.boast) { d += wdl === 'w' ? 8 : wdl === 'l' ? -8 : 0; C.tmp.notes.push(wdl === 'w' ? '赛前放的狠话兑现了，更衣室士气大涨。' : wdl === 'l' ? '赛前放了狠话却输了球，更衣室有点抬不起头。' : '放了狠话却只拿到平局。'); C.boast = false; }
    for (const p of sq) p.mor = clamp(p.mor + (xi.has(p.id) ? d : d / 2), 5, 100);
  });
  for (const pid in res.mins) {
    const p = C.players[pid]; if (!p || res.mins[pid] <= 0) continue;
    p.apps++; p.fit = clamp(Math.round(res.stam[pid]), 15, 100); C.tmp.played[pid] = res.mins[pid];
  }
  for (const g of res.goals) { const p = C.players[g.pid]; if (p) p.g++; }
  for (const pid of res.reds) C.tmp.reds.push(pid);
  const rec = { s: C.season, r: C.round, h: res.h, a: res.a, score: res.score, goals: res.goals.map((g) => ({ side: g.side, min: g.min, kind: g.kind, ssr: g.ssr || null, name: C.players[g.pid] ? C.players[g.pid].name : '?' })) };
  if ((res.h === C.clubId || res.a === C.clubId) && res.stats) { rec.kinds = res.stats.map((x) => x.kinds || {}); rec.gims = res.gims || [[], []]; }
  C.results.push(rec); C.tmp.res.push(rec);
  if (C.results.length > 120) C.results.splice(0, C.results.length - 120);
}

// —— 一轮结束 ——
export function endRound(C) {
  const me = C.clubId, T = C.tmp, rankBefore = C.report ? C.report.rankAfter : null;
  // 工资
  for (const cid in C.clubs) { const w = squad(C, cid).reduce((s, p) => s + wage(p), 0); C.clubs[cid].money -= w; if (cid === me) T.fin.push(['球员工资', -w]); }
  // 伤停倒计时
  for (const p of Object.values(C.players)) {
    if (p.ban > 0) p.ban--;
    if (p.away > 0 && --p.away === 0 && p.club === me) { p.ovr = Math.min(p.pot + 1, p.ovr + 2); p.pot = Math.max(p.pot, p.ovr); T.notes.push(`${p.name} 特训归来，能力 +2（现在 ${p.ovr}）。`); }
    if (p.inj > 0 && --p.inj === 0 && p.club === me) T.notes.push(`${p.name} 伤愈归队。`);
  }
  for (const pid of T.reds) { const p = C.players[pid]; if (p) { p.ban = 1; if (p.club === me) T.notes.push(`${p.name} 吃到红牌，下一轮停赛。`); } }
  // 伤病、恢复、成长
  for (const p of Object.values(C.players)) {
    if (p.club === null) continue;
    const played = T.played[p.id] > 0, mine = p.club === me;
    if (played && chance(C, (0.012 + (p.fit < 45 ? 0.07 : p.fit < 58 ? 0.02 : 0)) * (p.trait === 'glass' ? 2.5 : 1))) {
      p.inj = ri(C, 1, 3);
      if (mine) T.notes.push(`${p.name} 赛后检查出伤病，要休息 ${p.inj} 轮。`);
    }
    p.fit = clamp(p.fit + (played ? 20 : 35) + (mine ? (C.train === 'rest' ? 12 : C.train === 'youth' ? 0 : -4) : 5), 15, 100);
    if (p.ovr < p.pot) {
      let g = p.age <= 23 ? 0.1 : p.age <= 26 ? 0.04 : 0;
      if (g && played) g += 0.1;
      if (g && p.trait === 'star') g += 0.15;
      if (g && mine && C.train === 'youth') g += 0.12;
      if (chance(C, g)) { p.ovr++; if (mine) T.notes.push(`${p.name}（${p.age} 岁）有进步，能力升到 ${p.ovr}。`); }
    }
    p.mor += p.mor > 60 ? -1 : p.mor < 60 ? 1 : 0;
  }
  // 替补席上的好手会不高兴
  const xi = new Set(C.clubs[me].lineup), xiAvg = lineupEntries(C, me).reduce((s, e) => s + e.p.ovr, 0) / 11;
  for (const p of squad(C, me)) if (!xi.has(p.id) && !(T.played[p.id] > 0) && avail(p) && p.ovr >= xiAvg - 1.5 && p.pos !== 'GK') {
    p.mor = clamp(p.mor - 4, 5, 100);
    if (p.mor < 45 && chance(C, 0.5)) T.notes.push(`${p.name} 对坐板凳很不满。`);
  }
  // AI 俱乐部：补人、排阵
  for (const cid in C.clubs) if (cid !== me) aiManage(C, cid);
  // 给你挂牌的球员报价
  C.bids = C.bids.filter((b) => b.exp > C.round + 1 && C.players[b.pid] && C.players[b.pid].club === me);
  for (const p of squad(C, me)) if (p.listed && !C.bids.some((b) => b.pid === p.id) && chance(C, 0.6)) {
    const amt = r10(value(p) * (0.75 + rnd(C) * 0.45)), cands = Object.keys(C.clubs).filter((c) => c !== me && C.clubs[c].money >= amt && squad(C, c).length < MAX_SQUAD);
    if (cands.length) { const from = pick(C, cands); C.bids.push({ id: C.bidN++, pid: p.id, from, amt, exp: C.round + 3 }); T.notes.push(`${clubInfo(from).name}为 ${p.name} 报价 ${amt} 万。`); }
  }
  // 自由球员市场
  const now = C.season * 100 + C.round + 1;
  for (const p of freeAgents(C)) if (p.exp && p.exp < now) { if (!LEG[p.name]) C.names.unshift(p.name); delete C.players[p.id]; }
  const nFree = freeAgents(C).length;
  for (let i = 0; i < (nFree < 8 ? 3 : nFree < 14 ? ri(C, 0, 2) : 0); i++) mkFreeAgent(C);
  // 董事会
  const myRes = T.res.find((x) => x.h === me || x.a === me), rk = rankOf(C, me);
  if (myRes) {
    const i = myRes.h === me ? 0 : 1, df = myRes.score[i] - myRes.score[1 - i];
    C.board.conf = clamp(C.board.conf + clamp((C.board.goal - rk) * 1.5, -4, 4) + (df > 0 ? 2 : df < 0 ? -2 : 0), 0, 100);
  }
  C.report = { s: C.season, r: C.round, me: myRes, others: T.res.filter((x) => x !== myRes), fin: T.fin, notes: T.notes, rankBefore, rankAfter: rk, money: C.clubs[me].money };
  C.round++;
  C.tmp = newTmp();
  C.talk = null;
  if (C.round >= ROUNDS) finishSeason(C);
  else if (chance(C, 0.6)) rollEvent(C);
  return C.report;
}

function aiManage(C, cid) {
  const cl = C.clubs[cid];
  autoLineup(C, cid);
  const sq = squad(C, cid);
  const want = sq.length < 15 || chance(C, 0.22);
  if (want && sq.length < MAX_SQUAD - 2) {
    let best = null, bg = 0.5;
    for (const f of freeAgents(C)) {
      const price = askOf(C, f); if (price > cl.money * 0.8) continue;
      const same = cl.lineup.map((id, n) => ({ p: C.players[id], n })).filter((e) => e.p && SLOT_POS[e.n] === f.pos);
      const worst = Math.min(...same.map((e) => e.p.ovr));
      const gain = sq.length < 15 ? f.ovr - 60 : f.ovr - worst;
      if (gain > bg) { bg = gain; best = f; }
    }
    if (best) { cl.money -= askOf(C, best); best.club = cid; best.exp = 0; best.fit = 100; news(C, `转会：${best.name}（${best.ovr}）以自由身加盟${clubInfo(cid).name}。`, 'tr'); autoLineup(C, cid); }
  }
  if (sq.length > 20) { const w = sq.filter((p) => !cl.lineup.includes(p.id)).sort((a, b) => a.ovr - b.ovr)[0]; if (w) { w.club = null; w.exp = C.season * 100 + C.round + 4; } }
}

// —— 转会 ——
export function isStarter(C, p) { return p.club && C.clubs[p.club].lineup.includes(p.id); }
export function askOf(C, p) {
  if (p.club === null) return r10(value(p) * 0.85);
  return r10(value(p) * (isStarter(C, p) ? 1.35 : 1.05));
}
// 能不能谈：返回原因字符串，或 null 表示可以
export function cantBuy(C, p) {
  const me = C.clubs[C.clubId];
  if (p.club === C.clubId) return '已经是你的球员';
  if (squad(C, C.clubId).length >= MAX_SQUAD) return `阵容已满（上限 ${MAX_SQUAD} 人）`;
  if (p.noTalk >= C.season * 100 + C.round) return '对方上次被你惹恼了，暂时不想谈';
  if (p.club) {
    const sq = squad(C, p.club);
    if (sq.length <= MIN_SQUAD) return '对方人手不够，不卖';
    if (p.pos === 'GK' && sq.filter((q) => q.pos === 'GK').length <= 1) return '对方只有这一个门将，不卖';
  }
  if (me.money < askOf(C, p) * 0.5) return '钱差得太远';
  return null;
}
const MOOD = ['对方经理笑了笑：“这个价可以再谈谈。”', '对方经理皱了皱眉：“差得有点多。”', '对方经理看了看表：“这是我最后的耐心了。”'];
export function startTalk(C, pid) {
  const p = C.players[pid], ask = askOf(C, p);
  C.talk = { pid, ask, ask0: ask, floor: r10(ask * (0.76 + rnd(C) * 0.16)), pat: 3, msg: p.club ? `${clubInfo(p.club).name}开价 ${ask} 万。` : `${p.name} 的经纪人要 ${ask} 万签字费。`, state: 'open' };
  return C.talk;
}
export function offer(C, amt) {
  const t = C.talk;
  if (!t || t.state !== 'open') return t;
  const p = C.players[t.pid], me = C.clubs[C.clubId];
  amt = Math.round(amt);
  if (amt > me.money) { t.msg = '你的转会预算不够出这个价。'; return t; }
  if (amt >= t.floor) {
    t.state = 'deal'; t.paid = amt;
    me.money -= amt;
    const from = p.club; if (from) C.clubs[from].money += amt;
    p.club = C.clubId; p.exp = 0; p.listed = false; p.mor = 68; p.fit = Math.max(p.fit, 85);
    if (from) autoLineup(C, from);
    t.msg = `成交！${p.name} 以 ${amt} 万加盟${amt < t.ask0 * 0.9 ? '——你砍下了不少。' : '。'}`;
    news(C, `转会：${p.name}（${p.ovr}）以 ${amt} 万加盟${clubInfo(C.clubId).name}。`, 'tr');
    return t;
  }
  const low = amt < t.ask * 0.6;
  t.pat -= low ? 2 : 1;
  if (t.pat <= 0) {
    t.state = 'walk'; p.noTalk = C.season * 100 + C.round + 3;
    t.msg = low ? '对方经理拍桌子走人：“你这是在羞辱我们。”三轮之内别再来了。' : '谈崩了，对方起身离开。三轮之内不会再谈这名球员。';
    return t;
  }
  t.ask = Math.max(r10(t.floor * 1.03), r10(t.ask - (t.ask - amt) * 0.35));
  t.msg = `${low ? '对方经理的脸色很难看：“认真一点。”' : MOOD[3 - t.pat - 1] || MOOD[2]} 新要价 ${t.ask} 万。`;
  return t;
}
export function setListed(C, pid, v) { const p = C.players[pid]; if (p && p.club === C.clubId) p.listed = v; if (!v) C.bids = C.bids.filter((b) => b.pid !== pid); }
export function canSell(C) { return squad(C, C.clubId).length > MIN_SQUAD; }
function sellTo(C, p, to, amt) {
  const me = C.clubs[C.clubId];
  me.money += amt; if (to) C.clubs[to].money -= amt;
  p.club = to; p.listed = false; p.mor = 62;
  if (!to) p.exp = C.season * 100 + C.round + 4;
  me.lineup = me.lineup.map((id) => (id === p.id ? null : id));
  C.bids = C.bids.filter((b) => b.pid !== p.id);
  if (to) { autoLineup(C, to); news(C, `转会：${p.name}（${p.ovr}）以 ${amt} 万转投${clubInfo(to).name}。`, 'tr'); }
}
export function acceptBid(C, id) {
  const b = C.bids.find((x) => x.id === id); if (!b) return '报价已失效。';
  if (!canSell(C)) return `阵容不能少于 ${MIN_SQUAD} 人。`;
  const p = C.players[b.pid]; sellTo(C, p, b.from, b.amt);
  return `${p.name} 以 ${b.amt} 万转会${clubInfo(b.from).name}。`;
}
export function rejectBid(C, id) { C.bids = C.bids.filter((x) => x.id !== id); }
// 坐地起价：对方有四成五的可能咬牙接受，否则撤回报价
export function counterBid(C, id) {
  const b = C.bids.find((x) => x.id === id); if (!b) return '报价已失效。';
  if (b.haggled) return '已经抬过一次价了。';
  b.haggled = true;
  if (chance(C, 0.45)) { b.amt = r10(b.amt * 1.15); return `${clubInfo(b.from).name}咬咬牙，把报价提到了 ${b.amt} 万。`; }
  C.bids = C.bids.filter((x) => x.id !== id);
  return `${clubInfo(b.from).name}觉得你漫天要价，撤回了报价。`;
}
export function release(C, pid) {
  const p = C.players[pid]; if (!p || p.club !== C.clubId) return '';
  if (!canSell(C)) return `阵容不能少于 ${MIN_SQUAD} 人。`;
  const fee = wage(p) * 2; C.clubs[C.clubId].money -= fee; sellTo(C, p, null, 0);
  return `与 ${p.name} 解约，支付了 ${fee} 万补偿。`;
}

// —— 每周事件 ——
const best = (C) => squad(C, C.clubId).sort((a, b) => value(b) - value(a))[0];
const allMor = (C, d) => { for (const p of squad(C, C.clubId)) p.mor = clamp(p.mor + d, 5, 100); };
const allFit = (C, d) => { for (const p of squad(C, C.clubId)) p.fit = clamp(p.fit + d, 15, 100); };
const money = (C, d) => { C.clubs[C.clubId].money += d; };
export const EVENTS = {
  sponsor: {
    title: '赞助商来访', text: () => '一家饮料公司想在训练基地拍三天广告，开价 180 万。球员们得配合摆拍。',
    choices: [['收下这笔钱', '+180 万，全队体能 −6', (C) => { money(C, 180); allFit(C, -6); return '广告拍完了，钱到账了，球员们有点累。'; }],
      ['婉拒，专心备战', '全队士气 +3', (C) => { allMor(C, 3); return '球员们很感激你把足球放在第一位。'; }]],
  },
  night: {
    setup: (C) => ({ pid: pick(C, C.clubs[C.clubId].lineup.filter(Boolean)) }),
    title: '夜店风波', text: (C, d) => `${C.players[d.pid].name} 凌晨两点在夜店被球迷拍到，照片已经传开了。`,
    choices: [['公开罚款', '+30 万，他的士气 −15', (C, d) => { money(C, 30); C.players[d.pid].mor = clamp(C.players[d.pid].mor - 15, 5, 100); return '罚单开出去了，他黑着脸来训练。'; }],
      ['关起门来谈', '没有任何影响', () => '你把他叫进办公室谈了二十分钟，这事就算过去了。'],
      ['对媒体力挺他', '他的士气 +10，其他人 −2', (C, d) => { allMor(C, -2); C.players[d.pid].mor = clamp(C.players[d.pid].mor + 12, 5, 100); return '他很感动。更衣室里有人嘀咕“凭什么”。'; }]],
  },
  mega: {
    cond: (C) => squad(C, C.clubId).length > MIN_SQUAD,
    setup: (C) => { const p = best(C); return { pid: p.id, amt: r10(value(p) * 1.6) }; },
    title: '天价报价', text: (C, d) => `一家海外豪门为你的头号球星 ${C.players[d.pid].name} 开出 ${d.amt} 万——远超他的身价。`,
    choices: [['卖！', '拿钱走人', (C, d) => { const p = C.players[d.pid]; money(C, d.amt); p.club = null; C.clubs[C.clubId].lineup = C.clubs[C.clubId].lineup.map((id) => (id === p.id ? null : id)); delete C.players[p.id]; allMor(C, -3); news(C, `转会：${p.name} 以 ${d.amt} 万远走海外。`, 'tr'); return `${p.name} 走了，账上多了 ${d.amt} 万。更衣室有些失落。`; }],
      ['拒绝', '他可能会不高兴', (C, d) => { const p = C.players[d.pid]; if (chance(C, 0.5)) { p.mor = clamp(p.mor - 12, 5, 100); return `${p.name} 觉得你挡了他的路，闷闷不乐。`; } p.mor = clamp(p.mor + 6, 5, 100); return `${p.name} 说他本来也不想走。`; }],
      ['加薪留人', '−120 万，他的士气 +15', (C, d) => { money(C, -120); C.players[d.pid].mor = clamp(C.players[d.pid].mor + 15, 5, 100); return '一份新合同让他眉开眼笑。'; }]],
  },
  kid: {
    cond: (C) => squad(C, C.clubId).length < MAX_SQUAD && C.clubs[C.clubId].money >= 220,
    setup: (C) => ({ pos: pick(C, ['DF', 'MF', 'FW']), pot: ri(C, 74, 93), ovr: ri(C, 63, 70) }),
    title: '经纪人的电话', text: (C, d) => `一个经纪人神秘兮兮地推荐一名 17 岁的${{ DF: '后卫', MF: '中场', FW: '前锋' }[d.pos]}：“下一个巨星，只要 220 万。”球探没见过他，说不准是金子还是石头。`,
    choices: [['赌一把', '−220 万，潜力未知', (C, d) => { money(C, -220); const p = mkPlayer(C, { pos: d.pos, age: 17, ovr: d.ovr, pot: d.pot, club: C.clubId, trait: d.pot >= 88 ? 'star' : null }); return `${p.name} 来报到了（能力 ${p.ovr}）。${d.pot >= 88 ? '第一堂训练课所有人都看呆了——捡到宝了！' : d.pot >= 80 ? '看起来是个不错的苗子。' : '练了几天，教练组的表情有点微妙……'}`; }],
      ['不见兔子不撒鹰', '没有影响', () => '你挂了电话。']],
  },
  fans: {
    title: '球迷开放日', text: () => '球迷协会希望球队办一次开放训练，上千人会来。',
    choices: [['办', '全队士气 +5，体能 −5', (C) => { allMor(C, 5); allFit(C, -5); return '签名签到手软，但大家都很开心。'; }],
      ['赛季紧张，不办', '士气 −1', (C) => { allMor(C, -1); return '球迷有些失望。'; }]],
  },
  vet: {
    cond: (C) => squad(C, C.clubId).some((p) => p.age <= 22 && p.ovr < p.pot),
    setup: (C) => ({ pid: pick(C, squad(C, C.clubId).filter((p) => p.age <= 22 && p.ovr < p.pot)).id }),
    title: '老将的请求', text: (C, d) => `队里的老大哥想每天留下来给 ${C.players[d.pid].name} 加练一小时。`,
    choices: [['同意', '年轻人能力 +1，全队体能 −3', (C, d) => { const p = C.players[d.pid]; p.ovr = Math.min(p.pot, p.ovr + 1); allFit(C, -3); return `${p.name} 进步明显，能力升到 ${p.ovr}。`; }],
      ['别练伤了', '没有影响', () => '你让大家按时下班。']],
  },
  doc: {
    setup: (C) => ({ pid: pick(C, C.clubs[C.clubId].lineup.filter(Boolean)) }),
    title: '队医的建议', text: (C, d) => `队医说 ${C.players[d.pid].name} 肌肉有点紧，建议休息一轮。`,
    choices: [['听队医的', '他下一轮不能上场，之后体能回满', (C, d) => { const p = C.players[d.pid]; p.inj = 1; p.fit = 100; return `${p.name} 这一轮在看台上看球。`; }],
      ['打一针继续踢', '三成概率伤上三轮', (C, d) => { const p = C.players[d.pid]; if (chance(C, 0.3)) { p.inj = 3; return `坏了——${p.name} 训练时拉伤了，要休息三轮。`; } return `${p.name} 说感觉没问题。`; }]],
  },
  press: {
    title: '赛前发布会', text: (C) => { const f = nextFixture(C); return `记者问：“下一场对${f ? clubInfo(f.opp).name : '对手'}，有把握吗？”`; },
    choices: [['放狠话：“三分必须拿下”', '赢了士气 +8，输了 −8', (C) => { C.boast = true; return '话已经放出去了。'; }],
      ['低调：“尊重对手”', '没有影响', () => '记者们有点失望，没什么可写的。']],
  },
  camp: {
    cond: (C) => squad(C, C.clubId).some((p) => !C.clubs[C.clubId].lineup.includes(p.id) && p.ovr < p.pot && avail(p)),
    setup: (C) => ({ pid: pick(C, squad(C, C.clubId).filter((p) => !C.clubs[C.clubId].lineup.includes(p.id) && p.ovr < p.pot && avail(p))).id }),
    title: '特训营名额', text: (C, d) => `足协的特训营给了你一个名额。青训教练推荐替补 ${C.players[d.pid].name} 去，两轮后回来。`,
    choices: [['送他去', '两轮不能用，回来能力 +2', (C, d) => { C.players[d.pid].away = 2; return `${C.players[d.pid].name} 收拾行李出发了。`; }],
      ['人手紧，不去', '没有影响', () => '名额让给了别的俱乐部。']],
  },
  bonus: {
    cond: (C) => C.clubs[C.clubId].money >= 80,
    title: '队长敲门', text: () => '队长代表全队来谈：兄弟们希望提高赢球奖金。',
    choices: [['同意', '−80 万，全队士气 +8', (C) => { money(C, -80); allMor(C, 8); return '更衣室里一片欢呼。'; }],
      ['现在没钱', '全队士气 −4', (C) => { allMor(C, -4); return '队长没说什么，关门的声音有点响。'; }]],
  },
};
function rollEvent(C) {
  const ks = Object.keys(EVENTS).filter((k) => k !== C.lastEvent && (!EVENTS[k].cond || EVENTS[k].cond(C)));
  const k = pick(C, ks), e = EVENTS[k];
  C.event = { k, d: e.setup ? e.setup(C) : {} }; C.lastEvent = k;
}
export function eventView(C) {
  if (!C.event) return null;
  const e = EVENTS[C.event.k];
  return { title: e.title, text: e.text(C, C.event.d), choices: e.choices.map((c) => ({ label: c[0], hint: c[1] })) };
}
export function resolveEvent(C, i) {
  if (!C.event) return '';
  const e = EVENTS[C.event.k], msg = e.choices[i][2](C, C.event.d);
  C.event = null;
  fixLineup(C, C.clubId);
  return msg;
}

// —— 赛季结束 ——
const PRIZE = [3000, 2200, 1700, 1300, 1000, 800, 600, 400];
function finishSeason(C) {
  const tb = table(C), me = C.clubId, rk = tb.find((c) => c.id === me).rank, goal = C.board.goal;
  tb.forEach((c, i) => { C.clubs[c.id].money += PRIZE[i]; });
  const verdict = rk <= goal - 2 || (rk === 1 && goal > 1) ? 'over' : rk <= goal ? 'ok' : 'fail';
  if (verdict === 'over') { C.clubs[me].money += 300; C.board.conf = clamp(C.board.conf + 20, 0, 100); } else if (verdict === 'ok') C.board.conf = clamp(C.board.conf + 8, 0, 100); else C.board.conf = clamp(C.board.conf - 18, 0, 100);
  const scorers = Object.values(C.players).filter((p) => p.g > 0 && p.club).sort((a, b) => b.g - a.g).slice(0, 5).map((p) => ({ name: p.name, club: clubInfo(p.club).short, g: p.g, mine: p.club === me }));
  const sacked = C.board.conf <= 8;
  C.summary = { season: C.season, table: tb.map((c) => ({ id: c.id, name: c.name, pts: c.pts, w: c.w, d: c.d, l: c.l, gf: c.gf, ga: c.ga })), rank: rk, goal, verdict, prize: PRIZE[rk - 1], bonus: verdict === 'over' ? 300 : 0, scorers, champion: tb[0].name, sacked, changes: [] };
  C.history.push({ season: C.season, club: me, rank: rk, champion: tb[0].name });
  C.phase = 'end';
}
export function nextSeason(C) {
  const S = C.summary, me = C.clubId, ch = [];
  // 被解雇：接手上赛季垫底的球队
  if (S.sacked) {
    const last = S.table[S.table.length - 1].id === me ? S.table[S.table.length - 2].id : S.table[S.table.length - 1].id;
    C.clubs[me].tac = { ...IDENT[me] };
    C.clubId = last; C.board.conf = 55; C.clubs[last].tac = { men: 2, pas: 1, prs: 1, foc: 1 };
    C.bids = [];
    for (const p of Object.values(C.players)) p.listed = false;
    ch.push(`你被解雇后，${clubInfo(last).name}向你伸出了橄榄枝。`);
  }
  const mine = C.clubId;
  for (const p of Object.values(C.players)) {
    p.age++; p.g = 0; p.apps = 0; p.ban = 0; p.inj = 0; p.away = 0; p.fit = 100; p.mor = Math.round((p.mor + 60) / 2); p.noTalk = -1;
    if (p.age >= 31) { const d = p.age >= 34 ? ri(C, 1, 3) : ri(C, 0, 2); if (d) { p.ovr -= d; p.pot = p.ovr; if (p.club === mine) ch.push(`${p.name}（${p.age} 岁）年纪大了，能力 −${d}（现在 ${p.ovr}）。`); } }
    else if (p.age <= 22 && p.ovr < p.pot) { const d = Math.min(p.pot - p.ovr, ri(C, 1, 3) + (p.trait === 'star' ? 1 : 0)); p.ovr += d; if (p.club === mine) ch.push(`${p.name}（${p.age} 岁）休赛期进步了，能力 +${d}（现在 ${p.ovr}）。`); }
    if (p.club === null) { if (!LEG[p.name]) p.exp = (C.season + 1) * 100 + ri(C, 2, 5); continue; }
    if (p.age >= 37 || (p.age >= 35 && chance(C, 0.5))) {
      if (p.club === mine) ch.push(`${p.name}（${p.age} 岁）宣布退役。`);
      const cid = p.club; if (!LEG[p.name]) C.names.unshift(p.name); delete C.players[p.id];
      if (cid !== mine) { const line = squad(C, cid).filter((q) => q.pos === p.pos); mkYouth(C, cid, p.pos, 70, Math.max(72, Math.round(line.reduce((s, q) => s + q.ovr, 0) / Math.max(1, line.length)) - 3)); }
    }
  }
  for (let i = 0; i < 2; i++) { if (squad(C, mine).length >= MAX_SQUAD) break; const y = mkYouth(C, mine); ch.push(`青训营提拔了 ${y.age} 岁的 ${y.name}（${{ GK: '门将', DF: '后卫', MF: '中场', FW: '前锋' }[y.pos]}，能力 ${y.ovr}）。`); }
  for (const cid in C.clubs) {
    const cl = C.clubs[cid]; Object.assign(cl, { w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0, last: [] });
    while (squad(C, cid).length < 15) mkYouth(C, cid, null, 66, 74);
    if (cid !== mine) autoLineup(C, cid); else fixLineup(C, cid);
  }
  while (freeAgents(C).length < 12) mkFreeAgent(C);
  C.season++; C.round = 0; C.phase = 'play'; C.results = []; C.report = null; C.event = null; C.talk = null; C.tmp = newTmp(); C.boast = false;
  C.fixtures = mkFixtures(C);
  C.board.goal = goalFor(C, mine);
  C.summary = null;
  news(C, `第 ${C.season} 赛季开始。董事会的目标：${goalText(C.board.goal)}。`, 'board');
  for (const t of ch) news(C, t, 'sq');
  return ch;
}
export const topScorers = (C, n = 8) => Object.values(C.players).filter((p) => p.g > 0 && p.club).sort((a, b) => b.g - a.g).slice(0, n);
