const { describe, expect, it } = require('@jest/globals');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

/**
 * T04 性能证据：结构性断言（可复现，不依赖 Jest 渲染器的虚拟化行为）。
 *
 * 说明：Jest 中 RN FlatList 的渲染行数不可靠（基线实测 rendered=0），
 * 因此不以"挂载行数"作为证据。改为断言源码中决定虚拟化效果的 props。
 * 真实帧率只能在真机上测量，报告中标注为 NOT TESTED。
 */

const ROOT = join(__dirname, '..', '..');

function read(relative) {
  return readFileSync(join(ROOT, relative), 'utf8');
}

describe('T04 list structure evidence', () => {
  it('jme.tsx nested lists keep scrollEnabled=false (layout unchanged) and bounded render windows', () => {
    const source = read('app/jme.tsx');
    // 布局结构保持不变：两个嵌套列表仍 scrollEnabled={false}（本轮不重构外层布局）。
    const occurrences = source.match(/scrollEnabled=\{false\}/g) || [];
    expect(occurrences.length).toBe(2);
    // 新增：窗口参数限制每次渲染的行数。
    const initial = source.match(/initialNumToRender=\{10\}/g) || [];
    const batch = source.match(/maxToRenderPerBatch=\{10\}/g) || [];
    expect(initial.length).toBe(2);
    expect(batch.length).toBe(2);
  });

  it('memory tab uses a FlatList with bounded render windows', () => {
    const source = read('app/(tabs)/memory.tsx');
    expect(source).toContain('<FlatList');
    expect(source).toMatch(/initialNumToRender=\{\d+\}/);
    expect(source).toMatch(/maxToRenderPerBatch=\{\d+\}/);
    expect(source).toMatch(/windowSize=\{\d+\}/);
  });
});
