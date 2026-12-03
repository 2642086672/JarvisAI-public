import { useEffect, useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { JmeProjectSummary } from '@/types/jme';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

/**
 * 与后端 `jme/app/core/project_scope.py` 的 `MAX_PROJECT_ID_LENGTH` 保持一致。
 * 后端只读，前端不得放宽。
 */
export const MAX_PROJECT_ID_LENGTH = 64;

/** 与后端 `normalize_project_id` 拒绝的控制字符集合一致。 */
const CONTROL_CHAR_PATTERN = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;

/** 手动输入项目标识的客户端校验。返回中文错误文案；通过时返回 null。 */
export function validateManualProjectId(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return '项目标识不能为空。';
  }
  if (trimmed.length > MAX_PROJECT_ID_LENGTH) {
    return `项目标识不能超过 ${MAX_PROJECT_ID_LENGTH} 个字符。`;
  }
  if (CONTROL_CHAR_PATTERN.test(trimmed)) {
    return '项目标识不能包含控制字符。';
  }
  return null;
}

/**
 * MCE-01B：项目选择面板。
 *
 * - 列表来自后端项目目录（含记忆数），直接展示服务端回退后的 display_name；
 * - 始终提供手动输入入口；
 * - 后端不可达时降级为「仅手动输入 / 取消关联」，不崩溃、不卡死；
 * - 提供「取消关联」切回通用模式。
 *
 * 选择结果通过 onSelect/onClear 回传，组件本身不写存储。
 */
export type ProjectPickerSheetProps = {
  visible: boolean;
  currentProjectId: string | null;
  currentProjectName: string | null;
  loading: boolean;
  offline: boolean;
  projects: readonly JmeProjectSummary[];
  error: string | null;
  onReload: () => void;
  onSelect: (project: {
    projectId: string;
    projectName: string | null;
  }) => void;
  onClear: () => void;
  onCancel: () => void;
};

