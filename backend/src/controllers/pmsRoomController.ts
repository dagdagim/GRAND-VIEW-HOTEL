import { Response } from 'express';
import { HousekeepingTask, Room, RoomType, Stay } from '../models/index.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';
import { isBlockedByMaintenance, queueCleaning, syncReservedRooms } from '../services/roomService.js';
import { HttpError, sendError } from '../utils/http.js';

export const listRooms = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    await syncReservedRooms();
    const { floor, status, roomType, search } = req.query;
    const filter: any = { isActive: true };

    if (floor) filter.floor = Number(floor);
    if (status && status !== 'ALL') filter.status = status;
    if (roomType && roomType !== 'ALL') filter.roomType = roomType;
    if (search) {
      filter.roomNumber = { $regex: search as string, $options: 'i' };
    }

    const rooms = await Room.find(filter)
      .populate('roomType')
      .populate({
        path: 'currentStay',
        populate: [{ path: 'guest' }, { path: 'reservation' }]
      })
      .sort({ floor: 1, roomNumber: 1 });

    res.json({ rooms });
  } catch (error) {
    sendError(res, error);
  }
};

export const createRoom = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { roomNumber, floor, roomType, keyCardCode, isSmoking, notes } = req.body;

    const existing = await Room.findOne({ roomNumber });
    if (existing) {
      res.status(400).json({ error: `Room ${roomNumber} already exists.` });
      return;
    }

    const room = new Room({
      roomNumber,
      floor,
      roomType,
      keyCardCode,
      isSmoking: !!isSmoking,
      notes,
      status: 'AVAILABLE',
      cleanStatus: 'CLEAN'
    });
    await room.save();

    await logAuditAction(req, 'CREATE_ROOM', 'Room', room._id.toString(), `Created Room ${room.roomNumber}`);

    res.status(201).json({ message: 'Room created successfully', room });
  } catch (error) {
    sendError(res, error);
  }
};

export const updateRoomStatus = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { status, cleanStatus, notes } = req.body;
    const room = await Room.findById(req.params.id);
    if (!room) throw new HttpError(404, 'Room not found.');

    const before = room.status;
    if (status && status !== before) {
      // Occupied and reserved follow check-ins and bookings, so they cannot be typed in
      if (status === 'OCCUPIED' || status === 'RESERVED') {
        throw new HttpError(400, 'A room becomes occupied at check-in and reserved when a guest is due. Please use the front desk.');
      }
      if (await Stay.exists({ room: room._id, status: 'IN_HOUSE' })) {
        throw new HttpError(409, `A guest is staying in Room ${room.roomNumber}. Please check them out or move them first.`);
      }
      if (status === 'AVAILABLE' && (await isBlockedByMaintenance(room._id as any))) {
        throw new HttpError(409, `Room ${room.roomNumber} still has an open repair. Please finish the repair first.`);
      }
      room.status = status;
      room.currentStay = undefined;
    }
    if (cleanStatus) room.cleanStatus = cleanStatus;
    if (status === 'AVAILABLE' && cleanStatus !== 'INSPECTED') room.cleanStatus = 'CLEAN';
    if (status === 'DIRTY') room.cleanStatus = 'DIRTY';
    if (!status && cleanStatus === 'DIRTY' && ['AVAILABLE', 'RESERVED'].includes(room.status)) room.status = 'DIRTY';
    if (notes !== undefined) room.notes = notes;
    await room.save();

    // Keep the housekeeping list in step with the room
    const openTasks = { room: room._id, taskType: { $ne: 'TURNDOWN' as const } };
    if (status === 'CLEANING') {
      await HousekeepingTask.updateMany(
        { ...openTasks, stage: { $in: ['DIRTY', 'ASSIGNED'] } },
        { stage: 'CLEANING', startedAt: new Date() }
      );
    } else if (room.cleanStatus === 'DIRTY' && (status || cleanStatus)) {
      await queueCleaning(room._id as any, 'TOUCH_UP', 'Room marked dirty');
    } else if (room.cleanStatus === 'CLEAN' && (status || cleanStatus)) {
      await HousekeepingTask.updateMany(
        { ...openTasks, stage: { $ne: 'READY' } },
        { stage: 'READY', completedAt: new Date() }
      );
    }
    await syncReservedRooms();

    await logAuditAction(
      req,
      'UPDATE_ROOM_STATUS',
      'Room',
      String(room._id),
      `Room ${room.roomNumber}: ${before} to ${room.status} (${room.cleanStatus})`
    );
    res.json({ message: `Room ${room.roomNumber} was updated.`, room });
  } catch (error) {
    sendError(res, error);
  }
};

export const listRoomTypes = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const roomTypes = await RoomType.find().sort({ displayOrder: 1 });
    res.json({ roomTypes });
  } catch (error) {
    sendError(res, error);
  }
};

export const updateRoomType = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const updateData = req.body;

    const roomType = await RoomType.findByIdAndUpdate(id, updateData, { new: true });
    if (!roomType) {
      res.status(404).json({ error: 'Room type not found' });
      return;
    }

    await logAuditAction(req, 'UPDATE_ROOM_TYPE', 'RoomType', roomType._id.toString(), `Updated room type ${roomType.name}`);

    res.json({ message: 'Room type updated', roomType });
  } catch (error) {
    sendError(res, error);
  }
};
