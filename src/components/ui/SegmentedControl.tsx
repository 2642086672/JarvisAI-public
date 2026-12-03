import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

export type SegmentedControlOption<T extends string> = {
  label: string;
  value: T;
};

export type SegmentedControlAppearance = 'pill' | 'underline';

type SegmentedControlProps<T extends string> = {
  options: readonly SegmentedControlOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** pill：胶囊选中块；underline：下划线选中态（用于分类 Tab）。 */
  appearance?: SegmentedControlAppearance;
};

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  appearance = 'pill',
}: SegmentedControlProps<T>) {
  const theme = useColorTheme();

  if (appearance === 'underline') {
    return (
      <ScrollView
        accessibilityRole="tablist"
        contentContainerStyle={styles.underlineContent}
        horizontal
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
      >
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected }}
              key={option.value}
              onPress={() => onChange(option.value)}
              style={[
                styles.underlineSegment,
                {
                  borderBottomColor: selected
                    ? theme.colors.accent
                    : 'transparent',
                },
              ]}
            >
              <Text
                maxFontSizeMultiplier={1.4}
                style={[
                  styles.label,
                  {
                    color: selected
                      ? theme.colors.accent
                      : theme.colors.textSecondary,
                    fontWeight: selected ? '600' : '400',
                  },
                ]}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    );
  }

  return (
    <View
      accessibilityRole="tablist"
      style={[styles.container, { backgroundColor: theme.colors.bgSecondary }]}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected }}
            key={option.value}
            onPress={() => onChange(option.value)}
            style={[
              styles.segment,
              selected && { backgroundColor: theme.colors.controlSelectedBg },
            ]}
          >
            <Text
              maxFontSizeMultiplier={1.4}
              style={[
                styles.label,
                {
                  color: selected
                    ? theme.colors.text
                    : theme.colors.textSecondary,
                  fontWeight: selected ? '600' : '400',
                },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: radii.small,
    flexDirection: 'row',
    gap: 2,
    padding: 2,
  },
  segment: {
    alignItems: 'center',
    borderRadius: radii.small - 2,
    flex: 1,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  underlineContent: {
    gap: spacing.md,
    paddingRight: spacing.page,
  },
  underlineSegment: {
    alignItems: 'center',
    borderBottomWidth: 2,
    justifyContent: 'center',
    minHeight: 40,
    paddingBottom: spacing.sm,
    paddingHorizontal: spacing.xs,
    paddingTop: spacing.sm,
  },
  label: {
    ...typography.subheadline,
    textAlign: 'center',
  },
});