import { useSyncExternalStore } from "react";
import { activeLocale, intlLocale } from "./i18n";

export type BillingCurrency = "CNY" | "USD";

export const DEFAULT_BILLING_CURRENCY: BillingCurrency = "CNY";
export const USD_TO_CNY_RATE = 7.2;

const STORAGE_KEY = "lantera-billing-currency";

const listeners = new Set<() => void>();
let override: BillingCurrency | null = null;

function readStore(): BillingCurrency | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw === "CNY" || raw === "USD" ? raw : null;
  } catch {
    return null;
  }
}

export function readBillingCurrency(): BillingCurrency {
  return override ?? readStore() ?? DEFAULT_BILLING_CURRENCY;
}

export function setBillingCurrency(currency: BillingCurrency): void {
  const prev = readBillingCurrency();
  override = currency;
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(STORAGE_KEY, currency);
  } catch {
  }
  if (prev !== currency) {
    for (const listener of listeners) listener();
  }
}

export function resetBillingCurrencyForTest(): void {
  override = null;
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(STORAGE_KEY);
  } catch {
  }
  for (const listener of listeners) listener();
}

export function subscribeBillingCurrency(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useBillingCurrency(): BillingCurrency {
  return useSyncExternalStore(subscribeBillingCurrency, readBillingCurrency, readBillingCurrency);
}

export function convertUsd(usd: number, currency: BillingCurrency = readBillingCurrency()): number {
  return currency === "CNY" ? usd * USD_TO_CNY_RATE : usd;
}

export function toUsdFromBilling(amount: number, currency: BillingCurrency = readBillingCurrency()): number {
  return currency === "CNY" ? amount / USD_TO_CNY_RATE : amount;
}

/** Formats an amount already expressed in `currency`. */
export function formatCurrencyAmount(amount: number, digits: number, currency: BillingCurrency = readBillingCurrency()): string {
  if (currency === "CNY") {
    const sign = amount < 0 ? "-" : "";
    return `${sign}¥${Math.abs(amount).toFixed(digits)}`;
  }
  if (activeLocale() === "en") return `$${amount.toFixed(digits)}`;
  return new Intl.NumberFormat(intlLocale(), {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    useGrouping: false,
  }).format(amount);
}

/** Formats a non-null amount already expressed in `currency`, keeping small fractions visible. */
export function formatDisplayCost(amount: number, currency: BillingCurrency = readBillingCurrency()): string {
  if (amount === 0) return formatCurrencyAmount(0, 0, currency);
  if (amount > 0 && amount < 0.001) return `<${formatCurrencyAmount(0.001, 3, currency)}`;
  const digits = Math.abs(amount) < 0.01 ? 3 : 2;
  return formatCurrencyAmount(amount, digits, currency);
}
