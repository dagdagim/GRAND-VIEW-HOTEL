import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Sparkles, User } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Button, Field, FilterTabs, FormActions, inputClass, PageHeader } from '../../components/common/Form';
import { EmptyState, ErrorState, LoadingCards } from '../../components/common/PageStates';
import { toast } from '../../components/common/Feedback';
import { formatDateTime } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { readable } from '../../lib/labels';
import { Flow } from '../../lib/motion';
import api from '../../api/client';

const REFRESH_MS = 30_000;

/** The one next step of a task at each stage. */
const NEXT: Record<string, { stage: string; label: string }> = {
  DIRTY: { stage: 'CLEANING', label: 'Start cleaning' },
  ASSIGNED: { stage: 'CLEANING', label: 'Start cleaning' },
  CLEANING: { stage: 'INSPECTED', label: 'Cleaned and checked' },
  INSPECTED: { stage: 'READY', label: 'Room is ready' }
};
const TASK_TYPES = ['DEPARTURE_CLEAN', 'STAYOVER_CLEAN', 'TOUCH_UP', 'DEEP_CLEAN', 'TURNDOWN'];
const EMPTY_TASK = { roomId: '', taskType: 'STAYOVER_CLEAN', priority: 'MEDIUM', assignedStaffId: '', notes: '' };

