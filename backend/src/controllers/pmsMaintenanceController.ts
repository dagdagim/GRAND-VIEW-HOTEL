import { Response } from 'express';
import { GuestServiceRequest, IMaintenanceTicket, MaintenanceTicket, Notification, Reservation, Room, User } from '../models/index.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';
import { emptyRoomStatus, holdsRoom, queueCleaning } from '../services/roomService.js';
import { newCode } from '../utils/codes.js';
import { hotelDay } from '../utils/hotelTime.js';
import { HttpError, sendError } from '../utils/http.js';

const OPEN_STATUSES = ['OPEN', 'ASSIGNED', 'IN_PROGRESS'];
const STATUSES = [...OPEN_STATUSES, 'RESOLVED', 'CLOSED'];
const PRIORITY_ORDER: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

export const listMaintenanceTickets = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { status, priority, category } = req.query;
    const filter: any = {};
    if (status && status !== 'ALL') filter.status = String(status);
    if (priority && priority !== 'ALL') filter.priority = String(priority);
    if (category && category !== 'ALL') filter.category = String(category);

    const [tickets, grouped] = await Promise.all([
      MaintenanceTicket.find(filter)
        .populate('room')
        .populate('reportedBy', 'name')
        .populate('assignedTo', 'name email')
        .sort({ createdAt: -1 })
        .limit(200),
      MaintenanceTicket.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }])
    ]);
    const isDone = (ticket: IMaintenanceTicket) => (OPEN_STATUSES.includes(ticket.status) ? 0 : 1);
    tickets.sort((a, b) => isDone(a) - isDone(b) || PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);

    const counts = Object.fromEntries(STATUSES.map((name) => [name, 0]));
    for (const { _id, count } of grouped) counts[_id] = count;
    res.json({ counts, tickets });
  } catch (error) {
    sendError(res, error);
  }
};

export const createMaintenanceTicket = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { roomId, facilityArea, issueTitle, description, category = 'PLUMBING', priority = 'MEDIUM', assignedTo } = req.body;
    if (!String(issueTitle || '').trim()) throw new HttpError(400, 'Please say what is broken.');
    const room = roomId ? await Room.findById(roomId) : null;
    if (roomId && !room) throw new HttpError(404, 'Room not found.');
    const blockRoom = !!(room && req.body.blockRoomFromBooking);

    const ticket = await MaintenanceTicket.create({
      ticketNumber: newCode('MNT'),
      room: room?._id,
      facilityArea,
      issueTitle,
      description: String(description || '').trim() || issueTitle,
      category,
      priority,
      status: assignedTo ? 'ASSIGNED' : 'OPEN',
      blockRoomFromBooking: blockRoom,
      reportedBy: req.user?._id,
      assignedTo: assignedTo || undefined
    });

    let warning = '';
    if (room && blockRoom) {
      if (room.status !== 'OCCUPIED') {
        room.status = 'MAINTENANCE';
        room.currentReservation = undefined;
        await room.save();
      }
      const affected = await Reservation.countDocuments({
        assignedRoom: room._id,
        status: { $in: ['CONFIRMED', 'PENDING'] },
        checkOutDate: { $gt: hotelDay() },
        ...holdsRoom()
      });
      if (affected) {
        warning = ` ${affected} coming booking${affected > 1 ? 's use' : ' uses'} this room: reception should give ${affected > 1 ? 'them' : 'it'} another room if the repair takes long.`;
      }
    }

    await Notification.create({
      title: `New repair: ${room ? `Room ${room.roomNumber}` : facilityArea || 'Hotel'}`,
      message: `${issueTitle}.${warning}`,
      type: 'MAINTENANCE_ALERT',
      referenceId: String(ticket._id),
      referenceModel: 'MaintenanceTicket',
      targetRoles: ['MAINTENANCE', 'HOTEL_MANAGER', ...(blockRoom ? ['RECEPTIONIST'] : [])]
    });
    await logAuditAction(req, 'CREATE_MAINTENANCE_TICKET', 'MaintenanceTicket', String(ticket._id), `Ticket ${ticket.ticketNumber}: ${issueTitle}`);
    res.status(201).json({ message: `Repair ${ticket.ticketNumber} was reported.${warning}`, ticket });
  } catch (error) {
    sendError(res, error);
  }
};

/** After a repair: reopen the room and tell the guest who reported it. */
const finishTicket = async (ticket: IMaintenanceTicket, req: AuthenticatedRequest): Promise<void> => {
  if (ticket.guestServiceRequest) {
    await GuestServiceRequest.updateOne(
      { _id: ticket.guestServiceRequest, status: { $ne: 'COMPLETED' } },
      { status: 'COMPLETED', completedAt: new Date(), completedBy: req.user?._id }
    );
  }
  const room = ticket.room ? await Room.findById(ticket.room) : null;
  if (room && room.status === 'MAINTENANCE') {
    // Repairs leave dust and tools, so the room is cleaned before it is sold again
    room.cleanStatus = 'DIRTY';
    room.status = await emptyRoomStatus(room);
    await room.save();
    if (room.status === 'DIRTY') {
      await queueCleaning(room._id as any, 'TOUCH_UP', `Clean after repair: ${ticket.issueTitle}`);
    }
  }
  await Notification.create({
    title: `Repair finished${room ? `: Room ${room.roomNumber}` : ''}`,
    message: `${ticket.issueTitle}.${room?.status === 'DIRTY' ? ' The room was sent to housekeeping.' : ''}`,
    type: 'MAINTENANCE_ALERT',
    referenceId: String(ticket._id),
    referenceModel: 'MaintenanceTicket',
    targetRoles: ['RECEPTIONIST', 'HOTEL_MANAGER', 'HOUSEKEEPING']
  });
};

export const updateMaintenanceTicket = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { status, assignedTo, resolutionNotes, cost } = req.body;
    if (status && !STATUSES.includes(status)) throw new HttpError(400, 'Unknown repair status.');
    const ticket = await MaintenanceTicket.findById(req.params.id);
    if (!ticket) throw new HttpError(404, 'Repair not found.');

    const wasOpen = OPEN_STATUSES.includes(ticket.status);
    if (status) ticket.status = status;
    if (assignedTo !== undefined) {
      if (assignedTo && !(await User.exists({ _id: assignedTo, isActive: true }))) {
        throw new HttpError(400, 'Please choose an active staff member.');
      }
      ticket.assignedTo = assignedTo || undefined;
      if (assignedTo && !status && ticket.status === 'OPEN') ticket.status = 'ASSIGNED';
    }
    if (resolutionNotes) ticket.resolutionNotes = resolutionNotes;
    if (cost !== undefined) ticket.cost = Math.max(0, Number(cost) || 0);

    const isOpen = OPEN_STATUSES.includes(ticket.status);
    if (wasOpen && !isOpen) ticket.resolvedAt = new Date();
    if (status === 'CLOSED') ticket.closedAt = new Date();
    await ticket.save();

    if (wasOpen && !isOpen) {
      await finishTicket(ticket, req);
    } else if (isOpen && ticket.guestServiceRequest) {
      await GuestServiceRequest.updateOne({ _id: ticket.guestServiceRequest, status: 'PENDING' }, { status: 'IN_PROGRESS' });
    }

    await logAuditAction(req, 'UPDATE_MAINTENANCE_TICKET', 'MaintenanceTicket', String(ticket._id), `Ticket ${ticket.ticketNumber}: ${ticket.status}`);
    res.json({ message: `Repair ${ticket.ticketNumber} is ${ticket.status.replace('_', ' ').toLowerCase()}.`, ticket });
  } catch (error) {
    sendError(res, error);
  }
};
