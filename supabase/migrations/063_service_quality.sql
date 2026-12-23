-- Calidad de servicio: horario de atención + mensaje fuera de horario,
-- reasignación por demora, encuesta de satisfacción y registro de errores.

CREATE SCHEMA IF NOT EXISTS respaldo_20261223b;
CREATE TABLE IF NOT EXISTS respaldo_20261223b.sales_automation AS SELECT * FROM public.sales_automation;
CREATE TABLE IF NOT EXISTS respaldo_20261223b.conversations AS SELECT * FROM public.conversations;

ALTER TABLE sales_automation
  ADD COLUMN IF NOT EXISTS business_hours JSONB NOT NULL DEFAULT
    '{"1":["08:00","18:00"],"2":["08:00","18:00"],"3":["08:00","18:00"],"4":["08:00","18:00"],"5":["08:00","18:00"],"6":["08:00","13:00"]}'::jsonb,
  ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'America/Guatemala',
  ADD COLUMN IF NOT EXISTS away_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS away_message TEXT NOT NULL DEFAULT
    '¡Hola! Gracias por escribirnos. En este momento estamos fuera de horario; te responderemos en cuanto abramos. 🙌',
  ADD COLUMN IF NOT EXISTS reassign_minutes INTEGER CHECK (reassign_minutes IS NULL OR reassign_minutes BETWEEN 5 AND 1440),
  ADD COLUMN IF NOT EXISTS csat_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS csat_message TEXT NOT NULL DEFAULT
    '¡Gracias por escribirnos! ¿Cómo calificarías la atención que recibiste? Responde con un número del 1 (mala) al 5 (excelente).';

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS away_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS csat_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS csat_score SMALLINT CHECK (csat_score BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS csat_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reassigned_at TIMESTAMPTZ;

-- ¿Está la empresa dentro de horario ahora?
CREATE OR REPLACE FUNCTION account_is_open(p_account UUID) RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE cfg sales_automation%ROWTYPE; loc TIMESTAMP; win JSONB;
BEGIN
  SELECT * INTO cfg FROM sales_automation WHERE account_id = p_account;
  IF NOT FOUND THEN RETURN TRUE; END IF;
  loc := now() AT TIME ZONE cfg.timezone;
  win := cfg.business_hours -> extract(dow FROM loc)::int::text;
  IF win IS NULL OR jsonb_array_length(win) < 2 THEN RETURN FALSE; END IF;
  RETURN loc::time >= (win->>0)::time AND loc::time < (win->>1)::time;
END $$;
REVOKE EXECUTE ON FUNCTION account_is_open(UUID) FROM anon;

-- Reasignación: chats abiertos cuyo último mensaje es del cliente y lleva
-- más de N minutos sin respuesta (dentro de horario) pasan al siguiente asesor.
CREATE OR REPLACE FUNCTION sales_reassign_stale() RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r RECORD; next_user UUID; n INTEGER := 0;
BEGIN
  FOR r IN
    SELECT c.id, c.account_id, c.assigned_agent_id, s.agent_ids
    FROM conversations c
    JOIN sales_automation s ON s.account_id = c.account_id
    WHERE s.enabled AND s.auto_assign AND s.reassign_minutes IS NOT NULL
      AND c.status <> 'closed' AND c.assigned_agent_id IS NOT NULL
      AND (c.reassigned_at IS NULL OR c.reassigned_at < now() - make_interval(mins => s.reassign_minutes))
      AND account_is_open(c.account_id)
      AND EXISTS (
        SELECT 1 FROM messages m WHERE m.id = (
          SELECT m2.id FROM messages m2 WHERE m2.conversation_id = c.id ORDER BY m2.created_at DESC LIMIT 1)
        AND m.sender_type = 'customer'
        AND m.created_at < now() - make_interval(mins => s.reassign_minutes))
  LOOP
    SELECT p.user_id INTO next_user FROM profiles p
    WHERE p.account_id = r.account_id AND p.account_role IN ('owner','admin','agent')
      AND p.user_id <> r.assigned_agent_id
      AND (cardinality(r.agent_ids) = 0 OR p.user_id = ANY(r.agent_ids))
      AND NOT EXISTS (SELECT 1 FROM platform_admins pa WHERE pa.user_id = p.user_id)
    ORDER BY (SELECT count(*) FROM conversations x WHERE x.assigned_agent_id = p.user_id AND x.status <> 'closed'), p.user_id
    LIMIT 1;
    IF next_user IS NOT NULL THEN
      UPDATE conversations SET assigned_agent_id = next_user, reassigned_at = now() WHERE id = r.id;
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION sales_reassign_stale() FROM anon, authenticated;

SELECT cron.unschedule('sales-reassign') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'sales-reassign');
SELECT cron.schedule('sales-reassign', '*/5 * * * *', 'SELECT public.sales_reassign_stale()');

-- Registro de errores de la plataforma (sólo lo ve el Super Admin).
CREATE TABLE IF NOT EXISTS platform_error_log (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  source TEXT NOT NULL,
  message TEXT NOT NULL,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS idx_platform_error_log_created ON platform_error_log (created_at DESC);
ALTER TABLE platform_error_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_error_log_select ON platform_error_log;
CREATE POLICY platform_error_log_select ON platform_error_log FOR SELECT USING (is_platform_admin());

-- Limpieza: guarda 30 días.
SELECT cron.unschedule('error-log-cleanup') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'error-log-cleanup');
SELECT cron.schedule('error-log-cleanup', '17 3 * * *', $c$DELETE FROM public.platform_error_log WHERE created_at < now() - interval '30 days'$c$);

-- Satisfacción en analíticas por empresa.
CREATE OR REPLACE FUNCTION crm_csat(p_account UUID, p_from TIMESTAMPTZ, p_to TIMESTAMPTZ) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'responses', count(*),
    'avg', round(avg(csat_score)::numeric, 2),
    'dist', jsonb_build_object('1', count(*) FILTER (WHERE csat_score=1), '2', count(*) FILTER (WHERE csat_score=2),
      '3', count(*) FILTER (WHERE csat_score=3), '4', count(*) FILTER (WHERE csat_score=4), '5', count(*) FILTER (WHERE csat_score=5)))
  FROM conversations WHERE account_id = p_account AND csat_at >= p_from AND csat_at < p_to;
$$;
REVOKE EXECUTE ON FUNCTION crm_csat(UUID, TIMESTAMPTZ, TIMESTAMPTZ) FROM anon, authenticated;
