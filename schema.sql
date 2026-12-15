-- KrimataOps AI — Schema PostgreSQL (Neon)

CREATE TABLE IF NOT EXISTS cost_centers (
  id SERIAL PRIMARY KEY,
  name VARCHAR(120) UNIQUE NOT NULL,
  monthly_budget NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO cost_centers (name, monthly_budget) VALUES
  ('Operações & Logística', 15000.00),
  ('Tecnologia & Cloud', 12000.00),
  ('Administrativo & RH', 20000.00),
  ('Comercial & Marketing', 10000.00)
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS transactions (
  id SERIAL PRIMARY KEY,
  cost_center_id INT REFERENCES cost_centers(id) ON DELETE SET NULL,
  description VARCHAR(255) NOT NULL,
  amount NUMERIC(12,2) NOT NULL,
  transaction_type VARCHAR(3) NOT NULL CHECK (transaction_type IN ('IN', 'OUT')),
  occurred_at DATE NOT NULL,
  has_anomaly BOOLEAN NOT NULL DEFAULT FALSE,
  anomaly_reason TEXT,
  status VARCHAR(16) NOT NULL DEFAULT 'APPROVED' CHECK (status IN ('PENDING', 'APPROVED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_audit_logs (
  id SERIAL PRIMARY KEY,
  raw_input TEXT NOT NULL,
  parsed_output JSONB NOT NULL,
  model_used VARCHAR(60) NOT NULL,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
