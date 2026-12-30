import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BedDouble, Bell, CalendarPlus, LogIn, LogOut, Plus, RefreshCw } from 'lucide-react';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Button, FilterTabs, PageHeader } from '../../components/common/Form';
import { EmptyState, ErrorState, LoadingCards } from '../../components/common/PageStates';
import { toast } from '../../components/common/Feedback';
import { InRoomTentCardModal } from '../../components/pms/InRoomTentCardModal';
import { CheckInModal } from '../../components/pms/frontdesk/CheckInModal';
import { CheckOutModal } from '../../components/pms/frontdesk/CheckOutModal';
import { DispatchModal } from '../../components/pms/frontdesk/DispatchModal';
import { ChangeStayModal } from '../../components/pms/reservations/ChangeStayModal';
import { RoomCard } from '../../components/pms/frontdesk/RoomCard';
import { TransferModal } from '../../components/pms/frontdesk/TransferModal';
import { WalkInModal } from '../../components/pms/frontdesk/WalkInModal';
import { errorMessage } from '../../lib/errors';
import { formatDateTime, formatShortDay, hotelToday, toDay } from '../../lib/dates';
import { guestName, readable } from '../../lib/labels';
import { Flow } from '../../lib/motion';
import api from '../../api/client';

const STATUSES = ['AVAILABLE', 'OCCUPIED', 'RESERVED', 'DIRTY', 'CLEANING', 'MAINTENANCE', 'OUT_OF_SERVICE'];
const REFRESH_MS = 15_000;

/** A titled list next to the room board: arrivals, departures or guest requests. */
const Panel: React.FC<{
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  count: number;
  empty: string;
  children: React.ReactNode;
}> = ({ title, icon: Icon, count, empty, children }) => (
  <section className="flex flex-col rounded-md border border-line bg-white">
    <h2 className="flex items-center gap-2 border-b border-line px-4 py-3 text-[15px] font-semibold text-ink">
      <Icon className="h-4 w-4 text-moss" />
      {title}
      <span className="ml-auto rounded-full bg-mist px-2 py-0.5 text-[13px] font-semibold text-ink-soft">{count}</span>
    </h2>
    {count === 0 ? (
      <p className="px-4 py-5 text-sm text-moss">{empty}</p>
    ) : (
      <Flow as="ul" className="max-h-72 divide-y divide-line overflow-y-auto">
        {children}
      </Flow>
    )}
  </section>
);

