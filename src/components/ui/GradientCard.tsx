import type { ReactNode } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { spacing } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

export type GradientCardProps = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** 内边距，默认 spacing.lg。 */
  padding?: number;
  testID?: string;
};

/**
 * 蓝紫渐变卡片，用于 Hero 大卡与渐变主按钮。
 * 子元素文字颜色由调用方使用 theme.colors.brandText 设置。
 */
export function GradientCard({
  children,
  style,
  padding = spacing.lg,
  testID,
}: GradientCardProps) {
  const theme = useColorTheme();

  return (
    <LinearGradient
      colors={[theme.colors.brandStart, theme.colors.brandEnd] as const}
      end={{ x: 1, y: 1 }}
      start={{ x: 0, y: 0 }}
      style={[
        styles.card,
        { borderRadius: theme.radii.card, padding },
        style,
      ]}
      testID={testID}
    >
      {children}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: 'hidden',
  },
});