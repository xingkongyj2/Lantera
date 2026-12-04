export const USD_TO_CNY_RATE = 7.2;

export function usdToCny(usd: number): number {
  return usd * USD_TO_CNY_RATE;
}

export function cnyToUsd(cny: number): number {
  return cny / USD_TO_CNY_RATE;
}

/** Formats an RMB amount already converted from USD. */
export function formatCnyAmount(amount: number, digits: number): string {
  const sign = amount < 0 ? "-" : "";
  return `${sign}¥${Math.abs(amount).toFixed(digits)}`;
}

/** Formats a non-null RMB amount, keeping small fractions visible. */
export function formatDisplayCny(amount: number): string {
  if (amount === 0) return formatCnyAmount(0, 0);
  if (amount > 0 && amount < 0.001) return `<${formatCnyAmount(0.001, 3)}`;
  const digits = Math.abs(amount) < 0.01 ? 3 : 2;
  return formatCnyAmount(amount, digits);
}
