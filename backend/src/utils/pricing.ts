import { getSettings } from '../services/settingsService.js';

export interface Rates {
  taxRate: number;
  serviceChargeRate: number;
}

export const round2 = (amount: number): number => Math.round(amount * 100) / 100;

/** VAT and service charge from Hotel Settings. */
export const getRates = async (): Promise<Rates> => {
  const { taxRate, serviceChargeRate } = (await getSettings()).finance;
  return { taxRate, serviceChargeRate };
};

/** The rates an existing price was made with, so later changes to a bill keep them. */
export const ratesWithin = (price: { subtotal: number; tax: number; serviceCharge: number }): Rates =>
  price.subtotal > 0
    ? {
        taxRate: Math.round((price.tax / price.subtotal) * 10_000) / 10_000,
        serviceChargeRate: Math.round((price.serviceCharge / price.subtotal) * 10_000) / 10_000
      }
    : { taxRate: 0, serviceChargeRate: 0 };

export const priceOf = (subtotalRaw: number, rates: Rates) => {
  const subtotal = round2(subtotalRaw);
  const tax = round2(subtotal * rates.taxRate);
  const serviceCharge = round2(subtotal * rates.serviceChargeRate);
  return { subtotal, tax, serviceCharge, total: round2(subtotal + tax + serviceCharge) };
};
