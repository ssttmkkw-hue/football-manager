// 程序化骨架动作：姿势 = 一组关节角；动作 = 关键帧序列
// 角度约定（模型面朝本地 +Z，左侧为 +X）：
//  by 身体升降(米, 缩放前)  bp 前倾(+)  br 侧倾(+ = 向右倒)  bw 扭转
//  lh/rh 髋前摆(+)  lhs/rhs 髋外展(+)  lk/rk 屈膝(+)
//  ls/rs 肩前摆(+, π=举过头)  lss/rss 肩侧举(+)  le/re 屈肘(+)  hp 低头(+)
import { clamp, smooth } from './util.js';

export const KEYS = ['by', 'bp', 'br', 'bw', 'lh', 'rh', 'lhs', 'rhs', 'lk', 'rk', 'ls', 'rs', 'lss', 'rss', 'le', 're', 'hp'];
export const NK = KEYS.length;
const KI = Object.fromEntries(KEYS.map((k, i) => [k, i]));
const MI = KEYS.map((k) => {
  if (k[0] === 'l' && KI['r' + k.slice(1)] != null) return KI['r' + k.slice(1)];
  if (k[0] === 'r' && KI['l' + k.slice(1)] != null) return KI['l' + k.slice(1)];
  return KI[k];
});
const MS = KEYS.map((k) => (k === 'br' || k === 'bw' ? -1 : 1));

export const ANIMS = {};
function def(name, dur, hit, frames, extra = {}) {
  const times = new Float32Array(frames.length);
  const vals = [];
  const mask = new Uint8Array(NK);
  frames.forEach(([t, f], i) => {
    times[i] = t;
    const v = new Float32Array(NK);
    for (const k in f) { v[KI[k]] = f[k]; mask[KI[k]] = 1; }
    vals.push(v);
  });
  if (!extra.partial) mask.fill(1);
  ANIMS[name] = { name, dur, hit, times, vals, mask, reach: 0.55, side: 0, ballY: 0.15, ...extra };
}

// —— 踢球类 ——
def('kick', 0.55, 0.2, [
  [0, {}],
  [0.12, { rh: -0.7, rk: 1.0, bp: 0.05, ls: 0.5, rs: -0.4, lk: 0.2, lh: 0.2 }],
  [0.2, { rh: 0.6, rk: 0.15, bp: -0.05, ls: -0.3, rs: 0.4, lk: 0.25, lh: -0.1 }],
  [0.32, { rh: 1.0, rk: 0.1, bp: -0.1, ls: -0.4, rs: 0.5, lh: -0.2 }],
  [0.55, {}],
]);
def('kickHard', 0.8, 0.3, [
  [0, {}],
  [0.18, { rh: -1.1, rk: 1.6, bp: 0.15, ls: 0.9, lss: 0.5, rs: -0.6, lk: 0.3, lh: 0.3, bw: -0.35 }],
  [0.3, { rh: 0.8, rk: 0.1, bp: -0.1, ls: -0.2, lss: 0.6, rs: 0.6, lk: 0.3, lh: -0.15, bw: 0.3 }],
  [0.45, { rh: 1.5, rk: 0.05, bp: -0.2, by: 0.12, ls: -0.5, lss: 0.4, rs: 0.8, lh: -0.3, bw: 0.5 }],
  [0.8, {}],
], { reach: 0.6 });
def('chip', 0.65, 0.22, [
  [0, {}],
  [0.13, { rh: -0.6, rk: 1.1, bp: -0.05, ls: 0.4, rs: -0.3, lk: 0.2 }],
  [0.22, { rh: 0.45, rk: 0.6, bp: -0.22, ls: -0.2, rs: 0.3, lk: 0.25 }],
  [0.38, { rh: 0.8, rk: 0.9, bp: -0.28, lss: 0.4, rss: 0.4 }],
  [0.65, {}],
]);
def('backheel', 0.5, 0.18, [
  [0, {}],
  [0.1, { rh: 0.35, rk: 0.2, bp: 0.1 }],
  [0.18, { rh: -0.8, rk: 0.9, bp: 0.28, lk: 0.2, lss: 0.4, rss: 0.4 }],
  [0.5, {}],
], { reach: -0.35 });
def('trap', 0.3, 0.1, [[0, {}], [0.1, { rh: 0.4, rk: 0.3, by: -0.03, lk: 0.15 }], [0.3, {}]]);
def('flick', 0.4, 0.1, [[0, {}], [0.1, { rh: 0.5, rhs: 0.45, rk: 0.4, br: -0.15 }], [0.4, {}]]);
def('turn', 0.62, 0.3, [[0, { bw: 0, by: 0 }], [0.3, { bw: 3.3, by: -0.06, lss: 0.7, rss: 0.7, lk: 0.4, rk: 0.4 }], [0.62, { bw: 6.2832 }]], { noOut: true });

