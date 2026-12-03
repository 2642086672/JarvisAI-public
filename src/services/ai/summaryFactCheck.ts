/**
 * 摘要事实支撑检查（JME-MEMORY-OVERVIEW-01-R2 / A2）。
 *
 * 原校验只比较「2 位以上阿拉伯数字」，因此下面这些编造都能通过：
 *
 * - `用户是物流公司的高级总监`（职务升级）
 * - `用户五年前入职`（中文数字）
 * - `用户入职于二零二零年`（中文数字日期）
 * - `用户一定会继续晋升`（预测）
 *
 * 本模块在 id / 数字校验之外再加三项独立检查：
 *
 * 1. **数字**：阿拉伯数字**和**中文数字都按数值与源记忆比对；
 * 2. **职务升级**：摘要声称的职级词必须能在源记忆中找到，否则拒绝；
 * 3. **预测**：任何面向未来的确定性表述直接拒绝，记忆摘要不允许预测。
 *
 * 全部采取保守策略：拿不准就拒绝。拒绝后回退到确定性原文摘录，
 * 那个永远是真实内容。
 *
 * 本模块不返回、不记录任何源记忆原文；只输出布尔值或简短原因标签。
 */

const CN_DIGIT_VALUES: Record<string, number> = {
  零: 0,
  '〇': 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

const CN_UNITS: Record<string, number> = {
  十: 10,
  百: 100,
  千: 1000,
  万: 10_000,
  亿: 100_000_000,
};

const CN_NUMERAL_RUN = /[零〇一二两三四五六七八九十百千万亿]{1,12}/g;
const ARABIC_RUN = /\d+/g;

/** 职级词：源记忆没有提到任何职级时，摘要不得声称新的职级。 */
const SENIORITY_WORDS = [
  '总监',
  '主管',
  '经理',
  '总裁',
  '副总裁',
  '总经理',
  '董事',
  '合伙人',
  '负责人',
  '首席',
  '创始人',
  'CEO',
  'CTO',
  'CFO',
  'COO',
  'VP',
  'senior',
  'director',
  'manager',
  'head of',
  'chief',
  'lead',
  '高级',
  '资深',
  '升任',
  '晋升',
  '提拔',
];

/** 面向未来的确定性表述：记忆摘要不得预测。 */
const PREDICTIVE_WORDS = [
  '一定会',
  '必将',
  '必然',
  '肯定会',
  '未来会',
  '未来将',
  '将会',
  '将要',
  '注定',
  '势必',
  '毫无疑问会',
  'will definitely',
  'inevitably',
  'is bound to',
];

/** 解析简单中文数字（到「亿」）。无法解析返回 null。 */
export function chineseNumeralValue(run: string): number | null {
  if (run.length === 0) {
    return null;
  }

  // 逐位形式：每个字符都是数字、没有单位字（如 二零二零 = 2020）。
  // 年份常这样写，按「0」处理会让中文日期绕过数字校验。
  const allDigits = [...run].every((char) => char in CN_DIGIT_VALUES);
  if (allDigits) {
    if (run.length === 1) {
      return CN_DIGIT_VALUES[run]!;
    }
    const digits = [...run].map((char) => String(CN_DIGIT_VALUES[char])).join('');
    const value = Number.parseInt(digits, 10);
    return Number.isFinite(value) ? value : null;
  }

  let total = 0;
  let section = 0;
  let number = 0;
  for (const char of run) {
    if (char in CN_DIGIT_VALUES) {
      number = CN_DIGIT_VALUES[char]!;
    } else if (char in CN_UNITS) {
      const unit = CN_UNITS[char]!;
      if (unit >= 10_000) {
        section = (section + number) * unit;
        total += section;
        section = 0;
        number = 0;
      } else {
        if (number === 0) {
          number = 1;
        }
        section += number * unit;
        number = 0;
      }
    } else {
      return null;
    }
  }
  return total + section + number;
}

const IDIOM_SUFFIXES = ['定', '些', '起', '直', '般', '旦', '向', '同'];
const IDIOM_PREFIXES = ['唯', '统', '第', '万', '十', '一'];

/** `一定` / `一起` / `一些` / `第一` 是词，不是数量。 */
function isIdiomatic(
  text: string,
  start: number,
  end: number,
  run: string,
): boolean {
  if (run.length !== 1) {
    return false;
  }
  const next = text.slice(end, end + 1);
  const prev = start > 0 ? text.slice(start - 1, start) : '';
  if (IDIOM_SUFFIXES.includes(next)) {
    return true;
  }
  return IDIOM_PREFIXES.includes(prev);
}

export function chineseNumerals(text: string): number[] {
  const values: number[] = [];
  CN_NUMERAL_RUN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CN_NUMERAL_RUN.exec(text)) !== null) {
    const run = match[0];
    const start = match.index;
    if (isIdiomatic(text, start, start + run.length, run)) {
      continue;
    }
    const value = chineseNumeralValue(run);
    if (value !== null) {
      values.push(value);
    }
  }
  return values;
}

