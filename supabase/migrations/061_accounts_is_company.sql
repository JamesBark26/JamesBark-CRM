-- Espacios personales (creados al registrarse) no son empresas: no salen
-- en el panel de Empresas; sus correos salen en la sección Usuarios.
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS is_company BOOLEAN NOT NULL DEFAULT true;
