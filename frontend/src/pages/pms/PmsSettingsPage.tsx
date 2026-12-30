import React, { useEffect, useState } from 'react';
import { Button, Field, inputClass, PageHeader } from '../../components/common/Form';
import { ErrorState, LoadingRows } from '../../components/common/PageStates';
import { toast } from '../../components/common/Feedback';
import { errorMessage } from '../../lib/errors';
import api from '../../api/client';

/** Form fields by the path they are stored under. Rates are typed as percents and stored as 0 to 1. */
const SECTIONS: {
  title: string;
  text: string;
  fields: { path: string; label: string; type?: string; hint?: string; wide?: boolean; long?: boolean; percent?: boolean; count?: boolean; required?: boolean }[];
}[] = [
  {
    title: 'Hotel',
    text: 'Shown on the website, invoices and emails.',
    fields: [
      { path: 'hotelName', label: 'Hotel name', required: true },
      { path: 'legalName', label: 'Company name on invoices' },
      { path: 'tagline', label: 'Tagline', wide: true },
      { path: 'contact.phone', label: 'Phone', type: 'tel' },
      { path: 'contact.email', label: 'Email', type: 'email' },
      { path: 'address.street', label: 'Street' },
      { path: 'address.city', label: 'City' }
    ]
  },
  {
    title: 'Stays',
    text: 'Times and rules that guests see before they book.',
    fields: [
      { path: 'operational.checkInTime', label: 'Check-in from', type: 'time' },
      { path: 'operational.checkOutTime', label: 'Check-out until', type: 'time' },
      { path: 'operational.bookingPolicy', label: 'Booking rules', long: true, wide: true },
      { path: 'operational.cancellationPolicy', label: 'Cancellation rules', long: true, wide: true }
    ]
  },
  {
    title: 'Cancellation fees',
    text: 'Suggested to staff when they cancel a booking or mark a no-show. Keep them the same as the cancellation rules above.',
    fields: [
      { path: 'cancellation.freeHours', label: 'Free until (hours before check-in time)', count: true, required: true, wide: true },
      { path: 'cancellation.lateFeeNights', label: 'Late cancellation (nights to pay)', count: true, required: true, hint: '0 means no fee' },
      { path: 'cancellation.noShowFeeNights', label: 'No-show (nights to pay)', count: true, required: true, hint: '0 means no fee' }
    ]
  },
  {
    title: 'Taxes',
    text: 'Used for new bookings and charges. Bills that already exist do not change.',
    fields: [
      { path: 'finance.taxRate', label: 'VAT (%)', percent: true, required: true },
      { path: 'finance.serviceChargeRate', label: 'Service charge (%)', percent: true, required: true }
    ]
  },
  {
    title: 'Guest Wi-Fi',
    text: 'Printed on the QR card in every room.',
    fields: [
      { path: 'wifiSsid', label: 'Network name' },
      { path: 'wifiPassword', label: 'Password' }
    ]
  }
];
const FIELDS = SECTIONS.flatMap((section) => section.fields);

const read = (source: any, path: string) => path.split('.').reduce((value, key) => value?.[key], source);

export const PmsSettingsPage: React.FC = () => {
  const [values, setValues] = useState<Record<string, string> | null>(null);
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const show = (settings: any) => {
    const next = Object.fromEntries(
      FIELDS.map((field) => {
        const value = read(settings, field.path) ?? '';
        return [field.path, field.percent ? String(Math.round(Number(value) * 10_000) / 100) : String(value)];
      })
    );
    setValues(next);
    setSaved(next);
  };

  const load = async () => {
    setError('');
    try {
      show((await api.get('/pms/settings')).data.settings);
    } catch (err) {
      setError(errorMessage(err, 'The settings could not be loaded.'));
    }
  };

  useEffect(() => {
    load();
  }, []);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const body: any = {};
    for (const field of FIELDS) {
      const keys = field.path.split('.');
      const last = keys.pop()!;
      const parent = keys.reduce((target, key) => (target[key] ||= {}), body);
      const value = values![field.path];
      parent[last] = field.percent ? Number(value) / 100 : field.count ? Number(value) : value;
    }
    setBusy(true);
    try {
      const res = await api.patch('/pms/settings', body);
      show(res.data.settings);
      toast.success(res.data.message);
    } catch (err) {
      toast.error(errorMessage(err, 'The settings could not be saved.'));
    } finally {
      setBusy(false);
    }
  };

  const changed = values && FIELDS.some((field) => values[field.path] !== saved[field.path]);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader title="Hotel settings" />
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !values ? (
        <LoadingRows label="Loading settings" />
      ) : (
        <form onSubmit={save} className="space-y-5">
          {SECTIONS.map((section) => (
            <section
              key={section.title}
              className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs md:grid-cols-3 md:gap-8 md:p-6"
            >
              <div>
                <h2 className="font-bold text-slate-900">{section.title}</h2>
                <p className="mt-1 text-sm text-slate-500">{section.text}</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 md:col-span-2">
                {section.fields.map((field) => {
                  const props = {
                    value: values[field.path],
                    required: field.required,
                    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                      setValues({ ...values, [field.path]: event.target.value }),
                    className: inputClass
                  };
                  return (
                    <Field
                      key={field.path}
                      label={field.label}
                      hint={field.hint}
                      required={field.required}
                      className={field.wide ? 'sm:col-span-2' : ''}
                    >
                      {field.long ? (
                        <textarea rows={3} {...props} />
                      ) : field.percent ? (
                        <input type="number" min={0} max={100} step="0.01" {...props} />
                      ) : field.count ? (
                        <input type="number" min={0} step={1} {...props} />
                      ) : (
                        <input type={field.type || 'text'} {...props} />
                      )}
                    </Field>
                  );
                })}
              </div>
            </section>
          ))}
          <div className="sticky bottom-0 -mx-4 flex items-center justify-end gap-3 border-t border-slate-200 bg-white px-4 py-3 sm:mx-0 sm:rounded-2xl sm:border">
            {changed && <span className="mr-auto text-sm text-slate-600">You have unsaved changes</span>}
            <Button variant="secondary" disabled={!changed || busy} onClick={() => setValues(saved)}>
              Undo changes
            </Button>
            <Button type="submit" busy={busy} disabled={!changed}>
              Save settings
            </Button>
          </div>
        </form>
      )}
    </div>
  );
};
