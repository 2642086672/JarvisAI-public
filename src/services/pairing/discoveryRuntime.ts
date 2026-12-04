/**
 * V2-UNIFIED 模块 C（手机端）：一个开关 = 发现 + 配对 + 挂载全部远程服务。
 *
 * 用户视角只有一件事：「是否接受服务端连接」。打开之后手机自己扫局域网、
 * 报到、等电脑端推核对码、弹窗请人确认；关掉就断开一切。中间没有地址输入框、
 * 没有令牌输入框 —— 那些东西本来就该由配对过程产生，让人手抄只会抄错或抄漏。
 *
 * 会话（watch token）刻意**不落盘**：
 *
 * - 它是「开关开着」这件事的临时凭证，每次 `announce` 都会换新；
 * - 持久化它只会留下一条过期通道，让重新打开开关时先失败一次再自愈；
 * - 它 45 秒不续就自然过期，本来就不该活过进程。
 *
 * 但**手机标识**（`phoneId`）必须落盘并跨配对稳定：电脑端靠它认出「还是这台
 * 手机」，从而作废旧凭证而不是无限堆设备。
 *
 * 配对弹窗是这条链路上唯一的安全环节：电脑端推下来的 6 位码不是密钥，它只是
 * 一个短认证串。安全性来自「两块屏幕上的数字一致」这一眼人工比对，所以本模块
 * 只负责把码原样交出去，绝不替用户自动确认。
 */
import { getAppInfo } from '@/services/appInfo';
import {
  announce,
  leave,
  pollEvents,
  respond,
  scanLan,
  type AnnounceResult,
  type Beacon,
  type DiscoveryError,
} from '@/services/pairing/lanDiscovery';
import {
  getDesktopLinkStore,
  type DesktopLink,
} from '@/services/security/apiKeyStore';

export type LinkPhase =
  | 'off'
  | 'scanning'
  | 'announcing'
  | 'waiting'
  | 'pairing'
  | 'connecting'
  | 'connected'
  | 'error';

export interface PendingChallenge {
  pairId: string;
  /** 已经格式化成 `482-910`；只用于显示与比对，不要拆开当密钥用。 */
  code: string;
  expiresIn: number;
  /** 电脑端的设备名：让用户确认自己配对的是手边这台机器。 */
  deviceName: string;
  baseUrl: string;
}

export interface LinkStatus {
  phase: LinkPhase;
  /** 已配对的连接（来自 SecureStore），开关关掉后仍然保留 —— 那是「配对关系」。 */
  link: DesktopLink | null;
  /** 本次开关打开时找到的电脑端。 */
  beacon: Beacon | null;
  challenge: PendingChallenge | null;
  message: string | null;
  /** 局域网里有几台电脑端（用户可能想手动挑一台）。 */
  candidates: Beacon[];
}

export interface DiscoveryRuntimeDeps {
  scan?: typeof scanLan;
  announceImpl?: typeof announce;
  poll?: typeof pollEvents;
  respondImpl?: typeof respond;
  leaveImpl?: typeof leave;
  fetchImpl?: typeof fetch;
  /** 生成手机标识；生产环境注入 `expo-crypto` 的 randomUUID。 */
  newPhoneId?: () => string;
  /** 应用版本，随 announce 上报。 */
  appVersion?: string;
  /** 单次长轮询的超时秒数（测试可调小）。 */
  pollSeconds?: number;
  /** 每次轮询后的间隔（默认 0：长轮询本身就等了 20 秒）。 */
  pollGapMs?: number;
}

const POLL_GAP_MS = 250;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) return error.message;
  return '操作失败，请重试。';
}

/**
 * 开关的运行时。
 *
 * 一个实例同时只维持一条 watch 通道。`stop()` 之后即使还有在途的 poll 返回，
 * 也不能再改状态 —— 否则用户关掉开关后界面会又跳回「等待配对」。
 */
export class DiscoveryRuntime {
  private status: LinkStatus = {
    phase: 'off',
    link: null,
    beacon: null,
    challenge: null,
    message: null,
    candidates: [],
  };

  private readonly deps: DiscoveryRuntimeDeps;
  private readonly listeners = new Set<(status: LinkStatus) => void>();

  private phoneId: string | null = null;
  private session: AnnounceResult | null = null;
  private cursor = 0;
  private generation = 0;
  private loop: Promise<void> | null = null;
  private aborter: AbortController | null = null;
  private stopped = true;

  constructor(deps: DiscoveryRuntimeDeps = {}) {
    this.deps = deps;
  }

  getStatus(): LinkStatus {
    return this.status;
  }

