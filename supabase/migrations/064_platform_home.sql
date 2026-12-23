-- "Super Admin" como espacio propio (fuera de las empresas).
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS is_platform_home BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_platform_home ON accounts (owner_user_id) WHERE is_platform_home;
INSERT INTO accounts (name, owner_user_id, is_company, is_platform_home)
SELECT 'Super Admin', pa.user_id, false, true FROM platform_admins pa
WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.owner_user_id = pa.user_id AND a.is_platform_home);
