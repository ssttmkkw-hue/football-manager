// 致敬 2000–2010 年代的经典球员。名字都改动过一两个字：认得出是在致敬谁，但不是本人，能力数值也只是游戏设定。
// club / slot：在哪家俱乐部、首发站哪个位置（0 门将 / 1 左后卫 2 3 中卫 4 右后卫 / 5 左中场 6 后腰 7 前腰 / 8 左边锋 9 中锋 10 右边锋）；club 为 null 的是生涯模式转会市场上的传奇自由球员
// ovr：生涯模式里的能力（游戏设定，按名气和巅峰期大致排一排）；友谊赛仍按俱乐部整体评分
// sig：招牌名场面。他在场上时，球队会优先上演这几个名场面，并且由他本人完成
export const LEGENDS = [
  // 赤焰竞技：红色的伊比利亚 + 阿根廷
  { name: '卡西亚斯', club: 'ember', slot: 0, pos: 'GK', ovr: 88, age: 26, trait: 'leader', blurb: '圣徒门将，一对一扑救的专家' },
  { name: '普约', club: 'ember', slot: 2, pos: 'DF', ovr: 87, age: 29, trait: 'wall', blurb: '长发队长，头球冲顶比前锋还凶' },
  { name: '因涅斯塔', club: 'ember', slot: 5, pos: 'MF', ovr: 90, age: 26, trait: 'clutch', blurb: '白衣幽灵，关键时刻的那一脚' },
  { name: '哈维尔', club: 'ember', slot: 6, pos: 'MF', ovr: 91, age: 29, trait: 'maestro', blurb: '传控足球的节拍器' },
  { name: '维利亚', club: 'ember', slot: 9, pos: 'FW', ovr: 88, age: 28, trait: 'striker', blurb: '左右脚都能射的"葫芦"' },
  { name: '梅熙', club: 'ember', slot: 10, pos: 'FW', ovr: 94, age: 21, trait: 'star', sig: ['soloRun'], blurb: '左脚魔术师，复刻过连过五人的世纪进球' },
  // 蓝港联：英格兰与红魔岁月
  { name: '特瑞', club: 'harbor', slot: 2, pos: 'DF', ovr: 87, age: 29, trait: 'leader', blurb: '用身体堵枪眼的队长' },
  { name: '杰拉尔', club: 'harbor', slot: 5, pos: 'MF', ovr: 90, age: 27, trait: 'clutch', blurb: '伊斯坦布尔之夜的带头人' },
  { name: '兰帕', club: 'harbor', slot: 6, pos: 'MF', ovr: 89, age: 28, trait: 'iron', blurb: '后插上进球最多的中场' },
  { name: '贝克翰', club: 'harbor', slot: 7, pos: 'MF', ovr: 88, age: 27, sig: ['halfwayLob', 'curlFK'], blurb: '右脚传中与任意球，半场吊门的那个人' },
  { name: 'C·罗纳多', club: 'harbor', slot: 8, pos: 'FW', ovr: 92, age: 23, trait: 'speed', blurb: '踩单车的七号，电梯球' },
  { name: '卢尼', club: 'harbor', slot: 9, pos: 'FW', ovr: 88, age: 24, trait: 'iron', blurb: '不知疲倦的斗牛犬' },
  // 白鹭城：蓝白法兰西
  { name: '图拉蒙', club: 'egret', slot: 3, pos: 'DF', ovr: 86, age: 30, trait: 'wall', blurb: '冷静的防线大师' },
  { name: '维耶拉', club: 'egret', slot: 5, pos: 'MF', ovr: 89, age: 28, trait: 'iron', blurb: '长腿中场，扫荡加推进' },
  { name: '马克莱', club: 'egret', slot: 6, pos: 'MF', ovr: 88, age: 30, trait: 'wall', blurb: '一个位置以他命名的后腰' },
  { name: '齐达纳', club: 'egret', slot: 7, pos: 'MF', ovr: 93, age: 30, trait: 'maestro', sig: ['skyVolley', 'panenka'], blurb: '欧冠决赛的天外飞仙，世界杯决赛的勺子点球' },
  { name: '亨瑞', club: 'egret', slot: 8, pos: 'FW', ovr: 92, age: 27, trait: 'speed', blurb: '左路内切推远角' },
  { name: '吉卢', club: 'egret', slot: 9, pos: 'FW', ovr: 85, age: 28, sig: ['scorpion'], blurb: '高中锋，脚后跟蝎子摆尾' },
  // 金狮王国：黄绿桑巴（外加一位阿根廷后腰）
  { name: '蒂达', club: 'lion', slot: 0, pos: 'GK', ovr: 82, age: 29, blurb: '高大的巴西门将' },
  { name: '罗伯托·卡洛', club: 'lion', slot: 1, pos: 'DF', ovr: 86, age: 27, trait: 'speed', sig: ['bananaFK'], blurb: '炮弹左脚，违反物理的香蕉球' },
  { name: '卡夫', club: 'lion', slot: 4, pos: 'DF', ovr: 84, age: 30, trait: 'iron', blurb: '永不停歇的右路快车' },
  { name: '坎比亚佐', club: 'lion', slot: 6, pos: 'MF', ovr: 86, age: 26, sig: ['teamMove'], blurb: '二十多脚传递之后的那一脚破门' },
  { name: '卡咖', club: 'lion', slot: 7, pos: 'MF', ovr: 91, age: 25, trait: 'speed', blurb: '大步流星的中路推进' },
  { name: '罗纳迪尼奥', club: 'lion', slot: 8, pos: 'FW', ovr: 93, age: 25, trait: 'clutch', blurb: '笑着过人的外星人' },
  { name: '罗纳尔铎', club: 'lion', slot: 9, pos: 'FW', ovr: 92, age: 26, trait: 'striker', blurb: '启动就甩开后卫的"外星人"前辈' },
  // 翡翠流浪者：爱尔兰班底 + 一位到处流浪的瑞典人
  { name: '吉文斯', club: 'jade', slot: 0, pos: 'GK', ovr: 87, age: 28, blurb: '戴着手套的绿衣守护神' },
  { name: '罗伊·基', club: 'jade', slot: 6, pos: 'MF', ovr: 86, age: 30, trait: 'leader', blurb: '强硬到吓人的中场队长' },
  { name: '达弗', club: 'jade', slot: 8, pos: 'FW', ovr: 82, age: 26, trait: 'speed', blurb: '边路的小快灵' },
  { name: '伊布拉希莫', club: 'jade', slot: 9, pos: 'FW', ovr: 90, age: 30, trait: 'striker', sig: ['longOverhead'], blurb: '踢遍半个欧洲的高个子，三十米倒钩' },
  { name: '罗比·基', club: 'jade', slot: 10, pos: 'FW', ovr: 82, age: 27, blurb: '进球后侧手翻庆祝' },
  // 紫藤花：东亚旅欧一代
  { name: '川口能', club: 'wisteria', slot: 0, pos: 'GK', ovr: 82, age: 27, blurb: '神扑型门将' },
  { name: '朴智成', club: 'wisteria', slot: 5, pos: 'MF', ovr: 87, age: 27, trait: 'iron', blurb: '三个肺，跑不死' },
  { name: '远藤保', club: 'wisteria', slot: 6, pos: 'MF', ovr: 87, age: 29, trait: 'maestro', blurb: '慢悠悠的点球与调度' },
  { name: '中田英', club: 'wisteria', slot: 7, pos: 'MF', ovr: 89, age: 25, blurb: '意甲闯荡的亚洲先驱' },
  { name: '中村俊介', club: 'wisteria', slot: 8, pos: 'FW', ovr: 85, age: 28, sig: ['curlFK'], blurb: '左脚任意球，弧线直挂死角' },
  { name: '本田圭', club: 'wisteria', slot: 9, pos: 'FW', ovr: 84, age: 25, blurb: '金发，大力任意球' },
  { name: '香川真', club: 'wisteria', slot: 10, pos: 'FW', ovr: 85, age: 23, blurb: '禁区里的小个子灵感' },
  // 黑曜石：德意志战车
  { name: '卡安', club: 'obsidian', slot: 0, pos: 'GK', ovr: 90, age: 31, trait: 'leader', blurb: '怒吼的门神' },
  { name: '拉蒙', club: 'obsidian', slot: 1, pos: 'DF', ovr: 88, age: 26, trait: 'iron', blurb: '左右边后卫都能踢的小个子' },
  { name: '施魏因', club: 'obsidian', slot: 6, pos: 'MF', ovr: 87, age: 25, blurb: '满脸是血也不下场的中场' },
  { name: '巴拉赫', club: 'obsidian', slot: 7, pos: 'MF', ovr: 89, age: 28, trait: 'clutch', blurb: '头球、远射都行的中场核心' },
  { name: '克罗泽', club: 'obsidian', slot: 9, pos: 'FW', ovr: 87, age: 28, trait: 'striker', blurb: '世界杯进球最多的那个头球手' },
  { name: '穆尔勒', club: 'obsidian', slot: 10, pos: 'FW', ovr: 85, age: 22, blurb: '永远出现在该出现的位置' },
  // 橙色风暴：郁金香
  { name: '范德沙', club: 'storm', slot: 0, pos: 'GK', ovr: 87, age: 32, trait: 'iron', blurb: '高大冷静的老门将' },
  { name: '斯奈德', club: 'storm', slot: 5, pos: 'MF', ovr: 90, age: 26, trait: 'maestro', blurb: '一脚手术刀直塞' },
  { name: '达维斯', club: 'storm', slot: 6, pos: 'MF', ovr: 86, age: 29, trait: 'iron', blurb: '戴护目镜的斗犬' },
  { name: '罗宾', club: 'storm', slot: 8, pos: 'FW', ovr: 90, age: 26, trait: 'glass', blurb: '内切左脚射门，大家都知道但拦不住（就是容易伤）' },
  { name: '范佩希', club: 'storm', slot: 9, pos: 'FW', ovr: 89, age: 30, sig: ['flyingHeader'], blurb: '飞身鱼跃头球吊射' },
  { name: '博格坎', club: 'storm', slot: 10, pos: 'FW', ovr: 89, age: 31, sig: ['iceTurn'], blurb: '冰王子，人球分过的转身' },
  // 转会市场上的传奇自由球员（只在生涯模式出现）
  { name: '皮尔罗', club: null, pos: 'MF', ovr: 90, age: 31, trait: 'maestro', sig: ['panenka'], blurb: '大赛点球大战里的那一勺' },
  { name: '托迪', club: null, pos: 'FW', ovr: 89, age: 30, trait: 'leader', sig: ['panenka'], blurb: '一人一城的罗马王子，也会勺子' },
  { name: '布丰', club: null, pos: 'GK', ovr: 90, age: 30, trait: 'iron', blurb: '踢到四十岁的门将' },
  { name: '卡纳瓦洛', club: null, pos: 'DF', ovr: 89, age: 31, trait: 'wall', blurb: '一米七六的金球后卫' },
  { name: '马蒂尼', club: null, pos: 'DF', ovr: 87, age: 34, trait: 'leader', blurb: '一身红黑的老队长' },
  { name: '里克梅', club: null, pos: 'MF', ovr: 88, age: 28, trait: 'maestro', blurb: '慢，但每脚都对' },
  { name: '舍普琴科', club: null, pos: 'FW', ovr: 89, age: 28, trait: 'striker', blurb: '乌克兰核弹头' },
  { name: '内德维', club: null, pos: 'MF', ovr: 88, age: 31, trait: 'iron', blurb: '金发的不停奔跑' },
];

export const LEG = Object.fromEntries(LEGENDS.map((l) => [l.name, l]));
// 名字 → 招牌名场面（引擎用：球员身上的 p.sig）
export const sigOf = (name) => (LEG[name] && LEG[name].sig) || null;
