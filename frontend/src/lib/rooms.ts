import { useCallback, useEffect, useState } from 'react';
import api from '../api/client';
import { errorMessage } from './errors';

export interface PublicRoom {
  _id: string;
  name: string;
  category: string;
  description: string;
  shortDescription: string;
  basePrice: number;
  maxOccupancy: number;
  bedType: string;
  sizeSquareMeters: number;
  amenities: string[];
  mealPlan: string;
  cancellationPolicy: string;
  images: string[];
  /** Where these rooms are in the building. Missing when the API is older than the website. */
  places?: { floor: number; spot: number }[];
}

export const ROOM_PHOTO = 'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&w=1200&q=80';

// ---- The room list. It is asked for while the page itself is still loading, and the last answer is shown until the new one is here. ----
const SAVED = 'hotel_rooms';
const KEEP_MS = 24 * 60 * 60 * 1000;
declare global {
  interface Window {
    /** The room list, asked for by index.html before the scripts have arrived (see vite.config.ts) */
    earlyRooms?: Promise<{ roomTypes?: PublicRoom[] } | null>;
  }
}
let request: Promise<PublicRoom[]> | null = null;

const savedRooms = (): PublicRoom[] => {
  try {
    const { time, rooms } = JSON.parse(localStorage.getItem(SAVED) || '{}');
    return Date.now() - time < KEEP_MS && Array.isArray(rooms) ? rooms : [];
  } catch {
    return [];
  }
};

export const fetchRooms = () => {
  const early = window.earlyRooms;
  window.earlyRooms = undefined;
  request ||= Promise.resolve(early)
    .then((answer) => answer || api.get('/public/rooms').then(({ data }) => data))
    .then((data: { roomTypes?: PublicRoom[] }) => {
      const rooms: PublicRoom[] = data.roomTypes || [];
      try {
        localStorage.setItem(SAVED, JSON.stringify({ time: Date.now(), rooms }));
      } catch {
        // The browser keeps nothing: the list is loaded again next time
      }
      return rooms;
    })
    .finally(() => window.setTimeout(() => (request = null), 30_000));
  return request;
};

export const usePublicRooms = () => {
  const [rooms, setRooms] = useState(savedRooms);
  const [loading, setLoading] = useState(!rooms.length);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setRooms(await fetchRooms());
    } catch (err) {
      request = null;
      // Prices may have changed, so an old list is not kept when the new one cannot be loaded
      setRooms([]);
      setError(errorMessage(err, 'We could not load the rooms.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const reload = () => {
    setLoading(true);
    load();
  };
  return { rooms, loading, error, reload };
};

const words = (list: string[]) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

/** "6 rooms on floors 3 and 4" */
export const whereRoomsAre = (places: PublicRoom['places']) => {
  if (!places?.length) return '';
  const floors = [...new Set(places.map((place) => place.floor))].sort().map(String);
  return `${places.length} ${places.length === 1 ? 'room' : 'rooms'} on ${floors.length === 1 ? 'floor' : 'floors'} ${words(floors)}`;
};
