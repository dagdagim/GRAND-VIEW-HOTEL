import React, { useCallback, useEffect, useState } from 'react';
import { BedDouble, Plus } from 'lucide-react';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Modal } from '../../components/common/Modal';
import { Button, Field, FilterTabs, FormActions, inputClass, PageHeader } from '../../components/common/Form';
import { EmptyState, ErrorState, LoadingRows } from '../../components/common/PageStates';
import { toast } from '../../components/common/Feedback';
import { useAuth } from '../../context/AuthContext';
import { errorMessage } from '../../lib/errors';
import { guestName, readable } from '../../lib/labels';
import { birr } from '../../lib/money';
import api from '../../api/client';

const STATUSES = ['AVAILABLE', 'OCCUPIED', 'RESERVED', 'DIRTY', 'CLEANING', 'MAINTENANCE', 'OUT_OF_SERVICE'];
/** Occupied and reserved are missing on purpose: check-ins and bookings set them. */
const CHANGES = [
  { value: 'AVAILABLE', label: 'Clean and ready for a guest' },
  { value: 'DIRTY', label: 'Needs cleaning' },
  { value: 'CLEANING', label: 'Being cleaned' },
  { value: 'MAINTENANCE', label: 'Closed for repair' },
  { value: 'OUT_OF_SERVICE', label: 'Not in use' }
];

