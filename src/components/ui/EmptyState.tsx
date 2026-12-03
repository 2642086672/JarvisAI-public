import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { Button } from '@/components/ui/Button';

export type SymbolName = ComponentProps<typeof SymbolView>['name'];

type EmptyStateProps = {
  title: string;
  description: string;
  icon?: SymbolName;
  actionLabel?: string;
  onAction?: () => void;
};

export function EmptyState({
  title,
  description,
  icon = 'sparkles',
  actionLabel,
  onAction,
}: EmptyStateProps) {
  const theme = useColorTheme();

  return (
    <View style={styles.container}>
      <SymbolView
        fallback={
          <Text style={[styles.fallback, { color: theme.colors.textTertiary }]}>
            ○
          </Text>
        }
        name={icon}
        size={40}
        tintColor={theme.colors.textTertiary}
      />
      <Text style={[styles.title, { color: theme.colors.text }]}>{title}</Text>
      <Text style={[styles.description, { color: theme.colors.textSecondary }]}>
        {description}
      </Text>
      {actionLabel !== undefined && onAction !== undefined ? (
        <Button
          onPress={onAction}
          style={styles.action}
          title={actionLabel}
          variant="secondary"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    flex: 1,
    gap: spacing.sm,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxxl,
  },
  fallback: {
    fontSize: 36,
    lineHeight: 44,
  },
  title: {
    ...typography.title2,
    fontWeight: '600',
    marginTop: spacing.sm,
    textAlign: 'center',
  },
  description: {
    ...typography.body,
    textAlign: 'center',
  },
  action: {
    marginTop: spacing.md,
    minWidth: 180,
  },
});
