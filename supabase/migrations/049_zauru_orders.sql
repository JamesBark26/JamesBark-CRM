-- Órdenes de venta / cotizaciones creadas en Zauru desde el CRM.
CREATE TABLE IF NOT EXISTS zauru_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  zauru_id BIGINT,
  order_number TEXT,
  total NUMERIC(14,2),
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  memo TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS zauru_orders_conversation_idx
  ON zauru_orders(account_id, conversation_id, created_at DESC);

ALTER TABLE zauru_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS zauru_orders_select ON zauru_orders;
DROP POLICY IF EXISTS zauru_orders_insert ON zauru_orders;

CREATE POLICY zauru_orders_select ON zauru_orders FOR SELECT
  USING (is_account_member(account_id));
CREATE POLICY zauru_orders_insert ON zauru_orders FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));