// —— 过人 / 抢断 ——（基础版：先向右虚晃；镜像即先向左）
def('feint', 0.5, 0.26, [
  [0, {}],
  [0.14, { br: 0.62, bw: 0.5, by: -0.12, rhs: 0.7, rk: 0.6, lk: 0.3, lss: 1.0, rss: 0.4, bp: 0.1 }],
  [0.26, { br: 0.5, bw: 0.35, by: -0.14, rhs: 0.6, rk: 0.7, lk: 0.4, lss: 0.9, rss: 0.4, bp: 0.12 }],
  [0.38, { br: -0.55, bw: -0.5, by: -0.08, lhs: 0.5, lk: 0.5, rss: 0.9, lss: 0.4, lh: 0.5, bp: 0.2 }],
  [0.5, {}],
]);
def('stepover', 0.78, 0.66, [
  [0, {}],
  [0.12, { rh: 0.8, rhs: 0.75, rk: 0.4, br: -0.2, lk: 0.35, by: -0.08, lss: 0.7, rss: 0.6 }],
  [0.24, { rh: -0.15, rhs: 0.3, rk: 0.25, br: 0.2, bw: 0.25, by: -0.08, lss: 0.6, rss: 0.6 }],
  [0.4, { lh: 0.8, lhs: 0.75, lk: 0.4, br: 0.22, rk: 0.35, by: -0.09, lss: 0.6, rss: 0.7 }],
  [0.52, { lh: -0.15, lhs: 0.3, br: -0.2, bw: -0.25, by: -0.08, lss: 0.6, rss: 0.6 }],
  [0.66, { rh: 0.7, rhs: 0.7, rk: 0.4, br: -0.45, bw: -0.4, by: -0.1, lk: 0.4, lss: 0.9, rss: 0.5 }],
  [0.78, {}],
]);
def('chop', 0.46, 0.14, [
  [0, {}],
  [0.14, { rh: 0.7, rk: 0.9, bw: -0.7, bp: -0.12, by: -0.1, lk: 0.5, lss: 0.7, rss: 0.5 }],
  [0.3, { rh: -0.2, rk: 0.3, bw: 0.5, by: -0.06, lh: 0.4, lk: 0.3 }],
  [0.46, {}],
]);
def('poke', 0.55, 0.14, [
  [0, {}],
  [0.14, { rh: 1.05, rk: 0.05, bp: -0.12, by: -0.16, lk: 0.7, lh: -0.2, lss: 0.6, rss: 0.5, bw: 0.25 }],
  [0.3, { rh: 0.7, rk: 0.2, by: -0.1, lk: 0.5 }],
  [0.55, {}],
], { reach: 0.85 });

