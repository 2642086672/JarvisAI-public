export type ThemeColorScheme = 'light' | 'dark';

/** 图标徽章的语义色名，与 IconBadge 的 tone 一一对应。 */
export type IconToneName =
  | 'blue'
  | 'purple'
  | 'green'
  | 'orange'
  | 'teal'
  | 'red';

export type IconToneValue = {
  bg: string;
  fg: string;
};

export type ThemeColors = {
  bg: string;
  bgGrouped: string;
  bgElevated: string;
  bgSecondary: string;
  card: string;
  cardBorder: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  separator: string;
  accent: string;
  /** 主按钮 / 发送按钮的实心填充色，配 primaryFillText，对比度 ≥ 4.5:1。 */
  primaryFill: string;
  primaryFillText: string;
  brandStart: string;
  brandEnd: string;
  brandText: string;
  userBubble: string;
  userBubbleText: string;
  aiBubble: string;
  aiBubbleText: string;
  danger: string;
  warning: string;
  success: string;
  estimate: string;
  codeBg: string;
  overlay: string;
  controlBg: string;
  controlSelectedBg: string;
  iconTones: Record<IconToneName, IconToneValue>;
};

export const typography = {
  largeTitle: { fontSize: 34, lineHeight: 41 },
  title1: { fontSize: 28, lineHeight: 34 },
  title2: { fontSize: 22, lineHeight: 28 },
  body: { fontSize: 17, lineHeight: 22 },
  subheadline: { fontSize: 15, lineHeight: 20 },
  footnote: { fontSize: 13, lineHeight: 18 },
  caption: { fontSize: 11, lineHeight: 13 },
} as const;

export type Typography = typeof typography;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  page: 16,
} as const;

export type Spacing = typeof spacing;

export const radii = {
  small: 10,
  medium: 16,
  card: 18,
  large: 22,
} as const;

export type Radii = typeof radii;

/** 卡片阴影令牌：亮色使用柔和阴影，暗色用 cardBorder 代替。 */
export type CardShadow = {
  shadowColor: string;
  shadowOpacity: number;
  shadowRadius: number;
  shadowOffset: { width: number; height: number };
  elevation: number;
};

export type Theme = {
  colorScheme: ThemeColorScheme;
  colors: ThemeColors;
  typography: Typography;
  spacing: Spacing;
  radii: Radii;
  cardShadow: CardShadow;
  touchTarget: number;
};

export const lightTheme: Theme = {
  colorScheme: 'light',
  colors: {
    bg: '#F4F7FC',
    bgGrouped: '#EEF2FF',
    bgElevated: '#FFFFFF',
    bgSecondary: '#EEF2FF',
    card: '#FFFFFF',
    cardBorder: '#E6ECF8',
    text: '#0F172A',
    textSecondary: '#5B6478',
    textTertiary: '#6B7280',
    separator: '#E6ECF8',
    accent: '#2563EB',
    primaryFill: '#2563EB',
    primaryFillText: '#FFFFFF',
    brandStart: '#2563EB',
    brandEnd: '#4F46E5',
    brandText: '#FFFFFF',
    userBubble: '#2563EB',
    userBubbleText: '#FFFFFF',
    aiBubble: '#F4F7FC',
    aiBubbleText: '#0F172A',
    danger: '#EF4444',
    warning: '#F59E0B',
    success: '#22C55E',
    estimate: '#8A94A6',
    codeBg: '#F1F5F9',
    overlay: 'rgba(15, 23, 42, 0.35)',
    controlBg: '#EEF2FF',
    controlSelectedBg: '#FFFFFF',
    iconTones: {
      blue: { bg: '#EAF2FF', fg: '#3B82F6' },
      purple: { bg: '#F0EDFF', fg: '#6366F1' },
      green: { bg: '#E8F8EE', fg: '#22C55E' },
      orange: { bg: '#FFF3E6', fg: '#F97316' },
      teal: { bg: '#E6F8F8', fg: '#14B8A6' },
      red: { bg: '#FDECEC', fg: '#EF4444' },
    },
  },
  typography,
  spacing,
  radii,
  cardShadow: {
    shadowColor: '#1E3A8A',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  touchTarget: 44,
};

export const darkTheme: Theme = {
  colorScheme: 'dark',
  colors: {
    bg: '#0B1020',
    bgGrouped: '#0B1020',
    bgElevated: '#161C2E',
    bgSecondary: '#111827',
    card: '#161C2E',
    cardBorder: '#26304A',
    text: '#F1F5FF',
    textSecondary: '#A9B4CC',
    textTertiary: '#8390AA',
    separator: '#26304A',
    accent: '#60A5FA',
    primaryFill: '#2563EB',
    primaryFillText: '#FFFFFF',
    brandStart: '#2563EB',
    brandEnd: '#4F46E5',
    brandText: '#FFFFFF',
    userBubble: '#2563EB',
    userBubbleText: '#FFFFFF',
    aiBubble: '#161C2E',
    aiBubbleText: '#F1F5FF',
    danger: '#F87171',
    warning: '#FBBF24',
    success: '#4ADE80',
    estimate: '#8390AA',
    codeBg: '#0F1629',
    overlay: 'rgba(0, 0, 0, 0.6)',
    controlBg: '#1E2740',
    controlSelectedBg: '#2A3550',
    iconTones: {
      blue: { bg: 'rgba(59, 130, 246, 0.18)', fg: '#60A5FA' },
      purple: { bg: 'rgba(99, 102, 241, 0.18)', fg: '#A5B4FC' },
      green: { bg: 'rgba(34, 197, 94, 0.18)', fg: '#4ADE80' },
      orange: { bg: 'rgba(249, 115, 22, 0.18)', fg: '#FB923C' },
      teal: { bg: 'rgba(20, 184, 166, 0.18)', fg: '#2DD4BF' },
      red: { bg: 'rgba(239, 68, 68, 0.18)', fg: '#F87171' },
    },
  },
  typography,
  spacing,
  radii,
  cardShadow: {
    shadowColor: '#000000',
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
    elevation: 0,
  },
  touchTarget: 44,
};