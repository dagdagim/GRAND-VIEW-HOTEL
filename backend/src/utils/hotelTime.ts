/**
 * The hotel runs on Addis Ababa time (UTC+3, no daylight saving); the server runs on UTC.
 * Stay dates are calendar days stored as midnight UTC, so "today" must be the hotel's day.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const HOTEL_OFFSET_MS = 3 * 60 * 60 * 1000;

/** The hotel's calendar day for a moment, as midnight UTC (comparable with stay dates). */
export const hotelDay = (moment: Date = new Date()): Date => {
  const local = new Date(moment.getTime() + HOTEL_OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
};

export const addDays = (day: Date, count: number): Date => new Date(day.getTime() + count * DAY_MS);

/** The real moment a hotel day begins. Use it to filter timestamps such as createdAt or paidAt. */
export const dayStart = (day: Date): Date => new Date(day.getTime() - HOTEL_OFFSET_MS);

export const dayKey = (day: Date): string => day.toISOString().slice(0, 10);

export const nightsBetween = (from: Date, to: Date): number => Math.round((to.getTime() - from.getTime()) / DAY_MS);

/** Read a stay date sent by a client. Returns null when it is not a real date. */
export const parseStayDate = (value: unknown): Date | null => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) return null;
  const day = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(day.getTime()) || dayKey(day) !== value.slice(0, 10) ? null : day;
};