// —— 空中动作 ——
def('header', 0.75, 0.32, [
  [0, {}],
  [0.15, { by: -0.12, lk: 0.7, rk: 0.7, lh: 0.35, rh: 0.35, bp: 0.1, ls: -0.5, rs: -0.5 }],
  [0.28, { by: 0.55, bp: -0.3, ls: 0.8, rs: 0.8, lss: 0.5, rss: 0.5, lk: 0.4, rk: 0.5, hp: -0.3 }],
  [0.32, { by: 0.6, bp: 0.35, hp: 0.3, ls: 0.3, rs: 0.3, lss: 0.6, rss: 0.6, lk: 0.6, rk: 0.3 }],
  [0.55, { by: 0.1, bp: 0.1, lk: 0.3, rk: 0.3 }],
  [0.75, {}],
], { ballY: 2.55, reach: 0.3, run: 0.8 });
def('diveHeader', 1.9, 0.38, [
  [0, {}],
  [0.15, { bp: 0.5, by: -0.1, lk: 0.8, rk: 0.3, ls: -0.6, rs: -0.6 }],
  [0.38, { bp: 1.45, by: 0.25, ls: 2.3, rs: 2.3, lss: 0.5, rss: 0.5, lh: -0.15, rh: -0.3, lk: 0.2, rk: 0.5, hp: -0.5 }],
  [0.7, { bp: 1.5, by: -0.76, ls: 2.6, rs: 2.6, lss: 0.7, rss: 0.7, lk: 0.1, rk: 0.1 }],
  [1.2, { bp: 1.5, by: -0.76, ls: 2.2, rs: 2.2, lss: 0.7, rss: 0.7 }],
  [1.55, { bp: 0.9, by: -0.35, lh: 1.2, lk: 1.6, rh: 0.3, rk: 1.2, ls: 0.6, rs: 0.6 }],
  [1.9, {}],
], { ballY: 1.38, reach: 1.05, run: 2.4, slide: 2.2 });
def('bicycle', 1.9, 0.42, [
  [0, {}],
  [0.15, { by: -0.1, lk: 0.8, rk: 0.5, bp: -0.2, ls: 0.5, rs: 0.5 }],
  [0.3, { by: 0.3, bp: -1.0, lh: 1.5, lk: 0.6, rh: 0.2, rk: 1.0, lss: 0.9, rss: 0.9 }],
  [0.42, { by: 0.42, bp: -1.5, lh: 0.3, lk: 0.5, rh: 1.7, rk: 0.05, lss: 1.1, rss: 1.1 }],
  [0.62, { by: -0.3, bp: -1.55, lh: 0.6, lk: 0.6, rh: 0.9, rk: 0.3, lss: 1.2, rss: 1.2 }],
  [0.8, { by: -0.76, bp: -1.5, lh: 0.5, lk: 0.9, rh: 0.4, rk: 0.8, lss: 1.2, rss: 1.2 }],
  [1.3, { by: -0.76, bp: -1.4, lh: 0.6, lk: 1.0, rh: 0.5, rk: 1.0, lss: 1.0, rss: 1.0 }],
  [1.6, { by: -0.4, bp: -0.5, lh: 1.2, lk: 1.5, rh: 1.2, rk: 1.5, ls: -0.5, rs: -0.5 }],
  [1.9, {}],
], { ballY: 2.6, reach: 0.05 });
def('volley', 0.9, 0.3, [
  [0, {}],
  [0.16, { br: -0.45, rhs: 1.0, rh: -0.5, rk: 1.2, ls: 0.3, lss: 0.9, rss: 0.6, lk: 0.25, bw: -0.5 }],
  [0.3, { br: -0.7, rhs: 1.25, rh: 0.7, rk: 0.1, lss: 1.0, rss: 0.7, lk: 0.3, bw: 0.4, by: 0.05 }],
  [0.45, { br: -0.6, rhs: 1.0, rh: 1.2, rk: 0.2, lss: 0.8, rss: 0.5, bw: 0.8 }],
  [0.9, {}],
], { ballY: 1.42, reach: 0.4, side: -0.95 });
def('scorpion', 1.7, 0.36, [
  [0, {}],
  [0.14, { bp: 0.6, by: -0.05, ls: -0.4, rs: -0.4, lk: 0.6 }],
  [0.36, { bp: 1.35, by: 0.2, ls: 2.0, rs: 2.0, lss: 0.6, rss: 0.6, lh: -0.9, rh: -0.9, lk: 1.5, rk: 1.5, hp: -0.4 }],
  [0.6, { bp: 1.5, by: -0.72, ls: 2.4, rs: 2.4, lss: 0.7, rss: 0.7, lh: -0.3, rh: -0.3, lk: 0.8, rk: 0.8 }],
  [1.1, { bp: 1.5, by: -0.76, ls: 2.2, rs: 2.2 }],
  [1.4, { bp: 0.9, by: -0.35, lh: 1.2, lk: 1.6, rh: 0.3, rk: 1.2 }],
  [1.7, {}],
], { ballY: 1.95, reach: -0.3, run: 1.2, slide: 1.4 });

