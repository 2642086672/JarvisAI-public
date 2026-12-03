import type { Id } from '@/types/jarvis-contracts';
import type { SqlDb } from '@/services/database/sqlDb';
import {
  BUILTIN_PERSONAS,
  getBuiltinPersonaSeed,
} from '@/services/personas/builtinPersonas';
import type {
  NewPersonaInput,
  Persona,
  PersonaUpdateInput,
  ProactivityLevel,
} from '@/types/persona';
import {
  DEFAULT_PERSONA_ID,
  PROACTIVITY_LEVELS,
} from '@/types/persona';
import type { PersonaRepository } from './contracts';

type PersonaRow = {
  id: string;
  name: string;
  description: string;
  avatar: string | null;
  personality: string;
  communication_style: string;
  proactivity_level: string;
  preferred_salutation: string;
  custom_instructions: string;
  is_builtin: number;
  is_default: number;
  is_active: number;
  created_at: number;
  updated_at: number;
  sort_order: number;
};

export type PersonaRepositoryErrorCode =
  | 'BUILTIN_IMMUTABLE'
  | 'NOT_FOUND'
  | 'INVALID';

export class PersonaRepositoryError extends Error {
  constructor(
    message: string,
    readonly code: PersonaRepositoryErrorCode,
  ) {
    super(message);
    this.name = 'PersonaRepositoryError';
  }
}

const PERSONA_SELECT = `
  SELECT id, name, description, avatar, personality, communication_style,
         proactivity_level, preferred_salutation, custom_instructions,
         is_builtin, is_default, is_active, created_at, updated_at, sort_order
  FROM personas
`;

function toProactivity(value: string): ProactivityLevel {
  return PROACTIVITY_LEVELS.includes(value as ProactivityLevel)
    ? (value as ProactivityLevel)
    : 'medium';
}

function mapPersona(row: PersonaRow): Persona {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    avatar: row.avatar,
    personality: row.personality,
    communicationStyle: row.communication_style,
    proactivityLevel: toProactivity(row.proactivity_level),
    preferredSalutation: row.preferred_salutation,
    customInstructions: row.custom_instructions,
    isBuiltin: row.is_builtin === 1,
    isDefault: row.is_default === 1,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    sortOrder: row.sort_order,
  };
}

function requireName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    throw new PersonaRepositoryError('人格名称不能为空。', 'INVALID');
  }
  return trimmed;
}

function normalizeAvatar(avatar: string | null): string | null {
  if (avatar === null || avatar.trim().length === 0) {
    return null;
  }
  return avatar.trim().slice(0, 8);
}

export class SqlitePersonaRepository implements PersonaRepository {
  private builtinsEnsured = false;

  constructor(private readonly db: SqlDb) {}

  async ensureBuiltins(): Promise<void> {
    if (this.builtinsEnsured) {
      return;
    }
    const now = Date.now();
    await this.db.withTransactionAsync(async () => {
      for (const seed of BUILTIN_PERSONAS) {
        await this.db.runAsync(
          `INSERT INTO personas
            (id, name, description, avatar, personality, communication_style,
             proactivity_level, preferred_salutation, custom_instructions,
             is_builtin, is_default, is_active, created_at, updated_at, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, ?, ?, ?)
           ON CONFLICT(id) DO NOTHING`,
          [
            seed.id,
            seed.name,
            seed.description,
            seed.avatar,
            seed.personality,
            seed.communicationStyle,
            seed.proactivityLevel,
            seed.preferredSalutation,
            seed.customInstructions,
            seed.isDefault ? 1 : 0,
            now,
            now,
            seed.sortOrder,
          ],
        );
      }

      // 仅在没有激活人格时启用默认 JARVIS；不覆盖用户当前选择。
      const active = await this.db.getFirstAsync<{ count: number }>(
        'SELECT COUNT(*) AS count FROM personas WHERE is_active = 1',
      );
      if (Number(active?.count ?? 0) === 0) {
        await this.db.runAsync(
          'UPDATE personas SET is_active = 1, updated_at = ? WHERE id = ?',
          [now, DEFAULT_PERSONA_ID],
        );
      }
    });
    this.builtinsEnsured = true;
  }

  async listPersonas(): Promise<readonly Persona[]> {
    await this.ensureBuiltins();
    const rows = await this.db.getAllAsync<PersonaRow>(
      `${PERSONA_SELECT}
       ORDER BY sort_order ASC, created_at ASC, id ASC`,
    );
    return rows.map(mapPersona);
  }

  async getPersona(id: Id): Promise<Persona | null> {
    await this.ensureBuiltins();
    const row = await this.db.getFirstAsync<PersonaRow>(
      `${PERSONA_SELECT} WHERE id = ?`,
      [id],
    );
    return row === null ? null : mapPersona(row);
  }

  async getActivePersona(): Promise<Persona | null> {
    await this.ensureBuiltins();
    const row = await this.db.getFirstAsync<PersonaRow>(
      `${PERSONA_SELECT} WHERE is_active = 1 LIMIT 1`,
    );
    return row === null ? null : mapPersona(row);
  }

