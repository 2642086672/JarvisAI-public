// T1.8-B migration: Persona persistence.
// Persona is intentionally separate from providers/models/conversations.
// Built-in rows are seeded by SqlitePersonaRepository (idempotent INSERT OR
// IGNORE) so their prompt text has a single source of truth in TypeScript.
export const V006_PERSONA_SQL = String.raw`
CREATE TABLE personas (
  id                   TEXT PRIMARY KEY,
  name                 TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description          TEXT NOT NULL DEFAULT '',
  avatar               TEXT,
  personality          TEXT NOT NULL DEFAULT '',
  communication_style  TEXT NOT NULL DEFAULT '',
  proactivity_level    TEXT NOT NULL DEFAULT 'medium'
                       CHECK (proactivity_level IN ('low','medium','high')),
  preferred_salutation TEXT NOT NULL DEFAULT '',
  custom_instructions  TEXT NOT NULL DEFAULT '',
  is_builtin           INTEGER NOT NULL DEFAULT 0 CHECK (is_builtin IN (0,1)),
  is_default           INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0,1)),
  is_active            INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0,1)),
  created_at           INTEGER NOT NULL,
  updated_at           INTEGER NOT NULL,
  sort_order           INTEGER NOT NULL DEFAULT 0,
  CHECK (is_default = 0 OR is_builtin = 1)
);

CREATE INDEX ix_personas_list ON personas(sort_order ASC, created_at ASC);
CREATE UNIQUE INDEX ux_personas_active ON personas(is_active)
  WHERE is_active = 1;

PRAGMA user_version = 6;
`;
