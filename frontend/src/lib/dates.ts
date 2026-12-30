/**
 * Stay dates are calendar days, stored by the API as midnight UTC. Format them in UTC,
 * and take "today" from the hotel's own clock, not from the viewer's computer.
 */
const HOTEL_TIME_ZONE = 'Africa/Addis_Ababa';

/** Today's date at the hotel, as YYYY-MM-DD. */
export const hotelToday = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: HOTEL_TIME_ZONE }).format(new Date());

/** Add days to a YYYY-MM-DD date. */
export const addDays = (day: string, count: number): string => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
};

export const nightsBetween = (checkIn: string, checkOut: string): number => {
  const nights = Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000);
  return Number.isFinite(nights) ? Math.max(0, nights) : 0;
};

export const toDay = (value?: string | Date | null): string =>
  value ? new Date(value).toISOString().slice(0, 10) : '';

/** "Wed, 30 Dec 2026" for a stay date. */
export const formatDay = (value?: string | Date | null): string =>
  value
    ? new Date(value).toLocaleDateString('en-GB', {
        timeZone: 'UTC',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      })
    : '—';

/** "30 Dec" for a stay date. */
export const formatShortDay = (value?: string | Date | null): string =>
  value
    ? new Date(value).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })
    : '—';

/** "30 Dec, 14:05" for a moment in time, on the hotel's clock. */
export const formatDateTime = (value?: string | Date | null): string =>
  value
    ? new Date(value).toLocaleString('en-GB', {
        timeZone: HOTEL_TIME_ZONE,
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
      })
    : '—';
