-- Enrutador de webhooks multiempresa. La app de Meta solo tiene una URL de
-- webhook para Messenger/Instagram; el CRM "hub" reenvía los eventos de
-- páginas/cuentas de otras empresas a su propio CRM.
CREATE TABLE IF NOT EXISTS webhook_forwards (
  object_id TEXT PRIMARY KEY,            -- page_id, instagram_account_id o waba_id
  channel TEXT NOT NULL CHECK (channel IN ('messenger', 'instagram', 'whatsapp')),
  target_url TEXT NOT NULL CHECK (target_url ~ '^https://'),
  label TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE webhook_forwards ENABLE ROW LEVEL SECURITY;
-- Sin políticas: sólo el service role la usa.
