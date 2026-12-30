import rateLimit from 'express-rate-limit';

const limiter = (limit: number, minutes: number, message: string, skipSuccessfulRequests = false) =>
  rateLimit({
    windowMs: minutes * 60 * 1000,
    limit,
    skipSuccessfulRequests,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: message }
  });

/** Wrong staff passwords. */
export const staffLoginLimit = limiter(10, 15, 'Too many failed sign-ins. Please wait 15 minutes and try again.', true);
/** Wrong in-room passcodes: a six-digit code must not be guessable. */
export const passcodeLimit = limiter(10, 15, 'Too many wrong passcodes. Please wait 15 minutes or call reception.', true);
export const bookingLimit = limiter(20, 60, 'Too many bookings from this connection. Please call the hotel to book.');
export const lookupLimit = limiter(120, 15, 'Too many requests. Please wait a few minutes and try again.');
export const messageLimit = limiter(5, 60, 'Too many messages from this connection. Please call the hotel.');