// —— 门将 ——（基础版都向自己的左侧扑，镜像即向右）
def('gkDiveHigh', 1.5, 0.35, [
  [0, {}],
  [0.12, { by: -0.12, lk: 0.8, rk: 0.5, br: -0.3, lss: 0.5, rss: 0.3 }],
  [0.35, { by: 0.32, br: -1.35, lss: 2.75, rss: 2.95, lhs: 0.2, rhs: -0.1, lk: 0.2, rk: 0.5 }],
  [0.6, { by: -0.72, br: -1.5, lss: 2.7, rss: 2.8, lk: 0.3, rk: 0.6 }],
  [1.0, { by: -0.72, br: -1.5, lss: 2.6, rss: 2.6, lk: 0.3, rk: 0.6 }],
  [1.3, { by: -0.4, br: -0.6, lk: 1.3, rk: 1.0, lh: 0.8, rh: 0.5 }],
  [1.5, {}],
], { span: 1.3 });
def('gkDiveLow', 1.5, 0.33, [
  [0, {}],
  [0.1, { by: -0.2, lk: 0.9, rk: 0.6, br: -0.35, lss: 0.5, rss: 0.3 }],
  [0.33, { by: -0.5, br: -1.4, lss: 2.7, rss: 2.9, lhs: 0.2, lk: 0.3, rk: 0.7 }],
  [0.55, { by: -0.74, br: -1.52, lss: 2.7, rss: 2.8, lk: 0.3, rk: 0.6 }],
  [1.0, { by: -0.74, br: -1.52, lss: 2.6, rss: 2.6, lk: 0.3, rk: 0.6 }],
  [1.3, { by: -0.4, br: -0.6, lk: 1.3, rk: 1.0, lh: 0.8, rh: 0.5 }],
  [1.5, {}],
], { span: 1.3 });
def('gkCatch', 0.95, 0.3, [
  [0, {}],
  [0.14, { by: -0.14, lk: 0.8, rk: 0.8, lh: 0.4, rh: 0.4, ls: -0.3, rs: -0.3 }],
  [0.3, { by: 0.48, ls: 3.0, rs: 3.0, lss: 0.15, rss: 0.15, lk: 0.3, rk: 0.6, hp: -0.4 }],
  [0.6, { by: 0.05, ls: 1.6, rs: 1.6, le: 1.2, re: 1.2, lk: 0.4, rk: 0.4 }],
  [0.95, {}],
]);
def('gkHold', 0.8, 0.22, [
  [0, {}],
  [0.22, { by: -0.22, bp: 0.45, lk: 0.9, rk: 0.9, lh: 0.6, rh: 0.6, ls: 1.0, rs: 1.0, le: 0.8, re: 0.8 }],
  [0.5, { by: -0.1, bp: 0.2, ls: 1.1, rs: 1.1, le: 1.5, re: 1.5, lk: 0.4, rk: 0.4, lh: 0.3, rh: 0.3 }],
  [0.8, {}],
]);

// 手抛球（右手过顶）、地滚球（下手）、开大脚（抛起来凌空踢）
def('gkThrow', 0.8, 0.32, [
  [0, {}],
  [0.18, { rs: 3.5, re: 0.5, bw: -0.5, bp: -0.12, ls: 1.1, lss: 0.3, lh: 0.5, lk: 0.3, rh: -0.3 }],
  [0.32, { rs: 1.9, re: 0.1, bw: 0.35, bp: 0.2, ls: 0.2, lh: 0.3, rh: -0.4, rk: 0.3 }],
  [0.5, { rs: 0.5, bw: 0.6, bp: 0.3, ls: -0.4, rh: 0.3, rk: 0.4 }],
  [0.8, {}],
]);
def('gkRoll', 0.8, 0.3, [
  [0, {}],
  [0.16, { by: -0.22, bp: 0.5, lh: 0.9, lk: 1.0, rh: -0.3, rk: 0.7, rs: -0.9, ls: 0.4 }],
  [0.3, { by: -0.3, bp: 0.7, lh: 1.0, lk: 1.1, rh: -0.5, rk: 0.8, rs: 0.5, ls: -0.2 }],
  [0.5, { by: -0.15, bp: 0.45, lh: 0.6, lk: 0.6, rs: 1.3 }],
  [0.8, {}],
]);
def('gkPunt', 0.95, 0.42, [
  [0, {}],
  [0.16, { ls: 1.25, rs: 1.25, le: 0.3, re: 0.3, lh: 0.4, lk: 0.3, bp: 0.1 }],
  [0.3, { ls: 0.9, rs: 0.5, lss: 0.5, rh: -1.0, rk: 1.5, lk: 0.3, bp: 0.12, bw: -0.3 }],
  [0.42, { rh: 1.0, rk: 0.1, lss: 0.8, rss: 0.4, ls: -0.3, bp: -0.12, by: 0.06, bw: 0.25 }],
  [0.58, { rh: 1.7, rk: 0.05, lss: 0.9, rss: 0.5, ls: -0.5, bp: -0.25, by: 0.14, bw: 0.4 }],
  [0.95, {}],
]);

