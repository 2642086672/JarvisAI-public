import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Banner, Button, GroupedSection, Screen } from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { useAuthStore } from '@/stores/authStore';

export default function RegisterScreen() {
  const theme = useColorTheme();
  const register = useAuthStore((state) => state.register);
  const status = useAuthStore((state) => state.status);
  const error = useAuthStore((state) => state.error);
  const clearError = useAuthStore((state) => state.clearError);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const submit = async () => {
    clearError();
    setLocalError(null);
    if (name.trim().length === 0) {
      setLocalError('请填写昵称。');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setLocalError('邮箱格式不正确。');
      return;
    }
    if (password.length < 8) {
      setLocalError('密码至少 8 位。');
      return;
    }
    const ok = await register({
      name: name.trim(),
      email: email.trim(),
      password,
    });
    if (ok) {
      router.back();
    }
  };

  const shownError = localError ?? error;

  return (
    <Screen subtitle="创建账户后可在多设备间同步设置。" title="注册">
      {shownError !== null ? (
        <Banner message={shownError} variant="danger" />
      ) : null}
      <GroupedSection title="账户信息">
        <Field label="昵称" onChangeText={setName} placeholder="Jarvis" value={name} />
        <Field
          autoCapitalize="none"
          keyboardType="email-address"
          label="邮箱"
          onChangeText={setEmail}
          placeholder="you@example.com"
          value={email}
        />
        <Field
          label="密码"
          onChangeText={setPassword}
          placeholder="至少 8 位"
          secureTextEntry
          value={password}
        />
      </GroupedSection>
      <View style={styles.actions}>
        <Button
          disabled={status === 'loading'}
          onPress={submit}
          testID="register-submit"
          title={status === 'loading' ? '提交中…' : '注册'}
          variant="gradient"
        />
      </View>
      <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>
        当前账户服务尚未配置，提交将提示「服务未配置」，不会创建本地假账号。
      </Text>
    </Screen>
  );
}

type FieldProps = {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  secureTextEntry?: boolean;
  autoCapitalize?: 'none' | 'sentences';
  keyboardType?: 'default' | 'email-address';
};

function Field({ label, value, onChangeText, ...input }: FieldProps) {
  const theme = useColorTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: theme.colors.text }]}>{label}</Text>
      <TextInput
        autoCorrect={false}
        onChangeText={onChangeText}
        placeholderTextColor={theme.colors.textSecondary}
        style={[
          styles.input,
          { color: theme.colors.text, backgroundColor: theme.colors.bgSecondary },
        ]}
        value={value}
        {...input}
        autoCapitalize={input.autoCapitalize ?? 'sentences'}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  label: {
    ...typography.footnote,
    fontWeight: '600',
  },
  input: {
    ...typography.body,
    borderRadius: 10,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  actions: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  hint: {
    ...typography.footnote,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
});
