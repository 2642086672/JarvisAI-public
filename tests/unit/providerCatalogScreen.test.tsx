import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

jest.mock('expo-router', () => {
  const router = {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => false,
  };
  return {
    Stack: { Screen: () => null },
    router,
    useLocalSearchParams: () => ({}),
  };
});

jest.mock('expo-symbols', () => ({ SymbolView: () => null }));

import { router as mockedRouter } from 'expo-router';
import { ProviderCatalogScreen } from '@/features/providers/ProviderCatalogScreen';

const routerMock = mockedRouter as unknown as {
  push: jest.Mock;
  replace: jest.Mock;
  back: jest.Mock;
};

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

function renderScreen() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
      <ProviderCatalogScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  routerMock.push.mockClear();
});

afterEach(() => {
  cleanup();
});

describe('添加服务商（预设优先）', () => {
  it('展示订阅 / 按量 / 自定义分组与候选服务商', async () => {
    const view = await renderScreen();
    expect(view.getByText('订阅服务（1）')).toBeTruthy();
    expect(view.getByText('按量付费（10）')).toBeTruthy();
    expect(view.getByText('自定义（1）')).toBeTruthy();
    expect(view.getByText('OpenCode Go')).toBeTruthy();
    expect(view.getByText('DeepSeek 官方')).toBeTruthy();
    expect(view.getByText('Kimi（Moonshot）')).toBeTruthy();
    expect(view.getByText('自定义 OpenAI-compatible')).toBeTruthy();
    // 未验证服务商标注需要手动填写
    expect(view.getAllByText(/需手动填写地址与模型/).length).toBeGreaterThan(0);
  });

  it('点击预设进入创建表单并带上 preset 参数', async () => {
    const view = await renderScreen();
    await fireEvent.press(view.getByText('DeepSeek 官方'));
    expect(routerMock.push).toHaveBeenCalledWith(
      '/providers/create?preset=deepseek',
    );
  });

  it('网址识别：官方域名给出“已识别”并可带地址跳转', async () => {
    const view = await renderScreen();
    await fireEvent.changeText(
      view.getByLabelText('API Base URL'),
      'https://api.deepseek.com',
    );
    await fireEvent.press(view.getByText('识别服务商'));
    await waitFor(() => {
      expect(view.getByText('已识别')).toBeTruthy();
    });
    await fireEvent.press(view.getByText('使用「DeepSeek 官方」'));
    expect(routerMock.push).toHaveBeenCalledWith(
      '/providers/create?preset=deepseek&baseUrl=https%3A%2F%2Fapi.deepseek.com',
    );
  });

  it('厂商搜索：中文/英文/别名/多词都能找到小米 MiMo', async () => {
    const view = await renderScreen();
    for (const keyword of ['小米', 'xiaomi', 'mimo', '小米 mimo', 'xiaomi mimo']) {
      await fireEvent.changeText(view.getByLabelText('厂商名称'), keyword);
      expect(
        view.getAllByText(/小米 MiMo/).length,
      ).toBeGreaterThan(0);
    }
    // 清空搜索后恢复完整目录。
    await fireEvent.changeText(view.getByLabelText('厂商名称'), '');
    expect(view.getByText('按量付费（10）')).toBeTruthy();
  });

  it('本机地址 → 未识别并落到自定义预设', async () => {
    const view = await renderScreen();
    await fireEvent.changeText(
      view.getByLabelText('API Base URL'),
      'http://192.168.1.20:8080/v1',
    );
    await fireEvent.press(view.getByText('识别服务商'));
    await waitFor(() => {
      expect(view.getByText('未识别')).toBeTruthy();
    });
    await fireEvent.press(view.getByText('使用「自定义 OpenAI-compatible」'));
    expect(routerMock.push).toHaveBeenCalledWith(
      '/providers/create?preset=custom_openai&baseUrl=http%3A%2F%2F192.168.1.20%3A8080%2Fv1',
    );
  });
});
