import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { radii, spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'gradient';

type ButtonProps = {
  title: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled = false,
  style,
  testID,
}: ButtonProps) {
  const theme = useColorTheme();
  const isDisabled = disabled || onPress === undefined;
  const isGradient = variant === 'gradient' && !isDisabled;

  const backgroundColor = isDisabled
    ? theme.colors.controlBg
    : variant === 'gradient'
      ? 'transparent'
      : variant === 'primary'
        ? theme.colors.primaryFill
        : variant === 'danger'
          ? theme.colors.danger
          : theme.colors.bgSecondary;
  const textColor = isDisabled
    ? theme.colors.textTertiary
    : variant === 'secondary'
      ? theme.colors.accent
      : variant === 'gradient'
        ? theme.colors.brandText
        : theme.colors.primaryFillText;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor },
        isDisabled && styles.disabled,
        pressed && !isDisabled && styles.pressed,
        style,
      ]}
      testID={testID}
    >
      {isGradient ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <LinearGradient
            colors={[theme.colors.brandStart, theme.colors.brandEnd] as const}
            end={{ x: 1, y: 1 }}
            start={{ x: 0, y: 0 }}
            style={[
              StyleSheet.absoluteFill,
              { borderRadius: radii.small },
            ]}
          />
        </View>
      ) : null}
      <Text
        maxFontSizeMultiplier={1.4}
        style={[styles.title, { color: textColor }]}
      >
        {title}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    borderRadius: radii.small,
    justifyContent: 'center',
    minHeight: 44,
    overflow: 'hidden',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  title: {
    ...typography.body,
    fontWeight: '600',
    textAlign: 'center',
  },
  disabled: {
    opacity: 0.55,
  },
  pressed: {
    opacity: 0.75,
  },
});