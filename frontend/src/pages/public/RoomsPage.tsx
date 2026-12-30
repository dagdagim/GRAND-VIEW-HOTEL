import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Users, Bed, Maximize, ArrowRight, Check } from 'lucide-react';
import { FilterTabs } from '../../components/common/Form';
import { ErrorState, LoadingCards } from '../../components/common/PageStates';
import { errorMessage } from '../../lib/errors';
import { useCurrency } from '../../context/CurrencyContext';
import api from '../../api/client';

export const RoomsPage: React.FC = () => {
  const { formatPrice } = useCurrency();
  const [roomTypes, setRoomTypes] = useState<any[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [loading, setLoading] = useState<boolean>(true);

  const [error, setError] = useState('');

  const loadRooms = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/public/rooms');
      setRoomTypes(res.data.roomTypes || []);
    } catch (err) {
      setError(errorMessage(err, 'We could not load the rooms.'));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    loadRooms();
  }, []);

  const categories: string[] = [...new Set(roomTypes.map((room) => room.category))];

  const filteredRooms = selectedCategory === 'ALL'
    ? roomTypes
    : roomTypes.filter(r => r.category === selectedCategory);

  return (
    <div className="min-h-screen bg-stone-50 py-12">
      <div className="max-w-7xl mx-auto px-4 sm:px-8">
        {/* Header banner */}
        <div className="text-center max-w-3xl mx-auto mb-12">
          <h1 className="font-serif text-4xl sm:text-5xl font-bold text-stone-900 mb-4">
            Rooms and suites
          </h1>
          <p className="text-sm text-stone-600 leading-relaxed">
            Compare beds, size and price, then check which rooms are free on your dates.
          </p>

          {categories.length > 1 && (
            <div className="mx-auto mt-8 w-fit max-w-full">
              <FilterTabs
                label="Room category"
                value={selectedCategory}
                onChange={setSelectedCategory}
                options={[{ value: 'ALL', label: 'All rooms' }, ...categories.map((name) => ({ value: name, label: name }))]}
              />
            </div>
          )}
        </div>

        {/* Room Grid */}
        {loading ? (
          <LoadingCards cards={3} label="Loading rooms" className="space-y-6" />
        ) : error ? (
          <ErrorState message={error} onRetry={loadRooms} />
        ) : (
          <div className="space-y-10">
            {filteredRooms.map((room) => (
              <div
                key={room._id}
                className="bg-white rounded-2xl overflow-hidden border border-stone-200 shadow-sm hover:shadow-xl transition-all duration-300 grid grid-cols-1 lg:grid-cols-12"
              >
                {/* Image Section */}
                <div className="lg:col-span-5 relative h-72 lg:h-auto min-h-[300px] overflow-hidden bg-stone-100">
                  <img
                    src={room.images?.[0] || 'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&w=1200&q=80'}
                    alt={room.name}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute top-4 left-4 bg-stone-900/80 backdrop-blur-xs text-white text-xs font-semibold px-3 py-1 rounded-md border border-stone-700">
                    {room.category}
                  </div>
                </div>

                {/* Details Section */}
                <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-stone-500 mb-3">
                      <span className="flex items-center space-x-1.5">
                        <Users className="w-4 h-4 text-stone-400" />
                        <span>Up to {room.maxOccupancy} {room.maxOccupancy === 1 ? 'guest' : 'guests'}</span>
                      </span>
                      <span className="flex items-center space-x-1.5">
                        <Bed className="w-4 h-4 text-stone-400" />
                        <span>{room.bedType}</span>
                      </span>
                      <span className="flex items-center space-x-1.5">
                        <Maximize className="w-4 h-4 text-stone-400" />
                        <span>{room.sizeSquareMeters} m²</span>
                      </span>
                    </div>

                    <h2 className="font-serif text-2xl sm:text-3xl font-bold text-stone-900 mb-2">
                      {room.name}
                    </h2>
                    <p className="text-sm text-stone-600 leading-relaxed mb-6">
                      {room.description}
                    </p>

                    {/* Amenities List */}
                    <div className="mb-6">
                      <span className="block text-xs font-bold text-stone-400 mb-2">
                        In this room
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {room.amenities?.map((amenity: string) => (
                          <div key={amenity} className="flex items-center space-x-1.5 text-xs text-stone-700">
                            <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>{amenity}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Pricing Bar and Book Action */}
                  <div className="pt-6 border-t border-stone-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <span className="block text-xs text-stone-400 font-semibold">
                        {room.mealPlan}
                      </span>
                      <div className="flex items-baseline space-x-1">
                        <span className="font-serif text-2xl sm:text-3xl font-bold text-stone-900">
                          {formatPrice(room.basePrice)}
                        </span>
                        <span className="text-xs text-stone-500 font-medium">a night, before tax and service</span>
                      </div>
                      <span className="text-xs text-emerald-600 font-medium block mt-0.5">
                        {room.cancellationPolicy}
                      </span>
                    </div>

                    <div className="flex items-center space-x-3">
                      <Link
                        to={`/booking?roomType=${room._id}`}
                        className="w-full sm:w-auto inline-flex items-center justify-center space-x-2 bg-stone-900 hover:bg-stone-800 text-white px-6 py-3 rounded-xl text-sm font-semibold transition-all shadow-md hover:shadow-lg"
                      >
                        <span>Check dates</span>
                        <ArrowRight className="w-4 h-4 text-gold" />
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
