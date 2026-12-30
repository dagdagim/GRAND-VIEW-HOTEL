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
      id={`room-${room.roomNumber}`}
      tabIndex={-1}
      className={`flex scroll-m-4 flex-col rounded-md border p-4 transition-colors duration-300 focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-pine ${
        stay ? 'border-lamp/70 bg-lamp/10' : room.status === 'OUT_OF_SERVICE' || room.status === 'MAINTENANCE' ? 'border-line bg-mist' : 'border-line bg-white'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[26px] font-semibold tabular-nums leading-none text-ink">{room.roomNumber}</h3>
          <p className="mt-1.5 truncate text-[13px] text-moss" title={room.roomType?.name}>
            {room.roomType?.name}
          </p>
        </div>
        <div className="-mr-2 -mt-1.5 flex shrink-0 items-center">
          <StatusBadge status={room.status} />
          <button
            type="button"
            onClick={props.onRoomCard}
            aria-label={`QR card and passcode of Room ${room.roomNumber}`}
            title="QR card and passcode"
            className="rounded p-2.5 text-moss transition-colors hover:bg-mist hover:text-ink"
          >
            <QrCode className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 py-3 text-sm">
        {guest ? (
          <>
            <p className="flex items-center gap-1.5 font-semibold text-ink">
              <User className="h-4 w-4 shrink-0 text-moss" />
              <span className="truncate">{guestName(guest)}</span>
            </p>
            {stay && (
              <p className={`mt-0.5 text-xs ${late ? 'font-semibold text-rose-700' : 'text-moss'}`}>
                {late ? 'Should have left ' : leavesToday ? 'Leaves today, ' : 'Leaves '}
                {formatShortDay(stay.scheduledCheckOut)}
              </p>
            )}
            {booking && <p className="mt-0.5 text-[13px] text-moss">Expected today, #{booking.bookingNumber}</p>}
            {stay && (stay.dayFinished || stay.doNotDisturb || stay.turndownRequested) && (
              <ul className="mt-2 space-y-1 text-[13px] text-ink-soft">
                {stay.dayFinished && (
                  <li className="flex items-center gap-1.5">
                    <Moon className="h-3.5 w-3.5 shrink-0 text-pine" />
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
            {stay && room.cleanStatus === 'DIRTY' && <p className="mt-2 text-[13px] text-orange-700">Room needs cleaning</p>}
          </>
        ) : (
          <p className="text-moss">{EMPTY_TEXT[room.status] || readable(room.status)}</p>
        )}
        {room.notes && (
          <p className="mt-2 flex items-start gap-1.5 text-[13px] text-ink-soft">
            <StickyNote className="mt-px h-3.5 w-3.5 shrink-0 text-amber-600" />
            <span className="line-clamp-2">{room.notes}</span>
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5 pt-1">
        {room.status === 'AVAILABLE' && (
          <Button small variant="secondary" className="flex-1" onClick={props.onWalkIn}>
            Walk-in
          </Button>
        )}
        {booking && (
          <Button small className="flex-1" onClick={props.onCheckIn}>
            Check in
          </Button>
        )}
        {stay && (
          <>
            <Button small variant={leavesToday || late ? 'primary' : 'secondary'} className="flex-1 whitespace-nowrap !px-2" onClick={props.onCheckOut}>
              Check out
            </Button>
            <Button small variant="secondary" className="flex-1 !px-2" onClick={props.onTransfer}>
              Move
            </Button>
            <Button small variant="secondary" className="flex-1 !px-2" onClick={props.onExtend}>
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
      </div>
    </article>
  );
};
