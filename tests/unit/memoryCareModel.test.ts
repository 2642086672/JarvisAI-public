import { describe, expect, it } from '@jest/globals';
import {
  approvalCopy,
  buildCareCounts,
  buildCareHistory,
  buildMaintenanceRows,
  parseSnapshot,
  proposalExplanation,
  relativeTime,
  shortProposalId,
} from '@/features/jmr/memoryCareModel';
import type { JmeGovernanceSummary } from '@/types/jme';
import type { JmrProposal } from '@/types/jmr';

const GOVERNANCE: JmeGovernanceSummary = {
  active: 10,
  archived: 2,
  merged: 3,
  deleted: 1,
  auto_written: 4,
  pending_sensitive: 1,
  pending_conflicts: 0,
  expiring: 0,
  expired_pending: 0,
  recent_events: [
    {
      memory_id: 'm1',
      action: 'CREATE',
      created_at: '2026-11-18T05:00:00Z',
      engine: 'auto-memory',
    },
    {
      memory_id: 'm2',
      action: 'CREATE',
      created_at: '2026-11-18T04:00:00Z',
      engine: 'import',
    },
    {
      memory_id: 'm3',
      action: 'AUTO_UPDATE',
      created_at: '2026-11-18T03:00:00Z',
      engine: 'auto_governance',
    },
    {
      memory_id: 'm4',
      action: 'AUTO_MERGE_CONFIRM',
      created_at: '2026-11-18T02:00:00Z',
      engine: 'auto_governance',
    },
    {
      memory_id: 'm5',
      action: 'AUTO_MERGE_SOURCE',
      created_at: '2026-11-18T02:00:00Z',
      engine: 'auto_governance',
    },
    {
      memory_id: 'm6',
      action: 'AUTO_EXPIRE',
      created_at: '2026-11-18T01:00:00Z',
      engine: 'auto_governance',
    },
  ],
};

function proposal(overrides: Partial<JmrProposal> = {}): JmrProposal {
  return {
    proposal_id: 'jmr-CONFLICT-abcdef1234567890',
    rule: 'CONFLICT',
    status: 'PENDING',
    source_table: 'memory_corrections',
    source_memory_ids: ['m1', 'm2'],
    lineage: [],
    task_id: 't1',
    run_id: 'r1',
    algorithm_version: 'jmr-v1',
    projection_digest: 'd',
    confidence: 0.55,
    claim_type: 'FACT',
    sensitivity: null,
    conflict_class: 'WORDING_DIFF',
    generation: 1,
    evidence: [],
    source_fingerprint: 'f',
    source_watermark: 'w',
    created_at: '2026-11-17T00:00:00Z',
    expires_at: '2026-12-17T00:00:00Z',
    review: { status: 'PENDING', authoritative: false, source: 'stored_snapshot' },
    corrupt_reason: null,
    ...overrides,
  };
}