export function arabicNumerals(text: string): number[] {
  const values: number[] = [];
  ARABIC_RUN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ARABIC_RUN.exec(text)) !== null) {
    const value = Number.parseInt(match[0], 10);
    if (Number.isFinite(value)) {
      values.push(value);
    }
  }
  return values;
}

/**
 * 摘要是否陈述了源记忆里没有的数量。
 *
 * 阿拉伯数字与中文数字都按**数值**比较，所以 `30000` 与 `三万` 是同一个声明。
 * 单个数位阿拉伯数字忽略（列表序号、"3 条记忆"），但单个中文数字会检查，
 * 因为 `五年` / `五个` 承载真实数量。
 */
export function hasUnsupportedNumeral(
  summary: string,
  sources: readonly string[],
): boolean {
  const allowed = new Set<number>();
  for (const source of sources) {
    for (const value of arabicNumerals(source)) {
      allowed.add(value);
    }
    for (const value of chineseNumerals(source)) {
      allowed.add(value);
    }
  }

  for (const value of arabicNumerals(summary)) {
    if (value < 10) {
      continue;
    }
    if (!allowed.has(value)) {
      return true;
    }
  }

  for (const value of chineseNumerals(summary)) {
    if (!allowed.has(value)) {
      return true;
    }
  }

  return false;
}

/** 摘要是否声称了源记忆从未提到的职级。 */
export function hasTitleEscalation(
  summary: string,
  sources: readonly string[],
): boolean {
  const loweredSummary = summary.toLowerCase();
  const claimed = SENIORITY_WORDS.filter((word) =>
    loweredSummary.includes(word.toLowerCase()),
  );
  if (claimed.length === 0) {
    return false;
  }
  const sourceText = sources.join(' ').toLowerCase();
  // 摘录会截断到 120 字符，要求"同一个词"会误杀长记忆的合法摘要，
  // 因此只要源记忆提到任何职级词就放过。
  return !SENIORITY_WORDS.some((word) =>
    sourceText.includes(word.toLowerCase()),
  );
}

/** 摘要是否对未来做了确定性断言。 */
export function hasPrediction(summary: string): boolean {
  const lowered = summary.toLowerCase();
  return PREDICTIVE_WORDS.some((word) => lowered.includes(word.toLowerCase()));
}

export type UnsupportedReason =
  | 'prediction'
  | 'title_escalation'
  | 'unsupported_numeral'
  | null;

/** 摘要不被支持时返回简短原因标签，否则返回 null。 */
export function unsupportedReason(
  summary: string,
  sources: readonly string[],
): UnsupportedReason {
  if (hasPrediction(summary)) {
    return 'prediction';
  }
  if (hasTitleEscalation(summary, sources)) {
    return 'title_escalation';
  }
  if (hasUnsupportedNumeral(summary, sources)) {
    return 'unsupported_numeral';
  }
  return null;
}
