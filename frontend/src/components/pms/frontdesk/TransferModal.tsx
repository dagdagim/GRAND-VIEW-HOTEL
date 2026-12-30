import React, { useEffect, useState } from 'react';
import { Modal } from '../../common/Modal';
import { Field, FormActions, inputClass } from '../../common/Form';
import { toast } from '../../common/Feedback';
import { errorMessage } from '../../../lib/errors';
import { guestName } from '../../../lib/labels';
import api from '../../../api/client';

interface Props {
  room: any | null;
  rooms: any[];
  onClose: () => void;
  onDone: () => void;
}

export const TransferModal: React.FC<Props> = ({ room, rooms, onClose, onDone }) => {
  const [newRoomId, setNewRoomId] = useState('');
  const [reason, setReason] = useState('Guest request');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setNewRoomId('');
    setReason('Guest request');
  }, [room?._id]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const res = await api.post('/pms/frontdesk/transfer-room', { stayId: room.currentStay._id, newRoomId, reason });
      toast.success(res.data.message);
      onDone();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err, 'The guest could not be moved.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen={!!room}
      onClose={onClose}
      title={`Move guest from Room ${room?.roomNumber}`}
      subtitle={guestName(room?.currentStay?.guest)}
    >
      <form onSubmit={submit} className="space-y-4">
        <Field
          label="New room"
          required
          hint={rooms.length === 0 ? 'No other room is clean and free right now.' : `Room ${room?.roomNumber} goes to housekeeping after the move.`}
        >
          <select required value={newRoomId} onChange={(e) => setNewRoomId(e.target.value)} className={inputClass}>
            <option value="">Choose a free room</option>
            {rooms.map((free) => (
              <option key={free._id} value={free._id}>
                Room {free.roomNumber}, {free.roomType?.name}, floor {free.floor}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Reason" required>
          <input required value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass} />
        </Field>
        <FormActions onCancel={onClose} submitLabel="Move guest" busy={busy} disabled={!newRoomId} />
      </form>
    </Modal>
  );
};
