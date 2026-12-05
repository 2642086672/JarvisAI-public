import { describe, expect, it } from '@jest/globals';
import { splitContentWithViz, validateVizSpec } from '@/components/viz/vizSchema';

describe('vizSchema', () => {
  it('validates all 6 viz types and rejects malformed specs', () => {
    expect(
      validateVizSpec({
        type: 'metric_grid',
        title: '核心指标',
        items: [
          { label: '手机端', value: '¥0.01', tone: 'accent' },
          { label: '电脑端', value: '$15.99', tone: 'good' },
        ],
      }),
    ).not.toBeNull();

    expect(
      validateVizSpec({
        type: 'bar_chart',
        title: '趋势',
        items: [{ label: '12-05', value: 1200, unit: 'tok' }],
      }),
    ).not.toBeNull();

    expect(
      validateVizSpec({
        type: 'breakdown_bar',
        title: '占比',
        segments: [{ label: '输入', value: 300 }, { label: '输出', value: 700 }],
      }),
    ).not.toBeNull();

    expect(
      validateVizSpec({
        type: 'comparison_table',
        title: '对比',
        headers: ['方案', '耗时'],
        rows: [['A', '10ms']],
      }),
    ).not.toBeNull();

    expect(
      validateVizSpec({
        type: 'timeline_steps',
        title: '步骤',
        steps: [{ title: '第一步', badge: '完成', done: true }],
      }),
    ).not.toBeNull();

    expect(
      validateVizSpec({
        type: 'checklist',
        title: '清单',
        items: [{ id: '1', text: '检查配置', checked: false }],
      }),
    ).not.toBeNull();

    expect(
      validateVizSpec({
        type: 'line_chart',
        title: '股价曲线',
        unit: 'USD',
        trend: 'up',
        points: [
          { label: '12-04', value: 225.0 },
          { label: '12-05', value: 230.5 },
        ],
      }),
    ).not.toBeNull();

    expect(
      validateVizSpec({
        type: 'key_value_card',
        title: '设备状态',
        rows: [{ label: '分支', value: 'main', badge: '干净' }],
      }),
    ).not.toBeNull();

    // Invalid cases
    expect(validateVizSpec(null)).toBeNull();
    expect(validateVizSpec({ type: 'unknown', title: 'x' })).toBeNull();
    expect(validateVizSpec({ type: 'bar_chart', title: '趋势', items: [{ label: 'x', value: -5 }] })).toBeNull();
    expect(validateVizSpec({ type: 'metric_grid', title: '', items: [] })).toBeNull();
  });

  it('emits viz_pending for unclosed streaming ```jarvis-viz block without leaking raw JSON', () => {
    const partial = [
      '以下是今天的汇总：',
      '',
      '```jarvis-viz',
      '{"type":"metric_grid","title":"概览","items":[{"label":"手机"',
    ].join('\n');

    const segments = splitContentWithViz(partial);
    expect(segments).toEqual([
      { kind: 'markdown', text: '以下是今天的汇总：\n\n' },
      { kind: 'viz_pending' },
    ]);
  });

  it('silently drops corrupted JSON inside closed ```jarvis-viz block', () => {
    const broken = [
      '前文',
      '```jarvis-viz',
      '{broken json!!',
      '```',
      '后文',
    ].join('\n');

    const segments = splitContentWithViz(broken);
    expect(segments).toEqual([
      { kind: 'markdown', text: '前文\n' },
      { kind: 'markdown', text: '\n后文' },
    ]);
  });
});
