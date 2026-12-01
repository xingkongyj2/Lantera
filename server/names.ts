const NAMES = [
  "望舒", "云旗", "南山", "含章", "濠梁", "清扬", "采薇", "景行",
  "白露", "扶光", "青冥", "扶摇", "知微", "清欢", "听雨", "松风",
  "明月", "晚晴", "星河", "青莲", "素雪", "疏影", "知秋", "枕书",
  "墨韵", "青瓷", "微澜", "栖霞", "云岫", "松雪", "鹤鸣", "云帆",
  "玉衡星", "开阳星", "摇光星", "紫微星", "启明星", "长庚星", "云中君", "青鸟使",
  "松间月", "听雪客", "知更鸟", "拾光者", "逐光者", "观星客", "山海客", "青衫客",
  "白鹿客", "星澜客", "沧浪客", "玉玲珑", "风信子", "满天星", "小满晴", "凌波客",
  "墨池鱼", "纸鸢客", "春风客", "秋水君", "竹影君", "云崖客", "飞花令", "清风客",
  "霁月君", "折柳客",
  "光风霁月", "行云流水", "见微知著", "知行合一", "格物致知", "星河长明",
  "风禾尽起", "水木清华", "听风观雨", "踏雪无痕", "月白风清", "清风明月",
  "云淡风轻", "澄怀观道", "博观约取", "日拱一卒", "山高水长", "芝兰玉树",
  "松风煮茗", "竹影清风", "云起龙骧", "星垂平野", "青山见我", "浮光掠影",
  "雪泥鸿爪", "朗月清风", "万象更新", "春风化雨", "玉汝于成", "经世致用",
];

const LEGACY_NAMES = [
  "呦呦", "攸宁", "蓁蓁", "如晦", "思齐", "琼玖", "子衿", "蒹葭",
  "灵均", "兰芷", "飞廉", "沅芷", "澧兰", "木兰", "朝露", "秋菊",
  "南溟", "知鱼", "北冥", "乘风", "清泉", "云深", "沧海", "竹里",
  "幽篁", "寒山", "浮云", "飞花", "暗香", "砚雪", "采菊", "听松",
];

export function pickBotName(taken: Iterable<string>): string {
  const used = new Set([...taken].map((n) => n.trim().toLowerCase()));
  const free = NAMES.filter((n) => !used.has(n.toLowerCase()));
  if (free.length > 0) return free[Math.floor(Math.random() * free.length)];
  const base = NAMES[Math.floor(Math.random() * NAMES.length)];
  for (let i = 2; ; i++) {
    if (!used.has(`${base.toLowerCase()} ${i}`)) return `${base} ${i}`;
  }
}

const PICKED = new Set([...NAMES, ...LEGACY_NAMES].map((name) => name.toLowerCase()));

/** A name pickBotName could have given ("望舒", "望舒 2"): New bot sends one from /api/bot-defaults' suggestedName. */
export function isPickedBotName(name: string): boolean {
  return PICKED.has(name.trim().toLowerCase().replace(/ \d+$/, ""));
}
