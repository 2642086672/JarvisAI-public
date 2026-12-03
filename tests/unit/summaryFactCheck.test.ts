import { describe, expect, it } from '@jest/globals';
import {
  arabicNumerals,
  chineseNumeralValue,
  chineseNumerals,
  hasPrediction,
  hasTitleEscalation,
  hasUnsupportedNumeral,
  unsupportedReason,
} from '@/services/ai/summaryFactCheck';

/**
 * A2 regression（JME-MEMORY-OVERVIEW-01-R2）。
 *
 * 独立审计证明这些输出都能通过旧校验（旧校验只看 2 位以上阿拉伯数字）。
 * 现在必须全部被拒绝。
 */

const SOURCE = '用户在物流行业做理赔，2020 年入职';

const AUDIT_FABRICATIONS = [
  '用户是物流公司的高级总监',
  '用户五年前入职',
  '用户入职于二零二零年，月薪三万',
  '用户在2020年入职后升任主管',
  '用户未来一定会继续晋升',
  '用户年薪超过30万元',
];

describe('summary fact check · audit fabrications', () => {
  it.each(AUDIT_FABRICATIONS)('rejects %s', (summary) => {
    expect(unsupportedReason(summary, [SOURCE])).not.toBeNull();
  });

  it('accepts supported summaries', () => {
    expect(unsupportedReason('用户在物流行业从事理赔工作', [SOURCE])).toBeNull();
    expect(
      unsupportedReason('用户于 2020 年入职，在物流行业做理赔', [SOURCE]),
    ).toBeNull();
  });
});

describe('summary fact check · numerals', () => {
  it('parses Chinese numerals', () => {
    expect(chineseNumeralValue('五')).toBe(5);
    expect(chineseNumeralValue('三万')).toBe(30_000);
    expect(chineseNumeralValue('二零二零')).toBe(2020);
    expect(chineseNumerals('五年前')).toContain(5);
  });

  it('ignores idiomatic single characters', () => {
    expect(chineseNumerals('用户一定会成功')).toEqual([]);
    expect(chineseNumerals('用户有一些偏好')).toEqual([]);
    expect(chineseNumerals('用户一起加油')).toEqual([]);
  });

  it('extracts Arabic numerals', () => {
    expect(arabicNumerals('2020 年入职，3 条记忆')).toEqual([2020, 3]);
  });

  it.each([
    '用户五年前入职',
    '用户入职于二零二零年，月薪三万',
    '用户月薪三万',
    '用户年薪超过30万元',
    '用户入职于二零一九年',
  ])('rejects unsupported quantity in %s', (summary) => {
    expect(hasUnsupportedNumeral(summary, [SOURCE])).toBe(true);
  });

  it('accepts a year restated in Chinese numerals when the source has it', () => {
    // 二零二零 与 2020 是同一个声明，不应误判为编造。
    expect(hasUnsupportedNumeral('用户入职于二零二零年', [SOURCE])).toBe(false);
  });

  it('accepts a quantity present in the source', () => {
    expect(hasUnsupportedNumeral('用户 2020 年入职', [SOURCE])).toBe(false);
  });

  it('accepts the Chinese form of a source numeral', () => {
    expect(hasUnsupportedNumeral('用户二零二零年入职', [SOURCE])).toBe(false);
  });

  it('ignores small Arabic digits used as list markers', () => {
    expect(hasUnsupportedNumeral('有 3 条相关记忆', [SOURCE])).toBe(false);
  });
});

describe('summary fact check · titles', () => {
  it.each([
    '用户是高级总监',
    '用户升任主管',
    '用户被提拔为经理',
    'user is a senior director',
  ])('rejects unsupported title in %s', (summary) => {
    expect(hasTitleEscalation(summary, [SOURCE])).toBe(true);
  });

  it('allows a title the source actually mentions', () => {
    expect(
      hasTitleEscalation('用户是理赔主管', ['用户在物流行业做理赔主管']),
    ).toBe(false);
  });

  it('does not flag a summary with no title at all', () => {
    expect(hasTitleEscalation('用户从事理赔工作', [SOURCE])).toBe(false);
  });
});

describe('summary fact check · predictions', () => {
  it.each([
    '用户一定会晋升',
    '用户未来将转岗',
    '用户必将成功',
    'it will definitely happen',
  ])('rejects prediction in %s', (summary) => {
    expect(hasPrediction(summary)).toBe(true);
  });

  it('allows a factual statement about the past', () => {
    expect(hasPrediction('用户 2020 年入职')).toBe(false);
  });
});

describe('summary fact check · reason labels', () => {
  it('returns a short label, never the source text', () => {
    const reason = unsupportedReason('用户五年前入职', [SOURCE]);
    expect(reason).toBe('unsupported_numeral');
    expect(reason).not.toContain('五');
    expect(reason).not.toContain('2020');
  });
});
