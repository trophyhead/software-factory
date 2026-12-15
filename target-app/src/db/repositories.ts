import { pool } from "./pool.js";
import type { LineOfBusiness, RatingFactor } from "../domain/rating.js";

export interface SubmissionRow {
  id: number;
  insured_id: number;
  company_name: string;
  state: string;
  line_of_business: LineOfBusiness;
  effective_date: string;
  expiration_date: string;
  limit_amount: number;
  deductible: number;
  status: string;
}

export interface NewSubmission {
  insuredId: number;
  lineOfBusiness: LineOfBusiness;
  effectiveDate: string;
  expirationDate: string;
  limitAmount: number;
  deductible: number;
}

export interface QuoteRow {
  id: number;
  submission_id: number;
  base_premium: number;
  total_premium: number;
  breakdown: Array<{ label: string; amount: number }>;
  created_at: string;
}

// Dates are cast to text and numerics to float so rows are plain JSON values.
const SUBMISSION_SELECT = `
  SELECT s.id, s.insured_id, i.company_name, i.state, s.line_of_business,
         s.effective_date::text AS effective_date,
         s.expiration_date::text AS expiration_date,
         s.limit_amount::float8 AS limit_amount,
         s.deductible::float8 AS deductible,
         s.status
    FROM submissions s
    JOIN insureds i ON i.id = s.insured_id`;

export async function listSubmissions(): Promise<SubmissionRow[]> {
  const { rows } = await pool.query<SubmissionRow>(`${SUBMISSION_SELECT} ORDER BY s.id`);
  return rows;
}

export async function getSubmission(id: number): Promise<SubmissionRow | null> {
  const { rows } = await pool.query<SubmissionRow>(`${SUBMISSION_SELECT} WHERE s.id = $1`, [id]);
  return rows[0] ?? null;
}

export async function insuredExists(id: number): Promise<boolean> {
  const { rowCount } = await pool.query("SELECT 1 FROM insureds WHERE id = $1", [id]);
  return (rowCount ?? 0) > 0;
}

export async function createSubmission(input: NewSubmission): Promise<SubmissionRow> {
  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO submissions
       (insured_id, line_of_business, effective_date, expiration_date, limit_amount, deductible)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [
      input.insuredId,
      input.lineOfBusiness,
      input.effectiveDate,
      input.expirationDate,
      input.limitAmount,
      input.deductible,
    ],
  );
  const created = await getSubmission(rows[0]!.id);
  return created!;
}

export async function getRatingFactor(line: LineOfBusiness): Promise<RatingFactor | null> {
  const { rows } = await pool.query<{ base_rate: number; min_premium: number }>(
    `SELECT base_rate::float8 AS base_rate, min_premium::float8 AS min_premium
       FROM rating_factors WHERE line_of_business = $1`,
    [line],
  );
  const row = rows[0];
  return row ? { baseRate: row.base_rate, minPremium: row.min_premium } : null;
}

export async function insertQuote(
  submissionId: number,
  basePremium: number,
  limitFactor: number,
  totalPremium: number,
  breakdown: Array<{ label: string; amount: number }>,
): Promise<QuoteRow> {
  const { rows } = await pool.query<QuoteRow>(
    `INSERT INTO quotes (submission_id, base_premium, limit_factor, total_premium, breakdown)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, submission_id, base_premium::float8 AS base_premium,
               total_premium::float8 AS total_premium, breakdown, created_at::text AS created_at`,
    [submissionId, basePremium, limitFactor, totalPremium, JSON.stringify(breakdown)],
  );
  return rows[0]!;
}

export async function getQuote(id: number): Promise<QuoteRow | null> {
  const { rows } = await pool.query<QuoteRow>(
    `SELECT id, submission_id, base_premium::float8 AS base_premium,
            total_premium::float8 AS total_premium, breakdown, created_at::text AS created_at
       FROM quotes WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}
