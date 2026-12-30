import React, { useCallback, useEffect, useState } from 'react';
import { Lock, Plus, Wrench } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Button, Field, FilterTabs, FormActions, inputClass, PageHeader } from '../../components/common/Form';
import { EmptyState, ErrorState, LoadingCards } from '../../components/common/PageStates';
import { toast } from '../../components/common/Feedback';
import { formatDateTime } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { readable } from '../../lib/labels';
import { birr } from '../../lib/money';
import { Flow } from '../../lib/motion';
import api from '../../api/client';

const REFRESH_MS = 30_000;
const OPEN = ['OPEN', 'ASSIGNED', 'IN_PROGRESS'];
const CATEGORIES = ['PLUMBING', 'ELECTRICAL', 'HVAC', 'FURNITURE', 'KEY_LOCK', 'ELECTRONICS', 'STRUCTURAL', 'OTHER'];
const CATEGORY_LABELS: Record<string, string> = { HVAC: 'Heating and cooling', KEY_LOCK: 'Key or lock' };
const EMPTY = {
  roomId: '',
  facilityArea: '',
  issueTitle: '',
  description: '',
  category: 'PLUMBING',
  priority: 'MEDIUM',
  assignedTo: '',
  blockRoomFromBooking: false
};

export const PmsMaintenancePage: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('ALL');
  const [staff, setStaff] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [finishing, setFinishing] = useState<any>(null);
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [cost, setCost] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    try {
      setData((await api.get('/pms/maintenance/tickets', { params: { status } })).data);
      setError('');
    } catch (err) {
      setError(errorMessage(err, 'The repairs could not be loaded.'));
    }
  }, [status]);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    api
      .get('/pms/staff-directory')
      .then((res) => setStaff(res.data.staff.filter((person: any) => person.role === 'MAINTENANCE')))
      .catch(() => setStaff([]));
  }, []);

  const update = async (ticket: any, body: object): Promise<boolean> => {
    setBusyId(ticket._id);
    try {
      const res = await api.patch(`/pms/maintenance/tickets/${ticket._id}`, body);
      toast.success(res.data.message);
      await load();
      return true;
    } catch (err) {
      toast.error(errorMessage(err, 'The repair could not be updated.'));
      return false;
    } finally {
      setBusyId('');
    }
  };

  const openForm = async () => {
    try {
      setRooms((await api.get('/pms/rooms')).data.rooms);
      setForm(EMPTY);
    } catch (err) {
      toast.error(errorMessage(err, 'The rooms could not be loaded.'));
    }
  };

  const createTicket = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusyId('new');
    try {
      const res = await api.post('/pms/maintenance/tickets', {
        ...form,
        roomId: form?.roomId || undefined,
        assignedTo: form?.assignedTo || undefined
      });
      toast.success(res.data.message);
      setForm(null);
      await load();
    } catch (err) {
      toast.error(errorMessage(err, 'The repair could not be saved.'));
    } finally {
      setBusyId('');
    }
  };

  const finish = async (event: React.FormEvent) => {
    event.preventDefault();
    if (await update(finishing, { status: 'RESOLVED', resolutionNotes, cost: Number(cost) || 0 })) setFinishing(null);
  };

  const counts = data?.counts || {};
  const field = (key: Exclude<keyof typeof EMPTY, 'blockRoomFromBooking'>) => ({
    value: form?.[key] || '',
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setForm((current) => current && { ...current, [key]: event.target.value }),
    className: inputClass
  });

  return (
    <div className="space-y-5">
      <PageHeader title="Maintenance" text="Things to repair in rooms and shared areas">
        <Button icon={Plus} onClick={openForm}>
          Report a problem
        </Button>
      </PageHeader>

      <FilterTabs
        label="Repair status"
        value={status}
        onChange={setStatus}
        options={[
          { value: 'ALL', label: 'All' },
          ...[...OPEN, 'RESOLVED', 'CLOSED'].map((name) => ({ value: name, label: readable(name), count: counts[name] }))
        ]}
      />

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data ? (
        <LoadingCards label="Loading repairs" />
      ) : data.tickets.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white">
          <EmptyState icon={Wrench} title="No repairs here" text="Report a problem when something is broken." />
        </div>
      ) : (
        <Flow className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.tickets.map((ticket: any) => {
            const isOpen = OPEN.includes(ticket.status);
            return (
              <article key={ticket._id} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-500">
                      {ticket.room ? `Room ${ticket.room.roomNumber}` : ticket.facilityArea || 'Shared area'}
                    </p>
                    <h3 className="font-bold leading-snug text-slate-900">{ticket.issueTitle}</h3>
                  </div>
                  <StatusBadge status={ticket.status} />
                </div>

                <div className="flex-1 space-y-2 py-3 text-sm text-slate-700">
                  {ticket.description !== ticket.issueTitle && <p className="line-clamp-3">{ticket.description}</p>}
                  <p className="text-xs text-slate-500">
                    {CATEGORY_LABELS[ticket.category] || readable(ticket.category)}, {ticket.ticketNumber},{' '}
                    {formatDateTime(ticket.createdAt)}
                    {(ticket.reportedByName || ticket.reportedBy?.name) &&
                      `, reported by ${ticket.reportedByName || ticket.reportedBy.name}`}
                  </p>
                  {isOpen && ['HIGH', 'CRITICAL'].includes(ticket.priority) && (
                    <p className="text-xs font-semibold text-rose-700">{readable(ticket.priority)} priority</p>
                  )}
                  {isOpen && ticket.blockRoomFromBooking && (
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-purple-800">
                      <Lock className="h-3.5 w-3.5" />
                      Room is closed until this is repaired
                    </p>
                  )}
                  {!isOpen && (
                    <p className="text-xs text-slate-600">
                      {ticket.resolutionNotes || 'Repaired'}
                      {ticket.cost > 0 && `, cost ${birr(ticket.cost)}`}
                    </p>
                  )}
                </div>

                {isOpen && (
                  <div className="space-y-2 border-t border-slate-100 pt-3">
                    <select
                      aria-label={`Technician for ${ticket.issueTitle}`}
                      value={ticket.assignedTo?._id || ''}
                      disabled={busyId === ticket._id}
                      onChange={(event) => update(ticket, { assignedTo: event.target.value })}
                      className={inputClass}
                    >
                      <option value="">Nobody assigned</option>
                      {ticket.assignedTo && !staff.some((person) => person._id === ticket.assignedTo._id) && (
                        <option value={ticket.assignedTo._id}>{ticket.assignedTo.name}</option>
                      )}
                      {staff.map((person) => (
                        <option key={person._id} value={person._id}>
                          {person.name}
                        </option>
                      ))}
                    </select>
                    <div className="flex gap-2">
                      {ticket.status !== 'IN_PROGRESS' && (
                        <Button
                          className="flex-1"
                          variant="secondary"
                          busy={busyId === ticket._id}
                          onClick={() => update(ticket, { status: 'IN_PROGRESS' })}
                        >
                          Start
                        </Button>
                      )}
                      <Button
                        className="flex-1"
                        variant="success"
                        disabled={busyId === ticket._id}
                        onClick={() => {
                          setFinishing(ticket);
                          setResolutionNotes('');
                          setCost('');
                        }}
                      >
                        Repaired
                      </Button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </Flow>
      )}

      <Modal isOpen={!!finishing} onClose={() => setFinishing(null)} title="Finish repair" subtitle={finishing?.issueTitle}>
        <form onSubmit={finish} className="space-y-4">
          <Field label="What was done?" required>
            <textarea
              required
              rows={3}
              value={resolutionNotes}
              onChange={(event) => setResolutionNotes(event.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="Cost (ETB)" hint="Parts and outside work. Leave empty if there was none.">
            <input type="number" min={0} step="0.01" value={cost} onChange={(event) => setCost(event.target.value)} className={inputClass} />
          </Field>
          {finishing?.blockRoomFromBooking && (
            <p className="text-sm text-slate-600">
              Room {finishing.room?.roomNumber} goes to housekeeping for cleaning, then it can be used again.
            </p>
          )}
          <FormActions onCancel={() => setFinishing(null)} submitLabel="Finish repair" busy={busyId === finishing?._id} variant="success" />
        </form>
      </Modal>

      <Modal isOpen={!!form} onClose={() => setForm(null)} title="Report a problem">
        <form onSubmit={createTicket} className="space-y-4">
          <Field label="Where?">
            <select {...field('roomId')}>
              <option value="">Shared area (not a room)</option>
              {rooms.map((room) => (
                <option key={room._id} value={room._id}>
                  Room {room.roomNumber}
                </option>
              ))}
            </select>
          </Field>
          {form && !form.roomId && (
            <Field label="Which area?" required>
              <input required placeholder="Lobby, lift, kitchen..." {...field('facilityArea')} />
            </Field>
          )}
          <Field label="What is broken?" required>
            <input required placeholder="Shower does not drain" {...field('issueTitle')} />
          </Field>
          <Field label="More details">
            <textarea rows={3} {...field('description')} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Kind of repair">
              <select {...field('category')}>
                {CATEGORIES.map((name) => (
                  <option key={name} value={name}>
                    {CATEGORY_LABELS[name] || readable(name)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Priority">
              <select {...field('priority')}>
                {['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((level) => (
                  <option key={level} value={level}>
                    {readable(level)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Technician">
            <select {...field('assignedTo')}>
              <option value="">Decide later</option>
              {staff.map((person) => (
                <option key={person._id} value={person._id}>
                  {person.name}
                </option>
              ))}
            </select>
          </Field>
          {form?.roomId && (
            <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={form.blockRoomFromBooking}
                onChange={(event) => setForm({ ...form, blockRoomFromBooking: event.target.checked })}
                className="mt-0.5 h-4 w-4 accent-slate-900"
              />
              <span>
                <span className="font-semibold text-slate-900">Close the room until it is repaired</span>
                <span className="block text-xs text-slate-500">Nobody can book it or check in to it meanwhile.</span>
              </span>
            </label>
          )}
          <FormActions onCancel={() => setForm(null)} submitLabel="Report problem" busy={busyId === 'new'} />
        </form>
      </Modal>
    </div>
  );
};
