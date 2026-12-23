-- Instagram con "inicio de sesión unificado" de Meta (sin página de Facebook).
ALTER TABLE meta_connections DROP CONSTRAINT IF EXISTS meta_connections_instagram_via_check;
ALTER TABLE meta_connections ADD CONSTRAINT meta_connections_instagram_via_check
  CHECK (instagram_via IN ('page', 'instagram_login', 'unified_login'));
