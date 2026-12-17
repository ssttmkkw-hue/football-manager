// 真实度量化：node dev/realism.mjs [场数]
// 1) 传球人起脚瞬间的速度（站桩传球的比例） 2) 地面传球途中贴着对手身体穿过的次数 3) 接球人接球瞬间的速度
import { newMatch } from '../src/sim/flow.js';
import { step } from '../src/sim/engine.js';
import { CLUBS } from '../src/sim/teams.js';

const N = +(process.argv[2] || 4);
let kicks = 0, still = 0, vsum = 0, flights = 0, through = 0, recv = 0, recvStill = 0, rv = 0, gkHold = 0, gkJump = 0;
for (let i = 0; i < N; i++) {
  const M = newMatch({ home: CLUBS[i % 8], away: CLUBS[(i + 3) % 8], style: 1, seed: 500 + i });
  M.classicCd = 1e9;
  let prevOwner = null, prevFlight = null, hit = false, passer = null, lastB = null, guard = 0;
  while (!M.done && guard++ < 400000) {
    const b0 = M.ball, ownerBefore = b0.owner, vBefore = ownerBefore ? Math.hypot(ownerBefore.vx, ownerBefore.vz) : 0;
    const heldBefore = b0.held, pb = { x: b0.x, y: b0.y, z: b0.z };
    step(M);
    const b = M.ball;
    // 起脚
    if (ownerBefore && !b.owner && b.flight && M.passTo && M.live) {
      kicks++; vsum += vBefore; if (vBefore < 0.6) still++;
      passer = ownerBefore; hit = false; flights++;
    }
    // 飞行中的地面传球：离对手身体多近
    if (b.flight && M.passTo && passer && b.y < 0.6 && !hit) {
      const tr = Math.hypot(b.x - b.flight.x0, b.z - b.flight.z0);
      const left = Math.hypot(M.passTo.x - b.x, M.passTo.z - b.z);     // 落点附近的贴身争抢不算"穿人"
      if (tr > 2.5 && left > 3) for (const o of M.teams[1 - passer.team.id].players) {
        if (Math.hypot(o.x - b.x, o.z - b.z) < 0.5) { hit = true; through++; break; }
      }
    }
    // 接球
    if (!ownerBefore && b.owner && passer && b.owner.team === passer.team && b.owner !== passer) {
      recv++; const v = Math.hypot(b.owner.vx, b.owner.vz); rv += v; if (v < 0.6) recvStill++;
      passer = null;
    }
    if (b.owner && passer && b.owner.team !== passer.team) passer = null;
    // 门将把球抱住的瞬间，球跳了多远
    if (b.owner && b.held && !heldBefore) {
      gkHold++;
    }
    if (b.owner && b.held && heldBefore) {
      const j = Math.hypot(b.x - pb.x, b.y - pb.y, b.z - pb.z);
      if (j > 0.45) gkJump++;
    }
    M.events.length = 0;
  }
}
console.log(`传球 ${kicks}：起脚时平均速度 ${(vsum / kicks).toFixed(2)} m/s，站桩起脚 ${(100 * still / kicks).toFixed(0)}%`);
console.log(`接球 ${recv}：接球时平均速度 ${(rv / recv).toFixed(2)} m/s，站着等球 ${(100 * recvStill / recv).toFixed(0)}%`);
console.log(`地面传球途中贴身穿过对手：${through} 次 / ${flights} 脚（${(100 * through / flights).toFixed(1)}%）`);
console.log(`门将抱球 ${gkHold} 次，抱球期间球单帧跳动超过 0.45m 的帧数 ${gkJump}`);
