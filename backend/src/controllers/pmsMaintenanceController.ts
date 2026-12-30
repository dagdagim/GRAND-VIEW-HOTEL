import { Response } from 'express';
import { and, count, desc, eq, gt, inArray, ne } from 'drizzle-orm';
import {
  db,
  guestServiceRequests,
  MaintenanceTicket,
  maintenanceTickets,
  notifications,
  reservations,
  rooms,
  transaction,
  users
} from '../db/index.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';
import { emptyRoomStatus, holdsRoom, OPEN_REPAIR, queueCleaning } from '../services/roomService.js';
import { newCode } from '../utils/codes.js';
import { hotelDay } from '../utils/hotelTime.js';
import { HttpError, sendError } from '../utils/http.js';

const STATUSES = [...OPEN_REPAIR, 'RESOLVED', 'CLOSED'];
const isOpen = (status: MaintenanceTicket['status']): boolean => (OPEN_REPAIR as string[]).includes(status);
const PRIORITY_ORDER: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

export const listMaintenanceTickets = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { status, priority, category } = req.query;
    const [tickets, grouped] = await Promise.all([
      db().query.maintenanceTickets.findMany({
        where: and(
          status && status !== 'ALL' ? eq(maintenanceTickets.status, status as MaintenanceTicket['status']) : undefined,
          priority && priority !== 'ALL' ? eq(maintenanceTickets.priority, priority as MaintenanceTicket['priority']) : undefined,
          category && category !== 'ALL' ? eq(maintenanceTickets.category, category as MaintenanceTicket['category']) : undefined
        ),
        with: {
          room: true,
          reportedBy: { columns: { _id: true, name: true } },
          assignedTo: { columns: { _id: true, name: true, email: true } }
        },
        orderBy: desc(maintenanceTickets.createdAt),
        limit: 200
      }),
      db().select({ status: maintenanceTickets.status, count: count() }).from(maintenanceTickets).groupBy(maintenanceTickets.status)
    ]);
    tickets.sort(
      (a, b) => Number(!isOpen(a.status)) - Number(!isOpen(b.status)) || PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]
    );

    const counts = Object.fromEntries(STATUSES.map((name) => [name, 0]));
    for (const row of grouped) counts[row.status] = row.count;
    res.json({ counts, tickets });
  } catch (error) {
    sendError(res, error);
  }
};

export const createMaintenanceTicket = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { roomId, facilityArea, issueTitle, description, category = 'PLUMBING', priority = 'MEDIUM', assignedTo } = req.body;
    if (!String(issueTitle || '').trim()) throw new HttpError(400, 'Please say what is broken.');
    const room = roomId ? await db().query.rooms.findFirst({ where: eq(rooms._id, String(roomId)) }) : null;
    if (roomId && !room) throw new HttpError(404, 'Room not found.');
    const blockRoom = !!(room && req.body.blockRoomFromBooking);

    const { ticket, warning } = await transaction(async () => {
      const [saved] = await db()
        .insert(maintenanceTickets)
        .values({
          ticketNumber: newCode('MNT'),
          roomId: room?._id,
          facilityArea,
          issueTitle,
          description: String(description || '').trim() || issueTitle,
          category,
          priority,
          status: assignedTo ? 'ASSIGNED' : 'OPEN',
          blockRoomFromBooking: blockRoom,
          reportedById: req.user?._id,
          assignedToId: assignedTo || undefined
        })
        .returning();

      let note = '';
      if (room && blockRoom) {
        await db()
          .update(rooms)
          .set({ status: 'MAINTENANCE', currentReservationId: null })
          .where(and(eq(rooms._id, room._id), ne(rooms.status, 'OCCUPIED')));
        const affected = await db().$count(
          reservations,
          and(
            eq(reservations.assignedRoomId, room._id),
            inArray(reservations.status, ['CONFIRMED', 'PENDING']),
            gt(reservations.checkOutDate, hotelDay()),
            holdsRoom()
          )
        );
        if (affected) {
          note = ` ${affected} coming booking${affected > 1 ? 's use' : ' uses'} this room: reception should give ${affected > 1 ? 'them' : 'it'} another room if the repair takes long.`;
        }
      }

      await db()
        .insert(notifications)
        .values({
          title: `New repair: ${room ? `Room ${room.roomNumber}` : facilityArea || 'Hotel'}`,
          message: `${issueTitle}.${note}`,
          type: 'MAINTENANCE_ALERT',
          referenceId: saved._id,
          referenceModel: 'MaintenanceTicket',
          targetRoles: ['MAINTENANCE', 'HOTEL_MANAGER', ...(blockRoom ? ['RECEPTIONIST'] : [])]
        });
      return { ticket: saved, warning: note };
    });
    await logAuditAction(req, 'CREATE_MAINTENANCE_TICKET', 'MaintenanceTicket', ticket._id, `Ticket ${ticket.ticketNumber}: ${issueTitle}`);
    res.status(201).json({ message: `Repair ${ticket.ticketNumber} was reported.${warning}`, ticket });
  } catch (error) {
    sendError(res, error);
  }
};

