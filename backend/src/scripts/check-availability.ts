import { and, desc, eq } from 'drizzle-orm';
import { db, housekeepingTasks, pool, reservations, rooms, stays, transaction } from '../db/index.js';
import { AvailabilityService } from '../services/availabilityService.js';
import { FolioService } from '../services/folioService.js';
import { createReservation } from '../services/reservationService.js';
import { addDays, hotelDay } from '../utils/hotelTime.js';
import { HttpError } from '../utils/http.js';
import { getRates, priceOf, round2 } from '../utils/pricing.js';

/*
 * Checks the rules that matter most, on a seeded database on this computer:
 * a room is never booked twice, and what is charged to a room is on its bill.
 */

let failed = 0;
const check = (what: string, passed: boolean): void => {
  console.log(`${passed ? 'ok  ' : 'FAIL'} ${what}`);
  if (!passed) failed++;
};

/** Thrown at the end of a transaction to undo everything that a check changed. */
const UNDO = new Error('undo');
const andUndo = (work: () => Promise<void>): Promise<void> =>
  transaction(async () => {
    await work();
    throw UNDO;
  }).catch((error) => {
    if (error !== UNDO) throw error;
  });

const main = async (): Promise<void> => {
  const { hostname } = new URL(process.env.DATABASE_URL!);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) throw new Error('These checks only run against a database on this computer.');

  const checkInDate = addDays(hotelDay(), 300);
  const checkOutDate = addDays(checkInDate, 3);
  const room = await db().query.rooms.findFirst({ where: eq(rooms.status, 'AVAILABLE'), with: { roomType: true } });
  const guest = await db().query.guests.findFirst();
  if (!room || !guest) throw new Error('Please fill the database first with "npm run seed".');

  const types = await AvailabilityService.getAvailabilityForDateRange(checkInDate, checkOutDate, 2);
  check('room types are found for two guests', types.length > 0 && types.every((type) => type.availableRoomsCount <= type.totalRooms));

  // ---- Ten people book the same room at the same moment
  const booking = {
    source: 'PHONE',
    guestId: guest._id,
    roomType: room.roomType,
    roomId: room._id,
    checkInDate,
    checkOutDate,
    adults: 1,
    children: 0,
    status: 'CONFIRMED',
    paymentMethod: 'PAY_AT_HOTEL'
  } as const;
  const results = await Promise.allSettled(Array.from({ length: 10 }, () => createReservation(booking)));
  const made = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
  const refused = results.filter((result) => result.status === 'rejected' && result.reason instanceof HttpError && result.reason.statusCode === 409);
  check('only one of ten bookings for the same room is made', made.length === 1 && refused.length === 9);

  const isFree = (from: number, to: number) =>
    AvailabilityService.isRoomAvailable(room._id, addDays(checkInDate, from), addDays(checkInDate, to));
  check('the room is taken for the same nights', !(await isFree(0, 3)));
  check('the room is taken for some of the nights', !(await isFree(1, 4)) && !(await isFree(-1, 1)));
  check('the room is free from the departure day', await isFree(3, 6));
  check('the room is free until the arrival day', await isFree(-2, 0));
  for (const { _id } of made) await db().delete(reservations).where(eq(reservations._id, _id));

  // ---- A restaurant charge on a room bill
  await andUndo(async () => {
    const stay = await db().query.stays.findFirst({
      where: eq(stays.status, 'IN_HOUSE'),
      with: { room: true, folio: true },
      orderBy: desc(stays.checkInTime)
    });
    if (!stay?.folio) throw new Error('Nobody is in house. Please run "npm run seed" again.');
    const { folio } = await FolioService.chargeRoomByRoomNumber(stay.room.roomNumber, {
      category: 'RESTAURANT',
      description: 'Dinner',
      amount: 2500
    });
    const expected = priceOf(2500, await getRates()).total;
    check('a room charge adds its price, VAT and service to the bill', round2(folio.balance - stay.folio.balance) === expected);
  });

  const dirty = await db().query.rooms.findMany({ where: and(eq(rooms.status, 'DIRTY'), eq(rooms.isActive, true)) });
  const waiting = await db().select().from(housekeepingTasks);
  check(
    'every dirty room is on the housekeeping list',
    dirty.every(({ _id }) => waiting.some((task) => task.roomId === _id && task.stage !== 'READY'))
  );
};

main()
  .catch((error) => {
    failed++;
    console.error(error?.cause ?? error);
  })
  .then(async () => {
    console.log(failed === 0 ? '\nAll checks passed.' : `\n${failed} failed.`);
    process.exitCode = failed === 0 ? 0 : 1;
    await pool.end();
  });
