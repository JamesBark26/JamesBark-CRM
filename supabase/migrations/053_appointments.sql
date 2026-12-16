-- Citas y reservas: tipos de cita, configuración (horario, link público,
-- recordatorios) y las citas. pg_cron llama /api/appointments/cron cada
-- 5 minutos para enviar recordatorios.

CREATE TABLE IF NOT EXISTS appointment_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  duration_min INTEGER NOT NULL DEFAULT 30 CHECK (duration_min BETWEEN 5 AND 600),
  color TEXT NOT NULL DEFAULT '#6366f1',
  description TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS appointment_types_account_idx ON appointment_types(account_id, position);

CREATE TABLE IF NOT EXISTS booking_settings (
  account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  public_enabled BOOLEAN NOT NULL DEFAULT false,
  slug TEXT UNIQUE CHECK (slug ~ '^[a-z0-9-]{3,40}$'),
  business_name TEXT,
  timezone TEXT NOT NULL DEFAULT 'America/Guatemala',
  -- {"1":[["09:00","18:00"]], ... "0" = domingo}
  hours JSONB NOT NULL DEFAULT '{"1":[["09:00","18:00"]],"2":[["09:00","18:00"]],"3":[["09:00","18:00"]],"4":[["09:00","18:00"]],"5":[["09:00","18:00"]],"6":[["09:00","13:00"]]}'::jsonb,
  slot_step_min INTEGER NOT NULL DEFAULT 30 CHECK (slot_step_min BETWEEN 5 AND 240),
  capacity INTEGER NOT NULL DEFAULT 1 CHECK (capacity BETWEEN 1 AND 50),
  min_notice_hours INTEGER NOT NULL DEFAULT 2 CHECK (min_notice_hours BETWEEN 0 AND 720),
  max_days_ahead INTEGER NOT NULL DEFAULT 30 CHECK (max_days_ahead BETWEEN 1 AND 365),
  reminder_hours INTEGER[] NOT NULL DEFAULT '{24,2}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  type_id UUID REFERENCES appointment_types(id) ON DELETE SET NULL,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  assigned_user UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('confirmed', 'cancelled', 'done', 'no_show')),
  customer_name TEXT,
  customer_phone TEXT,
  notes TEXT,
  source TEXT NOT NULL DEFAULT 'agent' CHECK (source IN ('agent', 'link')),
  reminders_sent INTEGER[] NOT NULL DEFAULT '{}',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS appointments_account_time_idx ON appointments(account_id, starts_at);
CREATE INDEX IF NOT EXISTS appointments_conversation_idx ON appointments(conversation_id);

ALTER TABLE appointment_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS appointment_types_select ON appointment_types;
DROP POLICY IF EXISTS appointment_types_write ON appointment_types;
CREATE POLICY appointment_types_select ON appointment_types FOR SELECT USING (is_account_member(account_id));
CREATE POLICY appointment_types_write ON appointment_types FOR ALL
  USING (is_account_member(account_id, 'admin')) WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS booking_settings_select ON booking_settings;
DROP POLICY IF EXISTS booking_settings_write ON booking_settings;
CREATE POLICY booking_settings_select ON booking_settings FOR SELECT USING (is_account_member(account_id));
CREATE POLICY booking_settings_write ON booking_settings FOR ALL
  USING (is_account_member(account_id, 'admin')) WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS appointments_select ON appointments;
DROP POLICY IF EXISTS appointments_insert ON appointments;
DROP POLICY IF EXISTS appointments_update ON appointments;
CREATE POLICY appointments_select ON appointments FOR SELECT USING (is_account_member(account_id));
CREATE POLICY appointments_insert ON appointments FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
CREATE POLICY appointments_update ON appointments FOR UPDATE USING (is_account_member(account_id, 'agent'));

-- Recordatorios: cada 5 minutos.
CREATE EXTENSION IF NOT EXISTS pg_cron;

CREATE OR REPLACE FUNCTION appointments_cron_tick() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_url TEXT;
  v_secret TEXT;
BEGIN
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'push_dispatch_url';
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'push_dispatch_secret';
  IF v_url IS NULL OR v_secret IS NULL THEN RETURN; END IF;
  PERFORM net.http_post(
    url := replace(v_url, '/api/push/dispatch', '/api/appointments/cron'),
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
    timeout_milliseconds := 20000
  );
END $$;
REVOKE ALL ON FUNCTION appointments_cron_tick() FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'appointments-reminders';
SELECT cron.schedule('appointments-reminders', '*/5 * * * *', 'SELECT public.appointments_cron_tick()');
