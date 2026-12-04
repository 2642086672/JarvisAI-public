import { useEffect, useState } from 'react';
import { Banner, EmptyState, GroupedSection, Row, Screen } from '@/components/ui';
import {
  authClient,
  AuthError,
  type AuthUser,
} from '@/services/auth/authClient';
import { getAccessToken as getToken, useAuthStore } from '@/stores/authStore';

/**
 * 用户管理（二级页面，接口预留）。
 * 只有管理员可见；后端未配置时显示空态与原因，不展示假用户列表。
 */
export default function UsersScreen() {
  const user = useAuthStore((state) => state.user);
  const [items, setItems] = useState<AuthUser[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const isAdmin = user !== null && (user.role === 'owner' || user.role === 'admin');

  useEffect(() => {
    if (!isAdmin) {
      return;
    }
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const token = await getToken();
        if (token === null) {
          throw new AuthError('UNAUTHORIZED', '未登录。');
        }
        const page = await authClient.listUsers(token);
        if (!cancelled) {
          setItems(page.items);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof AuthError ? err.message : '读取用户失败。');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  if (!isAdmin) {
    return (
      <Screen title="用户管理">
        <EmptyState
          description="只有管理员可以查看用户列表。"
          icon="lock.fill"
          title="无访问权限"
        />
      </Screen>
    );
  }

  return (
    <Screen subtitle="管理账户与角色。" title="用户管理">
      {error !== null ? <Banner message={error} variant="warning" /> : null}
      {!loading && items.length === 0 && error === null ? (
        <EmptyState
          description="账户服务接入后，这里会显示真实用户。"
          icon="person.2.fill"
          title="暂无用户数据"
        />
      ) : null}
      <GroupedSection title="用户">
        {items.map((item) => (
          <Row
            key={item.id}
            subtitle={item.email ?? undefined}
            title={item.name}
            value={item.role}
          />
        ))}
      </GroupedSection>
    </Screen>
  );
}
