import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

type GroupedSectionProps = {
  title?: string;
  footer?: string;
  children: ReactNode;
};

export function GroupedSection({
  title,
  footer,
  children,
}: GroupedSectionProps) {
  const theme = useColorTheme();
  const items = Array.isArray(children) ? children : [children];

  return (
    <View style={styles.section}>
      {title !== undefined ? (
        <Text
          style={[styles.title, { color: theme.colors.textSecondary }]}
        >
          {title}
        </Text>
      ) : null}
      <View
        style={[
          styles.cardShadow,
          {
            backgroundColor: theme.colors.card,
            borderColor: theme.colors.cardBorder,
            borderRadius: theme.radii.card,
          },
          theme.cardShadow,
        ]}
      >
        <View style={styles.cardInner}>
          {items.map((item, index) => (
            <View key={index}>
              {index > 0 ? (
                <View
                  style={[
                    styles.separator,
                    { backgroundColor: theme.colors.separator },
                  ]}
                />
              ) : null}
              {item}
            </View>
          ))}
        </View>
      </View>
      {footer !== undefined ? (
        <Text style={[styles.footer, { color: theme.colors.textTertiary }]}>
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: spacing.sm,
  },
  title: {
    ...typography.footnote,
    marginLeft: spacing.lg,
    textTransform: 'uppercase',
  },
  cardShadow: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  cardInner: {
    borderRadius: radii.card,
    overflow: 'hidden',
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: spacing.lg,
  },
  footer: {
    ...typography.footnote,
    marginHorizontal: spacing.lg,
  },
});