// —— 防守/倒地 ——
def('slide', 1.5, 0.3, [
  [0, {}],
  [0.12, { bp: -0.3, by: -0.2, rh: 0.5, lk: 0.9 }],
  [0.3, { bp: -1.0, by: -0.66, rh: 0.55, rk: 0.05, lh: 1.0, lk: 1.7, ls: -0.8, rs: -0.5, lss: 0.6, rss: 0.5, br: 0.2 }],
  [0.9, { bp: -1.0, by: -0.66, rh: 0.55, rk: 0.05, lh: 1.0, lk: 1.7, ls: -0.8, rs: -0.5, lss: 0.6, rss: 0.5, br: 0.2 }],
  [1.25, { bp: -0.3, by: -0.35, lh: 1.2, lk: 1.6, rh: 0.9, rk: 1.4 }],
  [1.5, {}],
]);
def('stumble', 1.0, 0.2, [
  [0, {}],
  [0.2, { br: 0.5, bw: 0.6, lhs: 0.5, lk: 0.4, lss: 0.9, rss: 0.4, by: -0.08 }],
  [0.5, { br: -0.3, bw: -0.4, rhs: 0.4, rss: 0.8, rk: 0.3 }],
  [1.0, {}],
]);
def('confused', 1.2, 0.3, [
  [0, {}],
  [0.35, { bw: -1.7, lss: 0.9, rss: 0.6, lk: 0.3, br: 0.2 }],
  [0.75, { bw: 1.3, lss: 0.5, rss: 1.0, rk: 0.3, br: -0.25, by: -0.05 }],
  [1.2, {}],
]);
def('fall', 1.8, 0.4, [
  [0, {}],
  [0.25, { bp: -0.7, by: -0.3, lh: 0.6, rh: 0.9, lk: 0.6, lss: 0.8, rss: 0.8 }],
  [0.5, { bp: -1.45, by: -0.76, lh: 0.7, rh: 0.4, lk: 0.9, rk: 0.5, lss: 1.2, rss: 1.0 }],
  [1.2, { bp: -1.45, by: -0.76, lh: 0.7, rh: 0.4, lk: 0.9, rk: 0.5, lss: 1.2, rss: 1.0 }],
  [1.55, { bp: -0.5, by: -0.4, lh: 1.2, rh: 1.2, lk: 1.5, rk: 1.5 }],
  [1.8, {}],
]);
def('fallFwd', 1.7, 0.4, [
  [0, {}],
  [0.2, { bp: 0.8, by: -0.2, ls: 1.5, rs: 1.5, lk: 0.5 }],
  [0.45, { bp: 1.5, by: -0.76, ls: 2.4, rs: 2.4, lss: 0.5, rss: 0.5 }],
  [1.1, { bp: 1.5, by: -0.76, ls: 2.4, rs: 2.4, lss: 0.5, rss: 0.5 }],
  [1.45, { bp: 0.9, by: -0.35, lh: 1.2, lk: 1.6, rh: 0.3, rk: 1.2 }],
  [1.7, {}],
]);
def('wallJump', 0.7, 0.3, [[0, {}], [0.12, { by: -0.1, lk: 0.6, rk: 0.6, lh: 0.3, rh: 0.3 }], [0.32, { by: 0.42, hp: -0.2 }], [0.7, {}]]);

