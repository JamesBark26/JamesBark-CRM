-- Super Admin de la plataforma: crea empresas, entra a cualquiera y ve todo.
-- Cambiar de empresa = mover profiles.account_id del super admin (así todas
-- las reglas RLS existentes siguen funcionando sin mezclar empresas).

CREATE TABLE IF NOT EXISTS platform_admins (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE platform_admins ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_admins_self ON platform_admins;
CREATE POLICY platform_admins_self ON platform_admins FOR SELECT USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION is_platform_admin(uid UUID DEFAULT auth.uid()) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM platform_admins WHERE user_id = uid);
$$;
GRANT EXECUTE ON FUNCTION is_platform_admin(UUID) TO authenticated, service_role;

ALTER TABLE accounts ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active'
  CHECK (status IN ('active', 'paused'));

CREATE TABLE IF NOT EXISTS platform_audit_log (
  id BIGSERIAL PRIMARY KEY,
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  account_id UUID REFERENCES accounts(id) ON DELETE SET NULL,
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_audit_log_created_idx ON platform_audit_log(created_at DESC);
ALTER TABLE platform_audit_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_audit_log_admin ON platform_audit_log;
CREATE POLICY platform_audit_log_admin ON platform_audit_log FOR SELECT USING (is_platform_admin());

-- La rotación de leads no debe asignarle chats al Super Admin.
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
      AND NOT EXISTS (SELECT 1 FROM platform_admins pa WHERE pa.user_id = p.user_id)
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

-- Super Admin inicial.
INSERT INTO platform_admins (user_id)
SELECT id FROM auth.users WHERE email = 'sistemas@wgroup.com.gt'
ON CONFLICT DO NOTHING;
