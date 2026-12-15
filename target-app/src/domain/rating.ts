import { roundCents } from "./money.js";

export type LineOfBusiness =
  | "cyber"
  | "professional_liability"
  | "marine_cargo"
  | "excess_casualty";

export const LINES_OF_BUSINESS: readonly LineOfBusiness[] = [
  "cyber",
  "professional_liability",
  "marine_cargo",
  "excess_casualty",
];

export interface RatingInput {
  lineOfBusiness: LineOfBusiness;
  limitAmount: number;
  deductible: number;
  state: string;
}

export interface RatingFactor {
  baseRate: number; // rate per $1 of limit
  minPremium: number;
}

export interface PremiumResult {
  basePremium: number;
  deductibleCredit: number;
  statePremiumTax: number;
  total: number;
  lines: Array<{ label: string; amount: number }>;
}

export function deductibleCreditRate(deductible: number): number {
  if (deductible >= 100_000) return 0.1;
  if (deductible >= 50_000) return 0.05;
  return 0;
}

export function statePremiumTaxRate(state: string): number {
  switch (state.toUpperCase()) {
    case "FL":
      return 0.0175;
    case "NY":
      return 0.036;
    case "TX":
      return 0.016;
    default:
      return 0.02;
  }
}

export function computePremium(input: RatingInput, factor: RatingFactor): PremiumResult {
  const basePremium = roundCents(input.limitAmount * factor.baseRate);
  const deductibleCredit = roundCents(basePremium * deductibleCreditRate(input.deductible));
  const subtotal = Math.max(roundCents(basePremium - deductibleCredit), factor.minPremium);
  const statePremiumTax = roundCents(subtotal * statePremiumTaxRate(input.state));
  const total = roundCents(subtotal + statePremiumTax);

  const lines = [
    { label: "Base premium", amount: basePremium },
    { label: "Deductible credit", amount: -deductibleCredit },
    { label: "Premium after minimum", amount: subtotal },
    { label: `State premium tax (${input.state.toUpperCase()})`, amount: statePremiumTax },
  ];
  return { basePremium, deductibleCredit, statePremiumTax, total, lines };
}
