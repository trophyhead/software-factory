const DAY_MS = 24 * 60 * 60 * 1000;

function parseDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

function formatDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Policy term is one year from the effective date. Dates are YYYY-MM-DD. */
export function computeExpirationDate(effectiveDate: string): string {
  const effective = parseDate(effectiveDate);
  return formatDate(new Date(effective.getTime() + 365 * 24 * 60 * 60 * 1000));
}

/** Number of days between two YYYY-MM-DD dates. */
export function termDays(effective: string, expiration: string): number {
  return Math.round((parseDate(expiration).getTime() - parseDate(effective).getTime()) / DAY_MS);
}

export function isValidDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && formatDate(parseDate(value)) === value;
}
