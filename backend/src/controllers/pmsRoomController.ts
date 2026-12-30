import { Response } from 'express';
import { and, asc, eq, getTableColumns, inArray, ne } from 'drizzle-orm';
import { contains, db, housekeepingTasks, Room, rooms, roomTypes, stays } from '../db/index.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';
import { isBlockedByMaintenance, queueCleaning, syncReservedRooms } from '../services/roomService.js';
import { HttpError, sendError } from '../utils/http.js';

export const listRooms = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    await syncReservedRooms();
    const { floor, status, roomType, search } = req.query;
    const found = await db().query.rooms.findMany({
      where: and(
        eq(rooms.isActive, true),
        floor ? eq(rooms.floor, Number(floor)) : undefined,
        status && status !== 'ALL' ? eq(rooms.status, status as Room['status']) : undefined,
        roomType && roomType !== 'ALL' ? eq(rooms.roomTypeId, String(roomType)) : undefined,
        search ? contains(rooms.roomNumber, String(search)) : undefined
      ),
      with: { roomType: true, currentStay: { with: { guest: true, reservation: true } } },
      orderBy: [asc(rooms.floor), asc(rooms.roomNumber)]
    });

    res.json({ rooms: found });
  } catch (error) {
    sendError(res, error);
  }
};

export const createRoom = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { floor, roomType, keyCardCode, isSmoking, notes } = req.body;
    const roomNumber = String(req.body.roomNumber || '').trim();
    if (!roomNumber || !Number.isInteger(Number(floor)) || !roomType) {
      throw new HttpError(400, 'Please fill in the room number, floor and room type.');
    }
    if ((await db().$count(rooms, eq(rooms.roomNumber, roomNumber))) > 0) {
      throw new HttpError(400, `Room ${roomNumber} already exists.`);
    }

    const [room] = await db()
      .insert(rooms)
      .values({ roomNumber, floor: Number(floor), roomTypeId: String(roomType), keyCardCode, isSmoking: !!isSmoking, notes })
      .returning();
    await logAuditAction(req, 'CREATE_ROOM', 'Room', room._id, `Created Room ${room.roomNumber}`);

    res.status(201).json({ message: 'Room created successfully', room });
  } catch (error) {
    sendError(res, error);
  }
};

export const updateRoomStatus = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { status, cleanStatus, notes } = req.body;
    const current = await db().query.rooms.findFirst({ where: eq(rooms._id, req.params.id) });
    if (!current) throw new HttpError(404, 'Room not found.');
    const room = { ...current };

    const before = room.status;
    if (status && status !== before) {
      // Occupied and reserved follow check-ins and bookings, so they cannot be typed in
      if (status === 'OCCUPIED' || status === 'RESERVED') {
        throw new HttpError(400, 'A room becomes occupied at check-in and reserved when a guest is due. Please use the front desk.');
      }
      if ((await db().$count(stays, and(eq(stays.roomId, room._id), eq(stays.status, 'IN_HOUSE')))) > 0) {
        throw new HttpError(409, `A guest is staying in Room ${room.roomNumber}. Please check them out or move them first.`);
      }
      if (status === 'AVAILABLE' && (await isBlockedByMaintenance(room._id))) {
        throw new HttpError(409, `Room ${room.roomNumber} still has an open repair. Please finish the repair first.`);
      }
      room.status = status;
      room.currentStayId = null;
    }
    if (cleanStatus) room.cleanStatus = cleanStatus;
    if (status === 'AVAILABLE' && cleanStatus !== 'INSPECTED') room.cleanStatus = 'CLEAN';
    if (status === 'DIRTY') room.cleanStatus = 'DIRTY';
    if (!status && cleanStatus === 'DIRTY' && ['AVAILABLE', 'RESERVED'].includes(room.status)) room.status = 'DIRTY';
    if (notes !== undefined) room.notes = notes;
    const saved = await db()
      .update(rooms)
      .set({ status: room.status, cleanStatus: room.cleanStatus, currentStayId: room.currentStayId, notes: room.notes })
      // The status in the filter keeps this from undoing a check-in that happens at the same moment
      .where(and(eq(rooms._id, room._id), eq(rooms.status, before)))
      .returning();
    if (saved.length === 0) throw new HttpError(409, `Room ${room.roomNumber} was changed a moment ago. Please refresh the page.`);

    // Keep the housekeeping list in step with the room
    const cleaningTasks = and(eq(housekeepingTasks.roomId, room._id), ne(housekeepingTasks.taskType, 'TURNDOWN'));
    if (status === 'CLEANING') {
      await db()
        .update(housekeepingTasks)
        .set({ stage: 'CLEANING', startedAt: new Date() })
        .where(and(cleaningTasks, inArray(housekeepingTasks.stage, ['DIRTY', 'ASSIGNED'])));
    } else if (room.cleanStatus === 'DIRTY' && (status || cleanStatus)) {
      await queueCleaning(room._id, 'TOUCH_UP', 'Room marked dirty');
    } else if (room.cleanStatus === 'CLEAN' && (status || cleanStatus)) {
      await db()
        .update(housekeepingTasks)
        .set({ stage: 'READY', completedAt: new Date() })
        .where(and(cleaningTasks, ne(housekeepingTasks.stage, 'READY')));
    }
    await syncReservedRooms();

    await logAuditAction(
      req,
      'UPDATE_ROOM_STATUS',
      'Room',
      room._id,
      `Room ${room.roomNumber}: ${before} to ${room.status} (${room.cleanStatus})`
    );
    res.json({ message: `Room ${room.roomNumber} was updated.`, room });
  } catch (error) {
    sendError(res, error);
  }
};

export const listRoomTypes = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    res.json({ roomTypes: await db().select().from(roomTypes).orderBy(asc(roomTypes.displayOrder)) });
  } catch (error) {
    sendError(res, error);
  }
};

export const updateRoomType = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { _id, createdAt, updatedAt, ...columns } = getTableColumns(roomTypes);
    const changes = Object.fromEntries(Object.entries(req.body).filter(([key, value]) => key in columns && value !== undefined));
    if (Object.keys(changes).length === 0) throw new HttpError(400, 'Nothing was changed.');

    const [roomType] = await db().update(roomTypes).set(changes).where(eq(roomTypes._id, req.params.id)).returning();
    if (!roomType) throw new HttpError(404, 'Room type not found.');
    await logAuditAction(req, 'UPDATE_ROOM_TYPE', 'RoomType', roomType._id, `Updated room type ${roomType.name}`);

    res.json({ message: 'Room type updated', roomType });
  } catch (error) {
    sendError(res, error);
  }
};
