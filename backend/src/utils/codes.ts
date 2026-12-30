import { randomInt } from 'node:crypto';

const digits = (length: number): string => String(randomInt(10 ** (length - 1), 10 ** length));

/** Short number for a task, ticket, order or request, e.g. HK-4830217. Unlikely to repeat. */
export const newCode = (prefix: string): string => `${prefix}-${digits(7)}`;

/** Six-digit code a guest types to open the in-room portal. */
export const newPasscode = (): string => digits(6);
