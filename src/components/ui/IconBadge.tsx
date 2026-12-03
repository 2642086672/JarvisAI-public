import { StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import type { ThemeColors } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { SymbolName } from './EmptyState';

export type IconTone = keyof ThemeColors['iconTones'];

export type IconBadgeProps = {
  icon: SymbolName;
  tone: IconTone;
  /** 圆形徽章直径，默认 36。 */
  size?: number;
  testID?: string;
};

/**
 * 彩色圆形图标徽章：柔和底色 + 单色 SF Symbol。
 * 颜色全部来自主题的 iconTones，亮/暗色自动适配。
 */
export function IconBadge({ icon, tone, size = 36, testID }: IconBadgeProps) {
  const theme = useColorTheme();
  const palette = theme.colors.iconTones[tone];
  const glyphSize = Math.round(size * 0.52);

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: palette.bg,
          borderRadius: size / 2,
          height: size,
          width: size,
        },
      ]}
      testID={testID}
    >
      <SymbolView
        fallback={
          <Text
            style={[
              styles.fallback,
              { color: palette.fg, fontSize: glyphSize, lineHeight: size },
            ]}
          >
            ●
          </Text>
        }
        name={icon}
        size={glyphSize}
        tintColor={palette.fg}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallback: {
    textAlign: 'center',
  },
});