export function ProjectPickerSheet({
  visible,
  currentProjectId,
  currentProjectName,
  loading,
  offline,
  projects,
  error,
  onReload,
  onSelect,
  onClear,
  onCancel,
}: ProjectPickerSheetProps) {
  const theme = useColorTheme();
  const [manualId, setManualId] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setManualId('');
      setManualError(null);
    }
  }, [visible]);

  const bound = currentProjectId !== null && currentProjectId.length > 0;
  const trimmedManualId = manualId.trim();

  const changeManualId = (value: string) => {
    setManualId(value);
    // 输入过程中只提示非空违规，空值等提交时再提示，避免一打开就报错。
    setManualError(
      value.trim().length === 0 ? null : validateManualProjectId(value),
    );
  };

  const submitManual = () => {
    const message = validateManualProjectId(manualId);
    if (message !== null) {
      setManualError(message);
      return;
    }
    onSelect({ projectId: trimmedManualId, projectName: null });
  };

  return (
    <Modal
      animationType="slide"
      onRequestClose={onCancel}
      testID="project-picker-modal"
      transparent
      visible={visible}
    >
      <SafeAreaView
        style={[styles.safeArea, { backgroundColor: theme.colors.overlay }]}
      >
        <View
          style={[
            styles.card,
            { backgroundColor: theme.colors.bgElevated },
          ]}
        >
          <View style={styles.header}>
            <Text maxFontSizeMultiplier={1.3} style={[styles.title, { color: theme.colors.text }]}>
              关联项目
            </Text>
            <Pressable
              accessibilityLabel="关闭项目选择"
              accessibilityRole="button"
              testID="project-picker-close"
              onPress={onCancel}
              style={styles.closeButton}
            >
              <Text style={[styles.closeText, { color: theme.colors.textSecondary }]}>
                ✕
              </Text>
            </Pressable>
          </View>

          {offline && !loading ? (
            <Text
              maxFontSizeMultiplier={1.3}
              testID="project-picker-offline-hint"
              style={[styles.hint, { color: theme.colors.warning }]}
            >
              后端不可用，仅支持手动输入或取消关联。
            </Text>
          ) : null}

          {error !== null && !offline ? (
            <Text
              maxFontSizeMultiplier={1.3}
              style={[styles.hint, { color: theme.colors.danger }]}
            >
              {error}
            </Text>
          ) : null}

          {bound ? (
            <View
              style={[
                styles.currentRow,
                { backgroundColor: theme.colors.bgSecondary },
              ]}
            >
              <Text
                maxFontSizeMultiplier={1.3}
                numberOfLines={1}
                style={[styles.currentText, { color: theme.colors.text }]}
              >
                当前项目：{currentProjectName ?? currentProjectId}
              </Text>
              <Pressable
                accessibilityLabel="取消关联，切回通用模式"
                accessibilityRole="button"
                testID="project-picker-clear"
                onPress={onClear}
              >
                <Text style={[styles.actionText, { color: theme.colors.accent }]}>
                  取消关联
                </Text>
              </Pressable>
            </View>
          ) : null}

          {loading ? (
            <Text
              maxFontSizeMultiplier={1.3}
              testID="project-picker-loading"
              style={[styles.hint, { color: theme.colors.textTertiary }]}
            >
              正在拉取项目…
            </Text>
          ) : null}

          <ScrollView
            keyboardShouldPersistTaps="handled"
            style={styles.list}
            testID="project-picker-list"
          >
            {projects.map((project) => (
              <Pressable
                accessibilityRole="button"
                key={project.project_id}
                testID={`project-option-${project.project_id}`}
                onPress={() =>
                  onSelect({
                    projectId: project.project_id,
                    projectName: project.display_name || null,
                  })
                }
                style={({ pressed }) => [
                  styles.row,
                  { borderBottomColor: theme.colors.separator },
                  pressed && styles.rowPressed,
                ]}
              >
                <Text
                  maxFontSizeMultiplier={1.3}
                  numberOfLines={1}
                  style={[styles.rowTitle, { color: theme.colors.text }]}
                >
                  {project.display_name || project.project_id}
                </Text>
                <Text
                  maxFontSizeMultiplier={1.3}
                  style={[styles.rowMeta, { color: theme.colors.textTertiary }]}
                >
                  {`${project.memory_count} 条记忆`}
                </Text>
              </Pressable>
            ))}
            {!loading && projects.length === 0 ? (
              <Text
                maxFontSizeMultiplier={1.3}
                style={[styles.hint, { color: theme.colors.textTertiary }]}
              >
                后端还没有项目，可手动输入标识创建。
              </Text>
            ) : null}
          </ScrollView>

          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            keyboardVerticalOffset={0}
            testID="project-picker-keyboard-avoid"
          >
            <View
              style={[
                styles.manualRow,
                { borderColor: theme.colors.separator },
              ]}
            >
              <TextInput
                accessibilityLabel="手动输入项目标识"
                onChangeText={changeManualId}
                placeholder="手动输入项目标识"
                placeholderTextColor={theme.colors.textTertiary}
                testID="project-manual-input"
                value={manualId}
                style={[styles.input, { color: theme.colors.text }]}
              />
              <Pressable
                accessibilityLabel="绑定手动输入的项目"
                accessibilityRole="button"
                testID="project-manual-submit"
                onPress={submitManual}
                style={[
                  styles.manualSubmit,
                  {
                    backgroundColor:
                      trimmedManualId.length === 0
                        ? theme.colors.controlBg
                        : theme.colors.accent,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.manualSubmitText,
                    {
                      color:
                        trimmedManualId.length === 0
                          ? theme.colors.textTertiary
                          : theme.colors.userBubbleText,
                    },
                  ]}
                >
                  绑定
                </Text>
              </Pressable>
            </View>

            {manualError !== null ? (
              <Text
                maxFontSizeMultiplier={1.3}
                testID="project-manual-error"
                style={[styles.errorText, { color: theme.colors.danger }]}
              >
                {manualError}
              </Text>
            ) : null}
          </KeyboardAvoidingView>

          <Pressable
            accessibilityLabel="重新拉取项目列表"
            accessibilityRole="button"
            testID="project-picker-reload"
            onPress={onReload}
            style={styles.reloadRow}
          >
            <Text style={[styles.actionText, { color: theme.colors.accent }]}>
              重新拉取列表
            </Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  actionText: {
    ...typography.caption,
    fontWeight: '600',
  },
  card: {
    borderRadius: radii.large,
    flex: 1,
    marginHorizontal: spacing.md,
    marginVertical: spacing.xl,
    maxWidth: 560,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    width: '100%',
  },
  closeButton: {
    alignItems: 'center',
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  closeText: {
    ...typography.body,
  },
  errorText: {
    ...typography.caption,
    marginBottom: spacing.sm,
  },
  currentRow: {
    alignItems: 'center',
    borderRadius: radii.medium,
    flexDirection: 'row',
    gap: spacing.md,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  currentText: {
    ...typography.caption,
    flex: 1,
    fontWeight: '600',
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  hint: {
    ...typography.caption,
    marginBottom: spacing.sm,
  },
  input: {
    ...typography.body,
    backgroundColor: 'transparent',
    flex: 1,
    minHeight: 44,
    paddingVertical: spacing.sm,
  },
  list: {
    flexGrow: 0,
    flexShrink: 1,
  },
  manualRow: {
    alignItems: 'center',
    borderRadius: radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
    paddingHorizontal: spacing.md,
  },
  manualSubmit: {
    borderRadius: radii.small,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  manualSubmitText: {
    ...typography.caption,
    fontWeight: '600',
  },
  reloadRow: {
    alignItems: 'center',
    minHeight: 40,
    justifyContent: 'center',
  },
  row: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  rowPressed: {
    opacity: 0.7,
  },
  rowMeta: {
    ...typography.caption,
  },
  rowTitle: {
    ...typography.body,
    flex: 1,
    fontWeight: '500',
  },
  safeArea: {
    backgroundColor: 'rgba(0,0,0,0.45)',
    flex: 1,
    justifyContent: 'center',
  },
  title: {
    ...typography.title2,
    fontWeight: '700',
  },
});
