import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/ui';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

type Props = {
  visible: boolean;
  initialContent: string;
  saving: boolean;
  onClose: () => void;
  onSave: (content: string) => void;
};

/** JME memory editor. Save goes through the JW-03 modification request flow. */
export function JmeMemoryEditModal({
  visible,
  initialContent,
  saving,
  onClose,
  onSave,
}: Props) {
  const theme = useColorTheme();
  const insets = useSafeAreaInsets();
  const [content, setContent] = useState(initialContent);

  useEffect(() => {
    if (visible) {
      setContent(initialContent);
    }
  }, [initialContent, visible]);

  const canSave = content.trim().length > 0 && content.trim() !== initialContent;

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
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
          <View style={styles.header}>
            <Text style={[styles.title, { color: theme.colors.text }]}>编辑记忆</Text>
            <Pressable onPress={onClose} style={styles.cancel}>
              <Text style={[styles.cancelText, { color: theme.colors.accent }]}>取消</Text>
            </Pressable>
          </View>
          <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>
            保存会创建一条受控修改申请并由服务端审批执行；不会直接改写权威记忆。
          </Text>
          <TextInput
            accessibilityLabel="记忆内容"
            autoFocus
            maxLength={2000}
            multiline
            onChangeText={setContent}
            placeholder="输入记忆内容"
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
          <Button
            disabled={!canSave || saving}
            onPress={() => onSave(content.trim())}
            style={styles.save}
            title={saving ? '保存中…' : '保存修改'}
          />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill },
  backdropFill: { flex: 1 },
  sheet: {
    borderTopLeftRadius: radii.large,
    borderTopRightRadius: radii.large,
    gap: spacing.sm,
    paddingHorizontal: spacing.page,
    paddingTop: spacing.lg,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    paddingBottom: spacing.sm,
  },
  title: { ...typography.title2, fontWeight: '700' },
  cancel: {
    marginLeft: 'auto',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  cancelText: { ...typography.body, fontWeight: '600' },
  hint: { ...typography.footnote },
  input: {
    ...typography.body,
    borderRadius: radii.medium,
    minHeight: 120,
    padding: spacing.md,
  },
  save: { marginTop: spacing.md },
});