// —— 庆祝/情绪 ——（partial：只覆盖用到的关节，腿继续跑）
def('armsOut', 1.2, 0, [[0, { lss: 1.45, rss: 1.45, ls: 0, rs: 0, le: 0, re: 0 }], [0.6, { lss: 1.6, rss: 1.3, ls: 0, rs: 0, le: 0, re: 0 }], [1.2, { lss: 1.45, rss: 1.45 }]], { partial: true, loop: true });
def('armsUp', 0.8, 0, [[0, { ls: 2.7, rs: 2.7, lss: 0.4, rss: 0.4, le: 0.2, re: 0.2 }], [0.4, { ls: 2.9, rs: 2.5, lss: 0.5, rss: 0.3, le: 0.4, re: 0.1 }], [0.8, { ls: 2.7, rs: 2.7, lss: 0.4, rss: 0.4, le: 0.2, re: 0.2 }]], { partial: true, loop: true });
def('kneeSlide', 2.6, 0.2, [
  [0, {}],
  [0.22, { by: -0.42, lk: 1.75, rk: 1.75, bp: -0.3, lss: 1.5, rss: 1.5, ls: 0.3, rs: 0.3, hp: -0.35 }],
  [2.0, { by: -0.42, lk: 1.75, rk: 1.75, bp: -0.35, lss: 1.6, rss: 1.6, ls: 0.3, rs: 0.3, hp: -0.4 }],
  [2.6, {}],
]);
// —— 进球庆祝（翻转类最后一帧停在 ±2π，等价于 0，用 noOut 结束，不会倒转回去）——
def('backflip', 1.45, 0, [
  [0, {}],
  [0.2, { by: -0.28, lk: 1.2, rk: 1.2, lh: 0.7, rh: 0.7, bp: 0.15, ls: -0.7, rs: -0.7 }],
  [0.42, { by: 0.95, bp: -2.0, lh: 1.7, rh: 1.7, lk: 1.8, rk: 1.8, ls: 2.4, rs: 2.4 }],
  [0.64, { by: 1.05, bp: -4.2, lh: 1.9, rh: 1.9, lk: 1.9, rk: 1.9, ls: 1.8, rs: 1.8 }],
  [0.88, { by: 0.15, bp: -5.9, lh: 0.5, rh: 0.5, lk: 0.6, rk: 0.6, ls: 1.4, rs: 1.4, lss: 0.5, rss: 0.5 }],
  [1.05, { by: -0.2, bp: -6.15, lh: 0.5, rh: 0.5, lk: 0.9, rk: 0.9, ls: 2.7, rs: 2.7, lss: 0.4, rss: 0.4 }],
  [1.45, { bp: -6.2832 }],
], { noOut: true });
def('spinJump', 2.6, 0, [
  [0, {}],
  [0.22, { by: -0.22, lk: 0.9, rk: 0.9, lh: 0.4, rh: 0.4, ls: -0.5, rs: -0.5 }],
  [0.5, { by: 0.6, bw: 3.3, lk: 0.4, rk: 0.6, ls: 0.4, rs: 0.4, lss: 0.9, rss: 0.9 }],
  [0.74, { by: 0.3, bw: 6.2832, lk: 0.3, rk: 0.3, lss: 0.8, rss: 0.8 }],
  [0.9, { by: -0.26, bw: 6.2832, lhs: 0.38, rhs: 0.38, lk: 0.55, rk: 0.55, lss: 0.75, rss: 0.75, bp: -0.2, hp: -0.25 }],
  [2.2, { by: -0.26, bw: 6.2832, lhs: 0.38, rhs: 0.38, lk: 0.55, rk: 0.55, lss: 0.8, rss: 0.8, bp: -0.22, hp: -0.3 }],
  [2.6, { bw: 6.2832 }],
], { noOut: true });
def('bellySlide', 2.5, 0.2, [
  [0, {}],
  [0.25, { by: -0.5, bp: 1.4, ls: 2.6, rs: 2.6, lss: 0.7, rss: 0.7, lh: -0.2, rh: -0.2, hp: -0.9 }],
  [1.9, { by: -0.55, bp: 1.45, ls: 2.7, rs: 2.7, lss: 0.8, rss: 0.8, lh: -0.15, rh: -0.15, lk: 0.4, rk: 0.6, hp: -0.95 }],
  [2.5, {}],
]);
def('shush', 2.6, 0, [[0, {}], [0.3, { rs: 2.25, re: 2.15, rss: -0.2, hp: 0.06, bp: -0.06 }], [2.2, { rs: 2.25, re: 2.15, rss: -0.2, hp: 0.06, bp: -0.06 }], [2.6, {}]], { partial: true });
def('cradle', 1.0, 0, [[0, { ls: 0.95, rs: 0.95, le: 1.55, re: 1.55, lss: -0.1, rss: -0.1, bw: 0.3, hp: 0.25 }], [0.5, { ls: 0.95, rs: 0.95, le: 1.55, re: 1.55, lss: -0.1, rss: -0.1, bw: -0.3, hp: 0.25 }], [1.0, { ls: 0.95, rs: 0.95, le: 1.55, re: 1.55, lss: -0.1, rss: -0.1, bw: 0.3, hp: 0.25 }]], { partial: true, loop: true });
def('robot', 1.6, 0, [
  [0, { ls: 1.57, le: 1.57, rs: 0, re: 0, bw: 0.35, hp: 0 }], [0.36, { ls: 1.57, le: 1.57, rs: 0, re: 0, bw: 0.35, hp: 0 }],
  [0.4, { ls: 0, le: 0, rs: 1.57, re: 1.57, bw: -0.35, hp: 0.2 }], [0.76, { ls: 0, le: 0, rs: 1.57, re: 1.57, bw: -0.35, hp: 0.2 }],
  [0.8, { ls: 1.57, le: 0, rs: 1.57, re: 0, bw: 0, hp: -0.15 }], [1.16, { ls: 1.57, le: 0, rs: 1.57, re: 0, bw: 0, hp: -0.15 }],
  [1.2, { ls: 0.2, le: 1.9, rs: 0.2, re: 1.9, bw: 0, hp: 0 }], [1.56, { ls: 0.2, le: 1.9, rs: 0.2, re: 1.9, bw: 0, hp: 0 }],
  [1.6, { ls: 1.57, le: 1.57, rs: 0, re: 0, bw: 0.35, hp: 0 }],
], { partial: true, loop: true });
def('dance', 0.8, 0, [
  [0, { br: 0.2, by: -0.06, ls: 2.5, rs: 0.3, lss: 0.3, lk: 0.35, rk: 0.1, lh: 0.2, bw: 0.2 }],
  [0.4, { br: -0.2, by: -0.06, rs: 2.5, ls: 0.3, rss: 0.3, rk: 0.35, lk: 0.1, rh: 0.2, bw: -0.2 }],
  [0.8, { br: 0.2, by: -0.06, ls: 2.5, rs: 0.3, lss: 0.3, lk: 0.35, rk: 0.1, lh: 0.2, bw: 0.2 }],
], { loop: true });
def('airplane', 1.6, 0, [[0, { lss: 1.5, rss: 1.5, br: 0.35, le: 0, re: 0 }], [0.8, { lss: 1.5, rss: 1.5, br: -0.35, le: 0, re: 0 }], [1.6, { lss: 1.5, rss: 1.5, br: 0.35, le: 0, re: 0 }]], { partial: true, loop: true });
def('kneelSky', 2.8, 0, [
  [0, {}],
  [0.35, { by: -0.44, lk: 1.6, rk: 1.6, lh: 0.05, rh: 0.05, ls: 2.9, rs: 2.9, lss: 0.2, rss: 0.2, hp: -0.6, bp: -0.12 }],
  [2.4, { by: -0.44, lk: 1.6, rk: 1.6, lh: 0.05, rh: 0.05, ls: 3.0, rs: 2.8, lss: 0.25, rss: 0.15, hp: -0.65, bp: -0.15 }],
  [2.8, {}],
]);
def('fistPump', 0.9, 0.4, [
  [0, {}],
  [0.15, { by: -0.12, lk: 0.7, rk: 0.7, lh: 0.35, rh: 0.35 }],
  [0.4, { by: 0.4, rs: 2.8, re: 0.3, ls: -0.3, lk: 0.6, rk: 0.9 }],
  [0.9, {}],
]);
def('despair', 2.4, 0, [[0, {}], [0.3, { ls: 2.4, rs: 2.4, le: 2.2, re: 2.2, lss: 0.5, rss: 0.5, bp: 0.12, hp: 0.3 }], [1.9, { ls: 2.4, rs: 2.4, le: 2.2, re: 2.2, lss: 0.5, rss: 0.5, bp: 0.15, hp: 0.35 }], [2.4, {}]], { partial: true });
def('slump', 1.6, 0, [[0, { bp: 0.3, hp: 0.5, ls: 0.1, rs: 0.1, le: 0.1, re: 0.1 }], [0.8, { bp: 0.34, hp: 0.55, ls: 0.1, rs: 0.1 }], [1.6, { bp: 0.3, hp: 0.5, ls: 0.1, rs: 0.1 }]], { partial: true, loop: true });
def('lookUp', 1.0, 0, [[0, { hp: -0.65, bp: -0.08 }], [1.0, { hp: -0.65, bp: -0.08 }]], { partial: true, loop: true });
def('refCard', 3.4, 0.3, [[0, {}], [0.28, { rs: 3.0, re: 0.05, hp: -0.1 }], [3.0, { rs: 3.0, re: 0.05, hp: -0.1 }], [3.4, {}]], { partial: true });
def('refArm', 1.4, 0.2, [[0, {}], [0.2, { rs: 2.9, re: 0.1 }], [1.1, { rs: 2.9, re: 0.1 }], [1.4, {}]], { partial: true });