export const PmsRoomsPage: React.FC = () => {
  const { hasRole } = useAuth();
  const [rooms, setRooms] = useState<any[] | null>(null);
  const [roomTypes, setRoomTypes] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [floor, setFloor] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [editing, setEditing] = useState<any>(null);
  const [change, setChange] = useState({ status: '', cleanStatus: '', notes: '' });
  const [adding, setAdding] = useState<{ roomNumber: string; floor: string; roomType: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const [roomsRes, typesRes] = await Promise.all([api.get('/pms/rooms'), api.get('/pms/room-types')]);
      setRooms(roomsRes.data.rooms);
      setRoomTypes(typesRes.data.roomTypes);
    } catch (err) {
      setError(errorMessage(err, 'The rooms could not be loaded.'));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const send = async (request: () => Promise<any>, close: () => void, failure: string) => {
    setBusy(true);
    try {
      toast.success((await request()).data.message);
      close();
      await load();
    } catch (err) {
      toast.error(errorMessage(err, failure));
    } finally {
      setBusy(false);
    }
  };

  const edit = (room: any) => {
    setChange({ status: '', cleanStatus: room.cleanStatus, notes: room.notes || '' });
    setEditing(room);
  };

  const occupied = editing?.status === 'OCCUPIED';
  const all = rooms || [];
  const floors = [...new Set(all.map((room) => room.floor))].sort((a, b) => a - b);
  const shown = all.filter(
    (room) => (floor === 'ALL' || String(room.floor) === floor) && (status === 'ALL' || room.status === status)
  );

  return (
    <div className="space-y-5">
      <PageHeader title="Rooms" text="Every room, its type, price and state">
        {hasRole('HOTEL_MANAGER') && (
          <Button icon={Plus} onClick={() => setAdding({ roomNumber: '', floor: '1', roomType: roomTypes[0]?._id || '' })}>
            Add room
          </Button>
        )}
      </PageHeader>

      <div className="space-y-2">
        <FilterTabs
          label="Room status"
          value={status}
          onChange={setStatus}
          options={[
            { value: 'ALL', label: 'All rooms', count: rooms ? all.length : undefined },
            ...STATUSES.map((name) => ({
              value: name,
              label: readable(name),
              count: rooms ? all.filter((room) => room.status === name).length : undefined
            }))
          ]}
        />
        <FilterTabs
          label="Floor"
          value={floor}
          onChange={setFloor}
          options={[{ value: 'ALL', label: 'All floors' }, ...floors.map((number) => ({ value: String(number), label: `Floor ${number}` }))]}
        />
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : !rooms ? (
          <LoadingRows rows={8} label="Loading rooms" />
        ) : shown.length === 0 ? (
          <EmptyState icon={BedDouble} title="No rooms match" text="Choose another status or floor." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {shown.map((room) => (
              <li key={room._id} className="flex items-center gap-4 px-4 py-3">
                <span className="w-12 shrink-0 text-lg font-bold tabular-nums text-slate-900">{room.roomNumber}</span>
                <div className="min-w-0 flex-1 md:grid md:grid-cols-4 md:items-center md:gap-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">{room.roomType?.name}</p>
                    <p className="text-xs text-slate-500">
                      Floor {room.floor}, {room.roomType?.bedType}
                    </p>
                  </div>
                  <p className="text-sm text-slate-700">{birr(room.roomType?.basePrice)} a night</p>
                  <div className="mt-1 md:mt-0">
                    <StatusBadge status={room.status} />
                    {room.status === 'OCCUPIED' && room.cleanStatus === 'DIRTY' && (
                      <span className="ml-2 text-xs text-orange-700">Needs cleaning</span>
                    )}
                  </div>
                  <p className="truncate text-sm text-slate-600">
                    {room.status === 'OCCUPIED' && room.currentStay?.guest ? guestName(room.currentStay.guest) : room.notes}
                  </p>
                </div>
                <Button small variant="secondary" onClick={() => edit(room)} aria-label={`Change Room ${room.roomNumber}`}>
                  Change
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Modal
        isOpen={!!editing}
        onClose={() => setEditing(null)}
        title={`Room ${editing?.roomNumber}`}
        subtitle={editing && `Now: ${readable(editing.status).toLowerCase()}`}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const body = {
              notes: change.notes,
              ...(occupied ? { cleanStatus: change.cleanStatus } : change.status && { status: change.status })
            };
            send(() => api.patch(`/pms/rooms/${editing._id}/status`, body), () => setEditing(null), 'The room could not be changed.');
          }}
          className="space-y-4"
        >
          {occupied ? (
            <Field label="Cleanliness" hint="A guest is staying here, so only this and the note can change.">
              <select
                value={change.cleanStatus}
                onChange={(event) => setChange({ ...change, cleanStatus: event.target.value })}
                className={inputClass}
              >
                <option value="CLEAN">Clean</option>
                <option value="INSPECTED">Clean and checked</option>
                <option value="DIRTY">Needs cleaning</option>
              </select>
            </Field>
          ) : (
            <Field label="Change to">
              <select
                value={change.status}
                onChange={(event) => setChange({ ...change, status: event.target.value })}
                className={inputClass}
              >
                <option value="">Leave as it is</option>
                {CHANGES.filter((option) => option.value !== editing?.status).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Note for staff" hint="Shown on the room board">
            <textarea
              rows={3}
              value={change.notes}
              onChange={(event) => setChange({ ...change, notes: event.target.value })}
              className={inputClass}
            />
          </Field>
          <FormActions onCancel={() => setEditing(null)} submitLabel="Save" busy={busy} />
        </form>
      </Modal>

      <Modal isOpen={!!adding} onClose={() => setAdding(null)} title="Add room">
        {adding && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const body = { ...adding, roomNumber: adding.roomNumber.trim(), floor: Number(adding.floor) };
              send(() => api.post('/pms/rooms', body), () => setAdding(null), 'The room could not be added.');
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-2 gap-3">
              <Field label="Room number" required>
                <input
                  required
                  value={adding.roomNumber}
                  onChange={(event) => setAdding({ ...adding, roomNumber: event.target.value })}
                  className={inputClass}
                />
              </Field>
              <Field label="Floor" required>
                <input
                  type="number"
                  min={0}
                  max={60}
                  required
                  value={adding.floor}
                  onChange={(event) => setAdding({ ...adding, floor: event.target.value })}
                  className={inputClass}
                />
              </Field>
            </div>
            <Field label="Room type" required>
              <select
                required
                value={adding.roomType}
                onChange={(event) => setAdding({ ...adding, roomType: event.target.value })}
                className={inputClass}
              >
                {roomTypes.map((type) => (
                  <option key={type._id} value={type._id}>
                    {type.name}, {birr(type.basePrice)} a night
                  </option>
                ))}
              </select>
            </Field>
            <FormActions onCancel={() => setAdding(null)} submitLabel="Add room" busy={busy} />
          </form>
        )}
      </Modal>
    </div>
  );
};
