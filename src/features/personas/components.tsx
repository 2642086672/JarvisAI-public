import type { ReactNode } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

type PersonaTextFieldProps = {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  hint?: string;
  multiline?: boolean;
  maxLength?: number;
};

export function PersonaTextField({
  label,
  value,
  onChangeText,
  placeholder,
  hint,
  multiline = false,
  maxLength,
}: PersonaTextFieldProps) {
  const theme = useColorTheme();
  return (
    <View style={styles.fieldRow}>
      <Text
        maxFontSizeMultiplier={1.4}
        style={[styles.label, { color: theme.colors.textSecondary }]}
      >
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize={multiline ? 'sentences' : 'none'}
        autoCorrect={multiline}
        maxLength={maxLength}
        multiline={multiline}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.textTertiary}
        style={[
          styles.input,
          multiline && styles.inputMultiline,
          { color: theme.colors.text },
        ]}
        textAlignVertical={multiline ? 'top' : 'center'}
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

export function PersonaAvatar({ value, name }: { value: string | null; name: string }) {
  const theme = useColorTheme();
  const display = value !== null && value.trim().length > 0
    ? value.trim()
    : (name.trim().charAt(0) || 'J');
  return (
    <View
      accessibilityLabel={`人格图标 ${display}`}
      style={[styles.avatar, { backgroundColor: theme.colors.bgSecondary }]}
    >
      <Text
        maxFontSizeMultiplier={1.4}
        style={[styles.avatarText, { color: theme.colors.text }]}
      >
        {display}
      </Text>
    </View>
  );
}

export function PersonaFormRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const theme = useColorTheme();
  return (
    <View style={styles.fieldRow}>
      <Text
        maxFontSizeMultiplier={1.4}
        style={[styles.label, { color: theme.colors.textSecondary }]}
      >
        {label}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  fieldRow: {
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  label: {
    ...typography.footnote,
    textTransform: 'uppercase',
  },
  input: {
    borderRadius: radii.small,
    fontSize: typography.body.fontSize ?? 16,
    minHeight: 40,
  },
  inputMultiline: {
    minHeight: 84,
  },
  hint: {
    ...typography.footnote,
  },
  avatar: {
    alignItems: 'center',
    borderRadius: 22,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  avatarText: {
    ...typography.body,
    fontWeight: '600',
  },
});
