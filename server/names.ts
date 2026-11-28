const NAMES = [
  "清扬", "呦呦", "采薇", "攸宁", "景行", "蓁蓁", "如晦", "思齐",
  "琼玖", "子衿", "蒹葭", "白露", "望舒", "扶光", "灵均", "兰芷",
  "青冥", "云旗", "飞廉", "沅芷", "澧兰", "木兰", "朝露", "秋菊",
  "扶摇", "南溟", "知鱼", "濠梁", "北冥", "乘风", "含章", "知微",
  "清欢", "听雨", "松风", "明月", "清泉", "云深", "晚晴", "星河",
  "沧海", "青莲", "竹里", "幽篁", "寒山", "浮云", "飞花", "素雪",
  "疏影", "暗香", "知秋", "枕书", "墨韵", "砚雪", "青瓷", "微澜",
  "栖霞", "云岫", "南山", "采菊", "松雪", "听松", "鹤鸣", "云帆",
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

const PICKED = new Set(NAMES.map((name) => name.toLowerCase()));

/** A name pickBotName could have given ("望舒", "望舒 2"): New bot sends one from /api/bot-defaults' suggestedName. */
export function isPickedBotName(name: string): boolean {
  return PICKED.has(name.trim().toLowerCase().replace(/ \d+$/, ""));
}
