-- Notificaciones push (PWA). Los dispositivos se guardan en
-- push_subscriptions; cuando entra un mensaje de cliente o una
-- notificación de asignación, pg_net llama a /api/push/dispatch.
-- URL y secreto viven en Vault: 'push_dispatch_url', 'push_dispatch_secret'.

CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions(account_id, user_id);
ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS push_subscriptions_own ON push_subscriptions;
CREATE POLICY push_subscriptions_own ON push_subscriptions FOR SELECT USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION push_dispatch(kind TEXT, rec_id UUID) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_url TEXT;
  v_secret TEXT;
BEGIN
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'push_dispatch_url';
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'push_dispatch_secret';
  IF v_url IS NULL OR v_secret IS NULL THEN RETURN; END IF;
  PERFORM net.http_post(
    url := v_url,
    body := jsonb_build_object('kind', kind, 'id', rec_id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
    timeout_milliseconds := 5000
  );
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'push_dispatch: %', SQLERRM;
END $$;
REVOKE ALL ON FUNCTION push_dispatch(TEXT, UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION push_on_customer_message() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.sender_type = 'customer' AND COALESCE(NEW.source, '') <> 'history' THEN
    PERFORM push_dispatch('message', NEW.id);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS messages_push ON messages;
CREATE TRIGGER messages_push AFTER INSERT ON messages
  FOR EACH ROW EXECUTE FUNCTION push_on_customer_message();

CREATE OR REPLACE FUNCTION push_on_notification() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM push_dispatch('notification', NEW.id);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS notifications_push ON notifications;
CREATE TRIGGER notifications_push AFTER INSERT ON notifications
  FOR EACH ROW EXECUTE FUNCTION push_on_notification();