  async getDefaultPersona(): Promise<Persona | null> {
    await this.ensureBuiltins();
    const row = await this.db.getFirstAsync<PersonaRow>(
      `${PERSONA_SELECT} WHERE is_default = 1 ORDER BY sort_order ASC LIMIT 1`,
    );
    return row === null ? null : mapPersona(row);
  }

  async createPersona(input: NewPersonaInput): Promise<Persona> {
    await this.ensureBuiltins();
    const name = requireName(input.name);
    const now = Date.now();
    const id = `per_${now.toString(36)}_${Math.floor(Math.random() * 0xffff)
      .toString(16)
      .padStart(4, '0')}`;
    const nextOrder = await this.db.getFirstAsync<{ next_order: number }>(
      'SELECT COALESCE(MAX(sort_order), 4) + 1 AS next_order FROM personas',
    );

    await this.db.runAsync(
      `INSERT INTO personas
        (id, name, description, avatar, personality, communication_style,
         proactivity_level, preferred_salutation, custom_instructions,
         is_builtin, is_default, is_active, created_at, updated_at, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?)`,
      [
        id,
        name,
        input.description.trim(),
        normalizeAvatar(input.avatar),
        input.personality.trim(),
        input.communicationStyle.trim(),
        input.proactivityLevel,
        input.preferredSalutation.trim(),
        input.customInstructions.trim(),
        now,
        now,
        Number(nextOrder?.next_order ?? 5),
      ],
    );

    const created = await this.getPersona(id);
    if (created === null) {
      throw new PersonaRepositoryError('人格创建后读取失败。', 'INVALID');
    }
    return created;
  }

  async updatePersona(input: PersonaUpdateInput): Promise<void> {
    await this.ensureBuiltins();
    const name = requireName(input.name);
    const existing = await this.getPersona(input.id);
    if (existing === null) {
      throw new PersonaRepositoryError('人格不存在。', 'NOT_FOUND');
    }
    await this.db.runAsync(
      `UPDATE personas
       SET name = ?, description = ?, avatar = ?, personality = ?,
           communication_style = ?, proactivity_level = ?,
           preferred_salutation = ?, custom_instructions = ?, updated_at = ?
       WHERE id = ?`,
      [
        name,
        input.description.trim(),
        normalizeAvatar(input.avatar),
        input.personality.trim(),
        input.communicationStyle.trim(),
        input.proactivityLevel,
        input.preferredSalutation.trim(),
        input.customInstructions.trim(),
        Date.now(),
        input.id,
      ],
    );
  }

  async deletePersona(id: Id): Promise<void> {
    await this.ensureBuiltins();
    const existing = await this.getPersona(id);
    if (existing === null) {
      throw new PersonaRepositoryError('人格不存在。', 'NOT_FOUND');
    }
    if (existing.isBuiltin) {
      throw new PersonaRepositoryError(
        '内置人格不可删除，可复制后编辑自定义人格。',
        'BUILTIN_IMMUTABLE',
      );
    }

    const now = Date.now();
    await this.db.withTransactionAsync(async () => {
      if (existing.isActive) {
        const fallback = await this.db.getFirstAsync<{ id: string }>(
          `SELECT id FROM personas
           WHERE is_default = 1 AND id <> ?
           ORDER BY sort_order ASC LIMIT 1`,
          [id],
        );
        const fallbackId = fallback?.id ?? DEFAULT_PERSONA_ID;
        await this.db.runAsync(
          'UPDATE personas SET is_active = 0, updated_at = ? WHERE id = ?',
          [now, id],
        );
        await this.db.runAsync(
          'UPDATE personas SET is_active = 1, updated_at = ? WHERE id = ?',
          [now, fallbackId],
        );
      }
      await this.db.runAsync('DELETE FROM personas WHERE id = ?', [id]);
    });
  }

  async setActivePersona(id: Id): Promise<void> {
    await this.ensureBuiltins();
    const existing = await this.getPersona(id);
    if (existing === null) {
      throw new PersonaRepositoryError('人格不存在。', 'NOT_FOUND');
    }
    if (existing.isActive) {
      return;
    }
    const now = Date.now();
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync(
        'UPDATE personas SET is_active = 0, updated_at = ? WHERE is_active = 1',
        [now],
      );
      await this.db.runAsync(
        'UPDATE personas SET is_active = 1, updated_at = ? WHERE id = ?',
        [now, id],
      );
    });
  }

  async resetToDefaultPersona(): Promise<Persona> {
    await this.ensureBuiltins();
    const defaultPersona =
      (await this.getDefaultPersona()) ??
      (await this.getPersona(DEFAULT_PERSONA_ID));
    if (defaultPersona === null) {
      throw new PersonaRepositoryError('默认人格不存在。', 'NOT_FOUND');
    }
    await this.setActivePersona(defaultPersona.id);
    return (await this.getPersona(defaultPersona.id)) ?? defaultPersona;
  }

  /** 供 Store 复制人格时读取稳定的内置判定（避免复制内置为 default）。 */
  isBuiltinId(id: Id): boolean {
    return getBuiltinPersonaSeed(id) !== null;
  }
}
