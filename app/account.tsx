import { useState } from 'react';
import { Alert } from 'react-native';
import { router } from 'expo-router';
import { Row, GroupedSection, Screen } from '@/components/ui';
import { useAuthStore } from '@/stores/authStore';

/**
 * 账户与安全（二级页面）。
 * 未登录时显示登录/注册入口；已登录时显示账户信息与退出。
 */
export default function AccountScreen() {
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const [busy, setBusy] = useState(false);

  const confirmLogout = () => {
    Alert.alert('退出登录', '确定要退出当前账户吗？', [
      { text: '取消', style: 'cancel' },
      {
        text: '退出',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          await logout();
          setBusy(false);
        },
      },
    ]);
  };

  return (
    <Screen subtitle="登录、注册与账户状态。" title="账户与安全">
      {user === null ? (
        <GroupedSection footer="注册后可在多设备间同步设置。">
          <Row
            icon={{ name: 'person.badge.plus', tone: 'blue' }}
            onPress={() => router.push('/register')}
            title="注册账户"
            value="创建"
          />
          <Row
            icon={{ name: 'person.crop.circle', tone: 'purple' }}
            onPress={() => router.push('/register')}
            title="登录"
            value="已有账户"
          />
        </GroupedSection>
      ) : (
        <GroupedSection title="当前账户">
          <Row title="昵称" value={user.name} />
          <Row title="ID" value={user.id} />
          <Row title="邮箱" value={user.email ?? '未填写'} />
          <Row title="角色" value={ROLE_LABEL[user.role]} />
          <Row
            destructive
            onPress={busy ? undefined : confirmLogout}
            title="退出登录"
          />
        </GroupedSection>
      )}
    </Screen>
  );
}

const ROLE_LABEL: Record<'owner' | 'admin' | 'member', string> = {
  owner: '所有者',
  admin: '管理员',
  member: '成员',
};
