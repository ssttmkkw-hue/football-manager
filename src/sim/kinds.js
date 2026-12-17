// 进攻来源归类：射门、进球按"是哪种打法打出来的"记账，经理模式据此告诉玩家战术有没有起作用
export const KINDS = {
  wing: '边路进攻', central: '中路渗透', build: '传控配合', counter: '防守反击', long: '长传冲吊',
  press: '高位逼抢', set: '定位球', solo: '个人能力', trick: '奇招乱局', ssr: '名场面',
};
const WING = { wingTriangle: 1, underlapCutback: 1, wingGiveGo: 1, switchCutIn: 1, farPostKnock: 1, overlapCross: 1, overlap: 1, switch: 1 };
const CENTRAL = { halfSpace: 1, tikiTaka: 1, dummyPlay: 1, oneTwo: 1, third: 1 };
export function kindOf(ctx = '') {
  if (ctx.startsWith('classic_')) return 'ssr';
  if (ctx.startsWith('gim_')) return 'trick';
  if (ctx.startsWith('counter')) return 'counter';
  if (ctx.startsWith('corner_') || ctx.startsWith('fkCross_') || ctx.startsWith('fk_') || ctx === 'pen') return 'set';
  if (ctx === 'move_press') return 'press';
  if (ctx === 'longOut' || ctx === 'fin_through' || ctx === 'move_targetKnock') return 'long';
  if (ctx === 'build') return 'build';
  const k = ctx.replace(/^(move|combo)_/, '');
  if (WING[k]) return 'wing';
  if (CENTRAL[k]) return 'central';
  return 'solo';
}
// 进球之后，如果正好是教练布置的打法打出来的，解说点出来
export function tacticLine(M, team, kind) {
  const t = team.tac;
  switch (kind) {
    case 'wing': return t.wing > 0 ? '赛前布置的「打边路」奏效了！' : '';
    case 'central': return t.wing < 0 ? '「打中路」的安排把对方防线打穿了！' : '';
    case 'build': return team.tiki > 0.3 ? '耐心的短传终于撕开了缺口——这就是主教练要的足球。' : '';
    case 'counter': return team.push < -0.2 ? '收缩防守、一击致命，反击战术完美执行！' : '';
    case 'long': return t.direct > 0 ? '长传冲吊，简单粗暴，但是有效！' : '';
    case 'press': return t.press > 0 ? '高位逼抢逼出来的进球！' : '';
    case 'set': return M.secretNow === team.id ? '练了一整周的秘密定位球，成了！！' : '';
    default: return '';
  }
}
