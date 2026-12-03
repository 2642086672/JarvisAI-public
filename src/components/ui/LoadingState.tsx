import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

type LoadingStateProps = {
  label?: string;
};

export function LoadingState({ label = '加载中…' }: LoadingStateProps) {
  const theme = useColorTheme();

  return (
    <View
      accessibilityLabel={label}
      accessibilityRole="progressbar"
      style={styles.container}
    >
      <ActivityIndicator color={theme.colors.accent} size="large" />
      <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    flex: 1,
    gap: spacing.md,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  label: {
    ...typography.body,
    textAlign: 'center',
  },
});