export const PmsFrontDeskPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [board, setBoard] = useState<any>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [floor, setFloor] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [busyId, setBusyId] = useState('');

  const [checkInId, setCheckInId] = useState<string | null>(null);
  const [checkOutId, setCheckOutId] = useState<string | null>(null);
  const [transferRoom, setTransferRoom] = useState<any>(null);
  const [extendId, setExtendId] = useState<string | null>(null);
  const [walkIn, setWalkIn] = useState<{ roomId: string } | null>(null);
  const [dispatchRequest, setDispatchRequest] = useState<any>(null);
  const [cardRoomNumber, setCardRoomNumber] = useState('');
  const [wanted, setWanted] = useState('');
  const confirmedTx = useRef('');

  const load = useCallback(async () => {
    try {
      const res = await api.get('/pms/frontdesk/board');
      setBoard(res.data);
      setError('');
    } catch (err) {
      setError(errorMessage(err, 'The room board could not be loaded.'));
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  // A window of the hotel drawing was chosen: go to that room
  useEffect(() => {
    if (!board || !wanted) return;
    const card = document.getElementById(`room-${wanted}`);
    card?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: 'center' });
    setWanted('');
  }, [board, wanted]);

  // Links from other pages: ?action=walkin, ?room=<number>, ?checkin=<booking>, ?checkout=<stay>, and the way back from Chapa
  useEffect(() => {
    const checkIn = searchParams.get('checkin');
    const checkOut = searchParams.get('checkout');
    const txRef = searchParams.get('tx_ref');
    if (searchParams.get('room')) setWanted(searchParams.get('room')!);
    if (searchParams.get('action') === 'walkin') setWalkIn({ roomId: '' });
    if (checkIn) setCheckInId(checkIn);
    if (checkOut) setCheckOutId(checkOut);
    if (txRef && confirmedTx.current !== txRef) {
      confirmedTx.current = txRef;
      api
        .post('/pms/frontdesk/confirm-chapa-checkout', { txRef })
        .then((res) => (res.data.checkedOut ? toast.success : toast.error)(res.data.message))
        .catch((err) => toast.error(errorMessage(err, 'The Chapa payment could not be confirmed.')))
        .finally(load);
    }
    if ([...searchParams.keys()].length > 0) setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams, load]);

  const run = async (id: string, action: () => Promise<any>, failure: string) => {
    setBusyId(id);
    try {
      const res = await action();
      toast.success(res.data.message);
      await load();
    } catch (err) {
      toast.error(errorMessage(err, failure));
    } finally {
      setBusyId('');
    }
  };

  const rooms: any[] = board ? Object.values(board.floors).flat() : [];
  const freeRooms = rooms.filter((room) => room.status === 'AVAILABLE');
  const shown = rooms.filter(
    (room) => (floor === 'ALL' || String(room.floor) === floor) && (status === 'ALL' || room.status === status)
  );
  const today = hotelToday();
  const stayOf = (booking: any) => rooms.find((room) => room.currentStay?.reservation?._id === booking._id)?.currentStay?._id;

  return (
    <div className="space-y-5">
      <PageHeader title="Front desk" text="Today's guests and every room of the hotel">
        <Button
          variant="secondary"
          icon={RefreshCw}
          busy={refreshing}
          onClick={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
          aria-label="Refresh"
          title="Refresh"
          className="!px-3"
        />
        <Button variant="secondary" icon={CalendarPlus} onClick={() => navigate('/pms/reservations?new=1')}>
          New booking
        </Button>
        <Button icon={Plus} onClick={() => setWalkIn({ roomId: '' })}>
          Walk-in guest
        </Button>
      </PageHeader>

      {error && board && (
        <p role="alert" className="rounded border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          {error} You are looking at older information.
        </p>
      )}

      {!board ? (
        error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <LoadingCards cards={8} label="Loading rooms" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" />
        )
      ) : (
        <>
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
            <Panel title="Arriving" icon={LogIn} count={board.todayArrivals.length} empty="No more guests are due today.">
              {board.todayArrivals.map((booking: any) => (
                <li key={booking._id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">{guestName(booking.guest)}</p>
                    <p className="truncate text-[13px] text-moss">
                      {booking.assignedRoom ? `Room ${booking.assignedRoom.roomNumber}` : 'No room yet'}, {booking.roomType?.name}
                    </p>
                    {toDay(booking.checkInDate) < today && (
                      <p className="text-[13px] font-semibold text-rose-700">Was due {formatShortDay(booking.checkInDate)}</p>
                    )}
                    {booking.status === 'PENDING' && <p className="text-xs text-amber-700">Not confirmed or paid yet</p>}
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                    {toDay(booking.checkInDate) < today && (
                      <Button small variant="secondary" onClick={() => navigate(`/pms/reservations?booking=${booking._id}`)}>
                        No-show or change
                      </Button>
                    )}
                    <Button small onClick={() => setCheckInId(booking._id)}>
                      Check in
                    </Button>
                  </div>
                </li>
              ))}
            </Panel>

            <Panel title="Leaving" icon={LogOut} count={board.todayDepartures.length} empty="Nobody else leaves today.">
              {board.todayDepartures.map((booking: any) => (
                <li key={booking._id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">{guestName(booking.guest)}</p>
                    <p className="truncate text-[13px] text-moss">Room {booking.assignedRoom?.roomNumber}</p>
                    {toDay(booking.checkOutDate) < today && (
                      <p className="text-[13px] font-semibold text-rose-700">
                        Should have left {formatShortDay(booking.checkOutDate)}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                    <Button small variant="secondary" onClick={() => setExtendId(booking._id)}>
                      Extend
                    </Button>
                    <Button small disabled={!stayOf(booking)} onClick={() => setCheckOutId(stayOf(booking))}>
                      Check out
                    </Button>
                  </div>
                </li>
              ))}
            </Panel>

            <Panel title="Guest requests" icon={Bell} count={board.guestRequests.length} empty="No open requests from rooms.">
              {board.guestRequests.map((request: any) => (
                <li key={request._id} className="space-y-2 px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink">
                        Room {request.roomNumber}: {request.item}
                      </p>
                      {request.specialInstructions && (
                        <p className="line-clamp-2 text-[13px] text-ink-soft">{request.specialInstructions}</p>
                      )}
                      <p className="text-[13px] text-moss">
                        {formatDateTime(request.createdAt)}
                        {request.assignedStaff && `, ${request.assignedStaff.name}`}
                      </p>
                    </div>
                    <StatusBadge status={request.status} />
                  </div>
                  <div className="flex gap-1.5">
                    {['HOUSEKEEPING', 'AMENITIES'].includes(request.category) && (
                      <Button small variant="secondary" onClick={() => setDispatchRequest(request)}>
                        {request.housekeepingTaskId ? 'Change' : 'Send to housekeeping'}
                      </Button>
                    )}
                    {request.category === 'MAINTENANCE' && (
                      <Button small variant="secondary" onClick={() => navigate('/pms/maintenance')}>
                        See repair
                      </Button>
                    )}
                    <Button
                      small
                      variant="secondary"
                      busy={busyId === request._id}
                      onClick={() =>
                        run(
                          request._id,
                          () => api.patch(`/pms/frontdesk/service-requests/${request._id}/status`, { status: 'COMPLETED' }),
                          'The request could not be updated.'
                        )
                      }
                    >
                      Done
                    </Button>
                  </div>
                </li>
              ))}
            </Panel>
          </div>

          <div className="space-y-2">
            <FilterTabs
              label="Room status"
              value={status}
              onChange={setStatus}
              options={[
                { value: 'ALL', label: 'All rooms', count: board.statusCounts.TOTAL },
                ...STATUSES.map((name) => ({ value: name, label: readable(name), count: board.statusCounts[name] }))
              ]}
            />
            <FilterTabs
              label="Floor"
              value={floor}
              onChange={setFloor}
              options={[
                { value: 'ALL', label: 'All floors' },
                ...Object.keys(board.floors).map((number) => ({ value: number, label: `Floor ${number}` }))
              ]}
            />
          </div>

          {shown.length === 0 ? (
            <div className="rounded-md border border-line bg-white">
              <EmptyState
                icon={BedDouble}
                title="No rooms match"
                text="Choose another status or floor."
                action={
                  <Button
                    small
                    variant="secondary"
                    onClick={() => {
                      setStatus('ALL');
                      setFloor('ALL');
                    }}
                  >
                    Show all rooms
                  </Button>
                }
              />
            </div>
          ) : (
            <Flow className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {shown.map((room) => (
                <RoomCard
                  key={room._id}
                  room={room}
                  busy={busyId === room._id}
                  onWalkIn={() => setWalkIn({ roomId: room._id })}
                  onCheckIn={() => setCheckInId(room.currentReservation._id)}
                  onCheckOut={() => setCheckOutId(room.currentStay._id)}
                  onTransfer={() => setTransferRoom(room)}
                  onExtend={() => setExtendId(room.currentStay.reservation._id)}
                  onRepair={() => navigate('/pms/maintenance')}
                  onRoomCard={() => setCardRoomNumber(room.roomNumber)}
                  onMarkReady={() =>
                    run(
                      room._id,
                      () => api.patch(`/pms/rooms/${room._id}/status`, { status: 'AVAILABLE', cleanStatus: 'CLEAN' }),
                      'The room could not be updated.'
                    )
                  }
                />
              ))}
            </Flow>
          )}
        </>
      )}

      <CheckInModal reservationId={checkInId} onClose={() => setCheckInId(null)} onDone={load} />
      <CheckOutModal stayId={checkOutId} onClose={() => setCheckOutId(null)} onDone={load} />
      <TransferModal room={transferRoom} rooms={freeRooms} onClose={() => setTransferRoom(null)} onDone={load} />
      <WalkInModal
        isOpen={!!walkIn}
        rooms={freeRooms}
        initialRoomId={walkIn?.roomId || ''}
        onClose={() => setWalkIn(null)}
        onDone={load}
      />
      <ChangeStayModal reservationId={extendId} onClose={() => setExtendId(null)} onDone={load} />
      <DispatchModal request={dispatchRequest} onClose={() => setDispatchRequest(null)} onDone={load} />
      <InRoomTentCardModal isOpen={!!cardRoomNumber} onClose={() => setCardRoomNumber('')} roomNumber={cardRoomNumber} />
    </div>
  );
};
