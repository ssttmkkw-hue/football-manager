// 基础常量与数学工具（纯逻辑，无渲染依赖）
export const DT = 1 / 60;
export const S = 1.18;          // 球员模型放大系数（为了转播视角下看得清）
export const BR = 0.15;         // 球半径
export const PT = { hx: 52.5, hz: 34, gz: 3.66, gh: 2.44, boxX: 36, boxZ: 20.16, penX: 41.5, netD: 2.2 };

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * (3 - 2 * t);
export const d2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
// rotation.y = yaw 时，模型本地 +Z 朝向 (sin yaw, cos yaw)
export const yawTo = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
export function angDiff(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
