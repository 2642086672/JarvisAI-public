/**
 * 设备配对页（V2-UNIFIED 模块 C 的电脑端）。
 *
 * 与旧的二维码面板分工不同，不是替代：
 *
 * - 旧 `PairingPanel`：生成 180 秒一次性二维码，手机扫码领取**控制台令牌**
 *   （PC-BRIDGE / QR v1 的路径，仍然可用，不动它）。
 * - 本页：手机先在设置里打开「接受服务端连接」，电脑端这里就能看见它，
 *   点「配对连接」→ 电脑显示 `482-910`，手机同时收到同一个码 → 两侧人工核对
 *   → 手机点同意 → 手机拿到一把**设备专用令牌**（只能读写记忆/项目/成本，
 *   进不了设置页，也导不了数据库）。
 *
 * 核对码本身不是密钥：它从电脑端推给手机，单靠 6 位数字证明不了任何事。
 * 真正防中间人的是「两块屏幕上的数字必须一致」这一眼人工比对。所以这个页面
 * 的排版刻意把码放得很大，并同时显示手机的机型与 IP，让操作者确认自己配的
 * 是手边这台机器。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import type { DiscoveryDevices, PairingChallenge, PairedDevice } from "../api/types";
import { useApp } from "../context";
import { useAsync, usePolling, shortTime } from "../hooks";
import { Badge, Banner, Card, Empty, Spinner, Stat } from "../components/ui";

type Phase = "idle" | "pending" | "approved" | "rejected" | "expired";

export default function DevicesPage() {
  const { client, health, notify } = useApp();
  const devices = useAsync<DiscoveryDevices>(() => client.discoveryDevices(), []);
  const paired = useAsync(() => client.pairedDevices(), []);
  const [challenge, setChallenge] = useState<PairingChallenge | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const challengeRef = useRef<string | null>(null);
  challengeRef.current = challenge?.pair_id ?? null;

  const refresh = useCallback(() => {
    devices.reload();
    paired.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [devices.reload, paired.reload]);

  // Presence moves on its own (the phone's long-poll refreshes it), so the list has to
  // follow without the operator reloading. 5 s is far below the 45 s presence TTL.
  usePolling(refresh, 5000);

  const beginPairing = useCallback(
    async (phoneId: string) => {
      setBusy(phoneId);
      setError(null);
      try {
        const created = await client.startPairing(phoneId);
        setChallenge(created);
        setPhase("pending");
      } catch (err) {
        const message =
          err instanceof ApiError ? err.message : err instanceof Error ? err.message : String(err);
        setError(message);
        // A 409 means a challenge is already live for that phone; refresh the list so
        // the operator sees it rather than guessing.
        refresh();
      } finally {
        setBusy(null);
      }
    },
    [client, refresh],
  );

  const cancel = useCallback(async () => {
    const id = challengeRef.current;
    if (!id) return;
    try {
      await client.cancelChallenge(id);
    } catch {
      /* already gone: the outcome is the same */
    }
    setChallenge(null);
    setPhase("idle");
    refresh();
  }, [client, refresh]);

  // Poll the decision while a code is on screen. 1.5 s keeps the "approved" flip
  // feeling immediate without hammering the daemon.
  usePolling(
    () => {
      const id = challengeRef.current;
      if (!id) return;
      client
        .pairingChallenge(id)
        .then((next) => {
          setChallenge((current) => (current ? { ...current, ...next } : next));
          if (next.status === "approved") {
            setPhase("approved");
            paired.reload();
            devices.reload();
          } else if (next.status === "rejected") {
            setPhase("rejected");
          } else if (next.status === "expired") {
            setPhase("expired");
          }
        })
        .catch((err) => {
          if (err instanceof ApiError && (err.status === 404 || err.status === 410)) {
            setPhase("expired");
          }
        });
    },
    1500,
    phase === "pending",
  );

  // The countdown is derived from the server's ``expires_in`` so the two screens can
  // never disagree about how long is left.
  const [remaining, setRemaining] = useState<number>(0);
  useEffect(() => {
    if (!challenge) return;
    setRemaining(challenge.expires_in);
    if (phase !== "pending") return;
    const id = window.setInterval(() => {
      setRemaining((current) => (current > 0 ? current - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [challenge, phase]);

  const revoke = useCallback(
    async (deviceId: string) => {
      setBusy(deviceId);
      try {
        await client.revokeDevice(deviceId);
        notify("ok", "已解除该手机的配对");
        paired.reload();
        devices.reload();
      } catch (err) {
        notify("error", err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(null);
      }
    },
    [client, notify, paired, devices],
  );

  const phones = devices.data?.phones ?? [];
  const pairedList: PairedDevice[] = paired.data?.devices ?? [];
  const live = pairedList.filter((item) => !item.revoked);

  return (
    <div className="stack">
      {(devices.error || paired.error) && (
        <Banner kind="error" action={<button className="btn btn-sm" onClick={refresh}>重试</button>}>
          {devices.error ?? paired.error}
        </Banner>
      )}

      {devices.data && !devices.data.lan_enabled && (
        <Banner kind="warn">
          {health?.platform === "darwin" ? (
            <>
              守护进程当前只监听回环地址，手机在 Wi-Fi 上找不到它。请用{" "}
              <code className="inline">./desktop/mac/start-mac.sh --lan</code> 重启，再让手机重新打开开关。
            </>
          ) : (
            <>
              守护进程当前只监听回环地址，手机在 Wi-Fi 上找不到它。请用{" "}
              <code className="inline">start-win.ps1</code> 启动，或设置{" "}
              <code className="inline">JARVIS_DESKTOP_ALLOW_LAN=1</code> 后重启，再让手机重新打开开关。
            </>
          )}
        </Banner>
      )}

      {error && <Banner kind="error">{error}</Banner>}

      <div className="grid grid-3">
        <Stat label="局域网内手机" value={devices.data ? phones.length : "—"} sub="已报到（45 秒内活跃）" />
        <Stat
          label="在线"
          value={devices.data ? phones.filter((item) => item.online).length : "—"}
          sub="账号有效期内"
        />
        <Stat label="已配对" value={paired.data ? live.length : "—"} sub="持有设备令牌" />
      </div>

      {challenge && phase !== "idle" && (
        <Card
          title="核对码"
          hint="手机屏幕上应显示完全相同的数字。不一致就点取消 —— 那说明有人在中间。"
          actions={
            phase === "pending" ? (
              <button className="btn btn-sm" onClick={cancel}>
                取消
              </button>
            ) : (
              <button
                className="btn btn-sm"
                onClick={() => {
                  setChallenge(null);
                  setPhase("idle");
                }}
              >
                关闭
              </button>
            )
          }
        >
          <div className="pair-code-block">
            <div className={`pair-code ${phase === "pending" ? "" : "pair-code-done"}`}>
              {challenge.code}
            </div>
            <div className="pair-code-meta">
              {phase === "pending" && (
                <>
                  <Badge kind="accent" dot>
                    等待手机确认
                  </Badge>
                  <span className="mono">{remaining}s 后失效</span>
                  <span className="faint">剩余尝试次数 {challenge.attempts_left}</span>
                </>
              )}
              {phase === "approved" && (
                <Badge kind="ok" dot>
                  配对成功，手机已拿到设备令牌
                </Badge>
              )}
              {phase === "rejected" && (
                <Badge kind="danger" dot>
                  手机拒绝了本次配对
                </Badge>
              )}
              {phase === "expired" && (
                <Badge kind="warn" dot>
                  核对码已失效，请重新发起
                </Badge>
              )}
            </div>
            <div className="faint" style={{ fontSize: 12 }}>
              目标手机：{challenge.phone_id} · 电脑端 {challenge.device_name ?? ""}{" "}
              {challenge.platform_label ?? ""}
            </div>
          </div>
        </Card>
      )}

      <Card
        title="局域网内的手机"
        hint="手机在设置里打开「接受服务端连接」后就会出现在这里"
        actions={
          <button className="btn btn-sm" onClick={refresh}>
            刷新
          </button>
        }
      >
        {devices.loading && !devices.data && <Spinner />}
        {devices.data && phones.length === 0 && (
          <Empty>
            没有发现手机。请确认：手机与电脑在同一 Wi-Fi、电脑端已允许局域网监听、手机上的开关已打开。
          </Empty>
        )}
        {phones.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>手机</th>
                <th>系统</th>
                <th>地址</th>
                <th>最近活动</th>
                <th>状态</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {phones.map((phone) => (
                <tr key={phone.phone_id}>
                  <td>
                    <div>{phone.device_name}</div>
                    <div className="mono faint" style={{ fontSize: 11 }}>
                      {phone.phone_id}
                      {phone.app_version ? ` · v${phone.app_version}` : ""}
                    </div>
                  </td>
                  <td>{phone.os || "—"}</td>
                  <td className="mono">{phone.ip || "—"}</td>
                  <td>
                    {phone.online ? (
                      <Badge kind="ok" dot>
                        在线
                      </Badge>
                    ) : (
                      <Badge kind="neutral">已离线</Badge>
                    )}
                    <div className="faint" style={{ fontSize: 11 }}>
                      {phone.online ? `${phone.seconds_since_seen}s 前` : shortTime(phone.last_seen)}
                    </div>
                  </td>
                  <td>
                    {phone.paired ? <Badge kind="accent">已配对</Badge> : <Badge kind="neutral">未配对</Badge>}
                  </td>
                  <td>
                    <button
                      className="btn btn-primary btn-sm"
                      disabled={busy === phone.phone_id || !phone.online || phone.paired}
                      onClick={() => beginPairing(phone.phone_id)}
                      title={phone.paired ? "该手机已持有设备令牌，如需换令牌请先解除配对" : "生成 6 位核对码"}
                    >
                      {busy === phone.phone_id ? "生成中…" : phone.paired ? "已配对" : "配对连接"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="已配对的手机" hint="设备令牌只能读写记忆、项目与成本；改设置、导数据库仍需电脑端控制台">
        {paired.loading && !paired.data && <Spinner />}
        {paired.data && pairedList.length === 0 && <Empty>还没有配对过的手机。</Empty>}
        {pairedList.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>设备</th>
                <th>手机标识</th>
                <th>配对时间</th>
                <th>状态</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {pairedList.map((device) => (
                <tr key={device.device_id} className={device.revoked ? "row-muted" : undefined}>
                  <td>
                    <div>{device.name}</div>
                    <div className="mono faint" style={{ fontSize: 11 }}>
                      {device.device_id} · {device.os || "?"}
                      {device.app_version ? ` · v${device.app_version}` : ""}
                    </div>
                  </td>
                  <td className="mono" style={{ fontSize: 11 }}>
                    {device.phone_id}
                  </td>
                  <td>{shortTime(device.created_at)}</td>
                  <td>
                    {device.revoked ? (
                      <Badge kind="neutral">已解除</Badge>
                    ) : device.online ? (
                      <Badge kind="ok" dot>
                        在线
                      </Badge>
                    ) : (
                      <Badge kind="accent">已授权</Badge>
                    )}
                  </td>
                  <td>
                    {!device.revoked && (
                      <button
                        className="btn btn-sm"
                        disabled={busy === device.device_id}
                        onClick={() => revoke(device.device_id)}
                      >
                        解除配对
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
