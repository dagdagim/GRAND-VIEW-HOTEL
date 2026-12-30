import { Response } from 'express';
import { and, desc, eq, getTableColumns } from 'drizzle-orm';
import { db, folios, Guest, guests, matchesWords, reservations, stays } from '../db/index.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';
import { HttpError, sendError } from '../utils/http.js';

export const listGuests = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { search, vipLevel } = req.query;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 50));
    const filter = and(
      vipLevel && vipLevel !== 'ALL' ? eq(guests.vipLevel, vipLevel as Guest['vipLevel']) : undefined,
      search
        ? matchesWords(String(search), [
            guests.firstName,
            guests.lastName,
            guests.email,
            guests.phone,
            guests.nationality,
            guests.idNumber
          ])
        : undefined
    );

    const [total, found] = await Promise.all([
      db().$count(guests, filter),
      db()
        .select()
        .from(guests)
        .where(filter)
        .orderBy(desc(guests.totalStays), desc(guests.createdAt))
        .limit(limit)
        .offset((page - 1) * limit)
    ]);
    res.json({ total, page, guests: found });
  } catch (error) {
    sendError(res, error);
  }
};

export const getGuestProfile = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const guest = await db().query.guests.findFirst({ where: eq(guests._id, id) });
    if (!guest) throw new HttpError(404, 'Guest not found.');

    const [bookings, guestStays, bills] = await Promise.all([
      db().query.reservations.findMany({
        where: eq(reservations.guestId, id),
        with: { roomType: true, assignedRoom: true },
        orderBy: desc(reservations.checkInDate)
      }),
      db().query.stays.findMany({
        where: eq(stays.guestId, id),
        with: { room: true, roomType: true },
        orderBy: desc(stays.checkInTime)
      }),
      db().select().from(folios).where(eq(folios.guestId, id)).orderBy(desc(folios.createdAt))
    ]);
    res.json({ guest, reservations: bookings, stays: guestStays, folios: bills });
  } catch (error) {
    sendError(res, error);
  }
};

/** What staff may fill in about a guest. Stays and spending are counted by the system. */
const EDITABLE = [
  'firstName',
  'lastName',
  'email',
  'phone',
  'secondaryPhone',
  'nationality',
  'idType',
  'idNumber',
  'address',
  'vipLevel',
  'preferences',
  'notes'
] as const;

const readGuest = (body: Record<string, any>): Partial<Guest> => {
  const columns = getTableColumns(guests);
  const values: Record<string, unknown> = {};
  for (const key of EDITABLE) {
    const value = typeof body[key] === 'string' ? body[key].trim() : body[key];
    if (value === undefined) continue;
    // An emptied field goes back to nothing, or stays as it was when it is always needed
    if (value === '' || value === null) {
      if (!columns[key].notNull) values[key] = null;
      continue;
    }
    values[key] = key === 'email' ? String(value).toLowerCase() : value;
  }
  return values;
};

export const updateGuest = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const [guest] = await db().update(guests).set(readGuest(req.body)).where(eq(guests._id, req.params.id)).returning();
    if (!guest) throw new HttpError(404, 'Guest not found.');
    await logAuditAction(req, 'UPDATE_GUEST', 'Guest', guest._id, `Updated guest profile for ${guest.fullName}`);
    res.json({ message: 'Guest updated successfully', guest });
  } catch (error) {
    sendError(res, error);
  }
};

export const createGuest = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { firstName, lastName, email, phone, ...rest } = readGuest(req.body);
    if (!firstName || !lastName || !email || !phone) {
      throw new HttpError(400, "Please fill in the guest's name, email and phone number.");
    }
    const [guest] = await db()
      .insert(guests)
      .values({ ...rest, firstName, lastName, email, phone })
      .returning();
    await logAuditAction(req, 'CREATE_GUEST', 'Guest', guest._id, `Created guest ${guest.fullName}`);
    res.status(201).json({ message: 'Guest created successfully', guest });
  } catch (error) {
    sendError(res, error);
  }
};