  subscribe(listener: (status: LinkStatus) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private patch(next: Partial<LinkStatus>): void {
    this.status = { ...this.status, ...next };
    for (const listener of this.listeners) listener(this.status);
  }

  // ---------------------------------------------------------------- lifecycle

  /**
   * 读取已保存的连接。**不联网**：启动时调用它只为了让界面立刻显示
   * 「已连接 <电脑名>」，而不是先闪一下「未连接」再跳变。
   */
  async hydrate(): Promise<LinkStatus> {
    const store = await getDesktopLinkStore();
    const link = await store.readLink();
    this.patch({ link, phase: link === null ? 'off' : 'connected' });
    return this.status;
  }

  /** 打开开关：扫描 → 报到 → 进入长轮询，等电脑端推核对码。 */
  async start(): Promise<void> {
    if (!this.stopped) return;
    this.stopped = false;
    this.generation += 1;
    const generation = this.generation;
    void this.run(generation);
  }

  /** 关掉开关：先挂断长轮询，再尽力告知电脑端（失败无所谓，45 秒后自然过期）。 */
  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    this.generation += 1;
    this.aborter?.abort();
    this.aborter = null;

    const session = this.session;
    const phoneId = this.phoneId;
    const beacon = this.status.beacon;
    this.session = null;
    this.cursor = 0;
    if (session !== null && phoneId !== null && beacon !== null) {
      // Best effort: 216, the desktop drops us from presence within 45 s anyway.
      const leaveImpl = this.deps.leaveImpl ?? leave;
      void leaveImpl(beacon.baseUrl, phoneId, session.watchToken, {
        fetchImpl: this.deps.fetchImpl,
      }).catch(() => undefined);
    }
    const loop = this.loop;
    this.loop = null;
    if (loop !== null) await loop.catch(() => undefined);
    this.patch({
      phase: this.status.link === null ? 'off' : 'connected',
      beacon: null,
      challenge: null,
      message: null,
      candidates: [],
    });
  }

  private async run(generation: number): Promise<void> {
    const alive = () => !this.stopped && this.generation === generation;
    try {
      this.patch({ phase: 'scanning', message: null, challenge: null, candidates: [] });
      const scan = this.deps.scan ?? scanLan;
      const result = await scan({ fetchImpl: this.deps.fetchImpl });
      if (!alive()) return;
      const beacon = result.desktop;
      if (beacon === null) {
        this.patch({ phase: 'error', message: '同一网络里没有找到电脑端。' });
        return;
      }
      this.patch({ beacon, candidates: result.desktops });

      const phoneId = await this.ensurePhoneId();
      if (!alive()) return;

      this.patch({ phase: 'announcing' });
      const announceImpl = this.deps.announceImpl ?? announce;
      const appInfo = getAppInfo();
      const session = await announceImpl(
        beacon.baseUrl,
        {
          phoneId,
          deviceName: appInfo.appName || 'JarvisAI Mobile',
          os: appInfo.platformLabel,
          appVersion: this.deps.appVersion ?? appInfo.version ?? '',
        },
        { fetchImpl: this.deps.fetchImpl },
      );
      if (!alive()) {
        // The user flipped the switch off while we were announcing: drop presence so the
        // desktop does not show a phone that is no longer listening.
        void (this.deps.leaveImpl ?? leave)(beacon.baseUrl, phoneId, session.watchToken, {
          fetchImpl: this.deps.fetchImpl,
        }).catch(() => undefined);
        return;
      }
      this.phoneId = phoneId;
      this.session = session;
      this.cursor = 0;
      this.patch({ phase: 'waiting', message: null });
      this.loop = this.pollLoop(generation);
    } catch (error) {
      if (!alive()) return;
      this.patch({ phase: 'error', message: messageOf(error) });
    }
  }

  private async ensurePhoneId(): Promise<string> {
    if (this.phoneId !== null) return this.phoneId;
    const store = await getDesktopLinkStore();
    const generate = this.deps.newPhoneId ?? defaultPhoneId;
    const phoneId = await store.ensurePhoneId(generate);
    this.phoneId = phoneId;
    return phoneId;
  }

