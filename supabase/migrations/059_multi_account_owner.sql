-- Multimarca: el Super Admin puede ser dueño de varias empresas.
DROP INDEX IF EXISTS idx_accounts_one_per_owner;
CREATE INDEX IF NOT EXISTS idx_accounts_owner ON accounts(owner_user_id);
