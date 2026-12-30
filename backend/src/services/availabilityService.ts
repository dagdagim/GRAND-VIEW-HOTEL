import { and, asc, eq, inArray, isNotNull, ne } from 'drizzle-orm';
import { db, maintenanceTickets, reservations, rooms, RoomType, roomTypes } from '../db/index.js';
import { bookedBetween, isBlockedByMaintenance, OPEN_REPAIR } from './roomService.js';
import { addDays, hotelDay } from '../utils/hotelTime.js';

export interface RoomTypeAvailability
  extends Pick<
    RoomType,
    | 'code'
    | 'name'
    | 'category'
    | 'description'
    | 'shortDescription'
    | 'basePrice'
    | 'maxAdults'
    | 'maxChildren'
    | 'bedType'
    | 'sizeSquareMeters'
    | 'amenities'
    | 'features'
    | 'mealPlan'
    | 'cancellationPolicy'
    | 'images'
  > {
  roomTypeId: string;
  totalRooms: number;
  availableRoomsCount: number;
  availableRoomIds: string[];
  freeRoomIds: string[];
}

export class AvailabilityService {
  /** Free rooms of every type that can take this many guests, for the nights between two days. */
  public static async getAvailabilityForDateRange(
    checkInDate: Date,
    checkOutDate: Date,
    guests: number = 1,
    exceptReservationId?: string
  ): Promise<RoomTypeAvailability[]> {
    const types = await db().select().from(roomTypes).where(eq(roomTypes.isActive, true)).orderBy(asc(roomTypes.displayOrder));
    const allRooms = await db()
      .select({ _id: rooms._id, roomTypeId: rooms.roomTypeId })
      .from(rooms)
      .where(and(eq(rooms.isActive, true), ne(rooms.status, 'OUT_OF_SERVICE')))
      .orderBy(asc(rooms.roomNumber));
    const blocked = await db()
      .select({ roomId: maintenanceTickets.roomId })
      .from(maintenanceTickets)
      .where(
        and(
          eq(maintenanceTickets.blockRoomFromBooking, true),
          inArray(maintenanceTickets.status, OPEN_REPAIR),
          isNotNull(maintenanceTickets.roomId)
        )
      );
    const bookings = await db()
      .select({ roomId: reservations.assignedRoomId, roomTypeId: reservations.roomTypeId })
      .from(reservations)
      .where(bookedBetween(checkInDate, checkOutDate, exceptReservationId));

    const blockedRoomIds = new Set(blocked.map(({ roomId }) => roomId));
    const bookedRoomIds = new Set(bookings.map(({ roomId }) => roomId));
    // Bookings that still wait for a room number take one room of their type each
    const waiting = (typeId: string) => bookings.filter(({ roomId, roomTypeId }) => !roomId && roomTypeId === typeId).length;

    return types
      .filter((type) => type.maxOccupancy >= guests)
      .map((type) => {
        const roomsOfType = allRooms.filter((room) => room.roomTypeId === type._id && !blockedRoomIds.has(room._id));
        const freeRoomIds = roomsOfType.filter((room) => !bookedRoomIds.has(room._id)).map((room) => room._id);
        const count = Math.max(0, freeRoomIds.length - waiting(type._id));
        return {
          roomTypeId: type._id,
          code: type.code,
          name: type.name,
          category: type.category,
          description: type.description,
          shortDescription: type.shortDescription,
          basePrice: type.basePrice,
          maxAdults: type.maxAdults,
          maxChildren: type.maxChildren,
          bedType: type.bedType,
          sizeSquareMeters: type.sizeSquareMeters,
          amenities: type.amenities,
          features: type.features,
          mealPlan: type.mealPlan,
          cancellationPolicy: type.cancellationPolicy,
          images: type.images,
          totalRooms: roomsOfType.length,
          availableRoomsCount: count,
          availableRoomIds: freeRoomIds.slice(0, count),
          freeRoomIds
        };
      });
  }

  /** Whether one room can be used for all nights between two days. */
  public static async isRoomAvailable(
    roomId: string,
    checkInDate: Date,
    checkOutDate: Date,
    exceptReservationId?: string
  ): Promise<boolean> {
    const room = await db().query.rooms.findFirst({ where: eq(rooms._id, roomId) });
    if (!room || !room.isActive || room.status === 'OUT_OF_SERVICE') return false;
    if (await isBlockedByMaintenance(roomId)) return false;
    const taken = await db().$count(
      reservations,
      and(eq(reservations.assignedRoomId, roomId), bookedBetween(checkInDate, checkOutDate, exceptReservationId))
    );
    return taken === 0;
  }

  /**
   * Find a free room of a type for the dates. Uses the same count guests see when searching, so
   * reservations still waiting for a room number are respected.
   */
  public static async findAvailableRoomForType(
    roomTypeId: string,
    checkInDate: Date,
    checkOutDate: Date,
    exceptReservationId?: string,
    avoidRoomIds: string[] = []
  ): Promise<string | null> {
    const types = await this.getAvailabilityForDateRange(checkInDate, checkOutDate, 1, exceptReservationId);
    const type = types.find((item) => item.roomTypeId === roomTypeId);
    if (!type || type.availableRoomsCount === 0) return null;

    const free = await db()
      .select({ _id: rooms._id, status: rooms.status })
      .from(rooms)
      .where(inArray(rooms._id, type.freeRoomIds.filter((id) => !avoidRoomIds.includes(id))))
      .orderBy(asc(rooms.roomNumber));
    // For an arrival today, prefer a room that is ready over one a guest is still leaving
    if (checkInDate < addDays(hotelDay(), 1)) {
      const rank = (status: string) => (status === 'AVAILABLE' ? 0 : status === 'OCCUPIED' ? 2 : 1);
      free.sort((a, b) => rank(a.status) - rank(b.status));
    }
    return free[0]?._id ?? null;
  }
}
