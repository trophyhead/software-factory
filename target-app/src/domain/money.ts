/** Round to 2 decimals, half-up, avoiding binary float drift (e.g. 1.005). */
export function roundCents(n: number): number {
  const sign = n < 0 ? -1 : 1;
  const cents = Math.round(Number((Math.abs(n) * 100).toPrecision(15)));
  return (sign * cents) / 100;
}
