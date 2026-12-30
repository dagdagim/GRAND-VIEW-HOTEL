/** "CHECKED_IN" becomes "Checked in". */
export const readable = (code?: string | null): string => {
  const text = (code || '').replace(/_/g, ' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Full name of a guest record. */
export const guestName = (guest?: any): string =>
  guest?.fullName || [guest?.firstName, guest?.lastName].filter(Boolean).join(' ') || 'Guest';