// 在基础姿势（跑动/站立）上叠加动作
export function applyAnim(pose, an) {
  const d = ANIMS[an.name];
  let t = an.t;
  if (d.loop) t %= d.dur;
  let w = 1;
  const tin = 0.08, tout = 0.14;
  if (an.t < tin) w = an.t / tin;
  if (!d.loop && !d.noOut && d.dur - t < tout) w = Math.min(w, (d.dur - t) / tout);
  const T = d.times;
  let i = 0;
  while (i < T.length - 2 && t >= T[i + 1]) i++;
  const u = smooth(clamp((t - T[i]) / (T[i + 1] - T[i]), 0, 1));
  const a = d.vals[i], b = d.vals[i + 1];
  for (let k = 0; k < NK; k++) {
    if (!d.mask[k]) continue;
    let v = a[k] + (b[k] - a[k]) * u;
    let kk = k;
    if (an.mirror) { kk = MI[k]; v *= MS[k]; }
    pose[kk] += (v - pose[kk]) * w;
  }
}

// 跑动/站立的基础姿势
export function locoPose(pose, phase, speed, time, gkReady) {
  pose.fill(0);
  const s = clamp(speed / 7.5, 0, 1);
  if (speed < 0.35) {
    const b = Math.sin(time * 1.8);
    pose[0] = b * 0.006;
    pose[10] = 0.05; pose[11] = 0.05; pose[12] = 0.08; pose[13] = 0.08; pose[14] = 0.15; pose[15] = 0.15;
    if (gkReady) {
      pose[0] = -0.1; pose[1] = 0.28; pose[4] = 0.45; pose[5] = 0.45; pose[8] = 0.6; pose[9] = 0.6;
      pose[6] = 0.22; pose[7] = 0.22; pose[12] = 0.75; pose[13] = 0.75; pose[14] = 0.7; pose[15] = 0.7;
    }
    return;
  }
  const hipA = 0.3 + 0.75 * s, kneeA = 0.45 + 1.15 * s, armA = 0.3 + 0.65 * s;
  const sl = Math.sin(phase), cl = Math.cos(phase);
  pose[4] = sl * hipA; pose[5] = -sl * hipA;
  pose[8] = 0.12 + kneeA * Math.max(0, cl); pose[9] = 0.12 + kneeA * Math.max(0, -cl);
  pose[10] = -sl * armA; pose[11] = sl * armA;
  pose[12] = 0.12; pose[13] = 0.12;
  pose[14] = 0.5 + 0.8 * s; pose[15] = 0.5 + 0.8 * s;
  pose[1] = 0.05 + 0.2 * s;
  pose[0] = -0.02 - 0.02 * s + Math.abs(sl) * 0.05 * s;
  pose[3] = sl * 0.12 * s;
  if (gkReady) { pose[12] = 0.6; pose[13] = 0.6; }
}