/** After a repair: reopen the room and tell the guest who reported it. */
const finishTicket = async (ticket: MaintenanceTicket, staffId?: string): Promise<void> => {
  if (ticket.guestServiceRequestId) {
    await db()
      .update(guestServiceRequests)
      .set({ status: 'COMPLETED', completedAt: new Date(), completedById: staffId })
      .where(and(eq(guestServiceRequests._id, ticket.guestServiceRequestId), ne(guestServiceRequests.status, 'COMPLETED')));
  }
  const room = ticket.roomId ? await db().query.rooms.findFirst({ where: eq(rooms._id, ticket.roomId) }) : undefined;
  let isDirty = room?.status === 'DIRTY';
  if (room?.status === 'MAINTENANCE') {
    // Repairs leave dust and tools, so the room is cleaned before it is sold again
    const status = await emptyRoomStatus({ _id: room._id, cleanStatus: 'DIRTY' });
    await db().update(rooms).set({ cleanStatus: 'DIRTY', status }).where(eq(rooms._id, room._id));
    isDirty = status === 'DIRTY';
    if (isDirty) await queueCleaning(room._id, 'TOUCH_UP', `Clean after repair: ${ticket.issueTitle}`);
  }
  await db()
    .insert(notifications)
    .values({
      title: `Repair finished${room ? `: Room ${room.roomNumber}` : ''}`,
      message: `${ticket.issueTitle}.${isDirty ? ' The room was sent to housekeeping.' : ''}`,
      type: 'MAINTENANCE_ALERT',
      referenceId: ticket._id,
      referenceModel: 'MaintenanceTicket',
      targetRoles: ['RECEPTIONIST', 'HOTEL_MANAGER', 'HOUSEKEEPING']
    });
};

export const updateMaintenanceTicket = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { status, assignedTo, resolutionNotes, cost } = req.body;
    if (status && !STATUSES.includes(status)) throw new HttpError(400, 'Unknown repair status.');
    const current = await db().query.maintenanceTickets.findFirst({ where: eq(maintenanceTickets._id, req.params.id) });
    if (!current) throw new HttpError(404, 'Repair not found.');
    if (assignedTo && (await db().$count(users, and(eq(users._id, String(assignedTo)), eq(users.isActive, true)))) === 0) {
      throw new HttpError(400, 'Please choose an active staff member.');
    }

    const changes: Partial<MaintenanceTicket> = { updatedAt: new Date() };
    if (status) changes.status = status;
    if (assignedTo !== undefined) {
      changes.assignedToId = assignedTo || null;
      if (assignedTo && !status && current.status === 'OPEN') changes.status = 'ASSIGNED';
    }
    if (resolutionNotes) changes.resolutionNotes = resolutionNotes;
    if (cost !== undefined) changes.cost = Math.max(0, Number(cost) || 0);
    const isDone = !isOpen(changes.status || current.status);
    const justFinished = isOpen(current.status) && isDone;
    if (justFinished) changes.resolvedAt = new Date();
    if (status === 'CLOSED') changes.closedAt = new Date();

    const ticket = await transaction(async () => {
      const [saved] = await db().update(maintenanceTickets).set(changes).where(eq(maintenanceTickets._id, current._id)).returning();
      if (justFinished) {
        await finishTicket(saved, req.user?._id);
      } else if (!isDone && saved.guestServiceRequestId) {
        await db()
          .update(guestServiceRequests)
          .set({ status: 'IN_PROGRESS' })
          .where(and(eq(guestServiceRequests._id, saved.guestServiceRequestId), eq(guestServiceRequests.status, 'PENDING')));
      }
      return saved;
    });

    await logAuditAction(req, 'UPDATE_MAINTENANCE_TICKET', 'MaintenanceTicket', ticket._id, `Ticket ${ticket.ticketNumber}: ${ticket.status}`);
    res.json({ message: `Repair ${ticket.ticketNumber} is ${ticket.status.replace('_', ' ').toLowerCase()}.`, ticket });
  } catch (error) {
    sendError(res, error);
  }
};
