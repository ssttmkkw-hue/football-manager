// 红黄牌：犯规之后裁判跑到犯规球员面前掏牌；两黄变一红；吃红牌的人走下场，球队少打一人
import { d2, yawTo } from './util.js';
import { emit, say, logEv, act, go, free, wait, until, sendOff, minuteOf } from './engine.js';

const WHY = { tactical: '战术犯规', dogso: '破坏明显进球机会', box: '禁区内犯规', tackle: '背后铲人', duel: '犯规', dive: '假摔', waste: '拖延时间' };

// 这次犯规该不该吃牌，由犯规的性质和位置决定。r = { by, victim, at, kind }；返回 'yellow' | 'red' | null
//   dogso    最后一名防守人把单刀的人放倒：禁区外直接红牌；禁区里已经判了点球，多数只给黄牌
//   tactical 反击中被过掉的人从身后把人拉倒：基本必吃黄牌
//   tackle   追着铲：容易吃牌，偶尔动作太大直接红牌
//   box / duel 普通的对抗犯规，越靠近球门越容易吃牌
export function cardFor(M, r) {
  if (M.forceCard) return M.forceCard === 'none' ? null : M.forceCard;
  const fa = r.at.x * r.victim.team.dir, inBox = fa > 36 && Math.abs(r.at.z) < 20;
  switch (r.kind) {
    case 'dogso': return !inBox || M.chance(0.2) ? 'red' : 'yellow';
    case 'tactical': return M.chance(0.9) ? 'yellow' : null;
    case 'box': return M.chance(0.5) ? 'yellow' : null;
    case 'tackle': return M.chance(0.015) ? 'red' : M.chance(0.6) ? 'yellow' : null;
    default: return M.chance(fa > 18 ? 0.55 : 0.4) ? 'yellow' : null;
  }
}

// 出牌的整段过程。返回 'yellow' | 'red' | null（null = 口头警告）
export function* book(M, d, col, kind) {
  const t = d.team, st = M.stats[t.id], ref = M.ref;
  let red = col === 'red', second = false;
  if (!red && d.yel) {
    if (kind !== 'tactical' && kind !== 'dogso' && !M.forceCard && M.chance(0.55)) return null;        // 普通犯规：裁判再给一次机会，口头警告
    red = true; second = true;
  }
  // 门将不罚下，已经少一个人的球队也不再罚第二个：改成黄牌；身上已经有黄牌的就口头警告
  if (red && (d.role === 'GK' || t.men < 11)) { if (d.yel) return null; red = false; second = false; }
  if (red) st.red++;
  if (!red || second) { st.yellow++; d.yel = 1; }
  const key = red ? (second ? 'card_second' : 'card_red') : 'card_yellow';
  M.cnt[key] = (M.cnt[key] || 0) + 1;
  M.live = false;
  // 裁判跑到犯规球员面前，球员站起来听候发落
  const dl = d2(ref, d) || 1;
  go(ref, { x: d.x + ((ref.x - d.x) / dl) * 2.4, z: d.z + ((ref.z - d.z) / dl) * 2.4 }, 7);
  yield* until(M, () => d2(ref, d) < 3.6 && !d.anim, 2.6);
  d.scripted = true; d.tx = d.x; d.tz = d.z; d.maxV = 0; d.yawLock = yawTo(d, ref); d.stun = 0;
  ref.tx = ref.x; ref.tz = ref.z; ref.yawLock = yawTo(ref, d);
  M.cam.zoom = 0.75; M.cam.focus = d.id;
  act(ref, 'refCard');
  yield* wait(M, 0.3);
  const why = WHY[kind] || '犯规', ev = { team: t.id, name: d.name, num: d.num, why, min: minuteOf(M) };
  M.card = red && !second ? 2 : 1;
  emit(M, 'card', { ...ev, color: red && !second ? 'red' : 'yellow', second: false });
  if (second) {
    say(M, `又是一张黄牌——${d.name}已经有牌在身！`, 1);
    yield* wait(M, 1.0);
    M.card = 2;
    emit(M, 'card', { ...ev, color: 'red', second: true });
  }
  if (red) {
    say(M, second ? `两黄变一红！${d.name}被罚下，${t.short}只能十人应战了！` : `红牌！！${d.name}${why}，被直接罚下！`, 2);
    logEv(M, '🟥', `${d.name} 红牌（${second ? '两黄变一红' : why}）`, t.id);
    act(d, 'despair');
    for (const q of t.players) if (q !== d && q.role !== 'GK' && !q.anim && M.chance(0.4)) act(q, 'slump');
  } else {
    say(M, M.pick([`${d.name}${why}，吃到一张黄牌。`, `裁判向${d.name}出示黄牌——${why}。`, `黄牌！${d.name}这次${why}躲不过去。`]), 1);
    logEv(M, '🟨', `${d.name} 黄牌（${why}）`, t.id);
  }
  yield* wait(M, red ? 1.7 : 1.3);
  M.card = 0; ref.yawLock = null; free(ref);
  d.yawLock = null;
  if (red) {
    // 低着头走向场边
    const sg = t.id ? 1 : -1;
    go(d, { x: d.x * 0.85, z: sg * 37.5 }, 3.3);
    act(d, 'slump');
    yield* wait(M, 2.3);
    sendOff(M, d);
    emit(M, 'sentOff', { team: t.id, men: t.men });
  } else free(d);
  M.cam.zoom = 0; M.cam.focus = -1;
  return red ? 'red' : 'yellow';
}
