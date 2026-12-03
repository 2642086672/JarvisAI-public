import { useEffect, useState } from 'react';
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/ui';
import { MEMORY_CATEGORIES } from '@/constants/memory';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { MemoryCategory, MemoryDraft, MemoryEntry } from '@/types/memory';

type MemoryEditorModalProps = {
  visible: boolean;
  initial: MemoryEntry | null;
  onClose: () => void;
  onSave: (draft: MemoryDraft) => void;
};

export function MemoryEditorModal({
  visible,
  initial,
  onClose,
  onSave,
}: MemoryEditorModalProps) {
  const theme = useColorTheme();
  const insets = useSafeAreaInsets();
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('other');

  useEffect(() => {
    if (!visible) {
      return;
    }

    setContent(initial?.content ?? '');
    setCategory(initial?.category ?? 'other');
  }, [initial, visible]);

  const canSave = content.trim().length > 0;

  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      transparent
      visible={visible}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.flex}
      >
        <Pressable
          accessibilityLabel="关闭记忆编辑"
          accessibilityRole="button"
          onPress={onClose}
          style={[styles.backdrop, { backgroundColor: theme.colors.overlay }]}
        >
          <View style={styles.backdropFill} />
        </Pressable>

        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.colors.bgElevated,
              paddingBottom: insets.bottom + spacing.lg,
            },
          ]}
        >
          <View style={styles.sheetHeader}>
            <Text style={[styles.title, { color: theme.colors.text }]}>
              {initial === null ? '新建记忆' : '编辑记忆'}
            </Text>
            <Pressable
              accessibilityLabel="取消"
              accessibilityRole="button"
              onPress={onClose}
              style={({ pressed }) => [
                styles.cancelButton,
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[styles.cancelText, { color: theme.colors.accent }]}
              >
                取消
              </Text>
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={styles.form}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text
              style={[styles.label, { color: theme.colors.textSecondary }]}
            >
              内容
            </Text>
            <TextInput
              accessibilityLabel="记忆内容"
              autoFocus={initial === null}
              maxLength={2000}
              multiline
              onChangeText={setContent}
              placeholder="例如：我偏好简洁直接的沟通方式"
              placeholderTextColor={theme.colors.textTertiary}
              style={[
                styles.input,
                {
                  backgroundColor: theme.colors.controlBg,
                  color: theme.colors.text,
                },
              ]}
              textAlignVertical="top"
              value={content}
            />

            <Text
              style={[styles.label, { color: theme.colors.textSecondary }]}
            >
              分类
            </Text>
            <View style={styles.categories}>
              {MEMORY_CATEGORIES.map((option) => {
                const selected = option.value === category;
                return (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    key={option.value}
                    onPress={() => setCategory(option.value)}
                    style={({ pressed }) => [
                      styles.category,
                      {
                        backgroundColor: selected
                          ? theme.colors.accent
                          : theme.colors.controlBg,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.categoryText,
                        {
                          color: selected
                            ? theme.colors.userBubbleText
                            : theme.colors.textSecondary,
                        },
                      ]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Button
              disabled={!canSave}
              onPress={() => {
                if (!canSave) {
                  return;
                }
                onSave({ content: content.trim(), category });
              }}
              style={styles.save}
              title={initial === null ? '保存记忆' : '保存修改'}
            />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  backdropFill: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: radii.large,
    borderTopRightRadius: radii.large,
    maxHeight: '88%',
    paddingTop: spacing.lg,
  },
  sheetHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    paddingHorizontal: spacing.page,
    paddingBottom: spacing.sm,
  },
  title: {
    ...typography.title2,
    fontWeight: '700',
  },
  cancelButton: {
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 'auto',
    minHeight: 44,
    paddingHorizontal: spacing.sm,
  },
  cancelText: {
    ...typography.body,
    fontWeight: '600',
  },
  form: {
    gap: spacing.sm,
    paddingHorizontal: spacing.page,
    paddingTop: spacing.sm,
  },
  label: {
    ...typography.footnote,
    marginLeft: spacing.xs,
  },
  input: {
    ...typography.body,
    borderRadius: radii.medium,
    minHeight: 120,
    padding: spacing.md,
  },
  categories: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  category: {
    borderRadius: 16,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  categoryText: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  save: {
    marginTop: spacing.md,
  },
  pressed: {
    opacity: 0.6,
  },
});
