import { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams, Stack } from 'expo-router';
import {
  Banner,
  Button,
  GroupedSection,
  Screen,
  SegmentedControl,
} from '@/components/ui';
import type { SegmentedControlOption } from '@/components/ui/SegmentedControl';
import { useColorTheme } from '@/hooks/useColorTheme';
import type { Id } from '@/types/jarvis-contracts';
import type { ProactivityLevel } from '@/types/persona';
import { PROACTIVITY_LABELS } from '@/types/persona';
import { usePersonaStore } from '@/stores/personaStore';
import { PersonaAvatar, PersonaTextField } from './components';

const PROACTIVITY_OPTIONS: readonly SegmentedControlOption<ProactivityLevel>[] =
  [
    { value: 'low', label: PROACTIVITY_LABELS.low },
    { value: 'medium', label: PROACTIVITY_LABELS.medium },
    { value: 'high', label: PROACTIVITY_LABELS.high },
  ];

type FormState = {
  name: string;
  description: string;
  avatar: string;
  personality: string;
  communicationStyle: string;
  proactivityLevel: ProactivityLevel;
  preferredSalutation: string;
  customInstructions: string;
};

const EMPTY_FORM: FormState = {
  name: '',
  description: '',
  avatar: '🤖',
  personality: '',
  communicationStyle: '',
  proactivityLevel: 'medium',
  preferredSalutation: '你',
  customInstructions: '',
};

function formFromPersona(persona: {
  name: string;
  description: string;
  avatar: string | null;
  personality: string;
  communicationStyle: string;
  proactivityLevel: ProactivityLevel;
  preferredSalutation: string;
  customInstructions: string;
}): FormState {
  return {
    name: persona.name,
    description: persona.description,
    avatar: persona.avatar ?? '',
    personality: persona.personality,
    communicationStyle: persona.communicationStyle,
    proactivityLevel: persona.proactivityLevel,
    preferredSalutation: persona.preferredSalutation,
    customInstructions: persona.customInstructions,
  };
}

