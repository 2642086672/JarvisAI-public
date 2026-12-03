import type { ReactNode } from 'react';
import {
  Platform,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

/**
 * Provider 表单基础控件。沿用应用的 Apple 分组列表风格：
 * 文本框直接替换 Row 行，不引入新的视觉语言。
 */

type FormTextFieldProps = {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  secure?: boolean;
  keyboardType?: 'default' | 'decimal-pad' | 'number-pad' | 'url';
  hint?: string;
};

export function FormTextField({
  label,
  value,
  onChangeText,
  placeholder,
  secure = false,
  keyboardType = 'default',
  hint,
}: FormTextFieldProps) {
  const theme = useColorTheme();
  return (
    <View style={styles.fieldRow}>
      <Text
        maxFontSizeMultiplier={1.4}
        style={[styles.fieldLabel, { color: theme.colors.textSecondary }]}
      >
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize={secure ? 'none' : undefined}
        autoCorrect={false}
        keyboardType={keyboardType}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.textTertiary}
        secureTextEntry={secure}
        style={[styles.input, { color: theme.colors.text }]}
        value={value}
      />
      {hint !== undefined ? (
        <Text
          maxFontSizeMultiplier={1.6}
          style={[styles.hint, { color: theme.colors.textTertiary }]}
        >
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

type SwitchRowProps = {
  label: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  hint?: string;
  right?: ReactNode;
};

export function SwitchRow({
  label,
  value,
  onValueChange,
  hint,
}: SwitchRowProps) {
  const theme = useColorTheme();
  return (
    <View style={styles.fieldRow}>
      <View style={styles.switchRow}>
        <Text
          maxFontSizeMultiplier={1.4}
          style={[styles.fieldTitle, { color: theme.colors.text }]}
        >
          {label}
        </Text>
        <Switch
          accessibilityLabel={label}
          onValueChange={onValueChange}
          value={value}
        />
      </View>
      {hint !== undefined ? (
        <Text
          maxFontSizeMultiplier={1.6}
          style={[styles.hint, { color: theme.colors.textTertiary }]}
        >
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fieldRow: {
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  fieldLabel: {
    ...typography.footnote,
    textTransform: 'uppercase',
  },
  fieldTitle: {
    ...typography.body,
    flexShrink: 1,
  },
  switchRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
    minHeight: 44,
  },
  input: {
    ...Platform.select({ default: {} }),
    borderRadius: radii.small,
    fontSize: typography.body.fontSize ?? 16,
    minHeight: 40,
  },
  hint: {
    ...typography.footnote,
  },
});
