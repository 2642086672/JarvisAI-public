import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render } from '@testing-library/react-native';
import {
  ModelBrandLogo,
  resolveModelBrand,
} from '@/components/chat/ModelBrandLogo';
import { ModelReasoningBar } from '@/components/chat/ModelReasoningBar';

/**
 * UI-POLISH-02：模型品牌标识与思考强度控制条。
 */

afterEach(async () => {
  await cleanup();
});

describe('resolveModelBrand', () => {
  it.each([
    ['DeepSeek-V3', 'deepseek', 'DeepSeek'],
    ['deepseek-chat', 'deepseek', 'DeepSeek'],
    ['Claude Sonnet', 'anthropic', 'Claude'],
    ['Anthropic API', 'anthropic', 'Claude'],
    ['OpenAI GPT-4o', 'openai', 'OpenAI'],
    ['gpt-4.1-mini', 'openai', 'OpenAI'],
    ['Qwen Max', 'qwen', 'Qwen'],
    ['通义千问', 'qwen', 'Qwen'],
    ['Gemini 2.5 Pro', 'gemini', 'Gemini'],
    ['Google Gemini', 'gemini', 'Gemini'],
    ['GLM-4.5', 'glm', 'GLM'],
    ['智谱清言', 'glm', 'GLM'],
    ['Kimi K2', 'kimi', 'Kimi'],
    ['Moonshot AI', 'kimi', 'Kimi'],
    ['MiniMax M2', 'minimax', 'MiniMax'],
    ['LongCat Flash', 'longcat', 'LongCat'],
    ['MiMo-7B', 'mimo', 'MiMo'],
  ] as const)('把 %s 识别为 %s', (name, key, label) => {
    const brand = resolveModelBrand(name);
    expect(brand.key).toBe(key);
    expect(brand.label).toBe(label);
    expect(brand.color).toMatch(/^#[0-9A-Fa-f]{6}$/);
  });

  it('大小写不敏感', () => {
    expect(resolveModelBrand('DEEPSEEK').key).toBe('deepseek');
    expect(resolveModelBrand('cLaUdE').key).toBe('anthropic');
    expect(resolveModelBrand('MiMo').key).toBe('mimo');
  });

  it('未匹配或空名称回落到 generic', () => {
    expect(resolveModelBrand('未知模型 X').key).toBe('generic');
    expect(resolveModelBrand('').key).toBe('generic');
    expect(resolveModelBrand('   ').key).toBe('generic');
  });

  it('徽章渲染品牌简称且不依赖外部资源', async () => {
    const view = await render(<ModelBrandLogo name="DeepSeek Chat" />);
    expect(view.getByTestId('model-brand-logo-deepseek')).toBeTruthy();
    expect(view.getByText('DS')).toBeTruthy();
  });
});

describe('ModelReasoningBar', () => {
  const renderBar = async (overrides: {
    reasoningEffort?: 'default' | 'low' | 'medium' | 'high';
    modelName?: string | null;
  } = {}) => {
    const onChangeReasoningEffort = jest.fn();
    const onOpenModelPicker = jest.fn();
    const view = await render(
      <ModelReasoningBar
        modelName={overrides.modelName === undefined ? 'DeepSeek-V3' : overrides.modelName}
        onChangeReasoningEffort={onChangeReasoningEffort}
        onOpenModelPicker={onOpenModelPicker}
        reasoningEffort={overrides.reasoningEffort ?? 'default'}
      />,
    );
    return { view, onChangeReasoningEffort, onOpenModelPicker };
  };

  it('渲染四档中文标签并默认选中「默认」', async () => {
    const harness = await renderBar();

    expect(harness.view.getByText('思考：')).toBeTruthy();
    expect(harness.view.getByText('默认')).toBeTruthy();
    expect(harness.view.getByText('低')).toBeTruthy();
    expect(harness.view.getByText('中')).toBeTruthy();
    expect(harness.view.getByText('高')).toBeTruthy();
    expect(
      harness.view.getByTestId('reasoning-option-default').props
        .accessibilityState?.selected,
    ).toBe(true);
  });

  it('点击档位回调对应值，当前档位高亮', async () => {
    const harness = await renderBar({ reasoningEffort: 'medium' });

    expect(
      harness.view.getByTestId('reasoning-option-medium').props
        .accessibilityState?.selected,
    ).toBe(true);

    await fireEvent.press(harness.view.getByTestId('reasoning-option-high'));
    expect(harness.onChangeReasoningEffort).toHaveBeenCalledWith('high');

    await fireEvent.press(harness.view.getByTestId('reasoning-option-low'));
    expect(harness.onChangeReasoningEffort).toHaveBeenCalledWith('low');
  });

  it('模型胶囊展示模型名并触发打开选择器', async () => {
    const harness = await renderBar({ modelName: 'Claude Sonnet' });

    const chip = harness.view.getByTestId('model-reasoning-model-chip');
    expect(chip.props.accessibilityHint).toBe('当前模型：Claude Sonnet');
    expect(
      harness.view.getByTestId('model-brand-logo-anthropic', {
        includeHiddenElements: true,
      }),
    ).toBeTruthy();

    await fireEvent.press(chip);
    expect(harness.onOpenModelPicker).toHaveBeenCalledTimes(1);
  });

  it('未配置模型时展示占位文案且仍可打开选择器', async () => {
    const harness = await renderBar({ modelName: null });

    const chip = harness.view.getByTestId('model-reasoning-model-chip');
    expect(chip.props.accessibilityHint).toBe(
      '尚未配置模型，将前往 Provider 设置',
    );
    await fireEvent.press(chip);
    expect(harness.onOpenModelPicker).toHaveBeenCalledTimes(1);
  });
});