export function PersonaEditScreen() {
  const theme = useColorTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const routeId: Id = typeof params.id === 'string' ? params.id : 'new';
  const isCreate = routeId === 'new';

  const persona = usePersonaStore((state) =>
    state.personas.find((item) => item.id === routeId),
  );
  const isLoaded = usePersonaStore((state) => state.isLoaded);
  const isLoading = usePersonaStore((state) => state.isLoading);
  const isSaving = usePersonaStore((state) => state.isSaving);
  const storeError = usePersonaStore((state) => state.error);
  const hydrate = usePersonaStore((state) => state.hydrate);
  const createPersona = usePersonaStore((state) => state.createPersona);
  const updatePersona = usePersonaStore((state) => state.updatePersona);
  const deletePersona = usePersonaStore((state) => state.deletePersona);
  const copyPersona = usePersonaStore((state) => state.copyPersona);

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [loadedId, setLoadedId] = useState<Id | 'new' | null>(
    isCreate ? 'new' : null,
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (isCreate) {
      setForm(EMPTY_FORM);
      setLoadedId('new');
      return;
    }
    if (persona !== undefined && loadedId !== persona.id) {
      setForm(formFromPersona(persona));
      setLoadedId(persona.id);
      setFormError(null);
      setSavedNotice(null);
    }
  }, [isCreate, loadedId, persona]);

  const patch = useCallback(<K extends keyof FormState>(
    key: K,
    value: FormState[K],
  ) => {
    setForm((previous) => ({ ...previous, [key]: value }));
  }, []);

  const handleSave = async () => {
    setSavedNotice(null);
    const name = form.name.trim();
    if (name.length === 0) {
      setFormError('请填写人格名称。');
      return;
    }
    const payload = {
      name,
      description: form.description.trim(),
      avatar: form.avatar.trim().length > 0 ? form.avatar.trim() : null,
      personality: form.personality.trim(),
      communicationStyle: form.communicationStyle.trim(),
      proactivityLevel: form.proactivityLevel,
      preferredSalutation: form.preferredSalutation.trim(),
      customInstructions: form.customInstructions.trim(),
    };

    if (isCreate) {
      const createdId = await createPersona(payload);
      if (createdId === null) {
        setFormError(storeError ?? '保存失败，请稍后重试。');
        return;
      }
      router.replace(`/personas/edit?id=${createdId}`);
      setSavedNotice('人格已创建。');
      return;
    }

    const ok = await updatePersona({ id: routeId, ...payload });
    if (!ok) {
      setFormError(storeError ?? '保存失败，请稍后重试。');
      return;
    }
    setFormError(null);
    setSavedNotice('人格已保存。');
    router.back();
  };

  const handleCopy = async () => {
    if (isCreate) {
      return;
    }
    const createdId = await copyPersona(routeId);
    if (createdId === null) {
      setFormError(storeError ?? '复制失败，请稍后重试。');
      return;
    }
    router.replace(`/personas/edit?id=${createdId}`);
  };

  const handleDelete = () => {
    if (isCreate || persona === undefined) {
      return;
    }
    if (persona.isBuiltin) {
      Alert.alert(
        '无法删除内置人格',
        '内置人格不可删除。如需调整，可先复制为自定义人格后再编辑。',
      );
      return;
    }
    Alert.alert(
      '删除人格',
      `确定删除「${persona.name}」吗？删除后无法恢复。若这是当前人格，将自动切换回默认 JARVIS。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: async () => {
            const ok = await deletePersona(routeId);
            if (ok) {
              router.back();
            } else {
              setFormError(storeError ?? '删除失败，请稍后重试。');
            }
          },
        },
      ],
    );
  };

  const missingPersona = !isCreate && isLoaded && !isLoading && persona === undefined;

  return (
    <>
      <Stack.Screen options={{ title: isCreate ? '新建人格' : '人格详情' }} />
      <Screen
        subtitle={
          isCreate
            ? '创建自定义人格，保存后可继续编辑与切换。'
            : 'Persona 只影响表达与交互，不改变模型或预算。'
        }
        title={isCreate ? '新建人格' : '人格详情'}
      >
        {storeError !== null && formError === null ? (
          <Banner message={storeError} title="保存失败" variant="danger" />
        ) : null}
        {formError !== null ? (
          <Banner message={formError} title="请检查输入" variant="warning" />
        ) : null}
        {savedNotice !== null ? (
          <Banner message={savedNotice} title="完成" variant="success" />
        ) : null}
        {missingPersona ? (
          <Banner
            message="没有找到该人格。它可能已被删除。"
            title="不可用"
            variant="warning"
          />
        ) : null}

        {!isCreate && isLoaded && persona === undefined ? (
          <View style={styles.loadingWrap}>
            <Text style={[styles.loadingText, { color: theme.colors.textSecondary }]}>
              正在读取人格…
            </Text>
          </View>
        ) : null}

        <GroupedSection title="人格标识">
          <View style={styles.identityRow}>
            <PersonaAvatar name={form.name} value={form.avatar} />
            <View style={styles.identityText}>
              <Text
                maxFontSizeMultiplier={1.4}
                style={[styles.identityTitle, { color: theme.colors.text }]}
              >
                {form.name.trim().length > 0 ? form.name : '未命名人格'}
              </Text>
              <Text
                maxFontSizeMultiplier={1.6}
                style={[
                  styles.identitySub,
                  { color: theme.colors.textSecondary },
                ]}
              >
                {persona?.isBuiltin ? '内置人格 · 可编辑，不可删除' : '自定义人格'}
              </Text>
            </View>
          </View>
          <PersonaTextField
            label="名称"
            maxLength={40}
            onChangeText={(value) => patch('name', value)}
            placeholder="例如：技术专家"
            value={form.name}
          />
          <PersonaTextField
            label="简介"
            maxLength={120}
            onChangeText={(value) => patch('description', value)}
            placeholder="一句话介绍这个人格"
            value={form.description}
          />
          <PersonaTextField
            label="图标（可选）"
            maxLength={8}
            onChangeText={(value) => patch('avatar', value)}
            placeholder="🤖 或首字母"
            value={form.avatar}
          />
        </GroupedSection>

        <GroupedSection title="性格与表达">
          <PersonaTextField
            hint="描述价值观、判断方式、擅长的领域。"
            label="性格特点"
            maxLength={400}
            multiline
            onChangeText={(value) => patch('personality', value)}
            placeholder="例如：严谨务实，先分析再给方案"
            value={form.personality}
          />
          <PersonaTextField
            hint="描述语气、长度、结构和使用习惯。"
            label="说话风格"
            maxLength={400}
            multiline
            onChangeText={(value) => patch('communicationStyle', value)}
            placeholder="例如：结论先行，必要时分点说明"
            value={form.communicationStyle}
          />
          <View style={styles.proactivityRow}>
            <Text
              maxFontSizeMultiplier={1.4}
              style={[styles.proactivityLabel, { color: theme.colors.textSecondary }]}
            >
              主动程度
            </Text>
            <SegmentedControl
              onChange={(value) => patch('proactivityLevel', value)}
              options={PROACTIVITY_OPTIONS}
              value={form.proactivityLevel}
            />
          </View>
          <PersonaTextField
            hint="为空时使用中性称呼。"
            label="称呼方式"
            maxLength={20}
            onChangeText={(value) => patch('preferredSalutation', value)}
            placeholder="例如：先生"
            value={form.preferredSalutation}
          />
          <PersonaTextField
            hint="仅影响表达与交互，不能覆盖系统安全规则。"
            label="自定义系统指令"
            maxLength={800}
            multiline
            onChangeText={(value) => patch('customInstructions', value)}
            placeholder="例如：回答技术问题时附上验证步骤"
            value={form.customInstructions}
          />
        </GroupedSection>

        <GroupedSection title="操作">
          <View style={styles.actionStack}>
            <Button
              disabled={isSaving || missingPersona}
              onPress={() => void handleSave()}
              title={isCreate ? '创建人格' : '保存修改'}
            />
            {!isCreate ? (
              <Button
                disabled={isSaving || missingPersona}
                onPress={() => void handleCopy()}
                title="复制为自定义人格"
                variant="secondary"
              />
            ) : null}
            {!isCreate ? (
              <Button
                disabled={isSaving || missingPersona}
                onPress={handleDelete}
                title={persona?.isBuiltin ? '删除内置人格' : '删除人格'}
                variant="danger"
              />
            ) : null}
          </View>
        </GroupedSection>
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  identityRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  identityText: {
    flex: 1,
    gap: 2,
  },
  identityTitle: {
    fontSize: 17,
    fontWeight: '600',
  },
  identitySub: {
    fontSize: 13,
  },
  proactivityRow: {
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  proactivityLabel: {
    fontSize: 13,
    textTransform: 'uppercase',
  },
  actionStack: {
    gap: 8,
    padding: 16,
  },
  loadingWrap: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  loadingText: {
    fontSize: 15,
  },
});
