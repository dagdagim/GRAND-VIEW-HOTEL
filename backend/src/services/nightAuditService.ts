import { CashierShift, Folio, IReservation, IUser, NightAudit, Reservation, Stay } from '../models/index.js';
import { endBooking } from './bookingEndService.js';
import { cashOutsideShifts, moneyMoves, totalsByMethod } from './cashService.js';
import { buildReport } from './reportService.js';
import { holdsRoom } from './roomService.js';
import { addDays, dayKey, dayStart, hotelDay, nightsBetween } from '../utils/hotelTime.js';
import { HttpError } from '../utils/http.js';
import { round2 } from '../utils/pricing.js';

/** The next day to close: the one after the last closed day, or yesterday when nothing was closed yet. */
const nextDay = async (): Promise<Date> => {
  const last = await NightAudit.findOne().sort({ day: -1 });
  return last ? addDays(last.day, 1) : addDays(hotelDay(), -1);
};

const notArrived = (day: Date) => ({
  status: { $in: ['PENDING', 'CONFIRMED'] as const },
  checkInDate: { $lt: addDays(day, 1) }
});

/** Figures of one hotel day. They no longer change once the day is over. */
export const dayFigures = async (day: Date) => {
  const from = dayStart(day);
  const to = dayStart(addDays(day, 1));
  const moment = { $gte: from, $lt: to };
  const [report, moves, arrivals, departures, noShows, cancellations, inHouse, shifts] = await Promise.all([
    buildReport(day, day),
    moneyMoves(from, to),
    Stay.countDocuments({ checkInTime: moment }),
    Stay.countDocuments({ actualCheckOutTime: moment }),
    Reservation.countDocuments({ status: 'NO_SHOW', checkInDate: { $gte: day, $lt: addDays(day, 1) } }),
    Reservation.countDocuments({ status: 'CANCELLED', cancelledAt: moment }),
    Stay.find({ status: 'IN_HOUSE' }).distinct('_id'),
    CashierShift.find({ status: 'CLOSED', closedAt: moment }).sort({ closedAt: 1 })
  ]);
  const owing = await Folio.find({ stay: { $in: inHouse }, balance: { $gt: 0 } }).select('balance');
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
  const [missing, overdue, openShifts, unpaidOnline, figures] = await Promise.all([
    Reservation.find({ ...notArrived(day), ...holdsRoom() })
      .populate('guest', 'firstName lastName phone')
      .populate('roomType', 'name')
      .populate('assignedRoom', 'roomNumber')
      .sort({ checkInDate: 1 }),
    Stay.find({ status: 'IN_HOUSE', scheduledCheckOut: { $lt: addDays(day, 1) } })
      .populate('guest', 'firstName lastName phone')
      .populate('room', 'roomNumber')
      .populate('reservation', 'bookingNumber checkInDate checkOutDate')
      .sort({ scheduledCheckOut: 1 }),
    CashierShift.find({ status: 'OPEN', openedAt: { $lt: dayStart(addDays(day, 1)) } }).sort({ openedAt: 1 }),
    Reservation.countDocuments({ ...notArrived(day), $nor: [holdsRoom()] }),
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
export const closeDay = async (dayText: unknown, user: IUser, notes?: string) => {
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

  const unpaid = await Reservation.find({ ...notArrived(status.day), $nor: [holdsRoom()] });
  for (const reservation of unpaid as IReservation[]) {
    await endBooking(reservation, { status: 'CANCELLED', reason: 'Not paid online in time', chargeFee: false });
  }

  try {
    return await NightAudit.create({
      day: status.day,
      closedAt: new Date(),
      closedBy: user._id,
      closedByName: user.name,
      notes,
      figures: await dayFigures(status.day)
    });
  } catch (error: any) {
    if (error?.code === 11000) throw new HttpError(409, 'This day was already closed. Please refresh the page.');
    throw error;
  }
};
