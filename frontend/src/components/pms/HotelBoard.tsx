import React from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, Wrench } from 'lucide-react';
import { Count } from '../../lib/motion';

interface Room {
  roomNumber: string;
  floor: number;
  status: string;
}

/** What each window shows. A lit one means that a guest is in. */
const STATES = [
  { statuses: ['OCCUPIED'], label: 'Occupied', pane: 'bg-lamp text-pine-dark font-semibold' },
  { statuses: ['RESERVED'], label: 'Arriving', pane: 'text-white shadow-[inset_0_0_0_2px_#e8b454]' },
  { statuses: ['AVAILABLE'], label: 'Free', pane: 'bg-pine-soft text-white' },
  { statuses: ['DIRTY', 'CLEANING'], label: 'To clean', pane: 'bg-white/85 text-pine-dark', icon: Sparkles },
  { statuses: ['MAINTENANCE', 'OUT_OF_SERVICE'], label: 'Closed', pane: 'bg-pine-dark text-white/80', icon: Wrench }
];

const PANE = 'flex h-11 min-w-0 flex-col items-center justify-center rounded-sm text-[13px] tabular-nums leading-none sm:h-12';

/** The hotel as it stands: a row for each floor and a window for each room. */
export const HotelBoard: React.FC<{ rooms: Room[]; linkTo?: (room: Room) => string }> = ({ rooms, linkTo }) => {
  const floors = [...new Set(rooms.map((room) => room.floor))].sort((a, b) => b - a);
  const widest = Math.max(...floors.map((floor) => rooms.filter((room) => room.floor === floor).length));
  const occupied = rooms.filter((room) => room.status === 'OCCUPIED').length;

  return (
    <section className="flex flex-col rounded-md bg-pine-dark p-4 text-white sm:p-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">Rooms right now</h2>
          <p className="mt-1 text-sm text-white/75">
            {occupied} of {rooms.length} rooms have guests
          </p>
        </div>
        <p className="text-4xl font-semibold tabular-nums leading-none sm:text-5xl">
          <Count value={`${Math.round((occupied / rooms.length) * 100)}%`} />
        </p>
      </div>

      <div className="mt-5 flex-1">
        <div className="mx-[-4px] h-1.5 rounded-sm bg-pine-soft" />
        <ol className="bg-pine px-2 pb-2 sm:px-3 sm:pb-3">
          {floors.map((floor, row) => (
            <li key={floor} className="flex items-center gap-2 border-b border-pine-dark/70 py-2 last:border-b-0 sm:gap-3 sm:py-2.5">
              <span className="w-3 shrink-0 text-center text-xs text-white/70">
                <span className="sr-only">Floor </span>
                {floor}
              </span>
              <ul className="grid flex-1 gap-1 sm:gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(widest, 8)}, minmax(0, 1fr))` }}>
                {rooms
                  .filter((room) => room.floor === floor)
                  .map((room, column) => {
                    const state = STATES.find((item) => item.statuses.includes(room.status)) || STATES[2];
                    const inside = (
                      <>
                        {room.roomNumber}
                        {state.icon && <state.icon aria-hidden className="mt-1 h-3 w-3" />}
                        <span className="sr-only">, {state.label.toLowerCase()}</span>
                      </>
                    );
                    const style = { animationDelay: `${(floors.length - row) * 90 + column * 25}ms` };
                    const look = `lit ${PANE} ${state.pane}`;
                    return (
                      <li key={room.roomNumber} className="min-w-0">
                        {linkTo ? (
                          <Link
                            to={linkTo(room)}
                            title={`Room ${room.roomNumber}, ${state.label.toLowerCase()}`}
                            style={style}
                            className={`${look} transition-[filter,transform] duration-150 hover:brightness-110 focus-visible:!outline-white active:scale-95`}
                          >
                            {inside}
                          </Link>
                        ) : (
                          <span style={style} className={look}>
                            {inside}
                          </span>
                        )}
                      </li>
                    );
                  })}
              </ul>
            </li>
          ))}
        </ol>
        <div className="mx-[-4px] h-px bg-white/30" />
      </div>

      <dl className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
        {STATES.map((state) => (
          <div key={state.label} className="flex items-center gap-2">
            <dt className="flex items-center gap-2 text-white/80">
              <span aria-hidden className={`flex h-4 w-4 items-center justify-center rounded-sm ${state.pane} ${state.label === 'Closed' ? 'ring-1 ring-white/40' : ''}`}>
                {state.icon && <state.icon className="h-2.5 w-2.5" />}
              </span>
              {state.label}
            </dt>
            <dd className="font-semibold tabular-nums">{rooms.filter((room) => state.statuses.includes(room.status)).length}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
};
