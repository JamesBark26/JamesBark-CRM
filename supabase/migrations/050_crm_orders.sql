-- Órdenes creadas en el CRM (resumen enviado al cliente por el chat).
CREATE TABLE IF NOT EXISTS crm_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  order_number INTEGER NOT NULL,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal NUMERIC(14,2) NOT NULL DEFAULT 0,
  shipping_method TEXT NOT NULL,
  shipping_cost NUMERIC(14,2) NOT NULL DEFAULT 0,
  total NUMERIC(14,2) NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL,
  delivery_date DATE,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'nueva',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (account_id, order_number)
);
CREATE INDEX IF NOT EXISTS crm_orders_conversation_idx
  ON crm_orders(account_id, conversation_id, created_at DESC);

-- Número correlativo por cuenta (#1, #2, …).
CREATE OR REPLACE FUNCTION crm_orders_set_number() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('crm_orders:' || NEW.account_id::text));
  SELECT COALESCE(MAX(order_number), 0) + 1 INTO NEW.order_number
    FROM crm_orders WHERE account_id = NEW.account_id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS crm_orders_number ON crm_orders;
CREATE TRIGGER crm_orders_number BEFORE INSERT ON crm_orders
  FOR EACH ROW EXECUTE FUNCTION crm_orders_set_number();

ALTER TABLE crm_orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_orders_select ON crm_orders;
DROP POLICY IF EXISTS crm_orders_insert ON crm_orders;
DROP POLICY IF EXISTS crm_orders_update ON crm_orders;
CREATE POLICY crm_orders_select ON crm_orders FOR SELECT USING (is_account_member(account_id));
CREATE POLICY crm_orders_insert ON crm_orders FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
CREATE POLICY crm_orders_update ON crm_orders FOR UPDATE USING (is_account_member(account_id, 'agent'));
