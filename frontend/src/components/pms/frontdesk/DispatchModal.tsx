import React, { useEffect, useState } from 'react';
import { Modal } from '../../common/Modal';
import { Field, FormActions, inputClass } from '../../common/Form';
import { toast } from '../../common/Feedback';
import { errorMessage } from '../../../lib/errors';
import api from '../../../api/client';

interface Props {
  request: any | null;
  onClose: () => void;
  onDone: () => void;
}

/** Sends a guest's request to a housekeeper. */
export const DispatchModal: React.FC<Props> = ({ request, onClose, onDone }) => {
  const [staff, setStaff] = useState<any[]>([]);
  const [assignedStaffId, setAssignedStaffId] = useState('');
  const [priority, setPriority] = useState('MEDIUM');
  const [staffNotes, setStaffNotes] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!request) return;
    setAssignedStaffId(request.assignedStaff?._id || '');
    setPriority(request.priority || 'MEDIUM');
    setStaffNotes('');
    api
      .get('/pms/staff-directory')
      .then((res) => setStaff(res.data.staff.filter((person: any) => ['HOUSEKEEPING', 'HOUSEKEEPER'].includes(person.role))))
      .catch(() => setStaff([]));
  }, [request?._id]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const res = await api.post(`/pms/frontdesk/service-requests/${request._id}/dispatch-housekeeping`, {
        assignedStaffId: assignedStaffId || undefined,
        priority,
        staffNotes
      });
      toast.success(res.data.message);
      onDone();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err, 'The request could not be sent.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen={!!request} onClose={onClose} title={`Send request from Room ${request?.roomNumber}`} subtitle={request?.guestName}>
      <form onSubmit={submit} className="space-y-4">
        <div className="rounded-xl bg-slate-50 p-4">
          <p className="font-semibold text-slate-900">{request?.item}</p>
          {request?.specialInstructions && <p className="mt-1 text-sm text-slate-600">{request.specialInstructions}</p>}
        </div>
        <Field label="Housekeeper">
          <select value={assignedStaffId} onChange={(e) => setAssignedStaffId(e.target.value)} className={inputClass}>
            <option value="">Anyone in the housekeeping team</option>
            {staff.map((person) => (
              <option key={person._id} value={person._id}>
                {person.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Priority">
          <select value={priority} onChange={(e) => setPriority(e.target.value)} className={inputClass}>
            <option value="LOW">Low</option>
            <option value="MEDIUM">Normal</option>
            <option value="HIGH">High</option>
            <option value="URGENT">Urgent</option>
          </select>
        </Field>
        <Field label="Note for housekeeping">
          <textarea rows={2} value={staffNotes} onChange={(e) => setStaffNotes(e.target.value)} className={inputClass} />
        </Field>
        <FormActions onCancel={onClose} submitLabel="Send to housekeeping" busy={busy} />
      </form>
    </Modal>
  );
};
