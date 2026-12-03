import { describe, expect, it } from '@jest/globals';
import {
  ALL_AUTO_RULES,
  RULE_LABELS,
  mapAutoExecuteState,
  mapAutoRunResult,
} from '@/services/jmr/jmrAutoExecute';

/**
 * R3：JMR 自动执行开关的前端映射。
 *
 * 这些测试锁定「如实展示」：状态只能是后端说的样子，不能因为字段缺失
 * 就假定已开启。
 */

describe('JMR auto-execute · state mapping', () => {
  it('defaults to disabled when the payload is empty', () => {
    const state = mapAutoExecuteState({});
    expect(state.enabled).toBe(false);
    expect(state.rules).toEqual([]);
    expect(state.maxBatch).toBe(20);
    expect(state.availableRules).toEqual([...ALL_AUTO_RULES]);
  });

  it('never treats a non-boolean truthy value as enabled', () => {
    expect(mapAutoExecuteState({ enabled: 'true' }).enabled).toBe(false);
    expect(mapAutoExecuteState({ enabled: 1 }).enabled).toBe(false);
    expect(mapAutoExecuteState({ enabled: true }).enabled).toBe(true);
  });

  it('drops unknown rules instead of showing them', () => {
    const state = mapAutoExecuteState({
      rules: ['SUMMARY', 'DELETE_ALL', 'MERGE'],
    });
    expect(state.rules).toEqual(['SUMMARY', 'MERGE']);
  });

  it('keeps the risk notice from the server', () => {
    const state = mapAutoExecuteState({
      risk_notice: '开启后会自动应用。',
    });
    expect(state.riskNotice).toBe('开启后会自动应用。');
  });

  it('maps per-rule risk text', () => {
    const state = mapAutoExecuteState({
      rule_risk: { MERGE: '会合并记忆', SUMMARY: 42 },
    });
    expect(state.ruleRisk.MERGE).toBe('会合并记忆');
    // 非字符串值丢弃，避免界面渲染出 [object Object]
    expect(state.ruleRisk.SUMMARY).toBeUndefined();
  });

  it('maps the last run result', () => {
    const state = mapAutoExecuteState({
      last_run_at: '2026-11-19T10:00:00Z',
      last_result: {
        attempted: 3,
        approved: 2,
        approved_ids: ['a', 'b'],
        skipped: [{ id: 'c', rule: 'SUMMARY', code: 'jmr_proposal_expired' }],
      },
    });
    expect(state.lastRunAt).toBe('2026-11-19T10:00:00Z');
    expect(state.lastResult?.attempted).toBe(3);
    expect(state.lastResult?.approved).toBe(2);
    expect(state.lastResult?.skipped).toHaveLength(1);
  });

  it('ignores a malformed last run result', () => {
    const state = mapAutoExecuteState({ last_result: 'nope' });
    expect(state.lastResult).toBeNull();
  });
});

describe('JMR auto-execute · run result', () => {
  it('maps a successful run', () => {
    const result = mapAutoRunResult({
      ran: true,
      attempted: 2,
      approved: 1,
      skipped: [{ id: 'x', rule: 'SUMMARY', code: 'source_changed' }],
      message: '已处理 2 条',
    });
    expect(result.ran).toBe(true);
    expect(result.attempted).toBe(2);
    expect(result.approved).toBe(1);
    expect(result.skipped).toHaveLength(1);
  });

  it('treats a missing ran flag as not run', () => {
    expect(mapAutoRunResult({}).ran).toBe(false);
  });

  it('filters malformed skip entries', () => {
    const result = mapAutoRunResult({
      skipped: [{ id: 'ok', rule: 'SUMMARY', code: 'x' }, {}, null, 'nope'],
    });
    expect(result.skipped).toHaveLength(1);
    expect(result.skipped[0]?.id).toBe('ok');
  });
});

describe('JMR auto-execute · labels', () => {
  it('has a human label for every rule', () => {
    for (const rule of ALL_AUTO_RULES) {
      expect(RULE_LABELS[rule]).toBeTruthy();
    }
  });
});
