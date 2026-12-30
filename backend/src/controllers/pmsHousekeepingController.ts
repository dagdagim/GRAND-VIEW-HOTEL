import { Response } from 'express';
import { and, count, desc, eq, inArray, ne } from 'drizzle-orm';
import {
  changeRoomPlan,
  db,
  guestServiceRequests,
  HousekeepingTask,
  housekeepingTasks,
  notifications,
  Room,
  rooms,
  users
} from '../db/index.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';
import { emptyRoomStatus, syncReservedRooms } from '../services/roomService.js';
import { newCode } from '../utils/codes.js';
import { HttpError, sendError } from '../utils/http.js';

const STAGES = ['DIRTY', 'ASSIGNED', 'CLEANING', 'INSPECTED', 'READY'] as const;
const PRIORITY_ORDER: Record<string, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

export const listHousekeepingTasks = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { stage, priority } = req.query;
    const staff = { columns: { _id: true, name: true, email: true, role: true } } as const;

    const [tasks, grouped, guestRequests] = await Promise.all([
      db().query.housekeepingTasks.findMany({
        where: and(
          // "All" is the work still to do; finished tasks have their own tab
          stage && stage !== 'ALL'
            ? eq(housekeepingTasks.stage, stage as HousekeepingTask['stage'])
            : ne(housekeepingTasks.stage, 'READY'),
          priority && priority !== 'ALL' ? eq(housekeepingTasks.priority, priority as HousekeepingTask['priority']) : undefined
        ),
        with: { room: true, assignedStaff: staff, inspectedBy: { columns: { _id: true, name: true } } },
        orderBy: desc(housekeepingTasks.createdAt),
        limit: 200
      }),
      db().select({ stage: housekeepingTasks.stage, count: count() }).from(housekeepingTasks).groupBy(housekeepingTasks.stage),
      db().query.guestServiceRequests.findMany({
        where: and(
          inArray(guestServiceRequests.category, ['HOUSEKEEPING', 'AMENITIES']),
          inArray(guestServiceRequests.status, ['PENDING', 'IN_PROGRESS'])
        ),
        with: {
          room: { columns: { _id: true, roomNumber: true, floor: true, status: true, cleanStatus: true } },
          assignedStaff: staff
        },
        orderBy: desc(guestServiceRequests.createdAt),
        limit: 50
      })
    ]);
    tasks.sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);

    const counts = Object.fromEntries(STAGES.map((name) => [name, 0]));
    for (const row of grouped) counts[row.stage] = row.count;
    res.json({ counts, tasks, guestRequests });
  } catch (error) {
    sendError(res, error);
  }
};

export const createHousekeepingTask = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { roomId, taskType = 'STAYOVER_CLEAN', priority = 'MEDIUM', assignedStaffId, notes } = req.body;
    const room = await db().query.rooms.findFirst({ where: eq(rooms._id, String(roomId)) });
    if (!room) throw new HttpError(404, 'Please choose a room.');

    const [task] = await db()
      .insert(housekeepingTasks)
      .values({
        taskNumber: newCode('HK'),
        roomId: room._id,
        taskType,
        priority,
        stage: assignedStaffId ? 'ASSIGNED' : 'DIRTY',
        assignedStaffId: assignedStaffId || undefined,
        notes
      })
      .returning();

    // A turndown is a service in a clean room; every other task means the room needs cleaning
    if (taskType !== 'TURNDOWN') {
      const needsCleaning = room.status === 'AVAILABLE' || room.status === 'RESERVED';
      await db()
        .update(rooms)
        .set({ cleanStatus: 'DIRTY', ...(needsCleaning && { status: 'DIRTY' }) })
        .where(eq(rooms._id, room._id));
    }

    await logAuditAction(req, 'CREATE_HK_TASK', 'HousekeepingTask', task._id, `Task ${task.taskNumber} for Room ${room.roomNumber}`);
    res.status(201).json({ message: `Room ${room.roomNumber} was added to the cleaning list.`, task });
  } catch (error) {
    sendError(res, error);
  }
};

