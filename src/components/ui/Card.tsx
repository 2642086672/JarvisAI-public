import type { ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { spacing } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

type CardProps = {
  children: ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  testID?: string;
};

export function Card({
  children,
  onPress,
  style,
  accessibilityLabel,
  testID,
}: CardProps) {
  const theme = useColorTheme();
  const cardStyle = [
    styles.card,
    {
      backgroundColor: theme.colors.card,
      borderColor: theme.colors.cardBorder,
      borderRadius: theme.radii.card,
    },
    theme.cardShadow,
    style,
  ];

  if (onPress !== undefined) {
    return (
      <Pressable
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [cardStyle, pressed && styles.pressed]}
        testID={testID}
      >
        {children}
      </Pressable>
    );
  }

  return (
    <View style={cardStyle} testID={testID}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.lg,
  },
  pressed: {
    opacity: 0.72,
  },
});