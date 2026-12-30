import { Response } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { cashierShifts, db, isDuplicate, nightAudits } from '../db/index.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';
import { shiftReport } from '../services/cashService.js';
import { auditStatus, closeDay } from '../services/nightAuditService.js';
import { dayKey } from '../utils/hotelTime.js';
import { HttpError, sendError } from '../utils/http.js';
import { round2 } from '../utils/pricing.js';

/** Managers and accountants see everyone's shifts and the hotel's sales; others only their own shift. */
const seesAll = (req: AuthenticatedRequest): boolean =>
  ['SUPER_ADMIN', 'HOTEL_MANAGER', 'ACCOUNTANT'].includes(req.user?.role || '');

const readCash = (value: unknown, message: string): number => {
  const amount = Number(value);
  if (value === undefined || value === null || value === '' || !(amount >= 0)) throw new HttpError(400, message);
  return round2(amount);
};

const birr = (amount: number): string => `ETB ${Math.abs(amount).toLocaleString('en-US')}`;

const findOpenShift = (req: AuthenticatedRequest) =>
  db().query.cashierShifts.findFirst({ where: and(eq(cashierShifts.staffId, req.user!._id), eq(cashierShifts.status, 'OPEN')) });

export const getMyShift = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const shift = await findOpenShift(req);
    res.json({ report: shift ? await shiftReport(shift) : null });
  } catch (error) {
    sendError(res, error);
  }
};

export const openShift = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const openingCash = readCash(req.body.openingCash, 'Please count the cash in the drawer and enter it. Enter 0 if it is empty.');
    // The database allows one open shift per person
    const [shift] = await db()
      .insert(cashierShifts)
      .values({ staffId: req.user!._id, staffName: req.user!.name, openedAt: new Date(), openingCash })
      .returning()
      .catch((error) => {
        throw isDuplicate(error) ? new HttpError(409, 'You already have an open shift.') : error;
      });
    await logAuditAction(req, 'OPEN_SHIFT', 'CashierShift', shift._id, `Opened a cashier shift with ${birr(openingCash)}`);
    res.status(201).json({ message: 'Your shift is open.', report: await shiftReport(shift) });
  } catch (error) {
    sendError(res, error);
  }
};

const findShift = async (req: AuthenticatedRequest) => {
  const shift = await db().query.cashierShifts.findFirst({ where: eq(cashierShifts._id, req.params.id) });
  if (!shift || (!seesAll(req) && shift.staffId !== req.user?._id)) throw new HttpError(404, 'Shift not found.');
  return shift;
};

export const closeShift = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const shift = await findShift(req);
    if (shift.status === 'CLOSED') throw new HttpError(409, 'This shift is already closed.');
    const countedCash = readCash(req.body.countedCash, 'Please count the cash in the drawer and enter it.');
    const notes = String(req.body.notes || '').trim();

    const closedAt = new Date();
    const { totals, expectedCash } = await shiftReport({ ...shift, closedAt });
    const difference = round2(countedCash - expectedCash);
    if (difference !== 0 && !notes) {
      throw new HttpError(
        409,
        `The drawer has ${birr(difference)} ${difference > 0 ? 'more' : 'less'} than it should. Please count again, or write what happened.`,
        { code: 'CASH_DIFFERENT', expectedCash, difference }
      );
    }

    const [closed] = await db()
      .update(cashierShifts)
      .set({
        status: 'CLOSED',
        closedAt,
        closedById: req.user?._id,
        closedByName: req.user?.name,
        countedCash,
        expectedCash,
        difference,
        notes: notes || null,
        totals
      })
      .where(and(eq(cashierShifts._id, shift._id), eq(cashierShifts.status, 'OPEN')))
      .returning();
    if (!closed) throw new HttpError(409, 'This shift is already closed.');

    const result = difference === 0 ? 'The cash matches' : `${birr(difference)} ${difference > 0 ? 'over' : 'short'}`;
    await logAuditAction(
      req,
      'CLOSE_SHIFT',
      'CashierShift',
      closed._id,
      `Closed the shift of ${closed.staffName}. Counted ${birr(countedCash)}, expected ${birr(expectedCash)}. ${result}.${notes ? ` ${notes}` : ''}`
    );
    res.json({ message: `The shift is closed. ${result}.`, report: await shiftReport(closed) });
  } catch (error) {
    sendError(res, error);
  }
};

export const listShifts = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = 20;
    const filter = seesAll(req) ? undefined : eq(cashierShifts.staffId, req.user!._id);
    const [total, shifts] = await Promise.all([
      db().$count(cashierShifts, filter),
      db()
        .select()
        .from(cashierShifts)
        .where(filter)
        .orderBy(desc(cashierShifts.openedAt))
        .limit(limit)
        .offset((page - 1) * limit)
    ]);
    res.json({ total, page, pages: Math.max(1, Math.ceil(total / limit)), shifts });
  } catch (error) {
    sendError(res, error);
  }
};

export const getShift = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    res.json({ report: await shiftReport(await findShift(req)) });
  } catch (error) {
    sendError(res, error);
  }
};

/** The next day to close and the days closed before it. Sales figures only for those who see reports. */
export const getNightAudit = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const [status, audits] = await Promise.all([auditStatus(), db().select().from(nightAudits).orderBy(desc(nightAudits.day)).limit(60)]);
    const visible = (figures: Record<string, any>) => {
      if (seesAll(req)) return figures;
      const { sales, ...rest } = figures;
      return rest;
    };
    res.json({
      next: { ...status, figures: visible(status.figures) },
      closed: audits.map((audit) => ({ ...audit, figures: visible(audit.figures) }))
    });
  } catch (error) {
    sendError(res, error);
  }
};

export const closeHotelDay = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const audit = await closeDay(req.body.day, req.user!, String(req.body.notes || '').trim() || undefined);
    await logAuditAction(req, 'CLOSE_DAY', 'NightAudit', audit._id, `Night audit: closed ${dayKey(audit.day)}`);
    res.status(201).json({ message: `${dayKey(audit.day)} is closed.` });
  } catch (error) {
    sendError(res, error);
  }
};
