-- Taskware v1.2: Admin User Profile, scrypt Password Storage & Session Revocation

CREATE TABLE IF NOT EXISTS users (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email               text UNIQUE NOT NULL,
  display_name        text NOT NULL DEFAULT 'Admin',
  password_hash       text NOT NULL,
  role                text NOT NULL DEFAULT 'admin',
  token_version       integer NOT NULL DEFAULT 1,
  password_changed_at timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
