import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { GroupedSection, Row, Button } from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import {
  ALL_AUTO_RULES,
  RULE_LABELS,
  mapAutoExecuteState,
  mapAutoRunResult,
  type JmrAutoExecuteState,
  type JmrAutoRule,
  type JmrAutoRunResult,
} from '@/services/jmr/jmrAutoExecute';
import { getJmeRuntime } from '@/services/jme/jmeProvider';
import { logger } from '@/utils/logger';

/**
 * JMR 自动执行开关（R3）。
 *
 * 由负责人决定是否让某几类整理建议自动生效。默认关闭。
 *
 * 开启流程刻意做成两步：先勾选类型，再确认风险。后端也要求
 * `acknowledge_risk: true`，所以绕过界面直接调接口同样需要显式确认。
 */

type LoadState = 'idle' | 'loading' | 'error';

export function JmrAutoExecuteSection() {
  const theme = useColorTheme();
  const [state, setState] = useState<JmrAutoExecuteState | null>(null);
  const [load, setLoad] = useState<LoadState>('idle');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<readonly JmrAutoRule[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [lastRun, setLastRun] = useState<JmrAutoRunResult | null>(null);

  const call = useCallback(
    async <T,>(
      action: (
        client: NonNullable<ReturnType<typeof getJmeRuntime>>['client'],
        token: string,
      ) => Promise<T>,
    ): Promise<T | null> => {
      const runtime = getJmeRuntime();
      if (runtime === null) {
        setNote('JME 未启用或未配置。');
        return null;
      }
      const token = await runtime.tokenStore.readJmeToken();
      if (token === null) {
        setNote('缺少 JME API Token，请先填写。');
        return null;
      }
      return action(runtime.client, token);
    },
    [],
  );

  const refresh = useCallback(async () => {
    setLoad('loading');
    try {
      const data = await call(async (client, token) =>
        client.getJmrAutoExecute(token),
      );
      if (data === null) {
        setLoad('error');
        return;
      }
      const mapped = mapAutoExecuteState(data);
      setState(mapped);
      setSelected(mapped.rules);
      setLoad('idle');
    } catch (error) {
      logger.warn('jmr auto-execute read failed', {
        code: error instanceof Error ? error.name : 'unknown',
      });
      setLoad('error');
    }
  }, [call]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const toggleRule = (rule: JmrAutoRule) => {
    setSelected((current) =>
      current.includes(rule)
        ? current.filter((item) => item !== rule)
        : [...current, rule],
    );
  };

  const confirmEnable = () => {
    if (selected.length === 0) {
      setNote('至少选择一类允许自动执行的建议。');
      return;
    }
    Alert.alert(
      '开启自动执行？',
      [
        '开启后，所选类型的整理建议会被自动应用到记忆，不再逐条询问你。',
        '',
        '仍然保留的保护：来源重校验、敏感信息拦截、审计留痕。',
        '',
        `本次允许：${selected.map((rule) => RULE_LABELS[rule]).join('、')}`,
        '',
        '自动执行记录会标记为「负责人授权的自动化」，不会被当作人工批准。',
      ].join('\n'),
      [
        { text: '取消', style: 'cancel' },
        {
          text: '确认开启',
          style: 'destructive',
          onPress: () => void enable(),
        },
      ],
    );
  };

  const enable = async () => {
    if (busy) {
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      const data = await call(async (client, token) =>
        client.setJmrAutoExecute(token, {
          rules: selected,
          acknowledgeRisk: true,
        }),
      );
      if (data === null) {
        return;
      }
      const mapped = mapAutoExecuteState(data);
      setState(mapped);
      setSelected(mapped.rules);
      setNote(
        mapped.enabled
          ? '已开启自动执行。'
          : mapped.riskNotice || '开启未生效，请重试。',
      );
    } catch (error) {
      logger.warn('jmr auto-execute enable failed', {
        code: error instanceof Error ? error.name : 'unknown',
      });
      setNote('开启失败，请稍后重试。');
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    if (busy) {
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      const data = await call(async (client, token) =>
        client.disableJmrAutoExecute(token),
      );
      if (data === null) {
        return;
      }
      const mapped = mapAutoExecuteState(data);
      setState(mapped);
      setSelected(mapped.rules);
      setNote('已关闭自动执行。');
    } catch (error) {
      logger.warn('jmr auto-execute disable failed', {
        code: error instanceof Error ? error.name : 'unknown',
      });
      setNote('关闭失败，请稍后重试。');
    } finally {
      setBusy(false);
    }
  };

  const runNow = async () => {
    if (busy) {
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      const data = await call(async (client, token) =>
        client.runJmrAutoExecute(token),
      );
      if (data === null) {
        return;
      }
      const result = mapAutoRunResult(data);
      setLastRun(result);
      setNote(result.message);
      await refresh();
    } catch (error) {
      logger.warn('jmr auto-execute run failed', {
        code: error instanceof Error ? error.name : 'unknown',
      });
      setNote('执行失败，请稍后重试。');
    } finally {
      setBusy(false);
    }
  };

  const enabled = state?.enabled === true;
  const changed =
    state !== null &&
    (selected.length !== state.rules.length ||
      selected.some((rule) => !state.rules.includes(rule)));

  return (
    <GroupedSection
      footer="自动执行只对你在上面勾选的类型生效，且仍然走官方审核服务：来源重校验、TTL、敏感信息拦截、审计一个都不会跳过。开启记录会被标记为「负责人授权的自动化」，不会伪装成人工批准。"
      title="JMR 自动执行"
    >
      {load === 'loading' && state === null ? (
        <View style={styles.loading}>
          <ActivityIndicator color={theme.colors.accent} />
          <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>
            正在读取设置…
          </Text>
        </View>
      ) : null}

      {load === 'error' && state === null ? (
        <Row onPress={() => void refresh()} title="读取失败，点此重试" value="重试" />
      ) : null}

      {state !== null ? (
        <>
          <Row
            right={
              <Switch
                accessibilityLabel="启用 JMR 自动执行"
                disabled={busy}
                onValueChange={(value) => {
                  if (value) {
                    confirmEnable();
                  } else {
                    void disable();
                  }
                }}
                value={enabled}
              />
            }
            title="自动执行所选类型"
            value={enabled ? '已开启' : '未授权'}
          />

          <View style={styles.rules}>
            <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
              允许自动执行的类型
            </Text>
            {ALL_AUTO_RULES.map((rule) => (
              <Row
                key={rule}
                right={
                  <Switch
                    accessibilityLabel={`允许自动执行${RULE_LABELS[rule]}`}
                    disabled={busy}
                    onValueChange={() => toggleRule(rule)}
                    value={selected.includes(rule)}
                  />
                }
                subtitle={state.ruleRisk[rule]}
                title={RULE_LABELS[rule]}
              />
            ))}
            <Text style={[styles.hint, { color: theme.colors.textTertiary }]}>
              {state.ruleRisk.MERGE ?? ''} 单次最多处理 {state.maxBatch} 条。
            </Text>
          </View>

          {changed ? (
            <View style={styles.actions}>
              <Button
                disabled={busy}
                onPress={() => void enable()}
                title={enabled ? '保存并重新确认风险' : '保存选择'}
              />
            </View>
          ) : null}

          {enabled ? (
            <View style={styles.actions}>
              <Button
                disabled={busy}
                onPress={() => void runNow()}
                title={busy ? '执行中…' : '立即执行一次'}
              />
            </View>
          ) : null}

          {note !== null ? (
            <Text
              style={[styles.hint, { color: theme.colors.textSecondary }]}
              testID="jmr-auto-execute-note"
            >
              {note}
            </Text>
          ) : null}

          {lastRun !== null && lastRun.skipped.length > 0 ? (
            <Text style={[styles.hint, { color: theme.colors.warning }]}>
              跳过 {lastRun.skipped.length} 条（例如来源已变更或已过期）。
            </Text>
          ) : null}

          {state.lastRunAt !== null ? (
            <Text style={[styles.hint, { color: theme.colors.textTertiary }]}>
              上次执行：{state.lastRunAt}
            </Text>
          ) : null}
        </>
      ) : null}
    </GroupedSection>
  );
}

const styles = StyleSheet.create({
  loading: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  rules: {
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
  label: {
    ...typography.footnote,
    paddingHorizontal: spacing.lg,
  },
  hint: {
    ...typography.caption,
    paddingHorizontal: spacing.lg,
  },
  actions: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
  },
});
