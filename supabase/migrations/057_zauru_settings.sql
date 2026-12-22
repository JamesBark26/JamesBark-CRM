-- Zauru por marca. El token va cifrado (ENCRYPTION_KEY). Sin políticas RLS:
-- sólo el servidor (service role) lee y escribe esta tabla.
CREATE TABLE IF NOT EXISTS zauru_settings (
  account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT true,
  user_email TEXT,
  user_token TEXT,
  entity_id TEXT,
  entity_name TEXT,
  agency_id TEXT,
  agency_name TEXT,
  payee_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE zauru_settings ENABLE ROW LEVEL SECURITY;