export const PmsHousekeepingPage: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [stage, setStage] = useState('ALL');
  const [staff, setStaff] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [form, setForm] = useState<typeof EMPTY_TASK | null>(null);
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    try {
      setData((await api.get('/pms/housekeeping/tasks', { params: { stage } })).data);
      setError('');
    } catch (err) {
      setError(errorMessage(err, 'The cleaning list could not be loaded.'));
    }
  }, [stage]);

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
      .then((res) => setStaff(res.data.staff.filter((person: any) => ['HOUSEKEEPING', 'HOUSEKEEPER'].includes(person.role))))
      .catch(() => setStaff([]));
  }, []);

  const update = async (task: any, body: object) => {
    setBusyId(task._id);
    try {
      const res = await api.patch(`/pms/housekeeping/tasks/${task._id}/stage`, body);
      toast.success(res.data.message);
      await load();
    } catch (err) {
      toast.error(errorMessage(err, 'The task could not be updated.'));
    } finally {
      setBusyId('');
    }
  };

  const openForm = async () => {
    try {
      setRooms((await api.get('/pms/rooms')).data.rooms);
      setForm(EMPTY_TASK);
    } catch (err) {
      toast.error(errorMessage(err, 'The rooms could not be loaded.'));
    }
  };

  const createTask = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusyId('new');
    try {
      const res = await api.post('/pms/housekeeping/tasks', { ...form, assignedStaffId: form?.assignedStaffId || undefined });
      toast.success(res.data.message);
      setForm(null);
      await load();
    } catch (err) {
      toast.error(errorMessage(err, 'The task could not be added.'));
    } finally {
      setBusyId('');
    }
  };

  const counts = data?.counts || {};
  const toDo = ['DIRTY', 'ASSIGNED', 'CLEANING', 'INSPECTED'].reduce((total, name) => total + (counts[name] || 0), 0);
  // Requests already sent to housekeeping are in the task list below
  const newRequests = (data?.guestRequests || []).filter((request: any) => !request.housekeepingTaskId);
  const field = (key: keyof typeof EMPTY_TASK) => ({
    value: form?.[key] || '',
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setForm((current) => current && { ...current, [key]: event.target.value }),
    className: inputClass
  });

  return (
    <div className="space-y-5">
      <PageHeader title="Housekeeping" text="Rooms to clean, from dirty to ready for the next guest">
        <Button icon={Plus} onClick={openForm}>
          Add cleaning task
        </Button>
      </PageHeader>

      <FilterTabs
        label="Cleaning stage"
        value={stage}
        onChange={setStage}
        options={[
          { value: 'ALL', label: 'To do', count: data ? toDo : undefined },
          { value: 'DIRTY', label: 'Waiting', count: counts.DIRTY },
          { value: 'ASSIGNED', label: 'Assigned', count: counts.ASSIGNED },
          { value: 'CLEANING', label: 'Being cleaned', count: counts.CLEANING },
          { value: 'INSPECTED', label: 'Checked', count: counts.INSPECTED },
          { value: 'READY', label: 'Finished', count: counts.READY }
        ]}
      />

      {newRequests.length > 0 && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <h2 className="text-sm font-bold text-amber-950">New requests from guests</h2>
          <ul className="mt-2 space-y-1.5">
            {newRequests.map((request: any) => (
              <li key={request._id} className="text-sm text-amber-950">
                <span className="font-semibold">Room {request.roomNumber}:</span> {request.item}
                {request.specialInstructions && `. ${request.specialInstructions}`}
                <span className="ml-1.5 text-xs text-amber-800">{formatDateTime(request.createdAt)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-amber-900">Reception sends these to a housekeeper from the front desk.</p>
        </section>
      )}

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data ? (
        <LoadingCards label="Loading the cleaning list" />
      ) : data.tasks.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white">
          <EmptyState
            icon={Sparkles}
            title={stage === 'ALL' ? 'Everything is clean' : 'Nothing at this stage'}
            text={stage === 'ALL' ? 'Rooms appear here by themselves when guests check out.' : undefined}
          />
        </div>
      ) : (
        <Flow className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.tasks.map((task: any) => {
            const next = NEXT[task.stage];
            return (
              <article key={task._id} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-xl font-bold text-slate-900">Room {task.room?.roomNumber}</h3>
                    <p className="text-xs text-slate-500">
                      {readable(task.taskType)}, floor {task.room?.floor}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <StatusBadge status={task.stage} />
                    {['HIGH', 'URGENT'].includes(task.priority) && next && (
                      <span className="text-xs font-semibold text-rose-700">{readable(task.priority)} priority</span>
                    )}
                  </div>
                </div>

                <div className="flex-1 py-3 text-sm">
                  {task.notes && <p className="mb-2 text-slate-700">{task.notes}</p>}
                  <p className="text-xs text-slate-500">
                    {task.stage === 'READY' ? `Finished ${formatDateTime(task.completedAt)}` : `Added ${formatDateTime(task.createdAt)}`}
                  </p>
                </div>

                {next ? (
                  <div className="space-y-2 border-t border-slate-100 pt-3">
                    <label className="flex items-center gap-2 text-sm text-slate-600">
                      <User className="h-4 w-4 shrink-0 text-slate-400" />
                      <span className="sr-only">Housekeeper for Room {task.room?.roomNumber}</span>
                      <select
                        value={task.assignedStaff?._id || ''}
                        disabled={busyId === task._id}
                        onChange={(event) =>
                          update(task, {
                            assignedStaffId: event.target.value,
                            ...(task.stage === 'DIRTY' && { stage: 'ASSIGNED' })
                          })
                        }
                        className={inputClass}
                      >
                        <option value="" disabled>
                          Choose a housekeeper
                        </option>
                        {task.assignedStaff && !staff.some((person) => person._id === task.assignedStaff._id) && (
                          <option value={task.assignedStaff._id}>{task.assignedStaff.name}</option>
                        )}
                        {staff.map((person) => (
                          <option key={person._id} value={person._id}>
                            {person.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Button
                      className="w-full"
                      variant={next.stage === 'READY' ? 'success' : 'primary'}
                      busy={busyId === task._id}
                      onClick={() => update(task, { stage: next.stage })}
                    >
                      {next.stage === 'READY' && task.taskType === 'TURNDOWN' ? 'Turndown done' : next.label}
                    </Button>
                  </div>
                ) : (
                  task.assignedStaff && (
                    <p className="border-t border-slate-100 pt-3 text-sm text-slate-600">Cleaned by {task.assignedStaff.name}</p>
                  )
                )}
              </article>
            );
          })}
        </Flow>
      )}

      <Modal isOpen={!!form} onClose={() => setForm(null)} title="Add cleaning task">
        <form onSubmit={createTask} className="space-y-4">
          <Field label="Room" required>
            <select required {...field('roomId')}>
              <option value="">Choose a room</option>
              {rooms.map((room) => (
                <option key={room._id} value={room._id}>
                  Room {room.roomNumber}, floor {room.floor} ({readable(room.status)})
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Kind of cleaning">
              <select {...field('taskType')}>
                {TASK_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {readable(type)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Priority">
              <select {...field('priority')}>
                {['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((level) => (
                  <option key={level} value={level}>
                    {readable(level)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Housekeeper">
            <select {...field('assignedStaffId')}>
              <option value="">Anyone in the team</option>
              {staff.map((person) => (
                <option key={person._id} value={person._id}>
                  {person.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Notes">
            <textarea rows={3} {...field('notes')} />
          </Field>
          {form?.taskType !== 'TURNDOWN' && (
            <p className="text-xs text-slate-500">The room cannot be given to a new guest until this task is finished.</p>
          )}
          <FormActions onCancel={() => setForm(null)} submitLabel="Add task" busy={busyId === 'new'} />
        </form>
      </Modal>
    </div>
  );
};
