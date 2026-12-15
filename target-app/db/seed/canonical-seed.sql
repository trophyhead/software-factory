-- Canonical seed: all names, emails, phones and tax IDs are fictional.
-- Resets the tables so it is safe to re-run.
TRUNCATE quotes, submissions, insureds, rating_factors RESTART IDENTITY CASCADE;

INSERT INTO rating_factors (line_of_business, base_rate, min_premium) VALUES
  ('cyber',                  0.008500, 2500.00),
  ('professional_liability', 0.006000, 3000.00),
  ('marine_cargo',           0.004000, 1500.00),
  ('excess_casualty',        0.003000, 5000.00);

INSERT INTO insureds (company_name, contact_name, contact_email, contact_phone, tax_id, state) VALUES
  ('Harbor Point Logistics',      'Dana Whitfield',  'dana.whitfield@example.com',  '555-0101', '98-7654301', 'FL'),
  ('Blue Mesa Software',          'Ravi Okafor',     'ravi.okafor@example.com',     '555-0102', '98-7654302', 'TX'),
  ('Granite Peak Advisors',       'Mia Lindqvist',   'mia.lindqvist@example.com',   '555-0103', '98-7654303', 'NY'),
  ('Saltmarsh Shipping Co.',      'Tomas Reyes',     'tomas.reyes@example.com',     '555-0104', '98-7654304', 'FL'),
  ('Northgate Data Systems',      'Priya Nambiar',   'priya.nambiar@example.com',   '555-0105', '98-7654305', 'CA'),
  ('Copperline Engineering',      'Walter Brandt',   'walter.brandt@example.com',   '555-0106', '98-7654306', 'TX'),
  ('Juniper Health Partners',     'Elena Marchetti', 'elena.marchetti@example.com', '555-0107', '98-7654307', 'NY'),
  ('Ironbridge Construction',     'Caleb Foster',    'caleb.foster@example.com',    '555-0108', '98-7654308', 'OH'),
  ('Tidewater Freight Lines',     'Amara Diallo',    'amara.diallo@example.com',    '555-0109', '98-7654309', 'FL'),
  ('Lumen Cloud Services',        'Hiro Tanabe',     'hiro.tanabe@example.com',     '555-0110', '98-7654310', 'WA'),
  ('Redwood Legal Group',         'Sofia Alvarez',   'sofia.alvarez@example.com',   '555-0111', '98-7654311', 'CA'),
  ('Summit Ridge Energy',         'Nolan Pierce',    'nolan.pierce@example.com',    '555-0112', '98-7654312', 'TX');

INSERT INTO submissions (insured_id, line_of_business, effective_date, expiration_date, limit_amount, deductible) VALUES
  (1,  'marine_cargo',           '2026-01-15', '2027-01-15',  5000000.00,  50000.00),
  (2,  'cyber',                  '2026-02-01', '2027-02-01',  2000000.00,  25000.00),
  (3,  'professional_liability', '2026-03-10', '2027-03-10',  3000000.00,  50000.00),
  (4,  'marine_cargo',           '2026-04-01', '2027-04-01',  8000000.00, 100000.00),
  (5,  'cyber',                  '2026-05-20', '2027-05-20',  1000000.00,  10000.00),
  (6,  'professional_liability', '2026-06-30', '2027-06-30',  4000000.00,  75000.00),
  (7,  'cyber',                  '2026-07-15', '2027-07-15',  5000000.00, 100000.00),
  (8,  'excess_casualty',        '2026-08-01', '2027-08-01', 10000000.00, 250000.00),
  (9,  'marine_cargo',           '2026-09-12', '2027-09-12',  6000000.00,  50000.00),
  (10, 'cyber',                  '2026-10-01', '2027-10-01',  3000000.00,  25000.00),
  (11, 'professional_liability', '2026-11-15', '2027-11-15',  2000000.00,  20000.00),
  (12, 'excess_casualty',        '2026-12-01', '2027-12-01',  7500000.00, 150000.00),
  (1,  'cyber',                  '2027-01-10', '2028-01-10',  1500000.00,  15000.00),
  (2,  'professional_liability', '2027-02-15', '2028-02-15',  2500000.00,  40000.00),
  (3,  'cyber',                  '2027-03-01', '2028-03-01',  4000000.00,  75000.00),
  (4,  'excess_casualty',        '2027-04-20', '2028-04-20',  9000000.00, 200000.00),
  (5,  'marine_cargo',           '2027-05-05', '2028-05-05',  3500000.00,  30000.00),
  (6,  'cyber',                  '2027-06-15', '2028-06-15',  6000000.00, 100000.00),
  (7,  'professional_liability', '2027-08-01', '2028-08-01',  1000000.00,  10000.00),
  (9,  'excess_casualty',        '2027-09-30', '2028-09-30',  5000000.00, 125000.00);
