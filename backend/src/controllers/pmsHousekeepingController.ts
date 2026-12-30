import { Response } from 'express';
import { GuestServiceRequest, HousekeepingTask, Notification, Room, User } from '../models/index.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';
import { emptyRoomStatus, syncReservedRooms } from '../services/roomService.js';
import { newCode } from '../utils/codes.js';
import { HttpError, sendError } from '../utils/http.js';

const STAGES = ['DIRTY', 'ASSIGNED', 'CLEANING', 'INSPECTED', 'READY'] as const;
const PRIORITY_ORDER: Record<string, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

export const listHousekeepingTasks = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { stage, priority } = req.query;
    const filter: any = {};
    if (stage && stage !== 'ALL') filter.stage = String(stage);
    // "All" is the work still to do; finished tasks have their own tab
    else filter.stage = { $ne: 'READY' };
    if (priority && priority !== 'ALL') filter.priority = String(priority);

    const [tasks, grouped, guestRequests] = await Promise.all([
      HousekeepingTask.find(filter)
        .populate('room')
        .populate('assignedStaff', 'name email role')
        .populate('inspectedBy', 'name')
        .sort({ createdAt: -1 })
        .limit(200),
      HousekeepingTask.aggregate([{ $group: { _id: '$stage', count: { $sum: 1 } } }]),
      GuestServiceRequest.find({
        category: { $in: ['HOUSEKEEPING', 'AMENITIES'] },
        status: { $in: ['PENDING', 'IN_PROGRESS'] }
      })
        .populate('room', 'roomNumber floor status cleanStatus')
        .populate('assignedStaff', 'name email role')
        .sort({ createdAt: -1 })
        .limit(50)
    ]);
    tasks.sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);

    const counts = Object.fromEntries(STAGES.map((name) => [name, 0]));
    for (const { _id, count } of grouped) counts[_id] = count;
    res.json({ counts, tasks, guestRequests });
  } catch (error) {
    sendError(res, error);
  }
};

export const createHousekeepingTask = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { roomId, taskType = 'STAYOVER_CLEAN', priority = 'MEDIUM', assignedStaffId, notes } = req.body;
    const room = await Room.findById(roomId);
    if (!room) throw new HttpError(404, 'Please choose a room.');

    const task = await HousekeepingTask.create({
      taskNumber: newCode('HK'),
      room: room._id,
      taskType,
      priority,
      stage: assignedStaffId ? 'ASSIGNED' : 'DIRTY',
      assignedStaff: assignedStaffId || undefined,
      notes
    });

    // A turndown is a service in a clean room; every other task means the room needs cleaning
    if (taskType !== 'TURNDOWN') {
      room.cleanStatus = 'DIRTY';
      if (room.status === 'AVAILABLE' || room.status === 'RESERVED') room.status = 'DIRTY';
      await room.save();
    }

    await logAuditAction(req, 'CREATE_HK_TASK', 'HousekeepingTask', String(task._id), `Task ${task.taskNumber} for Room ${room.roomNumber}`);
    res.status(201).json({ message: `Room ${room.roomNumber} was added to the cleaning list.`, task });
  } catch (error) {
    sendError(res, error);
  }
};

export const updateTaskStage = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { stage, assignedStaffId, notes } = req.body;
    if (stage && !STAGES.includes(stage)) throw new HttpError(400, 'Unknown cleaning stage.');

    const task = await HousekeepingTask.findById(req.params.id);
    if (!task) throw new HttpError(404, 'Cleaning task not found.');
    if (task.stage === 'READY') throw new HttpError(400, 'This task is already finished.');

    const room = await Room.findById(task.room);
    if (assignedStaffId) {
      if (!(await User.exists({ _id: assignedStaffId, isActive: true }))) {
        throw new HttpError(400, 'Please choose an active staff member.');
      }
      task.assignedStaff = assignedStaffId;
    }
    if (notes) task.notes = notes;
    if (stage) task.stage = stage;

    const isCleaning = task.taskType !== 'TURNDOWN';
    const occupied = room?.status === 'OCCUPIED';

    if (stage === 'CLEANING') {
      task.startedAt = new Date();
      if (room && isCleaning && !occupied && room.status !== 'MAINTENANCE') room.status = 'CLEANING';
      if (task.guestServiceRequest) {
        await GuestServiceRequest.updateOne(
          { _id: task.guestServiceRequest, status: 'PENDING' },
          { status: 'IN_PROGRESS' }
        );
      }
    } else if (stage === 'INSPECTED') {
      task.inspectedAt = new Date();
      task.inspectedBy = req.user?._id as any;
      if (room && isCleaning) room.cleanStatus = 'INSPECTED';
    } else if (stage === 'READY') {
      task.completedAt = new Date();
      if (room && isCleaning) {
        room.cleanStatus = 'CLEAN';
        if (!occupied && room.status !== 'OUT_OF_SERVICE') room.status = await emptyRoomStatus(room);
      }
      const request = task.guestServiceRequest
        ? await GuestServiceRequest.findByIdAndUpdate(task.guestServiceRequest, {
            status: 'COMPLETED',
            completedAt: new Date(),
            completedBy: req.user?._id
          })
        : null;
      await Notification.create({
        title: request ? `Room ${room?.roomNumber}: request done` : `Room ${room?.roomNumber} is ready`,
        message: request
          ? `Housekeeping finished "${request.item}" in Room ${room?.roomNumber}.`
          : `Housekeeping finished Room ${room?.roomNumber}.`,
        type: 'ROOM_READY',
        referenceId: room ? String(room._id) : undefined,
        referenceModel: 'Room',
        targetRoles: ['RECEPTIONIST', 'HOTEL_MANAGER']
      });
    }

    await Promise.all([task.save(), room?.save()]);
    if (stage === 'READY') await syncReservedRooms();

    await logAuditAction(req, 'UPDATE_HK_STAGE', 'HousekeepingTask', String(task._id), `Task ${task.taskNumber} for Room ${room?.roomNumber}: ${task.stage}`);
    res.json({ message: `Room ${room?.roomNumber}: ${task.stage.toLowerCase()}.`, task, room });
  } catch (error) {
    sendError(res, error);
  }
};
