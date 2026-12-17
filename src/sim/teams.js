// 虚构俱乐部与球员（阵型顺序：门将 / 左后卫 中卫 中卫 右后卫 / 左中场 后腰 右中场(10号) / 左边锋 中锋 右边锋）
// rating 决定比赛里的战术面貌：综合实力差距大 → 强队整体压上、主导控球，弱队收缩打反击；mid 高 → 传控（短传倒脚多）
export const CLUBS = [
  { id: 'ember', name: '赤焰竞技', short: '赤焰', kit: { shirt: '#d62839', shorts: '#f4f4f4', socks: '#d62839' }, alt: { shirt: '#f2f2f2', shorts: '#d62839', socks: '#f2f2f2' },
    rating: { att: 88, mid: 84, def: 79, gk: 80 },
    squad: ['奥尔森', '卡瓦略', '德拉甘', '伊藤岳', '帕尔默', '莫雷诺', '柯瓦奇', '费尔南', '桑托罗', '洛伦佐', '维加'] },
  { id: 'harbor', name: '蓝港联', short: '蓝港', kit: { shirt: '#1f5fd6', shorts: '#ffffff', socks: '#1f5fd6' }, alt: { shirt: '#ffe45c', shorts: '#1f3f8f', socks: '#ffe45c' },
    rating: { att: 84, mid: 86, def: 83, gk: 84 },
    squad: ['哈特曼', '林德', '布雷克', '奥康纳', '韦斯特', '希尔顿', '麦克雷', '诺兰', '福斯特', '卡拉汉', '艾利斯'] },
  { id: 'egret', name: '白鹭城', short: '白鹭', kit: { shirt: '#f5f5f0', shorts: '#1b2a4a', socks: '#f5f5f0' }, alt: { shirt: '#1b2a4a', shorts: '#1b2a4a', socks: '#c9a64b' },
    rating: { att: 87, mid: 90, def: 84, gk: 83 },
    squad: ['杜瓦尔', '马丁内', '勒布朗', '贝尔纳', '罗塞', '佩蒂特', '拉方', '莫罗', '吉拉尔', '杜邦', '雷纳'] },
  { id: 'lion', name: '金狮王国', short: '金狮', kit: { shirt: '#f7c21a', shorts: '#1c7a3c', socks: '#f4f4f4' }, alt: { shirt: '#17408b', shorts: '#f4f4f4', socks: '#17408b' },
    rating: { att: 91, mid: 85, def: 77, gk: 78 },
    squad: ['费利佩', '若昂', '蒂亚戈', '布鲁诺', '拉斐尔', '马特乌斯', '卡约', '维托尔', '加布里埃', '莱昂纳多', '佩德罗'] },
  { id: 'jade', name: '翡翠流浪者', short: '翡翠', kit: { shirt: '#11895a', shorts: '#ffffff', socks: '#11895a' }, alt: { shirt: '#222222', shorts: '#222222', socks: '#11895a' },
    rating: { att: 79, mid: 78, def: 84, gk: 86 },
    squad: ['奥布莱恩', '墨菲', '凯利', '伯恩', '多伊尔', '奎因', '弗林', '里根', '沙利文', '麦卡锡', '邓恩'] },
  { id: 'wisteria', name: '紫藤花', short: '紫藤', kit: { shirt: '#7b3fc4', shorts: '#2b1a4a', socks: '#ffffff' }, alt: { shirt: '#ffffff', shorts: '#7b3fc4', socks: '#7b3fc4' },
    rating: { att: 82, mid: 87, def: 78, gk: 80 },
    squad: ['青木', '长谷', '吉原', '冈本', '森田', '远山', '柴田', '香取', '久保田', '大泽', '南云'] },
  { id: 'obsidian', name: '黑曜石', short: '黑曜', kit: { shirt: '#1b1d22', shorts: '#1b1d22', socks: '#ff7a1a' }, alt: { shirt: '#ff7a1a', shorts: '#1b1d22', socks: '#ff7a1a' },
    rating: { att: 84, mid: 81, def: 88, gk: 88 },
    squad: ['鲍曼', '克劳斯', '霍夫曼', '施耐德', '韦伯', '克鲁格', '迈尔', '舒尔茨', '瓦格纳', '费舍尔', '贝克尔'] },
  { id: 'storm', name: '橙色风暴', short: '风暴', kit: { shirt: '#ff7a1a', shorts: '#ffffff', socks: '#ff7a1a' }, alt: { shirt: '#10203a', shorts: '#10203a', socks: '#ff7a1a' },
    rating: { att: 88, mid: 87, def: 82, gk: 80 },
    squad: ['范德堡', '德容格', '范戴尔', '布林克', '邓弗里', '德维特', '克拉森', '范霍夫', '扬森', '德克尔', '巴克'] },
];

// 致敬 2000–2010 年代的经典球员（见 legends.js）顶替各队对应位置
import { LEGENDS } from './legends.js';
for (const L of LEGENDS) if (L.club) CLUBS.find((c) => c.id === L.club).squad[L.slot] = L.name;

function rgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
export function colorDist(a, b) { const x = rgb(a), y = rgb(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); }
// 客队球衣与主队太接近时换客场球衣
export function pickKits(home, away) {
  const hk = home.kit;
  const ak = colorDist(home.kit.shirt, away.kit.shirt) < 150 ? away.alt : away.kit;
  return [hk, ak];
}
