-- Automatización de ventas: lead nuevo → tarjeta en el embudo elegido,
-- clasificada por canal, asignada por rotación equitativa; reglas fijas
-- para mover etapas y aviso de chats estancados (lo calcula la UI).

ALTER TABLE deals ADD COLUMN IF NOT EXISTS source_channel TEXT;

CREATE TABLE IF NOT EXISTS sales_automation (
  account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  pipeline_id UUID REFERENCES pipelines(id) ON DELETE SET NULL,
  new_stage_id UUID REFERENCES pipeline_stages(id) ON DELETE SET NULL,
  product_sent_stage_id UUID REFERENCES pipeline_stages(id) ON DELETE SET NULL,
  order_stage_id UUID REFERENCES pipeline_stages(id) ON DELETE SET NULL,
  auto_assign BOOLEAN NOT NULL DEFAULT false,
  agent_ids UUID[] NOT NULL DEFAULT '{}',
  last_assigned_user UUID,
  stale_days INTEGER NOT NULL DEFAULT 2 CHECK (stale_days BETWEEN 1 AND 60),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE sales_automation ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sales_automation_select ON sales_automation;
DROP POLICY IF EXISTS sales_automation_insert ON sales_automation;
DROP POLICY IF EXISTS sales_automation_update ON sales_automation;
CREATE POLICY sales_automation_select ON sales_automation FOR SELECT USING (is_account_member(account_id));
CREATE POLICY sales_automation_insert ON sales_automation FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'));
CREATE POLICY sales_automation_update ON sales_automation FOR UPDATE USING (is_account_member(account_id, 'admin'));

-- Rotación equitativa: al crear una conversación sin asesor, se asigna
-- al siguiente asesor de la lista (o de todos los owner/admin/agent).
CREATE OR REPLACE FUNCTION sales_auto_assign() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cfg sales_automation%ROWTYPE;
  next_user UUID;
BEGIN
  IF NEW.assigned_agent_id IS NOT NULL THEN RETURN NEW; END IF;
  SELECT * INTO cfg FROM sales_automation
    WHERE account_id = NEW.account_id AND enabled AND auto_assign
    FOR UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;

  WITH pool AS (
    SELECT p.user_id FROM profiles p
    WHERE p.account_id = NEW.account_id
      AND p.account_role IN ('owner', 'admin', 'agent')
      AND (cardinality(cfg.agent_ids) = 0 OR p.user_id = ANY(cfg.agent_ids))
  )
  SELECT user_id INTO next_user FROM (
    SELECT user_id, 0 AS pass FROM pool
      WHERE cfg.last_assigned_user IS NULL OR user_id > cfg.last_assigned_user
    UNION ALL
    SELECT user_id, 1 AS pass FROM pool
  ) s ORDER BY pass, user_id LIMIT 1;

  IF next_user IS NOT NULL THEN
    NEW.assigned_agent_id := next_user;
    UPDATE sales_automation SET last_assigned_user = next_user, updated_at = now()
      WHERE account_id = NEW.account_id;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'sales_auto_assign: %', SQLERRM;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS conversations_sales_auto_assign ON conversations;
CREATE TRIGGER conversations_sales_auto_assign BEFORE INSERT ON conversations
  FOR EACH ROW EXECUTE FUNCTION sales_auto_assign();

-- Lead nuevo → tarjeta (deal) en la etapa inicial del embudo elegido.
CREATE OR REPLACE FUNCTION sales_create_lead_deal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cfg sales_automation%ROWTYPE;
  stage UUID;
  owner UUID;
  assignee UUID;
  label TEXT;
  cur TEXT;
BEGIN
  SELECT * INTO cfg FROM sales_automation
    WHERE account_id = NEW.account_id AND enabled AND pipeline_id IS NOT NULL;
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM deals WHERE conversation_id = NEW.id) THEN RETURN NEW; END IF;

  stage := cfg.new_stage_id;
  IF stage IS NULL OR NOT EXISTS (
    SELECT 1 FROM pipeline_stages WHERE id = stage AND pipeline_id = cfg.pipeline_id
  ) THEN
    SELECT id INTO stage FROM pipeline_stages
      WHERE pipeline_id = cfg.pipeline_id ORDER BY position LIMIT 1;
  END IF;
  IF stage IS NULL THEN RETURN NEW; END IF;

  SELECT owner_user_id, default_currency INTO owner, cur FROM accounts WHERE id = NEW.account_id;
  SELECT id INTO assignee FROM profiles WHERE user_id = NEW.assigned_agent_id;
  SELECT COALESCE(NULLIF(c.name, ''), c.phone, 'Lead') INTO label
    FROM contacts c WHERE c.id = NEW.contact_id;

  INSERT INTO deals (user_id, account_id, pipeline_id, stage_id, contact_id,
                     conversation_id, title, value, currency, status,
                     assigned_to, source_channel)
  VALUES (COALESCE(NEW.assigned_agent_id, owner), NEW.account_id, cfg.pipeline_id, stage,
          NEW.contact_id, NEW.id, COALESCE(label, 'Lead'), 0, COALESCE(cur, 'GTQ'), 'open',
          assignee, COALESCE(NEW.channel, 'whatsapp'));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'sales_create_lead_deal: %', SQLERRM;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS conversations_sales_lead_deal ON conversations;
CREATE TRIGGER conversations_sales_lead_deal AFTER INSERT ON conversations
  FOR EACH ROW EXECUTE FUNCTION sales_create_lead_deal();
