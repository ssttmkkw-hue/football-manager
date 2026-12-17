// 无厘头奇招（经理模式场边指令）在比赛里的表现。开关都挂在 team.tac 上，由 mgr/matchday.js 设置：
// allIn 全员冲锋（门将也压上） / bus 摆大巴 / waste 拖延时间 / dive 假摔 / secret 秘密定位球（用一次）
import { other, say, act, emit, wait, logEv } from './engine.js';
import { book } from './cards.js';
import { CLASSIC_MAP } from './classics.js';
const bump = (M, k) => { M.cnt[k] = (M.cnt[k] || 0) + 1; };

// 拖延时间：持球的一方磨蹭几秒，看台嘘声一片；偶尔吃牌，裁判会多补时间
export function* wasteTime(M, team, p) {
  bump(M, 'gim_waste');
  say(M, M.pick([
    `${p.name}慢慢悠悠地走向皮球，像是在找丢了的钥匙。`,
    `${p.name}蹲下来系鞋带……系完左脚又系右脚。`,
    `${team.short}在后场慢慢倒脚，看台上嘘声一片。`,
    `${p.name}抱着球不撒手，裁判已经第二次指手表了。`,
    `${p.name}突然捂着大腿躺下了——队医慢悠悠地跑了进来。`,
  ]));
  p.tx = p.x; p.tz = p.z;
  const t = M.rnd(4.5, 8);
  yield* wait(M, t);
  M.stoppage[M.half - 1] += Math.round(t * 0.5);
  if (M.chance(0.13)) { say(M, '裁判忍无可忍——拖延时间，黄牌！', 1); yield* book(M, p, 'yellow', 'waste'); return true; }
  return false;
}

// 假摔：一对一丢球的瞬间倒地。骗到了就是任意球（禁区里可能是点球），被识破就吃黄牌、对方任意球。返回犯规 / 'caught' / null
export function* diveCheck(M, team, p, d) {
  if (!team.tac.dive || !d || !M.chance(0.75)) return null;
  act(p, 'stumble'); p.stun = 1.2; emit(M, 'ooh');
  say(M, M.pick([`${p.name}应声倒地，在草皮上滚了三圈——`, `${p.name}捂着脸倒下了（对方碰到的是他的肩膀）——`, `${p.name}一个飞身扑倒，动作比跳水运动员还舒展——`]), 1);
  yield* wait(M, 0.8);
  if (M.chance(0.55)) {
    bump(M, 'gim_diveWin'); say(M, '裁判吹哨了！判犯规！', 1);
    return { type: 'foul', kind: 'duel', at: { x: p.x, z: p.z }, victim: p, by: d };
  }
  bump(M, 'gim_diveCaught'); say(M, '裁判摇了摇手指：假摔！', 1);
  logEv(M, '🎭', `${p.name} 假摔被识破`, team.id);
  yield* book(M, p, 'yellow', 'dive');
  return 'caught';        // 对方拿间接任意球
}

// 对方门将压上去了：拿到球的一方从半场直接吊空门
export function* emptyNet(M, team, p) {
  const gk = other(M, team).gk;
  bump(M, 'gim_emptyNet');
  say(M, `${gk.name}还在中圈附近！${team.short}断球了——球门是空的！！`, 1);
  M.ctx = 'gim_emptyNet';
  const r = yield* CLASSIC_MAP.halfwayLob.run(M, team, p, M.chance(0.5));
  r.move = '空门吊射';
  return r;
}
