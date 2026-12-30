import React, { useCallback, useEffect, useState } from 'react';
import { Search, UserPlus, Users } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { Button, Field, FormActions, inputClass, PageHeader } from '../../components/common/Form';
import { EmptyState, ErrorState, LoadingRows } from '../../components/common/PageStates';
import { confirmDialog, toast } from '../../components/common/Feedback';
import { useAuth } from '../../context/AuthContext';
import { formatDateTime } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { readable } from '../../lib/labels';
import api from '../../api/client';

const ROLES = [
  { value: 'RECEPTIONIST', label: 'Reception' },
  { value: 'HOUSEKEEPING', label: 'Housekeeping' },
  { value: 'MAINTENANCE', label: 'Maintenance' },
  { value: 'RESTAURANT_STAFF', label: 'Restaurant' },
  { value: 'ACCOUNTANT', label: 'Accountant' },
  { value: 'HOTEL_MANAGER', label: 'Hotel manager' },
  { value: 'SUPER_ADMIN', label: 'Super admin' }
];
const roleLabel = (role: string) => ROLES.find((option) => option.value === role)?.label || readable(role);
const EMPTY = { name: '', email: '', phone: '', role: 'RECEPTIONIST', password: '' };

export const PmsStaffPage: React.FC = () => {
  const { user } = useAuth();
  const [staff, setStaff] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('ALL');
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [busyId, setBusyId] = useState('');
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  const load = useCallback(async () => {
    setError('');
    try {
      setStaff((await api.get('/auth/staff')).data.staff);
    } catch (err) {
      setError(errorMessage(err, 'The staff list could not be loaded.'));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = async (person: any) => {
    if (
      person.isActive &&
      !(await confirmDialog({
        title: `Switch off ${person.name}'s account?`,
        message: 'They can no longer sign in. You can switch the account on again at any time.',
        confirmLabel: 'Switch off',
        danger: true
      }))
    ) {
      return;
    }
    setBusyId(person._id);
    try {
      const res = await api.patch(`/auth/staff/${person._id}/status`, { isActive: !person.isActive });
      toast.success(res.data.message);
      await load();
    } catch (err) {
      toast.error(errorMessage(err, 'The account could not be changed.'));
    } finally {
      setBusyId('');
    }
  };

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusyId('new');
    try {
      const res = await api.post('/auth/staff', form);
      toast.success(res.data.message);
      setForm(null);
      await load();
    } catch (err) {
      toast.error(errorMessage(err, 'The staff member could not be added.'));
    } finally {
      setBusyId('');
    }
  };

  const field = (key: keyof typeof EMPTY) => ({
    value: form?.[key] || '',
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setForm((current) => current && { ...current, [key]: event.target.value }),
    className: inputClass
  });
  const text = search.trim().toLowerCase();
  const shown = (staff || []).filter(
    (person) => (role === 'ALL' || person.role === role) && `${person.name} ${person.email}`.toLowerCase().includes(text)
  );

  return (
    <div className="space-y-5">
      <PageHeader title="Staff" text="Who can sign in, and what their role lets them open">
        <Button icon={UserPlus} onClick={() => setForm(EMPTY)}>
          Add staff member
        </Button>
      </PageHeader>

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            aria-label="Search staff"
            placeholder="Name or email"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className={`${inputClass} pl-9`}
          />
        </div>
        <select aria-label="Role" value={role} onChange={(event) => setRole(event.target.value)} className={`${inputClass} sm:w-48`}>
          <option value="ALL">All roles</option>
          {ROLES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : !staff ? (
          <LoadingRows label="Loading staff" />
        ) : shown.length === 0 ? (
          <EmptyState icon={Users} title="No staff found" text="Try another name or role." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {shown.map((person) => {
              const isMe = person._id === user?.id;
              const mayChange = !isMe && (isSuperAdmin || person.role !== 'SUPER_ADMIN');
              return (
                <li key={person._id} className="flex items-center gap-4 px-4 py-3">
                  <span
                    aria-hidden="true"
                    className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-600 sm:flex"
                  >
                    {person.name
                      .split(' ')
                      .map((word: string) => word[0])
                      .join('')
                      .slice(0, 2)
                      .toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1 md:grid md:grid-cols-3 md:items-center md:gap-4">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {person.name}
                        {isMe && <span className="ml-1.5 text-xs font-normal text-slate-500">(you)</span>}
                      </p>
                      <p className="truncate text-xs text-slate-500">{person.email}</p>
                    </div>
                    <p className="text-sm text-slate-700">{roleLabel(person.role)}</p>
                    <p className={`text-xs ${person.isActive ? 'text-slate-500' : 'font-semibold text-rose-700'}`}>
                      {!person.isActive
                        ? 'Account switched off'
                        : person.lastLogin
                          ? `Last signed in ${formatDateTime(person.lastLogin)}`
                          : 'Has not signed in yet'}
                    </p>
                  </div>
                  {mayChange ? (
                    <Button
                      small
                      className="w-24"
                      variant={person.isActive ? 'danger' : 'secondary'}
                      busy={busyId === person._id}
                      onClick={() => toggle(person)}
                    >
                      {person.isActive ? 'Switch off' : 'Switch on'}
                    </Button>
                  ) : (
                    <span className="hidden w-24 shrink-0 md:block" />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <Modal isOpen={!!form} onClose={() => setForm(null)} title="Add staff member">
        <form onSubmit={create} className="space-y-4">
          <Field label="Full name" required>
            <input required autoComplete="off" {...field('name')} />
          </Field>
          <Field label="Email" required hint="Used to sign in">
            <input type="email" required autoComplete="off" {...field('email')} />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Role" required>
              <select {...field('role')}>
                {ROLES.filter((option) => isSuperAdmin || option.value !== 'SUPER_ADMIN').map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Phone">
              <input type="tel" {...field('phone')} />
            </Field>
          </div>
          <Field label="Password" required hint="At least 8 characters. Give it to the staff member yourself.">
            <input type="password" required minLength={8} autoComplete="new-password" {...field('password')} />
          </Field>
          <FormActions onCancel={() => setForm(null)} submitLabel="Add staff member" busy={busyId === 'new'} />
        </form>
      </Modal>
    </div>
  );
};
