import express from "express";
import type { NextFunction, Request, Response } from "express";
import { fileURLToPath } from "node:url";
import { LINES_OF_BUSINESS, computePremium } from "./domain/rating.js";
import type { LineOfBusiness } from "./domain/rating.js";
import { computeExpirationDate, isValidDate } from "./domain/term.js";
import {
  createSubmission,
  getRatingFactor,
  getSubmission,
  insertQuote,
  insuredExists,
  listSubmissions,
} from "./db/repositories.js";

const publicDir = fileURLToPath(new URL("../public", import.meta.url));

function parseId(raw: string | undefined): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Returns a list of validation errors; empty means the body is acceptable. */
function validateNewSubmission(body: Record<string, unknown>): string[] {
  const errors: string[] = [];
  if (!Number.isInteger(body.insuredId) || (body.insuredId as number) <= 0) {
    errors.push("insuredId must be a positive integer");
  }
  if (!LINES_OF_BUSINESS.includes(body.lineOfBusiness as LineOfBusiness)) {
    errors.push(`lineOfBusiness must be one of ${LINES_OF_BUSINESS.join(", ")}`);
  }
  if (typeof body.effectiveDate !== "string" || !isValidDate(body.effectiveDate)) {
    errors.push("effectiveDate must be a valid YYYY-MM-DD date");
  }
  if (typeof body.limitAmount !== "number" || !(body.limitAmount > 0)) {
    errors.push("limitAmount must be a positive number");
  }
  if (typeof body.deductible !== "number" || !(body.deductible >= 0)) {
    errors.push("deductible must be a non-negative number");
  }
  return errors;
}

export function createApp(): express.Express {
  const app = express();
  app.use(express.json());

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/api/submissions", async (_req, res) => {
    res.json(await listSubmissions());
  });

  app.get("/api/submissions/:id", async (req, res) => {
    const id = parseId(req.params.id);
    if (id === null) return void res.status(400).json({ error: "invalid id" });
    const submission = await getSubmission(id);
    if (!submission) return void res.status(404).json({ error: "submission not found" });
    res.json(submission);
  });

  app.post("/api/submissions", async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const errors = validateNewSubmission(body);
    if (errors.length > 0) return void res.status(400).json({ errors });
    if (!(await insuredExists(body.insuredId as number))) {
      return void res.status(404).json({ error: "insured not found" });
    }
    const effectiveDate = body.effectiveDate as string;
    const created = await createSubmission({
      insuredId: body.insuredId as number,
      lineOfBusiness: body.lineOfBusiness as LineOfBusiness,
      effectiveDate,
      expirationDate: computeExpirationDate(effectiveDate),
      limitAmount: body.limitAmount as number,
      deductible: body.deductible as number,
    });
    res.status(201).json(created);
  });

  app.post("/api/submissions/:id/quote", async (req, res) => {
    const id = parseId(req.params.id);
    if (id === null) return void res.status(400).json({ error: "invalid id" });
    const submission = await getSubmission(id);
    if (!submission) return void res.status(404).json({ error: "submission not found" });
    const factor = await getRatingFactor(submission.line_of_business);
    if (!factor) return void res.status(404).json({ error: "rating factor not found" });

    const premium = computePremium(
      {
        lineOfBusiness: submission.line_of_business,
        limitAmount: submission.limit_amount,
        deductible: submission.deductible,
        state: submission.state,
      },
      factor,
    );
    const quote = await insertQuote(
      id,
      premium.basePremium,
      factor.baseRate,
      premium.total,
      premium.lines,
    );
    res.status(201).json(quote);
  });

  app.use(express.static(publicDir));

  // Express 4 does not catch async rejections; log message only (never PII).
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error("request failed:", err.message);
    res.status(500).json({ error: "internal error" });
  });

  return app;
}
