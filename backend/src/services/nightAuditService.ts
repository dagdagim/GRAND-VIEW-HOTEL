import { and, asc, desc, eq, gt, gte, inArray, lt, not, SQL } from 'drizzle-orm';
import { cashierShifts, db, folios, isDuplicate, nightAudits, reservations, stays, User } from '../db/index.js';
import { endBooking } from './bookingEndService.js';
import { cashOutsideShifts, moneyMoves, totalsByMethod } from './cashService.js';
import { buildReport } from './reportService.js';
import { holdsRoom } from './roomService.js';
import { addDays, dayKey, dayStart, hotelDay, nightsBetween } from '../utils/hotelTime.js';
import { HttpError } from '../utils/http.js';
import { round2 } from '../utils/pricing.js';

/** The next day to close: the one after the last closed day, or yesterday when nothing was closed yet. */
const nextDay = async (): Promise<Date> => {
  const last = await db().query.nightAudits.findFirst({ orderBy: desc(nightAudits.day) });
  return last ? addDays(last.day, 1) : addDays(hotelDay(), -1);
};

const notArrived = (day: Date): SQL =>
  and(inArray(reservations.status, ['PENDING', 'CONFIRMED']), lt(reservations.checkInDate, addDays(day, 1)))!;

/** Figures of one hotel day. They no longer change once the day is over. */
export const dayFigures = async (day: Date) => {
  const from = dayStart(day);
  const to = dayStart(addDays(day, 1));
  const [report, moves, arrivals, departures, noShows, cancellations, owing, shifts] = await Promise.all([
    buildReport(day, day),
    moneyMoves(from, to),
    db().$count(stays, and(gte(stays.checkInTime, from), lt(stays.checkInTime, to))),
    db().$count(stays, and(gte(stays.actualCheckOutTime, from), lt(stays.actualCheckOutTime, to))),
    db().$count(reservations, and(eq(reservations.status, 'NO_SHOW'), eq(reservations.checkInDate, day))),
    db().$count(
      reservations,
      and(eq(reservations.status, 'CANCELLED'), gte(reservations.cancelledAt, from), lt(reservations.cancelledAt, to))
    ),
    db()
      .select({ balance: folios.balance })
      .from(folios)
      .innerJoin(stays, eq(stays.reservationId, folios.reservationId))
      .where(and(eq(stays.status, 'IN_HOUSE'), gt(folios.balance, 0))),
    db()
      .select()
      .from(cashierShifts)
      .where(and(eq(cashierShifts.status, 'CLOSED'), gte(cashierShifts.closedAt, from), lt(cashierShifts.closedAt, to)))
      .orderBy(asc(cashierShifts.closedAt))
  ]);
  const { roomNightsSold, occupancyRate, adr, revPar, roomRevenue, fbRevenue, otherRevenue, totalRevenue } = report.summary;

  return {
    totalRooms: report.totalRooms,
    roomsSold: roomNightsSold,
    occupancyRate,
    arrivals,
    departures,
    noShows,
    cancellations,
    sales: { adr, revPar, rooms: roomRevenue, food: fbRevenue, other: otherRevenue, total: totalRevenue },
    money: totalsByMethod(moves),
    moneyTotal: round2(moves.reduce((sum, move) => sum + move.amount, 0)),
    owedInHouse: round2(owing.reduce((sum, folio) => sum + folio.balance, 0)),
    shifts: shifts.map(({ staffName, openedAt, closedAt, expectedCash, countedCash, difference, notes }) => ({
      staffName,
      openedAt,
      closedAt,
      expectedCash,
      countedCash,
      difference,
      notes
    })),
    cashOutsideShifts: await cashOutsideShifts(moves)
  };
};

/** Everything staff need before closing the next day: what must be solved first, and its figures. */
export const auditStatus = async () => {
  const day = await nextDay();
  const today = hotelDay();
  const isOver = day < today;
  const person = { columns: { firstName: true, lastName: true, fullName: true, phone: true } } as const;
  const [missing, overdue, openShifts, unpaidOnline, figures] = await Promise.all([
    db().query.reservations.findMany({
      where: and(notArrived(day), holdsRoom()),
      with: { guest: person, roomType: { columns: { name: true } }, assignedRoom: { columns: { roomNumber: true } } },
      orderBy: asc(reservations.checkInDate)
    }),
    db().query.stays.findMany({
      where: and(eq(stays.status, 'IN_HOUSE'), lt(stays.scheduledCheckOut, addDays(day, 1))),
      with: {
        guest: person,
        room: { columns: { roomNumber: true } },
        reservation: { columns: { _id: true, bookingNumber: true, checkInDate: true, checkOutDate: true } }
      },
      orderBy: asc(stays.scheduledCheckOut)
    }),
    db()
      .select()
      .from(cashierShifts)
      .where(and(eq(cashierShifts.status, 'OPEN'), lt(cashierShifts.openedAt, dayStart(addDays(day, 1)))))
      .orderBy(asc(cashierShifts.openedAt)),
    db().$count(reservations, and(notArrived(day), not(holdsRoom()))),
    dayFigures(day)
  ]);
  return {
    day,
    isOver,
    daysWaiting: Math.max(0, nightsBetween(day, today)),
    canClose: isOver && missing.length === 0 && overdue.length === 0,
    missing,
    overdue,
    openShifts,
    unpaidOnline,
    figures
  };
};

/** Close a day: keep its figures for good and tidy up online bookings that were never paid. */
export const closeDay = async (dayText: unknown, user: User, notes?: string) => {
  const status = await auditStatus();
  if (dayText !== dayKey(status.day)) {
    throw new HttpError(409, 'This day was already closed. Please refresh the page.');
  }
  if (!status.isOver) throw new HttpError(400, 'This day is not over yet. You can close it after midnight.');
  if (status.missing.length > 0) {
    throw new HttpError(409, 'Some guests did not arrive. Please mark them as no-shows or change their dates first.');
  }
  if (status.overdue.length > 0) {
    throw new HttpError(409, 'Some guests should have left. Please check them out or extend their stay first.');
  }

  const unpaid = await db()
    .select()
    .from(reservations)
    .where(and(notArrived(status.day), not(holdsRoom())));
  for (const reservation of unpaid) {
    await endBooking(reservation, { status: 'CANCELLED', reason: 'Not paid online in time', chargeFee: false });
  }

  try {
    const [audit] = await db()
      .insert(nightAudits)
      .values({
        day: status.day,
        closedAt: new Date(),
        closedById: user._id,
        closedByName: user.name,
        notes,
        figures: await dayFigures(status.day)
      })
      .returning();
    return audit;
  } catch (error) {
    if (isDuplicate(error)) throw new HttpError(409, 'This day was already closed. Please refresh the page.');
    throw error;
  }
};
