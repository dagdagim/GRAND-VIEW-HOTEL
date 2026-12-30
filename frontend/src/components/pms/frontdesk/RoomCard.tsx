import React from 'react';
import { BellOff, Moon, QrCode, StickyNote, User } from 'lucide-react';
import { StatusBadge } from '../../common/StatusBadge';
import { Button } from '../../common/Form';
import { formatShortDay, hotelToday, toDay } from '../../../lib/dates';
import { guestName, readable } from '../../../lib/labels';

interface Props {
  room: any;
  busy: boolean;
  onWalkIn: () => void;
  onCheckIn: () => void;
  onCheckOut: () => void;
  onTransfer: () => void;
  onExtend: () => void;
  onMarkReady: () => void;
  onRepair: () => void;
  onRoomCard: () => void;
}

const EDGE: Record<string, string> = {
  AVAILABLE: 'border-t-emerald-500',
  OCCUPIED: 'border-t-blue-500',
  RESERVED: 'border-t-amber-500',
  CLEANING: 'border-t-cyan-500',
  DIRTY: 'border-t-orange-500',
  MAINTENANCE: 'border-t-purple-500',
  OUT_OF_SERVICE: 'border-t-slate-400'
};

const EMPTY_TEXT: Record<string, string> = {
  AVAILABLE: 'Clean and free',
  CLEANING: 'Housekeeping is cleaning',
  DIRTY: 'Needs cleaning',
  MAINTENANCE: 'Repair in progress',
  OUT_OF_SERVICE: 'Not in use'
};

export const RoomCard: React.FC<Props> = (props) => {
  const { room, busy } = props;
  const stay = room.status === 'OCCUPIED' ? room.currentStay : null;
  const booking = room.status === 'RESERVED' ? room.currentReservation : null;
  const guest = stay?.guest || booking?.guest;
  const late = stay && toDay(stay.scheduledCheckOut) < hotelToday();
  const leavesToday = stay && toDay(stay.scheduledCheckOut) === hotelToday();

  return (
    <article
      className={`flex flex-col rounded-2xl border border-t-4 border-slate-200 bg-white p-4 shadow-xs ${EDGE[room.status] || ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-2xl font-bold leading-tight text-slate-900">{room.roomNumber}</h3>
          <p className="truncate text-xs text-slate-500">
            {room.roomType?.name}, floor {room.floor}
          </p>
        </div>
        <StatusBadge status={room.status} />
      </div>

      <div className="flex-1 py-3 text-sm">
        {guest ? (
          <>
            <p className="flex items-center gap-1.5 font-semibold text-slate-900">
              <User className="h-4 w-4 shrink-0 text-slate-400" />
              <span className="truncate">{guestName(guest)}</span>
            </p>
            {stay && (
              <p className={`mt-0.5 text-xs ${late ? 'font-semibold text-rose-700' : 'text-slate-500'}`}>
                {late ? 'Should have left ' : leavesToday ? 'Leaves today, ' : 'Leaves '}
                {formatShortDay(stay.scheduledCheckOut)}
              </p>
            )}
            {booking && <p className="mt-0.5 text-xs text-slate-500">Expected today, #{booking.bookingNumber}</p>}
            {stay && (stay.dayFinished || stay.doNotDisturb || stay.turndownRequested) && (
              <ul className="mt-2 space-y-1 text-xs text-slate-600">
                {stay.dayFinished && (
                  <li className="flex items-center gap-1.5">
                    <Moon className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                    In for the night{stay.wakeUpCallTime && `, wake-up call ${stay.wakeUpCallTime}`}
                  </li>
                )}
                {stay.doNotDisturb && (
                  <li className="flex items-center gap-1.5">
                    <BellOff className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                    Do not disturb
                  </li>
                )}
                {stay.breakfastPreference && <li className="truncate pl-5">Breakfast: {stay.breakfastPreference}</li>}
              </ul>
            )}
            {stay && room.cleanStatus === 'DIRTY' && <p className="mt-2 text-xs text-orange-700">Room needs cleaning</p>}
          </>
        ) : (
          <p className="text-slate-500">{EMPTY_TEXT[room.status] || readable(room.status)}</p>
        )}
        {room.notes && (
          <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-600">
            <StickyNote className="mt-px h-3.5 w-3.5 shrink-0 text-amber-600" />
            <span className="line-clamp-2">{room.notes}</span>
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
        {room.status === 'AVAILABLE' && (
          <Button small variant="success" className="flex-1" onClick={props.onWalkIn}>
            Walk-in
          </Button>
        )}
        {booking && (
          <Button small variant="success" className="flex-1" onClick={props.onCheckIn}>
            Check in
          </Button>
        )}
        {stay && (
          <>
            <Button small className="basis-full whitespace-nowrap" onClick={props.onCheckOut}>
              Check out
            </Button>
            <Button small variant="secondary" className="flex-1" onClick={props.onTransfer}>
              Move
            </Button>
            <Button small variant="secondary" className="flex-1" onClick={props.onExtend}>
              Extend
            </Button>
          </>
        )}
        {(room.status === 'DIRTY' || room.status === 'CLEANING') && (
          <Button small variant="secondary" className="flex-1" busy={busy} onClick={props.onMarkReady}>
            Mark ready
          </Button>
        )}
        {room.status === 'MAINTENANCE' && (
          <Button small variant="secondary" className="flex-1" onClick={props.onRepair}>
            See repair
          </Button>
        )}
        <Button
          small
          variant="secondary"
          className={`!px-2.5 ${room.status === 'OUT_OF_SERVICE' ? 'ml-auto' : ''}`}
          onClick={props.onRoomCard}
          aria-label={`QR card and passcode of Room ${room.roomNumber}`}
          title="QR card and passcode"
          icon={QrCode}
        />
      </div>
    </article>
  );
};
