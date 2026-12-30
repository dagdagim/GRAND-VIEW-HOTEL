import { HotelSettings } from '../models/index.js';

export interface Rates {
  taxRate: number;
  serviceChargeRate: number;
}

export const round2 = (amount: number): number => Math.round(amount * 100) / 100;

/** VAT and service charge from Hotel Settings. */
export const getRates = async (): Promise<Rates> => {
  const settings = await HotelSettings.findOne().select('finance').lean();
  return {
    taxRate: settings?.finance?.taxRate ?? 0.15,
    serviceChargeRate: settings?.finance?.serviceChargeRate ?? 0.1
  };
};

export const priceOf = (subtotalRaw: number, rates: Rates) => {
  const subtotal = round2(subtotalRaw);
  const tax = round2(subtotal * rates.taxRate);
  const serviceCharge = round2(subtotal * rates.serviceChargeRate);
  return { subtotal, tax, serviceCharge, total: round2(subtotal + tax + serviceCharge) };
};