export const updateTaskStage = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { stage, assignedStaffId, notes } = req.body;
    if (stage && !STAGES.includes(stage)) throw new HttpError(400, 'Unknown cleaning stage.');

    if (assignedStaffId && (await db().$count(users, and(eq(users._id, String(assignedStaffId)), eq(users.isActive, true)))) === 0) {
      throw new HttpError(400, 'Please choose an active staff member.');
    }

    const { task, room } = await changeRoomPlan(async () => {
      const current = await db().query.housekeepingTasks.findFirst({
        where: eq(housekeepingTasks._id, req.params.id),
        with: { room: true }
      });
      if (!current) throw new HttpError(404, 'Cleaning task not found.');
      if (current.stage === 'READY') throw new HttpError(400, 'This task is already finished.');

      const before = current.room;
      const isCleaning = current.taskType !== 'TURNDOWN';
      const taskChanges: Partial<HousekeepingTask> = {};
      const roomChanges: Partial<Room> = {};
      if (assignedStaffId) taskChanges.assignedStaffId = assignedStaffId;
      if (notes) taskChanges.notes = notes;
      if (stage) taskChanges.stage = stage;

      if (stage === 'CLEANING') {
        taskChanges.startedAt = new Date();
        if (isCleaning && before.status !== 'OCCUPIED' && before.status !== 'MAINTENANCE') roomChanges.status = 'CLEANING';
        if (current.guestServiceRequestId) {
          await db()
            .update(guestServiceRequests)
            .set({ status: 'IN_PROGRESS' })
            .where(and(eq(guestServiceRequests._id, current.guestServiceRequestId), eq(guestServiceRequests.status, 'PENDING')));
        }
      } else if (stage === 'INSPECTED') {
        taskChanges.inspectedAt = new Date();
        taskChanges.inspectedById = req.user?._id;
        if (isCleaning) roomChanges.cleanStatus = 'INSPECTED';
      } else if (stage === 'READY') {
        taskChanges.completedAt = new Date();
        if (isCleaning) {
          roomChanges.cleanStatus = 'CLEAN';
          if (before.status !== 'OCCUPIED' && before.status !== 'OUT_OF_SERVICE') {
            roomChanges.status = await emptyRoomStatus({ _id: before._id, cleanStatus: 'CLEAN' });
          }
        }
        const [request] = current.guestServiceRequestId
          ? await db()
              .update(guestServiceRequests)
              .set({ status: 'COMPLETED', completedAt: new Date(), completedById: req.user?._id })
              .where(eq(guestServiceRequests._id, current.guestServiceRequestId))
              .returning()
          : [];
        await db()
          .insert(notifications)
          .values({
            title: request ? `Room ${before.roomNumber}: request done` : `Room ${before.roomNumber} is ready`,
            message: request
              ? `Housekeeping finished "${request.item}" in Room ${before.roomNumber}.`
              : `Housekeeping finished Room ${before.roomNumber}.`,
            type: 'ROOM_READY',
            referenceId: before._id,
            referenceModel: 'Room',
            targetRoles: ['RECEPTIONIST', 'HOTEL_MANAGER']
          });
      }

      const [savedTask] = await db()
        .update(housekeepingTasks)
        .set({ ...taskChanges, updatedAt: new Date() })
        .where(eq(housekeepingTasks._id, current._id))
        .returning();
      await db()
        .update(rooms)
        .set({ ...roomChanges, updatedAt: new Date() })
        .where(eq(rooms._id, before._id));
      if (stage === 'READY') await syncReservedRooms();
      return { task: savedTask, room: (await db().query.rooms.findFirst({ where: eq(rooms._id, before._id) }))! };
    });

    await logAuditAction(req, 'UPDATE_HK_STAGE', 'HousekeepingTask', task._id, `Task ${task.taskNumber} for Room ${room.roomNumber}: ${task.stage}`);
    res.json({ message: `Room ${room.roomNumber}: ${task.stage.toLowerCase()}.`, task, room });
  } catch (error) {
    sendError(res, error);
  }
};
