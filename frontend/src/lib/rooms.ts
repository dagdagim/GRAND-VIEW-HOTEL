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

export const usePublicRooms = () => {
  const [rooms, setRooms] = useState<PublicRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/public/rooms');
      setRooms(data.roomTypes || []);
    } catch (err) {
      setError(errorMessage(err, 'We could not load the rooms.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  return { rooms, loading, error, reload: load };
};

const words = (list: string[]) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

/** "6 rooms on floors 3 and 4" */
export const whereRoomsAre = (places: PublicRoom['places']) => {
  if (!places?.length) return '';
  const floors = [...new Set(places.map((place) => place.floor))].sort().map(String);
  return `${places.length} ${places.length === 1 ? 'room' : 'rooms'} on ${floors.length === 1 ? 'floor' : 'floors'} ${words(floors)}`;
};
