import { Request, Response } from 'express';

/** A problem the user can understand and act on. Anything else is reported as a server error. */
export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly extra: Record<string, unknown> = {}
  ) {
    super(message);
  }
}

export const sendError = (res: Response, error: any): void => {
  if (error instanceof HttpError) {
    res.status(error.statusCode).json({ error: error.message, ...error.extra });
    return;
  }
  // Codes that PostgreSQL gives: 22 is a value of the wrong kind, 23 one that breaks a rule of the table
  const code = String(error?.cause?.code ?? error?.code ?? '');
  if (code === '23505') {
    res.status(409).json({ error: 'This is already in the system. Please refresh the page.' });
    return;
  }
  if (/^2[23]\w{3}$/.test(code)) {
    res.status(400).json({ error: 'Some of the details sent are not valid. Please check them and try again.' });
    return;
  }
  // A failed query holds the values that were sent, so only the query and its reason are logged
  if (error?.query) console.error('[Server Error]:', error.cause, '\nQuery:', error.query);
  else console.error('[Server Error]:', error);
  res.status(500).json({ error: 'Something went wrong on the hotel server. Please try again.' });
};

const PRODUCTION_CLIENT_URL = 'https://grand-view-hotel.onrender.com';
const PRODUCTION_SERVER_URL = 'https://grand-view-hotel-backend.vercel.app';
const isLocal = (url?: string): boolean => !url || url.includes('localhost') || url.includes('127.0.0.1');

/** Address of the website the guest or staff member is using, for links back from Chapa. */
export const clientUrlFor = (req: Request): string => {
  let origin: string | undefined = req.body?.clientUrl || req.headers.origin;
  if (!origin && req.headers.referer) {
    try {
      origin = new URL(req.headers.referer).origin;
    } catch {
      origin = undefined;
    }
  }
  if (!isLocal(origin)) return origin as string;
  if (!isLocal(process.env.CLIENT_URL)) return process.env.CLIENT_URL as string;
  if (process.env.NODE_ENV === 'production') return PRODUCTION_CLIENT_URL;
  return origin || process.env.CLIENT_URL || 'http://localhost:5173';
};

export const serverUrl = (): string => {
  if (!isLocal(process.env.SERVER_URL)) return process.env.SERVER_URL as string;
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL) return PRODUCTION_SERVER_URL;
  return process.env.SERVER_URL || `http://localhost:${process.env.PORT || 5000}`;
};
