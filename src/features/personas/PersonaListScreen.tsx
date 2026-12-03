import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, Stack } from 'expo-router';
import {
  Banner,
  GroupedSection,
  LoadingState,
  Row,
  Screen,
} from '@/components/ui';
import { typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { usePersonaStore } from '@/stores/personaStore';
import type { Persona } from '@/types/persona';

function personaTitle(persona: Persona): string {
  const prefix =
    persona.avatar !== null && persona.avatar.trim().length > 0
      ? `${persona.avatar.trim()} `
      : '';
  const badges = [
    persona.isDefault ? '默认' : null,
    persona.isBuiltin ? '内置' : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return `${prefix}${persona.name}${badges.length > 0 ? ` · ${badges}` : ''}`;
}

function SwitchButton({
  persona,
  active,
  onSwitch,
}: {
  persona: Persona;
  active: boolean;
  onSwitch: (persona: Persona) => void;
}) {
  const theme = useColorTheme();
  if (active) {
    return (
      <View style={styles.activeTag}>
        <Text
          maxFontSizeMultiplier={1.4}
          style={[styles.activeText, { color: theme.colors.success }]}
        >
          ✓ 当前
        </Text>
      </View>
    );
  }
  return (
    <Pressable
      accessibilityLabel={`切换到 ${persona.name}`}
      accessibilityRole="button"
      onPress={() => onSwitch(persona)}
      style={({ pressed }) => [
        styles.switchButton,
        { borderColor: theme.colors.accent },
        pressed && styles.pressed,
      ]}
    >
      <Text
        maxFontSizeMultiplier={1.4}
        style={[styles.switchText, { color: theme.colors.accent }]}
      >
        切换
      </Text>
    </Pressable>
  );
}

export function PersonaListScreen() {
  const theme = useColorTheme();
  const personas = usePersonaStore((state) => state.personas);
  const activePersonaId = usePersonaStore((state) => state.activePersonaId);
  const isLoaded = usePersonaStore((state) => state.isLoaded);
  const isLoading = usePersonaStore((state) => state.isLoading);
  const error = usePersonaStore((state) => state.error);
  const hydrate = usePersonaStore((state) => state.hydrate);
  const switchPersona = usePersonaStore((state) => state.switchPersona);
  const resetToDefaultPersona = usePersonaStore(
    (state) => state.resetToDefaultPersona,
  );
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const handleSwitch = async (persona: Persona) => {
    setNotice(null);
    const ok = await switchPersona(persona.id);
    if (ok) {
      setNotice(`已切换到「${persona.name}」，下一条消息将使用新人格。`);
    }
  };

  const builtins = personas.filter((persona) => persona.isBuiltin);
  const customs = personas.filter((persona) => !persona.isBuiltin);
  const activeName =
    personas.find((persona) => persona.id === activePersonaId)?.name ?? '未选择';

  return (
    <>
      <Stack.Screen options={{ title: '人格管理' }} />
      <Screen
        subtitle="Persona 决定助手的性格与表达方式，不影响 Provider、模型或预算。"
        title="人格管理"
      >
        {error !== null ? (
          <Banner
            message={error}
            title="本地数据库"
            variant="danger"
          />
        ) : null}
        {notice !== null ? (
          <Banner message={notice} title="切换成功" variant="success" />
        ) : null}

        <Banner
          message={`当前人格：${activeName}。切换后，下一次真实 AI 请求立即使用新人格。`}
          title="当前人格"
          variant="info"
        />

        {!isLoaded && isLoading ? (
          <LoadingState label="正在加载本地 Persona…" />
        ) : null}

        <GroupedSection title={`内置人格（${builtins.length}）`}>
          {builtins.map((persona) => (
            <Row
              key={persona.id}
              onPress={() => router.push(`/personas/edit?id=${persona.id}`)}
              right={
                <SwitchButton
                  active={persona.id === activePersonaId}
                  onSwitch={(item) => void handleSwitch(item)}
                  persona={persona}
                />
              }
              subtitle={persona.description}
              title={personaTitle(persona)}
            />
          ))}
        </GroupedSection>

        <GroupedSection
          footer="自定义人格可以编辑、复制和删除；内置人格不可删除，可复制后修改。"
          title={`自定义人格（${customs.length}）`}
        >
          {customs.length === 0 ? (
            <View style={styles.empty}>
              <Text
                maxFontSizeMultiplier={1.6}
                style={[styles.emptyText, { color: theme.colors.textSecondary }]}
              >
                还没有自定义人格。点击下方“新建人格”开始。
              </Text>
            </View>
          ) : (
            customs.map((persona) => (
              <Row
                key={persona.id}
                onPress={() => router.push(`/personas/edit?id=${persona.id}`)}
                right={
                  <SwitchButton
                    active={persona.id === activePersonaId}
                    onSwitch={(item) => void handleSwitch(item)}
                    persona={persona}
                  />
                }
                subtitle={persona.description}
                title={personaTitle(persona)}
              />
            ))
          )}
        </GroupedSection>

        <GroupedSection title="操作">
          <Row
            onPress={() => router.push('/personas/edit')}
            title="新建人格"
            value="＋"
          />
          <Row
            onPress={async () => {
              const ok = await resetToDefaultPersona();
              if (ok) {
                setNotice('已恢复默认 JARVIS 人格。');
              }
            }}
            title="恢复默认 JARVIS"
            value="默认"
          />
        </GroupedSection>
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  activeTag: {
    alignItems: 'center',
    minWidth: 64,
  },
  activeText: {
    ...typography.subheadline,
    fontWeight: '600',
    textAlign: 'right',
  },
  switchButton: {
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    minWidth: 64,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  switchText: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.7,
  },
  empty: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  emptyText: {
    ...typography.subheadline,
  },
});