describe('memoryCareModel', () => {
  it('counts only real recent events and ignores non-auto creates', () => {
    const counts = buildCareCounts(GOVERNANCE);

    expect(counts.activeMemories).toBe(10);
    expect(counts.autoSaved).toBe(4);
    expect(counts.merged).toBe(3);
    expect(counts.recentAutoSaved).toBe(1);
    expect(counts.recentAutoUpdated).toBe(1);
    expect(counts.recentAutoMerged).toBe(1);
    expect(counts.recentAutoExpired).toBe(1);
    expect(counts.lastGovernanceAt).toBe('2026-11-18T05:00:00Z');
  });

  it('returns no numbers when governance was not loaded', () => {
    const counts = buildCareCounts(null);

    expect(counts.activeMemories).toBeNull();
    expect(counts.autoSaved).toBeNull();
    expect(counts.lastGovernanceAt).toBeNull();
  });

  it('never reports maintenance as normal when JME is disconnected', () => {
    const rows = buildMaintenanceRows({
      jmeEnabled: false,
      governance: null,
      jmrPhase: 'disabled',
      jmrConnected: false,
      jmrAutomaticExecutionAuthorized: null,
      jmrBreakerTripped: null,
      jmrSchemaInstalled: null,
      counts: buildCareCounts(null),
    });

    expect(rows.find((row) => row.key === 'auto-save')?.value).toBe('未启用');
    expect(rows.find((row) => row.key === 'jmr')?.value).toBe('JME 未启用');
    expect(rows.every((row) => row.tone !== 'ok')).toBe(true);
  });

  it('flags an unexpected automatic execution authorization', () => {
    const rows = buildMaintenanceRows({
      jmeEnabled: true,
      governance: GOVERNANCE,
      jmrPhase: 'ready',
      jmrConnected: true,
      jmrAutomaticExecutionAuthorized: true,
      jmrBreakerTripped: false,
      jmrSchemaInstalled: true,
      counts: buildCareCounts(GOVERNANCE),
    });

    const jmr = rows.find((row) => row.key === 'jmr');
    expect(jmr?.tone).toBe('danger');
    expect(jmr?.value).toBe('自动执行已授权');
  });

  it('builds history with explicit time semantics and skips pending/source rows', () => {
    const history = buildCareHistory(GOVERNANCE, [
      proposal({ proposal_id: 'p-approved', status: 'APPROVED' }),
      proposal({ proposal_id: 'p-rejected', status: 'REJECTED' }),
      proposal({ proposal_id: 'p-void', status: 'VOID' }),
      proposal({ proposal_id: 'p-pending', status: 'PENDING' }),
    ]);

    const titles = history.map((item) => item.title);
    expect(titles).toContain('自动保存了一条记忆');
    expect(titles).toContain('自动更新了一条记忆');
    expect(titles).toContain('自动合并了一组重复记忆');
    expect(titles).toContain('归档了一条过期记忆');
    expect(titles).toContain('确认了一条记忆差异');
    expect(titles).toContain('忽略了一条记忆建议');
    expect(titles).toContain('一条记忆建议已失效');
    expect(titles).not.toContain('自动合并来源');
    // 提案历史没有处理时间，必须标明“创建于”。
    const reviewed = history.find((item) => item.title === '确认了一条记忆差异');
    expect(reviewed?.timeLabel).toBe('创建于');
  });

  it('explains each rule in user language', () => {
    expect(proposalExplanation(proposal())).toMatch(/表述不完全一样/);
    expect(
      proposalExplanation(proposal({ rule: 'MERGE', conflict_class: null })),
    ).toMatch(/建议合并/);
    expect(
      proposalExplanation(proposal({ rule: 'SUMMARY', conflict_class: null })),
    ).toMatch(/总结建议/);
    expect(
      proposalExplanation(proposal({ rule: 'STATUS_CHANGE', conflict_class: null })),
    ).toMatch(/状态已经变化/);
  });

  it('labels approval effects per rule', () => {
    const conflict = approvalCopy(proposal());
    expect(conflict.approveLabel).toBe('保留现状，结束检查');
    expect(conflict.approveImpact).toMatch(/不改写任何记忆/);

    const merge = approvalCopy(proposal({ rule: 'MERGE', conflict_class: null }));
    expect(merge.approveLabel).toBe('确认合并');
    expect(merge.rejectLabel).toBe('不合并');
    expect(merge.rejectConfirmTitle).toBe('不合并这些记忆？');

    const summary = approvalCopy(
      proposal({ rule: 'SUMMARY', conflict_class: null }),
    );
    expect(summary.approveLabel).toBe('采纳这条总结');
    expect(summary.approveImpact).toMatch(/反思记忆/);
  });

  it('parses real snapshots and rejects malformed ones', () => {
    expect(
      parseSnapshot(
        '{"content":"旧内容","created_at":"2026-11-10T00:00:00Z","memory_id":"m1","status":"ACTIVE"}',
      ),
    ).toEqual({
      memoryId: 'm1',
      content: '旧内容',
      createdAt: '2026-11-10T00:00:00Z',
      status: 'ACTIVE',
    });
    expect(parseSnapshot('not-json')).toBeNull();
    expect(parseSnapshot('{"content":""}')).toBeNull();
    expect(parseSnapshot(null)).toBeNull();
  });

  it('formats relative times without future claims', () => {
    const now = Date.parse('2026-11-18T12:00:00Z');
    expect(relativeTime('2026-11-18T11:59:40Z', now)).toBe('刚刚');
    expect(relativeTime('2026-11-18T11:30:00Z', now)).toBe('30 分钟前');
    expect(relativeTime('2026-11-18T09:00:00Z', now)).toBe('3 小时前');
    expect(relativeTime('2026-11-15T12:00:00Z', now)).toBe('3 天前');
    expect(relativeTime(null, now)).toBe('暂无记录');
    expect(relativeTime('not-a-date', now)).toBe('时间未知');
  });

  it('keeps same-prefix proposal ids distinguishable', () => {
    expect(shortProposalId('jmr-CONFLICT-abcdef1234567890')).toBe('abcdef1234…');
    expect(shortProposalId('short-id')).toBe('short-id');
  });
});
