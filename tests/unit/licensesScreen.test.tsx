import { afterEach, describe, expect, it, jest } from '@jest/globals';
import {
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

import { LicensesScreen } from '@/features/about/LicensesScreen';
import { THIRD_PARTY_LICENSES } from '@/constants/thirdPartyLicenses';

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

function renderLicenses() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
      <LicensesScreen />
    </SafeAreaProvider>,
  );
}

describe('licenses screen', () => {
  afterEach(() => {
    cleanup();
  });

  it('lists every installed direct dependency with its real license', async () => {
    await renderLicenses();

    for (const item of THIRD_PARTY_LICENSES) {
      expect(screen.getByText(item.name)).toBeTruthy();
    }
    expect(THIRD_PARTY_LICENSES.length).toBeGreaterThan(0);
    expect(
      screen.getByText(
        new RegExp(`${THIRD_PARTY_LICENSES.length} 个直接依赖`),
      ),
    ).toBeTruthy();
    expect(screen.getAllByText('MIT').length).toBeGreaterThan(0);
  });

  it('opens the license text shipped with the package', async () => {
    await renderLicenses();
    const react = THIRD_PARTY_LICENSES.find((item) => item.name === 'react');

    expect(react).toBeDefined();
    await fireEvent.press(
      screen.getByLabelText(`查看 react 的许可证`),
    );

    expect(screen.getByText(/版本 19\.3\.0 · 许可证 MIT/)).toBeTruthy();
    expect(screen.getAllByText(/MIT License/).length).toBeGreaterThan(0);
  });

  it('does not invent license text when a package has none', async () => {
    await renderLicenses();
    const expoRouter = THIRD_PARTY_LICENSES.find(
      (item) => item.name === 'expo-router',
    );

    expect(expoRouter).toBeDefined();
    await fireEvent.press(
      screen.getByLabelText('查看 expo-router 的许可证'),
    );

    expect(
      screen.getByText(/未随包提供许可证全文/),
    ).toBeTruthy();
  });
});
