import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { PairingConfirmModal } from '@/components/pairing/PairingConfirmModal';
import {
  getDiscoveryRuntime,
  setDiscoveryRuntimeForTests,
  type LinkStatus,
} from '@/services/pairing/discoveryRuntime';

/**
 * V2-UNIFIED 模块 C（手机端）配对弹窗的界面契约。
 *
 * 这里锁的是「人的判断不能被代码替掉」这件事，而不是渲染细节：
 *
 * 1. 码出现时**不自动确认** —— 弹窗存在的唯一理由就是让人比对两块屏幕；
 * 2. 码原样回传 —— 不在本地格式化或校验，本地通过而服务端拒绝会让按钮看起来坏掉；
 * 3. 拒绝也要发出去 —— 否则电脑端会干等 120 秒，用户以为手机没反应；
 * 4. 弹窗里不出现令牌 —— 配对成功前本来就没有，失败后更不能有。
 */

const CODE = '482-910';
const BASE = 'http://192.168.1.23:7890';

type AnswerCall = { decision: 'approve' | 'reject'; code: string };

function statusWith(challenge: LinkStatus['challenge']): LinkStatus {
  return {
    phase: challenge === null ? 'waiting' : 'pairing',
    link: null,
    beacon: null,
    challenge,
    message: null,
    candidates: [],
  };
}

function installRuntime(options: {
  approved?: boolean;
  fail?: boolean;
  answerCalls?: AnswerCall[];
} = {}): {
  push: (status: LinkStatus) => void;
  calls: AnswerCall[];
  dismiss: () => number;
} {
  const listeners = new Set<(status: LinkStatus) => void>();
  let current = statusWith(null);
  const calls = options.answerCalls ?? [];
  let dismissCount = 0;
  const runtime = {
    getStatus: () => current,
    subscribe: (listener: (status: LinkStatus) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    answer: async (decision: 'approve' | 'reject', code: string) => {
      calls.push({ decision, code });
      if (options.fail === true) throw new Error('核对码不正确，请重新输入。');
      return { approved: options.approved !== false, link: null };
    },
    dismissChallenge: () => {
      dismissCount += 1;
      current = statusWith(null);
    },
  };
  setDiscoveryRuntimeForTests(runtime as never);
  return {
    push: (status) => {
      current = status;
      for (const listener of listeners) listener(status);
    },
    calls,
    dismiss: () => dismissCount,
  };
}

function challenge(overrides: Partial<NonNullable<LinkStatus['challenge']>> = {}) {
  return {
    pairId: 'pair-1',
    code: CODE,
    expiresIn: 120,
    deviceName: '桌面主机',
    baseUrl: BASE,
    ...overrides,
  };
}

describe('pairing confirm modal', () => {
  beforeEach(() => {
    setDiscoveryRuntimeForTests(null);
  });

  afterEach(() => {
    cleanup();
    setDiscoveryRuntimeForTests(null);
  });

  it('shows the code and the desktop name without answering on its own', async () => {
    const runtime = installRuntime();
    await render(<PairingConfirmModal />);
    runtime.push(statusWith(challenge()));

    await waitFor(() => expect(screen.getByTestId('pairing-confirm-modal')).toBeTruthy());
    expect(screen.getByText(CODE)).toBeTruthy();
    expect(screen.getByText(/桌面主机/)).toBeTruthy();
    // The whole security model rests on a human comparison; auto-approving would
    // silently turn it into a no-op.
    expect(runtime.calls).toHaveLength(0);
  });

  it('sends the code back verbatim when the operator approves', async () => {
    const runtime = installRuntime();
    await render(<PairingConfirmModal />);
    runtime.push(statusWith(challenge({ code: '482-910' })));

    await waitFor(() => expect(screen.getByTestId('pairing-confirm-approve')).toBeTruthy());
    fireEvent.press(screen.getByTestId('pairing-confirm-approve'));

    await waitFor(() => expect(runtime.calls).toHaveLength(1));
    // Not reformatted, not re-derived from local state: the server compares what the
    // human actually saw on their screen.
    expect(runtime.calls[0]).toEqual({ decision: 'approve', code: '482-910' });
  });

  it('reports a rejection to the desktop instead of letting it time out', async () => {
    const runtime = installRuntime({ approved: false });
    await render(<PairingConfirmModal />);
    runtime.push(statusWith(challenge()));

    await waitFor(() => expect(screen.getByTestId('pairing-confirm-reject')).toBeTruthy());
    fireEvent.press(screen.getByTestId('pairing-confirm-reject'));

    await waitFor(() => expect(runtime.calls).toHaveLength(1));
    expect(runtime.calls[0]).toEqual({ decision: 'reject', code: CODE });
  });

  it('surfaces a wrong-code failure and keeps the prompt open', async () => {
    const runtime = installRuntime({ fail: true });
    await render(<PairingConfirmModal />);
    runtime.push(statusWith(challenge()));

    await waitFor(() => expect(screen.getByTestId('pairing-confirm-approve')).toBeTruthy());
    fireEvent.press(screen.getByTestId('pairing-confirm-approve'));

    await waitFor(() => expect(screen.getByText(/核对码不正确/)).toBeTruthy());
    // A failed attempt must not close the dialog: the code may still be valid until
    // the desktop's TTL expires, and closing would strand the pairing.
    expect(screen.getByTestId('pairing-confirm-modal')).toBeTruthy();
  });

  it('disappears when the runtime clears the challenge', async () => {
    const runtime = installRuntime();
    await render(<PairingConfirmModal />);
    runtime.push(statusWith(challenge()));
    await waitFor(() => expect(screen.getByTestId('pairing-confirm-modal')).toBeTruthy());

    runtime.push(statusWith(null));
    await waitFor(() => expect(screen.queryByTestId('pairing-confirm-modal')).toBeNull());
  });

  it('never renders a token, even after a successful pairing', async () => {
    const runtime = installRuntime();
    await render(<PairingConfirmModal />);
    runtime.push(statusWith(challenge()));
    await waitFor(() => expect(screen.getByTestId('pairing-confirm-approve')).toBeTruthy());
    fireEvent.press(screen.getByTestId('pairing-confirm-approve'));

    await waitFor(() => expect(runtime.calls).toHaveLength(1));
    const tree = JSON.stringify(screen.toJSON());
    expect(tree).not.toMatch(/jvd_/);
    expect(tree).not.toContain('deviceToken');
  });

  it('keeps the countdown anchored to the server-provided ttl', async () => {
    const runtime = installRuntime();
    const view = await render(<PairingConfirmModal />);
    runtime.push(statusWith(challenge({ expiresIn: 2 })));
    await waitFor(() => expect(view.getByText(/2 秒后失效/)).toBeTruthy());
    // The number comes from the desktop's `expires_in`, so one tick later it must read
    // 1 — not 119. A locally-derived deadline would drift against the server's TTL and
    // leave the operator staring at a code the desktop already rejects.
    await waitFor(() => expect(view.getByText(/1 秒后失效/)).toBeTruthy(), {
      timeout: 3000,
    });
  });
});

describe('pairing runtime accessor', () => {
  afterEach(() => {
    setDiscoveryRuntimeForTests(null);
  });

  it('hands the same instance to every caller', () => {
    expect(getDiscoveryRuntime()).toBe(getDiscoveryRuntime());
  });
});
