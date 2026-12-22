-- Instagram sin página de Facebook (API de Instagram con inicio de sesión
-- de Instagram). Se guarda en meta_connections con page_id = 'iglogin:<id>'
-- e instagram_via = 'instagram_login'; el token es de Instagram, no de página.
ALTER TABLE meta_connections ADD COLUMN IF NOT EXISTS instagram_via TEXT NOT NULL DEFAULT 'page'
  CHECK (instagram_via IN ('page', 'instagram_login'));
ALTER TABLE meta_connections ADD COLUMN IF NOT EXISTS instagram_token_expires_at TIMESTAMPTZ;
