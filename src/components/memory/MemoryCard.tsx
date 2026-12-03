import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Card, IconBadge, type IconTone, type SymbolName } from '@/components/ui';
import { spacing, typography } from '@/constants/theme';
import { useColorTheme } from '@/hooks/useColorTheme';
import { memoryCategoryLabel } from '@/constants/memory';
import type { MemoryCategory, MemoryEntry } from '@/types/memory';
import { formatDate } from '@/utils/format';

const CATEGORY_ICONS: Record<MemoryCategory, SymbolName> = {
  profile: 'person.fill',
  work: 'briefcase.fill',
  preference: 'heart.fill',
  project: 'folder.fill',
  other: 'square.grid.2x2.fill',
};

const CATEGORY_TONES: Record<MemoryCategory, IconTone> = {
  profile: 'blue',
  work: 'teal',
  preference: 'purple',
  project: 'orange',
  other: 'green',
};

type MemoryCardProps = {
  memory: MemoryEntry;
  onEdit: (memory: MemoryEntry) => void;
  onDelete: (memory: MemoryEntry) => void;
};

export function MemoryCard({ memory, onEdit, onDelete }: MemoryCardProps) {
  const theme = useColorTheme();

  return (
    <Card style={styles.card}>
      <View style={styles.header}>
        <IconBadge
          icon={CATEGORY_ICONS[memory.category]}
          tone={CATEGORY_TONES[memory.category]}
        />
        <View style={styles.headerText}>
          <Text style={[styles.tagText, { color: theme.colors.textSecondary }]}>
            {memoryCategoryLabel(memory.category)}
          </Text>
          <Text style={[styles.date, { color: theme.colors.textTertiary }]}>
            {formatDate(memory.updatedAt)}
          </Text>
        </View>
      </View>

      <Text style={[styles.content, { color: theme.colors.text }]}>
        {memory.content}
      </Text>

      <View
        style={[styles.actions, { borderTopColor: theme.colors.separator }]}
      >
        <Pressable
          accessibilityLabel={`编辑记忆：${memory.content}`}
          accessibilityRole="button"
          onPress={() => onEdit(memory)}
          style={({ pressed }) => [
            styles.actionButton,
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.actionText, { color: theme.colors.accent }]}>
            编辑
          </Text>
        </Pressable>
        <Pressable
          accessibilityLabel={`删除记忆：${memory.content}`}
          accessibilityRole="button"
          onPress={() => onDelete(memory)}
          style={({ pressed }) => [
            styles.actionButton,
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.actionText, { color: theme.colors.danger }]}>
            删除
          </Text>
        </Pressable>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
    padding: 0,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  headerText: {
    flexShrink: 1,
    gap: 2,
    minWidth: 0,
  },
  tagText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  date: {
    ...typography.caption,
  },
  content: {
    ...typography.body,
    paddingHorizontal: spacing.lg,
  },
  actions: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.sm,
  },
  actionButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.md,
  },
  actionText: {
    ...typography.subheadline,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.55,
  },
});