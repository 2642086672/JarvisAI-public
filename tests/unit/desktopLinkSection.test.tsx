import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { DesktopLinkSection } from '@/features/desktop/DesktopLinkSection';
import type { LinkStatus } from '@/services/pairing/discoveryRuntime';
import { useDesktopLinkStore } from '@/stores/desktopLinkStore';

/**
 * V2-UNIFIED 模块 C：设置页那**一个开关**的界面契约。
 *
 * 这里守三件事，它们都关系到用户能不能理解自己交出了什么：
 *
 * 1. 关着的时候说明「不广播、不接收」，而不是只留一个灰开关；
 * 2. 打开开关只调用 `setEnabled`，不去直接改 store —— 否则发现运行时不会真的启动，
 *    界面看起来开了但电脑端永远找不到这台手机；
 * 3. 「断开连接」必须先问一句：它删的是 SecureStore 里的设备令牌，删完就得重新配对。
 */

const EMPTY_LINK: LinkStatus = {
  phase: 'off',
  link: null,
  beacon: null,
  challenge: null,
  message: null,
  candidates: [],
};

type State = ReturnType<typeof useDesktopLinkStore.getState>;

function seed(overrides: Partial<State> = {}): void {
  useDesktopLinkStore.setState({
    paired: false,
    enabled: false,
    phase: 'not_paired',
    deviceName: null,
    baseUrl: null,
    deviceId: null,
    pairedAt: null,
    link: EMPTY_LINK,
    projects: [],
    projectsLoading: false,
    projectsError: null,
    lastSyncAt: null,
    error: null,
    ...overrides,
  });
}

describe('desktop link section', () => {
  const setEnabled = jest.fn(async (_next: boolean) => undefined);
  const unlink = jest.fn(async () => undefined);
  const hydrate = jest.fn(async () => undefined);

  beforeEach(() => {
    setEnabled.mockClear();
    unlink.mockClear();
    hydrate.mockClear();
    useDesktopLinkStore.setState({ hydrate, setEnabled, unlink });
    seed();
  });

  afterEach(() => {
    cleanup();
    jest.restoreAllMocks();
    seed();
  });

  it('explains what is off while the switch is off', async () => {
    const view = await render(<DesktopLinkSection />);
    // Silence is not an explanation: the operator must be able to tell that a closed
    // switch means nothing is broadcast and nothing is accepted.
    expect(view.getByText(/关闭时不广播、不接收任何请求/)).toBeTruthy();
    expect(view.getByTestId('desktop-link-switch').props.value).toBe(false);
  });

  it('routes the switch through setEnabled so discovery actually starts', async () => {
    const view = await render(<DesktopLinkSection />);
    fireEvent(view.getByTestId('desktop-link-switch'), 'valueChange', true);
    await waitFor(() => expect(setEnabled).toHaveBeenCalledWith(true));
  });

  it('shows the paired computer and its address', async () => {
    seed({
      paired: true,
      enabled: true,
      phase: 'online',
      deviceName: '桌面主机',
      baseUrl: 'http://192.168.1.23:7890',
      link: { ...EMPTY_LINK, phase: 'waiting' },
    });
    const view = await render(<DesktopLinkSection />);
    expect(view.getByText('桌面主机')).toBeTruthy();
    expect(view.getByText('http://192.168.1.23:7890')).toBeTruthy();
    expect(view.getByText('已连接')).toBeTruthy();
    // Pairing grants memory/project/cost access only; saying so up front avoids the
    // "why can't I change settings from my phone" surprise later.
    expect(view.getByText(/仍需在电脑端完成/)).toBeTruthy();
  });

  it('keeps the pairing when the switch is merely turned off', async () => {
    seed({
      paired: true,
      enabled: false,
      phase: 'online',
      deviceName: '桌面主机',
      baseUrl: 'http://192.168.1.23:7890',
    });
    const view = await render(<DesktopLinkSection />);
    // A closed switch is a paused link, not an unpairing: the stored device token and
    // the row itself must survive, otherwise every toggle would force a re-pair.
    expect(view.getByText(/已配对（开关关闭）/)).toBeTruthy();
    expect(view.getByTestId('desktop-link-unlink')).toBeTruthy();
    expect(unlink).not.toHaveBeenCalled();
  });

  it('asks before deleting the device token', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    seed({
      paired: true,
      enabled: true,
      phase: 'online',
      deviceName: '桌面主机',
      baseUrl: 'http://192.168.1.23:7890',
    });
    const view = await render(<DesktopLinkSection />);
    fireEvent.press(view.getByTestId('desktop-link-unlink'));

    expect(alert).toHaveBeenCalledTimes(1);
    // Nothing is destroyed until the operator picks the destructive option.
    expect(unlink).not.toHaveBeenCalled();
    const buttons = alert.mock.calls[0]?.[2] as { text?: string; style?: string; onPress?: () => void }[];
    const destructive = buttons.find((button) => button.style === 'destructive');
    expect(destructive?.text).toBe('断开');
    destructive?.onPress?.();
    await waitFor(() => expect(unlink).toHaveBeenCalledTimes(1));
  });

  it('surfaces a discovery failure instead of a silent no-op', async () => {
    seed({
      enabled: true,
      phase: 'offline',
      link: {
        ...EMPTY_LINK,
        phase: 'error',
        message: '同一网络里没有找到电脑端。',
      },
    });
    const view = await render(<DesktopLinkSection />);
    expect(view.getByText('同一网络里没有找到电脑端。')).toBeTruthy();
  });

  it('warns when several desktops answer the sweep', async () => {
    const beacons: LinkStatus['candidates'] = [
      {
        baseUrl: 'http://192.168.1.10:7890',
        deviceName: 'A',
        platform: 'windows',
        platformLabel: 'Windows',
        nodeId: 'node-a',
        port: 7890,
        version: '0.2.0',
        lanEnabled: true,
        challengeTtl: 120,
        features: ['discovery'],
      },
      {
        baseUrl: 'http://192.168.1.11:7890',
        deviceName: 'B',
        platform: 'windows',
        platformLabel: 'Windows',
        nodeId: 'node-b',
        port: 7890,
        version: '0.2.0',
        lanEnabled: true,
        challengeTtl: 120,
        features: ['discovery'],
      },
    ];
    seed({
      enabled: true,
      phase: 'connecting',
      link: { ...EMPTY_LINK, phase: 'waiting', candidates: beacons },
    });
    const view = await render(<DesktopLinkSection />);
    expect(view.getByText(/同时发现多台电脑端/)).toBeTruthy();
    expect(view.getByText('2 台')).toBeTruthy();
  });
});
