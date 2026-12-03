import { StyleSheet, Text, View } from 'react-native';

/**
 * UI-POLISH-02：模型品牌标识。
 *
 * 只做本地名称匹配与色块渲染：零外链、零图片资源、零新依赖。
 * 品牌颜色取各家公开主色，只用于圆形徽章背景。
 */

export type BrandKey =
  | 'deepseek'
  | 'anthropic'
  | 'openai'
  | 'qwen'
  | 'gemini'
  | 'glm'
  | 'kimi'
  | 'minimax'
  | 'longcat'
  | 'mimo'
  | 'generic';

export type ModelBrand = {
  key: BrandKey;
  label: string;
  color: string;
};

type BrandDefinition = ModelBrand & {
  /** 名称片段，全部按小写做子串匹配。 */
  match: readonly string[];
};

/**
 * 顺序有意义：先匹配更具体的品牌，避免别名互相包含时误判。
 * 例如 `mimo` 必须排在更宽泛的匹配之前。
 */
const BRANDS: readonly BrandDefinition[] = [
  {
    key: 'deepseek',
    label: 'DeepSeek',
    color: '#4D6BFE',
    match: ['deepseek'],
  },
  {
    key: 'anthropic',
    label: 'Claude',
    color: '#D97757',
    match: ['claude', 'anthropic'],
  },
  {
    key: 'openai',
    label: 'OpenAI',
    color: '#10A37F',
    match: ['openai', 'gpt'],
  },
  {
    key: 'qwen',
    label: 'Qwen',
    color: '#615CED',
    match: ['qwen', '通义'],
  },
  {
    key: 'gemini',
    label: 'Gemini',
    color: '#4285F4',
    match: ['gemini', 'google'],
  },
  {
    key: 'glm',
    label: 'GLM',
    color: '#3859FF',
    match: ['glm', '智谱'],
  },
  {
    key: 'kimi',
    label: 'Kimi',
    color: '#1F1F1F',
    match: ['kimi', 'moonshot'],
  },
  {
    key: 'minimax',
    label: 'MiniMax',
    color: '#E9443C',
    match: ['minimax'],
  },
  {
    key: 'longcat',
    label: 'LongCat',
    color: '#FF6B00',
    match: ['longcat'],
  },
  {
    key: 'mimo',
    label: 'MiMo',
    color: '#F26522',
    match: ['mimo'],
  },
];

const GENERIC_BRAND: ModelBrand = {
  key: 'generic',
  label: '模型',
  color: '#6B7280',
};

/**
 * 按 provider / model 名称解析品牌。大小写不敏感，未匹配回落 generic。
 */
export function resolveModelBrand(name: string): ModelBrand {
  const normalized = name.trim().toLowerCase();
  if (normalized.length > 0) {
    for (const brand of BRANDS) {
      if (brand.match.some((fragment) => normalized.includes(fragment))) {
        return { key: brand.key, label: brand.label, color: brand.color };
      }
    }
  }
  return { ...GENERIC_BRAND };
}

const SHORT_MARKS: Record<BrandKey, string> = {
  deepseek: 'DS',
  anthropic: 'CL',
  openai: 'OA',
  qwen: 'QW',
  gemini: 'GM',
  glm: 'GL',
  kimi: 'KM',
  minimax: 'MM',
  longcat: 'LC',
  mimo: 'MI',
  generic: 'AI',
};

export type ModelBrandLogoProps = {
  name: string;
  /** 圆形徽章边长，默认 20。 */
  size?: number;
};

export function ModelBrandLogo({ name, size = 20 }: ModelBrandLogoProps) {
  const brand = resolveModelBrand(name);
  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: brand.color,
          borderRadius: size / 2,
          height: size,
          width: size,
        },
      ]}
      testID={`model-brand-logo-${brand.key}`}
    >
      <Text
        allowFontScaling={false}
        style={[
          styles.mark,
          {
            fontSize: Math.max(8, Math.round(size * 0.4)),
            lineHeight: Math.max(10, Math.round(size * 0.5)),
          },
        ]}
      >
        {SHORT_MARKS[brand.key]}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  mark: {
    color: '#FFFFFF',
    fontWeight: '800',
    letterSpacing: -0.4,
  },
});