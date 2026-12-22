-- Multimarca: cada cuenta (marca) puede tener su propio logo.
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS logo_url TEXT;
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('brand-logos', 'brand-logos', true, 2097152, ARRAY['image/png','image/jpeg','image/webp','image/svg+xml'])
ON CONFLICT (id) DO NOTHING;
