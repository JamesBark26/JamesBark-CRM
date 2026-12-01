-- ============================================================
-- 048: WhatsApp Business app coexistence (Embedded Signup)
--
-- Coexistence lets a business keep using the WhatsApp Business app on
-- its phone while the same number is connected to the Cloud API (this
-- CRM). The number is onboarded through Meta's Embedded Signup flow
-- (`featureType: whatsapp_business_app_onboarding`) instead of pasting
-- ids + token by hand.
--
-- After onboarding Meta expects two one-shot sync requests within 24h
-- (contacts and chat history). Their request ids are kept for support,
-- and the outcome of each is surfaced in Settings.
-- ============================================================

ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS onboarding_method TEXT NOT NULL DEFAULT 'manual'
    CHECK (onboarding_method IN ('manual', 'embedded_signup', 'coexistence')),
  ADD COLUMN IF NOT EXISTS coexistence_onboarded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS contacts_sync_request_id TEXT,
  ADD COLUMN IF NOT EXISTS contacts_sync_error TEXT,
  ADD COLUMN IF NOT EXISTS history_sync_request_id TEXT,
  ADD COLUMN IF NOT EXISTS history_sync_error TEXT,
  -- 'pending' | 'in_progress' | 'completed' | 'declined'
  ADD COLUMN IF NOT EXISTS history_sync_status TEXT,
  ADD COLUMN IF NOT EXISTS history_sync_progress INTEGER,
  -- Last `account_update` event Meta sent for this WABA
  -- (e.g. PARTNER_REMOVED, ACCOUNT_OFFBOARDED, ACCOUNT_RECONNECTED).
  ADD COLUMN IF NOT EXISTS last_account_event TEXT,
  ADD COLUMN IF NOT EXISTS last_account_event_at TIMESTAMPTZ;

-- Where a message row came from, when it did not go through the CRM:
--   'business_app' — sent by the business from the WhatsApp Business
--                    app on the phone (smb_message_echoes webhook)
--   'history'      — imported from the phone's chat history at
--                    onboarding (history webhook)
-- NULL for everything sent or received through the CRM itself.
ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS source TEXT
    CHECK (source IS NULL OR source IN ('business_app', 'history'));
