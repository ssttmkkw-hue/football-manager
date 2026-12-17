// 后台模拟：其他场次（以及"快速模拟"时玩家自己的比赛）在 Worker 里用同一个比赛引擎跑完
import { createMatchDay, runToEnd } from './matchday.js';

self.onmessage = (ev) => {
  const { C, list, id, style } = ev.data;
  list.forEach((m, i) => {
    let res = null, err = null;
    try { res = runToEnd(createMatchDay(C, m.h, m.a, { seed: m.seed, auto: true, style })); } catch (e) { err = String(e && e.stack || e); }
    self.postMessage({ id, i, res, err, done: i === list.length - 1 });
  });
};