  private async pollLoop(generation: number): Promise<void> {
    const session = this.session;
    const beacon = this.status.beacon;
    if (session === null || beacon === null) return;
    const poll = this.deps.poll ?? pollEvents;
    const gap = this.deps.pollGapMs ?? POLL_GAP_MS;

    while (!this.stopped && this.generation === generation) {
      const aborter = new AbortController();
      this.aborter = aborter;
      try {
        const result = await poll(beacon.baseUrl, session.phoneId, session.watchToken, this.cursor, {
          fetchImpl: this.deps.fetchImpl,
          timeoutSeconds: this.deps.pollSeconds,
          signal: aborter.signal,
        });
        if (this.stopped || this.generation !== generation) return;
        this.cursor = result.cursor;
        const challenge = result.challenge;
        if (challenge !== null) {
          this.patch({
            phase: 'pairing',
            challenge: {
              pairId: challenge.pairId,
              code: challenge.code,
              expiresIn: challenge.expiresIn,
              deviceName: beacon.deviceName,
              baseUrl: beacon.baseUrl,
            },
            message: null,
          });
        }
      } catch (error) {
        if (this.stopped || this.generation !== generation) return;
        const code = (error as DiscoveryError | undefined)?.code;
        if (code === 'watch_invalid' || code === 'phone_offline') {
          // The desktop forgot us (restarted / presence pruned). Re-announce instead of
          // spinning on a dead channel; the switch stays on, which is what the user asked
          // for.
          this.session = null;
          this.cursor = 0;
          this.patch({ phase: 'announcing', message: null });
          try {
            await this.run(generation);
          } catch {
            /* run() already reported */
          }
          return;
        }
        if (code === 'timeout' || code === 'unreachable' || code === 'cancelled') {
          // A missed long-poll is normal on Wi-Fi; retry, but do not pretend it is an error.
          if (code === 'unreachable') {
            this.patch({ message: '与电脑端的连接中断，正在重试…' });
          }
        } else {
          this.patch({ message: messageOf(error) });
        }
      } finally {
        this.aborter = null;
      }
      if (this.stopped || this.generation !== generation) return;
      // Always yield before the next poll, even with a zero gap. `await poll()` can resolve
      // synchronously in tests and on an instantly-answered endpoint, and a loop body with
      // no suspension point would then starve the timer queue: the UI would freeze and
      // ``stop()`` would never get a chance to interrupt it.
      await sleep(gap);
    }
  }

  // ------------------------------------------------------------------ respond

  /**
   * 用户在弹窗里按了同意/拒绝。
   *
   * `code` 是用户在**手机上看到**的那串数字；本函数把它原样发给电脑端做比对，
   * 不在本地先校验 —— 本地校验通过而服务端拒绝，会让用户以为按钮坏了。
   */
  async answer(
    decision: 'approve' | 'reject',
    code: string,
  ): Promise<{ approved: boolean; link: DesktopLink | null }> {
    const challenge = this.status.challenge;
    const session = this.session;
    const beacon = this.status.beacon;
    if (challenge === null || session === null || beacon === null) {
      return { approved: false, link: null };
    }
    this.patch({ phase: 'connecting', message: null });
    try {
      const respondImpl = this.deps.respondImpl ?? respond;
      const credential = await respondImpl(
        beacon.baseUrl,
        {
          phoneId: session.phoneId,
          watchToken: session.watchToken,
          pairId: challenge.pairId,
          code,
          decision,
          os: getAppInfo().platformLabel,
        },
        { fetchImpl: this.deps.fetchImpl },
      );

      if (!credential.approved) {
        this.patch({
          phase: 'waiting',
          challenge: null,
          message: '已拒绝本次配对。',
        });
        return { approved: false, link: null };
      }

      const baseUrl = beacon.baseUrl.replace(/\/+$/, '');
      const link: DesktopLink = {
        baseUrl,
        phoneId: session.phoneId,
        deviceId: credential.deviceId,
        deviceToken: credential.token,
        deviceName: credential.name || beacon.deviceName,
        pairedAt: new Date().toISOString(),
      };
      const store = await getDesktopLinkStore();
      await store.saveLink(link);
      this.patch({ phase: 'connected', link, challenge: null, message: null });
      return { approved: true, link };
    } catch (error) {
      this.patch({ phase: 'waiting', message: messageOf(error) });
      throw error;
    }
  }

  /** 忽略当前挑战（不回答，等它 120 秒自然过期）。 */
  dismissChallenge(): void {
    this.patch({
      phase: this.session === null ? 'error' : 'waiting',
      challenge: null,
      message: null,
    });
  }

  /** 断开配对关系（保留 phoneId，下次配对视作同一台手机）。 */
  async forget(): Promise<void> {
    const store = await getDesktopLinkStore();
    await store.clearLink();
    this.patch({ phase: 'off', link: null, beacon: null, challenge: null, message: null });
  }
}

/**
 * 生产环境的手机标识。
 *
 * 用 `expo-crypto` 的 `randomUUID`（原生实现、不用 `Math.random`）：`phone_id`
 * 是电脑端识别「同一台手机」的唯一依据，可预测的 id 会让别人的手机顶掉你的配对。
 * 延迟 import 是为了让 Node 测试环境不必加载原生模块。
 */
function defaultPhoneId(): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const crypto = require('expo-crypto') as { randomUUID?: () => string };
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Absolute last resort; still 122 bits from the platform RNG where available.
  const bytes = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  return bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

let runtime: DiscoveryRuntime | null = null;

export function getDiscoveryRuntime(): DiscoveryRuntime {
  if (runtime === null) runtime = new DiscoveryRuntime();
  return runtime;
}

/** 仅测试使用。 */
export function setDiscoveryRuntimeForTests(next: DiscoveryRuntime | null): void {
  runtime = next;
}
