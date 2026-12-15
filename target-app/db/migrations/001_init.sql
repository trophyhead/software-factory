CREATE TABLE insureds (
  id            serial PRIMARY KEY,
  company_name  text NOT NULL,
  contact_name  text NOT NULL,   -- PII
  contact_email text NOT NULL,   -- PII
  contact_phone text NOT NULL,   -- PII
  tax_id        text NOT NULL,   -- PII
  state         char(2) NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE submissions (
  id               serial PRIMARY KEY,
  insured_id       integer NOT NULL REFERENCES insureds (id),
  line_of_business text NOT NULL CHECK (line_of_business IN
                     ('cyber', 'professional_liability', 'marine_cargo', 'excess_casualty')),
  effective_date   date NOT NULL,
  expiration_date  date NOT NULL,
  limit_amount     numeric(14,2) NOT NULL,
  deductible       numeric(14,2) NOT NULL,
  status           text NOT NULL DEFAULT 'open',
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE rating_factors (
  line_of_business text PRIMARY KEY,
  base_rate        numeric(10,6) NOT NULL,  -- rate per $1 of limit
  min_premium      numeric(12,2) NOT NULL
);

CREATE TABLE quotes (
  id            serial PRIMARY KEY,
  submission_id integer NOT NULL REFERENCES submissions (id),
  base_premium  numeric(12,2) NOT NULL,
  limit_factor  numeric(10,6) NOT NULL,   -- base rate used at quote time
  total_premium numeric(12,2) NOT NULL,
  breakdown     jsonb NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
