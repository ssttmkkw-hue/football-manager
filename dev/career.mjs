// 无头跑经理生涯：node dev/career.mjs [赛季数] [俱乐部id] [种子]
// 机器人经理：自动排阵、随机做转会和事件选择，用来检查逻辑不出错、经济不失控、强弱和排名相关
import { newCareer, endRound, applyMatch, nextSeason, table, squad, strength, autoLineup, fixLineup, lineupIssues, freeAgents, cantBuy, startTalk, offer, setListed, acceptBid, counterBid, resolveEvent, eventView, rnd, value, ROUNDS, clubInfo, askOf } from '../src/mgr/career.js';
import { createMatchDay, runToEnd, roundList, sub, setTac, teamTalk, tick, onPitch } from '../src/mgr/matchday.js';
import { step } from '../src/sim/engine.js';

const seasons = +process.argv[2] || 1, club = process.argv[3] || 'jade', seed = +process.argv[4] || 20261211;
const C = newCareer(club, seed);
const t0 = Date.now();
let goals = 0, games = 0, deals = 0, sold = 0, walks = 0, events = 0, subsMade = 0;
for (let s = 0; s < seasons; s++) {
  const str0 = Object.keys(C.clubs).map((id) => [id, strength(C, id)]);
  while (C.phase === 'play') {
    // —— 经理的一周 ——
    if (C.event) { const v = eventView(C); resolveEvent(C, Math.floor(rnd(C) * v.choices.length)); events++; }
    for (const b of C.bids.slice()) { if (rnd(C) < 0.4) counterBid(C, b.id); else if (rnd(C) < 0.7) { acceptBid(C, b.id); sold++; } }
    if (rnd(C) < 0.5) {
      const cands = Object.values(C.players).filter((p) => p.club !== C.clubId && !cantBuy(C, p) && askOf(C, p) <= C.clubs[C.clubId].money).sort((a, b) => b.ovr - a.ovr);
      if (cands.length) {
        const t = startTalk(C, cands[Math.floor(rnd(C) * Math.min(4, cands.length))].id);
        let amt = t.ask * 0.72;
        while (C.talk.state === 'open') { offer(C, amt); amt = Math.min(C.talk.ask, amt * 1.1); }
        if (C.talk.state === 'deal') deals++; else walks++;
      }
    }
    const sq = squad(C, C.clubId);
    if (sq.length > 17 && rnd(C) < 0.6) { const w = sq.filter((p) => !C.clubs[C.clubId].lineup.includes(p.id)).sort((a, b) => a.ovr - b.ovr)[0]; if (w) setListed(C, w.id, true); }
    autoLineup(C, C.clubId);
    if (lineupIssues(C, C.clubId).length) throw new Error('lineup issues after auto: ' + JSON.stringify(lineupIssues(C, C.clubId)));
    C.train = ['rest', 'att', 'def', 'youth'][Math.floor(rnd(C) * 4)];
    // —— 比赛日：自己的比赛手动步进（中途换人、改战术、训话），其他场次直接跑完 ——
    const mine = roundList(C, 'all').find((m) => m.mine);
    const md = createMatchDay(C, mine.h, mine.a, { seed: mine.seed, style: 1.15 });
    const me = md.sides.findIndex((x) => x.cid === C.clubId), M = md.M;
    let n = 0, talked = false, changed = false;
    while (!M.done && n++ < 500000) {
      step(M); M.events.length = 0; tick(md);
      if (!talked && M.half === 2) { talked = true; teamTalk(md, me, ['praise', 'calm', 'rage'][Math.floor(rnd(C) * 3)]); }
      if (!changed && M.clock > 60 * 60) {
        changed = true; setTac(md, me, 'men', M.score[me] < M.score[1 - me] ? 4 : 1);
        const tired = onPitch(md, me).filter((f) => f.role !== 'GK').sort((a, b) => md.sides[me].stam[a.pid] - md.sides[me].stam[b.pid]).slice(0, 2);
        for (const f of tired) { const b = md.sides[me].bench.find((pid) => C.players[pid].pos !== 'GK'); if (b && !sub(md, me, f.pid, b)) subsMade++; }
      }
    }
    if (!M.done) throw new Error('user match did not finish');
    tick(md);
    const res = (await import('../src/mgr/matchday.js')).result(md);
    applyMatch(C, res); goals += res.score[0] + res.score[1]; games++;
    for (const m of roundList(C, 'others')) { const r = runToEnd(createMatchDay(C, m.h, m.a, { seed: m.seed, auto: true, style: 1.15 })); applyMatch(C, r); goals += r.score[0] + r.score[1]; games++; }
    const rep = endRound(C);
    if (process.argv.includes('-v')) console.log(`S${rep.s} R${rep.r + 1}: ${clubInfo(rep.me.h).short} ${rep.me.score.join('-')} ${clubInfo(rep.me.a).short}  排名 ${rep.rankAfter}  资金 ${rep.money}  ${rep.notes.join(' | ')}`);
  }
  const S = C.summary;
  console.log(`\n== 第 ${S.season} 赛季 ==  冠军 ${S.champion}；我（${clubInfo(C.clubId).short}）第 ${S.rank} 名，目标前 ${S.goal} → ${S.verdict}${S.sacked ? '（被解雇）' : ''}，奖金 ${S.prize}`);
  for (const [i, c] of S.table.entries()) console.log(`${i + 1}. ${c.name.padEnd(6, '　')} ${String(c.pts).padStart(2)} 分  ${c.w}/${c.d}/${c.l}  ${c.gf}:${c.ga}   赛季初实力 ${str0.find((x) => x[0] === c.id)[1].toFixed(1)}  资金 ${C.clubs[c.id].money}  人数 ${squad(C, c.id).length}`);
  console.log('射手榜', S.scorers.map((x) => `${x.name}(${x.club}) ${x.g}`).join('，'));
  nextSeason(C);
}
const json = JSON.stringify(C);
console.log(`\n${games} 场，场均进球 ${(goals / games).toFixed(2)}；买入 ${deals}（谈崩 ${walks}），卖出 ${sold}，事件 ${events}，手动换人 ${subsMade}；自由球员 ${freeAgents(C).length}，球员总数 ${Object.keys(C.players).length}，存档 ${(json.length / 1024).toFixed(0)} KB，用时 ${((Date.now() - t0) / 1000).toFixed(0)}s`);
JSON.parse(json);
