import { eq, getTableName, is, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import * as tables from '../db/schema.js';
import {
  auditLogs,
  db,
  folioItems,
  folios,
  Guest,
  guests,
  hotelSettings,
  housekeepingTasks,
  maintenanceTickets,
  menuItems,
  notifications,
  orderItems,
  payments,
  pool,
  Reservation,
  reservations,
  restaurantCategories,
  restaurantOrders,
  restaurantTables,
  Room,
  rooms,
  roomTypes,
  stayRooms,
  stays,
  transaction,
  users
} from '../db/index.js';
import { FolioService } from '../services/folioService.js';
import { DEFAULT_SETTINGS } from '../services/settingsService.js';
import { passcodeExpiry } from '../services/stayService.js';
import { newPasscode } from '../utils/codes.js';
import { addDays, dayStart, hotelDay } from '../utils/hotelTime.js';
import { hashPassword } from '../utils/passwords.js';
import { priceOf, round2 } from '../utils/pricing.js';

/*
 * Fills the database with a demo hotel. EVERYTHING that is in it is deleted first, so this only
 * runs against a database on this computer, unless --delete-everything is added.
 *
 * With --setup it prepares a real hotel instead: settings, room types, rooms, menu, tables and one
 * administrator (ADMIN_EMAIL and ADMIN_PASSWORD). No guests, no bookings. It deletes nothing and only
 * works on a database without staff.
 */

const HOUR_MS = 60 * 60 * 1000;
const RATES = { taxRate: DEFAULT_SETTINGS.finance.taxRate, serviceChargeRate: DEFAULT_SETTINGS.finance.serviceChargeRate };

const DEMO_STAFF: (Pick<typeof users.$inferInsert, 'name' | 'email' | 'role' | 'phone'> & { password: string })[] = [
    {
      name: 'Mulugeta Tadesse',
      email: 'admin@grandviewhotel.com',
      password: 'AdminPass123!',
      role: 'SUPER_ADMIN',
      phone: '+251 91 123 4567'
    },
    {
      name: 'Selamawit Bekele',
      email: 'manager@grandviewhotel.com',
      password: 'ManagerPass123!',
      role: 'HOTEL_MANAGER',
      phone: '+251 91 234 5678'
    },
    {
      name: 'Yared Haile',
      email: 'receptionist@grandviewhotel.com',
      password: 'ReceptionPass123!',
      role: 'RECEPTIONIST',
      phone: '+251 91 345 6789'
    },
    {
      name: 'Almaz Tefera',
      email: 'housekeeping@grandviewhotel.com',
      password: 'HousekeepingPass123!',
      role: 'HOUSEKEEPER',
      phone: '+251 91 456 7890'
    },
    {
      name: 'Dawit Kebede',
      email: 'restaurant@grandviewhotel.com',
      password: 'RestaurantPass123!',
      role: 'RESTAURANT_STAFF',
      phone: '+251 91 567 8901'
    },
    {
      name: 'Kassahun Girma',
      email: 'maintenance@grandviewhotel.com',
      password: 'MaintenancePass123!',
      role: 'MAINTENANCE',
      phone: '+251 91 678 9012'
    },
    {
      name: 'Bethlehem Worku',
      email: 'accountant@grandviewhotel.com',
      password: 'AccountantPass123!',
      role: 'ACCOUNTANT',
      phone: '+251 91 789 0123'
    }
];

/** The moment at an hour of a hotel day. */
const at = (day: Date, hour: number): Date => new Date(dayStart(day).getTime() + hour * HOUR_MS);

type Staff = (typeof DEMO_STAFF)[number];

const deleteEverything = async (): Promise<void> => {
  const everyTable = Object.values(tables).filter((table) => is(table, PgTable));
  await db().execute(
    sql`truncate table ${sql.join(
      everyTable.map((table) => sql.identifier(getTableName(table as PgTable))),
      sql`, `
    )} restart identity`
  );
};

const seed = (administrator?: Staff) =>
  transaction(async () => {
    if (administrator && (await db().query.users.findFirst())) {
      throw new Error('This database already has staff accounts. The setup is only for a new, empty database.');
    }
    if (!administrator) await deleteEverything();

    await db()
      .insert(hotelSettings)
      .values({
        ...DEFAULT_SETTINGS,
        description:
          'A premier luxury destination in the diplomatic heart of Addis Ababa, offering world-class comfort, panoramic mountain skylines, exquisite dining, and genuine Ethiopian hospitality.',
        address: { ...DEFAULT_SETTINGS.address, street: 'Cameroon Street, Bole International Airport Corridor' },
        operational: { ...DEFAULT_SETTINGS.operational, maxGuestsPerBooking: 6 },
        features: [
          'Heated Panoramic Rooftop Pool',
          'Zoma Botanical Wellness & Spa',
          'Abyssinia Fine Dining Restaurant & Terrace',
          '24/7 Diplomatic Executive Lounge',
          'Complimentary Airport Shuttle (Every 30 mins)',
          'High-Speed Enterprise Wi-Fi 6',
          'State-of-the-Art Technogym Fitness Center',
          'Full Banquet & Conference Facilities'
        ]
      });

    const staff = await db()
      .insert(users)
      .values(await Promise.all((administrator ? [administrator] : DEMO_STAFF).map(async (person) => ({ ...person, password: await hashPassword(person.password) }))))
      .returning();
    const [, , receptionist, housekeeper, , technician] = staff;

    // ---- Rooms
    const savedTypes = await db().insert(roomTypes).values([
      {
        code: 'SGL',
        name: 'Single Classic Room',
        category: 'Single',
        description: 'Ideal for solo business executives and light travelers, offering ergonomic workspace, plush bedding, and high-speed Wi-Fi.',
        shortDescription: 'Comfortable solo stay with dedicated workspace and city views.',
        basePrice: 3500,
        maxAdults: 1,
        maxChildren: 0,
        maxOccupancy: 1,
        bedType: 'Single Bed',
        sizeSquareMeters: 24,
        amenities: ['High-Speed Wi-Fi', '43-inch Smart TV', 'Ergonomic Desk', 'Rain Shower', 'Espresso Machine', 'Mini Bar'],
        features: ['City View', 'Soundproof Windows', 'In-room Safe'],
        mealPlan: 'Breakfast Included',
        cancellationPolicy: 'Free cancellation up to 24 hours before check-in',
        images: ['https://images.unsplash.com/photo-1611892440504-42a792e24d32?auto=format&fit=crop&w=1200&q=80'],
        displayOrder: 1
      },
      {
        code: 'DBL',
        name: 'Standard Double Room',
        category: 'Double',
        description: 'Spacious and gracefully furnished with a luxurious queen bed, marble en-suite bathroom, and panoramic floor-to-ceiling windows.',
        shortDescription: 'Ideal for couples or business travelers seeking superior comfort.',
        basePrice: 4800,
        maxAdults: 2,
        maxChildren: 1,
        maxOccupancy: 2,
        bedType: 'Queen Bed',
        sizeSquareMeters: 32,
        amenities: ['High-Speed Wi-Fi', '50-inch 4K TV', 'Minibar', 'Bathrobe & Slippers', 'Tea & Coffee Bar', 'Work Desk'],
        features: ['Garden View', 'Deep Soaking Tub', 'Air Conditioning'],
        mealPlan: 'Buffet Breakfast Included',
        cancellationPolicy: 'Free cancellation up to 24 hours before check-in',
        images: ['https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&w=1200&q=80'],
        displayOrder: 2
      },
      {
        code: 'TWN',
        name: 'Twin Executive Room',
        category: 'Twin',
        description: 'Featuring two premium single beds with orthopaedic mattresses, custom reading lights, and ample workspace for colleagues or traveling companions.',
        shortDescription: 'Two comfortable twin beds, modern en-suite and workspace.',
        basePrice: 5600,
        maxAdults: 2,
        maxChildren: 1,
        maxOccupancy: 2,
        bedType: '2 Twin Beds',
        sizeSquareMeters: 36,
        amenities: ['High-Speed Wi-Fi', 'Dual Workstations', '50-inch 4K TV', 'Rain Shower', 'Electronic Safe', 'Premium Toiletries'],
        features: ['Courtyard View', 'Blackout Curtains', 'Ironing Facilities'],
        mealPlan: 'Buffet Breakfast Included',
        cancellationPolicy: 'Free cancellation up to 24 hours before check-in',
        images: ['https://images.unsplash.com/photo-1595576508898-0ad5c879a061?auto=format&fit=crop&w=1200&q=80'],
        displayOrder: 3
      },
      {
        code: 'DLX',
        name: 'Deluxe King Suite',
        category: 'Deluxe',
        description: 'The pinnacle of contemporary luxury, featuring an expansive Californian King bed, comfortable lounge area, and breathtaking views of Entoto Mountains.',
        shortDescription: 'Californian King bed, mountain views, and lavish lounge.',
        basePrice: 7500,
        maxAdults: 2,
        maxChildren: 2,
        maxOccupancy: 3,
        bedType: 'King Bed',
        sizeSquareMeters: 48,
        amenities: ['High-Speed Wi-Fi', '55-inch OLED TV', 'Separate Lounge', 'Italian Marble Bath', 'Nespresso Pods', 'Walk-in Closet'],
        features: ['Mountain View', 'Private Balcony', 'Butler Service on Request'],
        mealPlan: 'Full Gourmet Breakfast Included',
        cancellationPolicy: 'Free cancellation up to 24 hours before check-in',
        images: ['https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&w=1200&q=80'],
        displayOrder: 4
      },
      {
        code: 'JSTE',
        name: 'Junior Diplomatic Suite',
        category: 'Suite',
        description: 'Designed specifically for diplomats, executives, and discerning families, with an adjoining meeting room, executive kitchenette, and VIP club lounge privileges.',
        shortDescription: 'Diplomatic luxury with meeting salon and executive lounge access.',
        basePrice: 12000,
        maxAdults: 3,
        maxChildren: 2,
        maxOccupancy: 4,
        bedType: 'Super King Bed + Sofa Bed',
        sizeSquareMeters: 68,
        amenities: ['Executive Lounge Access', '65-inch Smart TV', 'Dining Table for 4', 'Jacuzzi Bath', 'Complimentary Laundry (2 pcs)', 'Airport Limousine'],
        features: ['High Floor Panoramic View', 'Soundproof Doors', 'Kitchenette'],
        mealPlan: 'Club Lounge Access & Full Breakfast',
        cancellationPolicy: 'Free cancellation up to 24 hours before check-in',
        images: ['https://images.unsplash.com/photo-1631049307264-da0ec9d70304?auto=format&fit=crop&w=1200&q=80'],
        displayOrder: 5
      },
      {
        code: 'PRSTE',
        name: 'Presidential Horizon Suite',
        category: 'Presidential',
        description: 'The grandest residential suite in the city. Spanning the entire top corner with 180-degree skyline views, private dining salon, master spa bath, and private security detail entrance.',
        shortDescription: 'Ultimate top-floor penthouse with private dining and grand terrace.',
        basePrice: 24000,
        maxAdults: 4,
        maxChildren: 2,
        maxOccupancy: 5,
        bedType: 'Emperor Bed + Master Guest Suite',
        sizeSquareMeters: 140,
        amenities: ['Dedicated 24/7 Private Butler', 'Private Elevator Access', 'Walk-in Wine Cellar', 'Sauna & Jacuzzi', 'Meeting Boardroom for 8', 'Rolls-Royce Transfer'],
        features: ['360 Skyline Terrace', 'Bulletproof Glazing', 'Grand Piano'],
        mealPlan: 'All Meals & Premium Beverages Included',
        cancellationPolicy: 'Free cancellation up to 24 hours before check-in',
        images: ['https://images.unsplash.com/photo-1578683010236-d716f9a3f461?auto=format&fit=crop&w=1200&q=80'],
        displayOrder: 6
      }
    ]).returning();
    const type = Object.fromEntries(savedTypes.map(({ code, _id }) => [code, _id]));

    const allRooms: (typeof rooms.$inferInsert)[] = [
      // Floor 1 (101-108)
      { roomNumber: '101', floor: 1, roomTypeId: type.SGL, status: 'AVAILABLE', cleanStatus: 'CLEAN' },
      { roomNumber: '102', floor: 1, roomTypeId: type.SGL, status: 'AVAILABLE', cleanStatus: 'CLEAN' },
      { roomNumber: '103', floor: 1, roomTypeId: type.DBL, status: 'OCCUPIED', cleanStatus: 'CLEAN' },
      { roomNumber: '104', floor: 1, roomTypeId: type.DBL, status: 'AVAILABLE', cleanStatus: 'CLEAN' },
      { roomNumber: '105', floor: 1, roomTypeId: type.DBL, status: 'DIRTY', cleanStatus: 'DIRTY' },
      { roomNumber: '106', floor: 1, roomTypeId: type.TWN, status: 'OCCUPIED', cleanStatus: 'CLEAN' },
      { roomNumber: '107', floor: 1, roomTypeId: type.TWN, status: 'RESERVED', cleanStatus: 'CLEAN' },
      { roomNumber: '108', floor: 1, roomTypeId: type.SGL, status: 'AVAILABLE', cleanStatus: 'CLEAN' },

      // Floor 2 (201-208)
      { roomNumber: '201', floor: 2, roomTypeId: type.DBL, status: 'AVAILABLE', cleanStatus: 'CLEAN' },
      { roomNumber: '202', floor: 2, roomTypeId: type.DBL, status: 'OCCUPIED', cleanStatus: 'CLEAN' },
      { roomNumber: '203', floor: 2, roomTypeId: type.TWN, status: 'AVAILABLE', cleanStatus: 'CLEAN' },
      { roomNumber: '204', floor: 2, roomTypeId: type.TWN, status: 'CLEANING', cleanStatus: 'DIRTY' },
      { roomNumber: '205', floor: 2, roomTypeId: type.DLX, status: 'OCCUPIED', cleanStatus: 'CLEAN' },
      { roomNumber: '206', floor: 2, roomTypeId: type.DLX, status: 'AVAILABLE', cleanStatus: 'CLEAN' },
      { roomNumber: '207', floor: 2, roomTypeId: type.DLX, status: 'RESERVED', cleanStatus: 'CLEAN' },
      { roomNumber: '208', floor: 2, roomTypeId: type.DBL, status: 'AVAILABLE', cleanStatus: 'CLEAN' },

      // Floor 3 (301-308)
      { roomNumber: '301', floor: 3, roomTypeId: type.DLX, status: 'AVAILABLE', cleanStatus: 'CLEAN' },
      { roomNumber: '302', floor: 3, roomTypeId: type.DLX, status: 'OCCUPIED', cleanStatus: 'CLEAN' },
      { roomNumber: '303', floor: 3, roomTypeId: type.DLX, status: 'AVAILABLE', cleanStatus: 'CLEAN' },
      { roomNumber: '304', floor: 3, roomTypeId: type.JSTE, status: 'OCCUPIED', cleanStatus: 'CLEAN' },
      { roomNumber: '305', floor: 3, roomTypeId: type.JSTE, status: 'AVAILABLE', cleanStatus: 'CLEAN' },
      { roomNumber: '306', floor: 3, roomTypeId: type.JSTE, status: 'RESERVED', cleanStatus: 'CLEAN' },
      { roomNumber: '307', floor: 3, roomTypeId: type.DLX, status: 'AVAILABLE', cleanStatus: 'CLEAN' },
      { roomNumber: '308', floor: 3, roomTypeId: type.DLX, status: 'MAINTENANCE', cleanStatus: 'DIRTY', notes: 'AC Freon leak' },

      // Floor 4 (401-408)
      { roomNumber: '401', floor: 4, roomTypeId: type.JSTE, status: 'AVAILABLE', cleanStatus: 'CLEAN' },
      { roomNumber: '402', floor: 4, roomTypeId: type.JSTE, status: 'OCCUPIED', cleanStatus: 'CLEAN' },
      { roomNumber: '403', floor: 4, roomTypeId: type.JSTE, status: 'AVAILABLE', cleanStatus: 'CLEAN' },
      { roomNumber: '404', floor: 4, roomTypeId: type.DLX, status: 'AVAILABLE', cleanStatus: 'CLEAN' },
      { roomNumber: '405', floor: 4, roomTypeId: type.DLX, status: 'OCCUPIED', cleanStatus: 'CLEAN' },
      { roomNumber: '406', floor: 4, roomTypeId: type.DLX, status: 'AVAILABLE', cleanStatus: 'CLEAN' },
      { roomNumber: '407', floor: 4, roomTypeId: type.PRSTE, status: 'OCCUPIED', cleanStatus: 'CLEAN' },
      { roomNumber: '408', floor: 4, roomTypeId: type.PRSTE, status: 'AVAILABLE', cleanStatus: 'CLEAN' }
    ];
    const savedRooms = await db()
      .insert(rooms)
      .values(administrator ? allRooms.map(({ notes, ...item }) => ({ ...item, status: 'AVAILABLE' as const, cleanStatus: 'CLEAN' as const })) : allRooms)
      .returning();
    const room = Object.fromEntries(savedRooms.map((item) => [item.roomNumber, item]));

    // ---- Restaurant
    const savedCategories = await db().insert(restaurantCategories).values([
      { name: 'Traditional Ethiopian', description: 'Authentic culinary treasures prepared with aromatic clarified butter and berbere.', displayOrder: 1 },
      { name: 'International Mains', description: 'Masterfully prepared continental and global dishes.', displayOrder: 2 },
      { name: 'Prime Steaks & Grills', description: 'Dry-aged prime cuts grilled over acacia charcoal.', displayOrder: 3 },
      { name: 'Specialty Coffee & Desserts', description: 'Origin Ethiopian Yirgacheffe and Sidama coffees paired with artisan patisserie.', displayOrder: 4 },
      { name: 'Wines & Signature Cocktails', description: 'Curated international cellar, Rift Valley wines, and artisanal cocktails.', displayOrder: 5 }
    ]).returning();
    const [traditional, international, grill, coffee, drinks] = savedCategories.map(({ _id }) => _id);
    const category = { traditional, international, grill, coffee, drinks };

    const dishes = await db().insert(menuItems).values([
      // Traditional
      { name: 'Special Doro Wat Deluxe', categoryId: category.traditional, description: 'Slow-simmered tender organic chicken with rich spiced berbere sauce, boiled egg, and ayib cottage cheese.', price: 650, preparationTimeMinutes: 20, dietaryTags: ['Halal'] },
      { name: 'Shekla Special Tibs', categoryId: category.traditional, description: 'Sizzling prime tenderloin cubes sautéed with rosemary, red onions, garlic, and fresh green chili served on hot clay.', price: 720, preparationTimeMinutes: 18, dietaryTags: ['Halal'] },
      { name: 'Beyaynetu Royale (Vegan Platter)', categoryId: category.traditional, description: 'An extravagant colorful spread of yellow split peas, spicy red lentils, collard greens, beetroot, and shiro on teff injera.', price: 520, preparationTimeMinutes: 15, dietaryTags: ['Vegan', 'Vegetarian'] },
      { name: 'Special Shiro Tegabino', categoryId: category.traditional, description: 'Bubbling organic chickpea and broad bean stew cooked with spiced butter in a volcanic clay pot.', price: 420, preparationTimeMinutes: 15, dietaryTags: ['Vegetarian'] },
      { name: 'Kitfo Special Gourmet', categoryId: category.traditional, description: 'Hand-chopped lean prime beef warmed in niter kibbeh (clarified spiced butter) and mitmita, served with kocho and ayib.', price: 750, preparationTimeMinutes: 15, dietaryTags: ['Halal'] },

      // International
      { name: 'Pan-Seared Nile Perch', categoryId: category.international, description: 'Fresh Lake Tana perch fillet with lemon butter sauce, wild asparagus, and herb-roasted potato medallions.', price: 850, preparationTimeMinutes: 25, dietaryTags: ['Gluten-Free'] },
      { name: 'Fettuccine Truffle Alfredo', categoryId: category.international, description: 'Handmade fresh pasta ribbons tossed with black truffle essence, aged Parmesan, and garlic cream.', price: 680, preparationTimeMinutes: 20, dietaryTags: ['Vegetarian'] },
      { name: 'Grand View Club Sandwich', categoryId: category.international, description: 'Triple-decker toasted brioche with smoked turkey breast, crispy beef bacon, fried egg, cheddar, and Dijon mayo.', price: 540, preparationTimeMinutes: 15 },
      { name: 'Crispy Calamari & Tiger Prawns', categoryId: category.international, description: 'Golden semolina crusted squid rings and colossal prawns with saffron garlic aioli.', price: 780, preparationTimeMinutes: 18 },

      // Steaks
      { name: 'Charcoal Grilled Ribeye (300g)', categoryId: category.grill, description: '28-day aged prime Angus ribeye with roasted garlic butter, red wine jus, and truffle fries.', price: 1250, preparationTimeMinutes: 25, dietaryTags: ['Gluten-Free'] },
      { name: 'Herb-Crusted Lamb Rack', categoryId: category.grill, description: 'Debre Birhan highland lamb cutlets crusted with rosemary and thyme, accompanied by mint pea puree.', price: 1150, preparationTimeMinutes: 25 },

      // Coffee & Desserts
      { name: 'Traditional Ethiopian Coffee Ceremony', categoryId: category.coffee, description: 'Freshly roasted green beans washed in frankincense smoke, boiled in clay jebena, served with popped corn.', price: 280, preparationTimeMinutes: 15 },
      { name: 'Warm Chocolate Lava Cake', categoryId: category.coffee, description: 'Decadent Valrhona dark chocolate cake with molten core, served with Tahitian vanilla bean gelato.', price: 380, preparationTimeMinutes: 15 },
      { name: 'Tiramisu Della Casa', categoryId: category.coffee, description: 'Traditional Italian mascarpone cream layered with espresso-soaked ladyfingers and dusting of Dutch cocoa.', price: 350, preparationTimeMinutes: 10 },

      // Beverages
      { name: 'Rift Valley Cabernet Sauvignon (Bottle)', categoryId: category.drinks, description: 'Full-bodied Ethiopian vintage from the Ziway shores with notes of ripe blackberry and oak.', price: 1800, preparationTimeMinutes: 5 },
      { name: 'Acacia Sunset Cocktail', categoryId: category.drinks, description: 'Aged rum, pomegranate reduction, passion fruit puree, and sparkling tonic over crystal ice.', price: 420, preparationTimeMinutes: 5 },
      { name: 'Fresh Mango & Avocado Sprizz', categoryId: category.drinks, description: 'Layers of pure fresh tropical mango and Hass avocado pulp with lime spritz.', price: 220, preparationTimeMinutes: 8, dietaryTags: ['Vegan'] }
    ]).returning();

    await db().insert(restaurantTables).values([
      { tableNumber: 'T-01', capacity: 2 },
      { tableNumber: 'T-02', capacity: 2 },
      { tableNumber: 'T-03', capacity: 4 },
      { tableNumber: 'T-04', capacity: 4 },
      { tableNumber: 'T-05', capacity: 6 },
      { tableNumber: 'T-06', capacity: 6 },
      { tableNumber: 'T-07', capacity: 8 },
      { tableNumber: 'T-08', capacity: 10 }
    ]);

    // A real hotel starts here: its guests and bookings come by themselves
    if (administrator) return;

    const guest = await db().insert(guests).values([
      { firstName: 'Abebe', lastName: 'Kebede', email: 'abebe.kebede@ethiopian.com', phone: '+251 91 144 2200', nationality: 'Ethiopian', idNumber: 'ET-883921', vipLevel: 'GOLD', totalStays: 4, totalSpend: 34000 },
      { firstName: 'Sarah', lastName: 'Jenkins', email: 'sarah.jenkins@unicef.org', phone: '+1 202 555 0184', nationality: 'American', idNumber: 'US-9284102', vipLevel: 'PLATINUM', totalStays: 6, totalSpend: 78000 },
      { firstName: 'Jean-Luc', lastName: 'Dupont', email: 'jl.dupont@totalenergies.fr', phone: '+33 6 12 34 56 78', nationality: 'French', idNumber: 'FR-448201', vipLevel: 'SILVER', totalStays: 2, totalSpend: 15000 },
      { firstName: 'Hiwot', lastName: 'Mengistu', email: 'hiwot.m@telecom.et', phone: '+251 92 333 4455', nationality: 'Ethiopian', idNumber: 'ET-554109', vipLevel: 'STANDARD', totalStays: 1, totalSpend: 9600 },
      { firstName: 'Michael', lastName: 'Chang', email: 'mchang@huawei.cn', phone: '+86 138 0013 8000', nationality: 'Chinese', idNumber: 'CN-8839201', vipLevel: 'GOLD', totalStays: 5, totalSpend: 52000 },
      { firstName: 'Daniel', lastName: 'Tesfaye', email: 'daniel.t@cbe.com.et', phone: '+251 91 777 8899', nationality: 'Ethiopian', idNumber: 'ET-330192', vipLevel: 'STANDARD', totalStays: 1, totalSpend: 7500 },
      { firstName: 'Elena', lastName: 'Rostova', email: 'elena.rostova@undp.org', phone: '+44 7700 900077', nationality: 'British', idNumber: 'UK-772910', vipLevel: 'SILVER', totalStays: 3, totalSpend: 28000 },
      { firstName: 'Samuel', lastName: 'Okoye', email: 's.okoye@afdb.org', phone: '+234 803 123 4567', nationality: 'Nigerian', idNumber: 'NG-192837', vipLevel: 'GOLD', totalStays: 4, totalSpend: 46000 },
      { firstName: 'Fatoumata', lastName: 'Diallo', email: 'f.diallo@au.int', phone: '+221 77 123 4567', nationality: 'Senegalese', idNumber: 'SN-789012', vipLevel: 'PLATINUM', totalStays: 8, totalSpend: 115000 },
      { firstName: 'Jonathan', lastName: 'Davies', email: 'jdavies@standardbank.co.za', phone: '+27 82 123 4567', nationality: 'South African', idNumber: 'ZA-556102', vipLevel: 'SILVER', totalStays: 2, totalSpend: 18000 },
      { firstName: 'Amina', lastName: 'Yusuf', email: 'amina.yusuf@safaricom.et', phone: '+251 97 123 4567', nationality: 'Ethiopian', idNumber: 'ET-990124', vipLevel: 'STANDARD', totalStays: 1, totalSpend: 5600 },
      { firstName: 'Lars', lastName: 'Lindqvist', email: 'lars.l@ericsson.se', phone: '+46 70 123 4567', nationality: 'Swedish', idNumber: 'SE-882194', vipLevel: 'GOLD', totalStays: 3, totalSpend: 36000 },
      { firstName: 'Tewodros', lastName: 'Kassaye', email: 'ted.kassaye@midroc.et', phone: '+251 91 888 9900', nationality: 'Ethiopian', idNumber: 'ET-102938', vipLevel: 'PLATINUM', totalStays: 7, totalSpend: 92000 },
      { firstName: 'Claudia', lastName: 'Schmidt', email: 'c.schmidt@lufthansa.de', phone: '+49 171 1234567', nationality: 'German', idNumber: 'DE-991823', vipLevel: 'STANDARD', totalStays: 1, totalSpend: 4800 },
      { firstName: 'Kofi', lastName: 'Mensah', email: 'kmensah@ecowas.int', phone: '+233 24 123 4567', nationality: 'Ghanaian', idNumber: 'GH-665123', vipLevel: 'SILVER', totalStays: 2, totalSpend: 24000 },
      { firstName: 'Rahel', lastName: 'Girma', email: 'rahel.g@awashbank.com', phone: '+251 91 555 6677', nationality: 'Ethiopian', idNumber: 'ET-443322', vipLevel: 'STANDARD', totalStays: 1, totalSpend: 7500 },
      { firstName: 'Alexander', lastName: 'Weber', email: 'a.weber@giz.de', phone: '+49 160 9876543', nationality: 'German', idNumber: 'DE-332194', vipLevel: 'GOLD', totalStays: 4, totalSpend: 49000 },
      { firstName: 'Bethlehem', lastName: 'Alemu', email: 'betti.alemu@solerebels.com', phone: '+251 91 222 3344', nationality: 'Ethiopian', idNumber: 'ET-887766', vipLevel: 'PLATINUM', totalStays: 6, totalSpend: 84000 },
      { firstName: 'Carlos', lastName: 'Mendoza', email: 'carlos.m@wfp.org', phone: '+34 600 123 456', nationality: 'Spanish', idNumber: 'ES-119928', vipLevel: 'SILVER', totalStays: 3, totalSpend: 22500 },
      { firstName: 'Grace', lastName: 'Wanjiku', email: 'g.wanjiku@kcbgroup.com', phone: '+254 712 345678', nationality: 'Kenyan', idNumber: 'KE-778899', vipLevel: 'STANDARD', totalStays: 1, totalSpend: 5600 },
      { firstName: 'Yohannes', lastName: 'Desta', email: 'yohannes@dashenbanksc.com', phone: '+251 91 999 0011', nationality: 'Ethiopian', idNumber: 'ET-551122', vipLevel: 'STANDARD', totalStays: 1, totalSpend: 4800 },
      { firstName: 'Dr. Tariq', lastName: 'Mansoor', email: 'tariq.mansoor@who.int', phone: '+971 50 123 4567', nationality: 'Emirati', idNumber: 'AE-445566', vipLevel: 'PLATINUM', totalStays: 5, totalSpend: 68000 },
      { firstName: 'Meseret', lastName: 'Wolde', email: 'meseret.w@eia.gov.et', phone: '+251 91 333 2211', nationality: 'Ethiopian', idNumber: 'ET-773311', vipLevel: 'SILVER', totalStays: 2, totalSpend: 15000 },
      { firstName: 'Lucas', lastName: 'Silva', email: 'lucas.silva@valeglobal.com', phone: '+55 21 98765 4321', nationality: 'Brazilian', idNumber: 'BR-990011', vipLevel: 'STANDARD', totalStays: 1, totalSpend: 7500 },
      { firstName: 'Birtukan', lastName: 'Shiferaw', email: 'birtukan.s@mfa.gov.et', phone: '+251 91 444 5566', nationality: 'Ethiopian', idNumber: 'ET-228844', vipLevel: 'GOLD', totalStays: 4, totalSpend: 48000 }
    ]).returning();

    // ---- Bookings with their bills, payments and stays
    const today = hotelDay();

    /** A booking for a room, `from` days from today, with everything that belongs to it. */
    const book = async (booking: {
      number: number;
      roomNumber: string;
      guest: Guest;
      from: number;
      nights: number;
      source: Reservation['source'];
      status: 'CONFIRMED' | 'CHECKED_IN' | 'CHECKED_OUT';
      method: Reservation['paymentMethod'];
      /** Share of the total that is paid. */
      paid?: number;
      keyCards?: number;
      specialRequests?: string;
    }) => {
      const { number, nights, status, method } = booking;
      const bookedRoom: Room = room[booking.roomNumber];
      const roomType = savedTypes.find(({ _id }) => _id === bookedRoom.roomTypeId)!;
      const checkInDate = addDays(today, booking.from);
      const checkOutDate = addDays(checkInDate, nights);
      const bookedAt = at(addDays(checkInDate, -10), 10);
      const { total, ...price } = priceOf(roomType.basePrice * nights, RATES);
      const paidTotal = round2(total * (booking.paid ?? 1));
      const balance = round2(total - paidTotal);
      const guestId = booking.guest._id;
      const roomId = bookedRoom._id;

      const [reservation] = await db()
        .insert(reservations)
        .values({
          bookingNumber: `GVH-${number}`,
          source: booking.source,
          guestId,
          roomTypeId: roomType._id,
          assignedRoomId: roomId,
          checkInDate,
          checkOutDate,
          nights,
          adults: Math.min(2, roomType.maxAdults),
          status,
          paymentStatus: balance === 0 ? 'PAID' : paidTotal > 0 ? 'PARTIAL' : 'PENDING',
          paymentMethod: method,
          pricing: { roomRatePerNight: roomType.basePrice, ...price, discount: 0, total, paidAmount: paidTotal, balance },
          specialRequests: booking.specialRequests,
          createdAt: bookedAt
        })
        .returning();
      const [folio] = await db()
        .insert(folios)
        .values({
          folioNumber: `FOL-${number}`,
          reservationId: reservation._id,
          guestId,
          roomId,
          subtotal: price.subtotal,
          taxTotal: price.tax,
          serviceChargeTotal: price.serviceCharge,
          grandTotal: total,
          paidTotal,
          balance,
          status: balance === 0 ? 'SETTLED' : 'OPEN',
          recalculatedAt: bookedAt,
          createdAt: bookedAt
        })
        .returning();
      await db().insert(folioItems).values({
        folioId: folio._id,
        date: at(checkInDate, 14),
        category: 'ROOM_CHARGE',
        description: `${roomType.name} - ${nights} nights`,
        quantity: nights,
        unitPrice: roomType.basePrice,
        ...price,
        total
      });
      if (paidTotal > 0) {
        await db().insert(payments).values({
          transactionId: `TXN-${number}`,
          folioId: folio._id,
          reservationId: reservation._id,
          guestId,
          amount: paidTotal,
          paymentMethod: method === 'PAY_AT_HOTEL' ? 'CASH' : method,
          status: 'PAID',
          providerReference: `DEMO-${number}`,
          paidAt: status === 'CONFIRMED' ? bookedAt : at(checkInDate, 14)
        });
      }
      if (status === 'CONFIRMED') return { folio };

      const inHouse = status === 'CHECKED_IN';
      const leftAt = inHouse ? undefined : at(checkOutDate, 11);
      const [stay] = await db()
        .insert(stays)
        .values({
          reservationId: reservation._id,
          guestId,
          roomId,
          roomTypeId: roomType._id,
          checkInTime: at(checkInDate, 14),
          scheduledCheckOut: checkOutDate,
          actualCheckOutTime: leftAt,
          guestAccessCode: inHouse ? newPasscode() : undefined,
          guestAccessCodeExpiresAt: leftAt ?? passcodeExpiry(checkOutDate),
          keyCardsIssued: booking.keyCards ?? 2,
          status: inHouse ? 'IN_HOUSE' : 'CHECKED_OUT'
        })
        .returning();
      await db()
        .insert(stayRooms)
        .values({ stayId: stay._id, roomId, from: stay.checkInTime, to: leftAt, reason: 'Check-in', changedById: receptionist._id });
      if (inHouse) {
        await db()
          .update(rooms)
          .set({ currentStayId: stay._id, currentReservationId: reservation._id })
          .where(eq(rooms._id, roomId));
      }
      return { folio, stay };
    };

    // In house
    const inHouse = { status: 'CHECKED_IN' } as const;
    await book({ ...inHouse, number: 10482, roomNumber: '103', guest: guest[0], from: -2, nights: 3, source: 'WEBSITE', method: 'CHAPA', specialRequests: 'High floor preferred. Late check-in around 19:00.' });
    const diplomat = await book({ ...inHouse, number: 20914, roomNumber: '304', guest: guest[1], from: -1, nights: 4, source: 'CORPORATE', method: 'CREDIT_CARD', paid: 0.5, specialRequests: 'UNICEF corporate rate applied. Needs quiet room.' });
    await book({ ...inHouse, number: 30119, roomNumber: '407', guest: guest[8], from: -1, nights: 3, source: 'CORPORATE', method: 'BANK_TRANSFER', keyCards: 3, specialRequests: 'VIP Diplomatic reception, airport Rolls-Royce pick-up.' });
    await book({ ...inHouse, number: 40000, roomNumber: '106', guest: guest[4], from: -1, nights: 2, source: 'WEBSITE', method: 'TELEBIRR' });
    await book({ ...inHouse, number: 40001, roomNumber: '202', guest: guest[2], from: -2, nights: 3, source: 'PHONE', method: 'CREDIT_CARD' });
    await book({ ...inHouse, number: 40002, roomNumber: '205', guest: guest[3], from: -1, nights: 2, source: 'WALK_IN', method: 'CREDIT_CARD' });
    await book({ ...inHouse, number: 40003, roomNumber: '302', guest: guest[7], from: -2, nights: 4, source: 'TRAVEL_AGENT', method: 'CREDIT_CARD' });
    await book({ ...inHouse, number: 40004, roomNumber: '402', guest: guest[11], from: -1, nights: 3, source: 'CORPORATE', method: 'CREDIT_CARD' });
    await book({ ...inHouse, number: 40005, roomNumber: '405', guest: guest[12], from: -2, nights: 2, source: 'WEBSITE', method: 'TELEBIRR' });

    // Arriving today and in the next days
    const online = { status: 'CONFIRMED', source: 'WEBSITE', method: 'CHAPA' } as const;
    const unpaid = { status: 'CONFIRMED', method: 'PAY_AT_HOTEL', paid: 0 } as const;
    await book({ ...online, number: 50000, roomNumber: '107', guest: guest[5], from: 0, nights: 3 });
    await book({ ...online, number: 50001, roomNumber: '207', guest: guest[6], from: 0, nights: 4 });
    await book({ ...unpaid, number: 50002, roomNumber: '306', guest: guest[9], from: 1, nights: 5, source: 'CORPORATE' });
    await book({ ...online, number: 50003, roomNumber: '101', guest: guest[10], from: 2, nights: 2 });
    await book({ ...unpaid, number: 50004, roomNumber: '201', guest: guest[13], from: 2, nights: 3, source: 'PHONE' });
    await book({ ...online, number: 50005, roomNumber: '301', guest: guest[14], from: 3, nights: 4 });
    await book({ ...unpaid, number: 50006, roomNumber: '401', guest: guest[15], from: 4, nights: 2, source: 'TRAVEL_AGENT' });
    await book({ ...unpaid, number: 50007, roomNumber: '408', guest: guest[21], from: 5, nights: 3, source: 'CORPORATE' });

    // Finished stays
    const left = { status: 'CHECKED_OUT', source: 'WEBSITE', method: 'CHAPA', keyCards: 1 } as const;
    await book({ ...left, number: 60000, roomNumber: '104', guest: guest[16], from: -10, nights: 3 });
    await book({ ...left, number: 60001, roomNumber: '206', guest: guest[17], from: -7, nights: 2 });
    await book({ ...left, number: 60002, roomNumber: '303', guest: guest[18], from: -8, nights: 4 });
    await book({ ...left, number: 60003, roomNumber: '403', guest: guest[19], from: -6, nights: 3 });
    await book({ ...left, number: 60004, roomNumber: '108', guest: guest[20], from: -8, nights: 2 });

    // A room service order on the bill of Room 304
    const orderedAt = at(addDays(today, -1), 19);
    const ordered = [dishes[1], dishes[14]];
    const orderPrice = priceOf(ordered.reduce((sum, dish) => sum + dish.price, 0), RATES);
    const { folio: diplomatFolio, stay: diplomatStay } = diplomat;
    const [order] = await db()
      .insert(restaurantOrders)
      .values({
        orderNumber: 'ORD-881201',
        orderType: 'ROOM_SERVICE',
        ...orderPrice,
        status: 'PAID',
        chargedToRoom: true,
        roomId: room['304']._id,
        stayId: diplomatStay!._id,
        guestId: guest[1]._id,
        folioId: diplomatFolio._id,
        paymentMethod: 'ROOM_CHARGE',
        paidAt: orderedAt,
        createdAt: orderedAt
      })
      .returning();
    await db()
      .insert(orderItems)
      .values(
        ordered.map((dish) => ({
          orderId: order._id,
          menuItemId: dish._id,
          name: dish.name,
          quantity: 1,
          unitPrice: dish.price,
          subtotal: dish.price,
          preparationTimeMinutes: dish.preparationTimeMinutes
        }))
      );
    await db()
      .insert(folioItems)
      .values({
        folioId: diplomatFolio._id,
        date: orderedAt,
        category: 'ROOM_SERVICE',
        description: `Room service ORD-881201: ${ordered.map((dish) => `1x ${dish.name}`).join(', ')}`,
        quantity: 1,
        unitPrice: orderPrice.subtotal,
        ...orderPrice,
        referenceId: 'ORD-881201'
      });
    await FolioService.recalculateFolio(diplomatFolio._id);

    // ---- Cleaning and repairs
    await db().insert(housekeepingTasks).values([
      {
        taskNumber: 'HK-10101',
        roomId: room['105']._id,
        taskType: 'DEPARTURE_CLEAN',
        priority: 'HIGH',
        stage: 'DIRTY',
        notes: 'Guest checked out this morning. Priority for next check-in.'
      },
      {
        taskNumber: 'HK-10102',
        roomId: room['204']._id,
        taskType: 'STAYOVER_CLEAN',
        priority: 'MEDIUM',
        stage: 'CLEANING',
        assignedStaffId: housekeeper._id,
        startedAt: new Date(),
        notes: 'Linen refresh and bathroom replenishment requested.'
      },
      {
        taskNumber: 'HK-10103',
        roomId: room['308']._id,
        taskType: 'DEEP_CLEAN',
        priority: 'LOW',
        stage: 'ASSIGNED',
        assignedStaffId: housekeeper._id,
        notes: 'Deep clean pending AC repair completion.'
      }
    ]);
    await db().insert(maintenanceTickets).values([
      {
        ticketNumber: 'MNT-4001',
        roomId: room['308']._id,
        issueTitle: 'AC cooling failure / refrigerant recharge required',
        description: 'Air conditioning unit blowing ambient air. Technicians scheduled for compressor inspection.',
        category: 'HVAC',
        priority: 'HIGH',
        status: 'IN_PROGRESS',
        blockRoomFromBooking: true,
        reportedById: receptionist._id,
        assignedToId: technician._id,
        cost: 3200
      },
      {
        ticketNumber: 'MNT-4002',
        facilityArea: '2nd Floor North Corridor',
        issueTitle: 'Recessed LED panel flickering',
        description: 'Light fixture near room 206 flickers intermittently.',
        category: 'ELECTRICAL',
        priority: 'LOW',
        status: 'OPEN',
        blockRoomFromBooking: false,
        reportedById: housekeeper._id
      }
    ]);

    // ---- History and alerts
    await db().insert(auditLogs).values([
      {
        userName: 'Mulugeta Tadesse',
        action: 'SYSTEM_INITIALIZATION',
        resource: 'System',
        details: 'Initialized Grand View Hotel & Suites PMS with 32 operational rooms, 6 room types, and core rate structures.'
      },
      {
        userName: 'Yared Haile',
        action: 'CHECK_IN_GUEST',
        resource: 'Stay',
        details: 'Checked in guest Abebe Kebede to Room 103 (Booking #GVH-10482)'
      },
      {
        userName: 'System / Public',
        action: 'ONLINE_BOOKING',
        resource: 'Reservation',
        details: 'New online booking #GVH-10482 verified with payment confirmation via Chapa'
      },
      {
        userName: 'Dawit Kebede',
        action: 'CHARGE_ORDER_TO_ROOM',
        resource: 'RestaurantOrder',
        details: 'Charged restaurant order #ORD-881201 (ETB 3,150) to Room 304'
      }
    ]);
    await db().insert(notifications).values([
      {
        title: 'New Online Reservation Confirmed',
        message: 'Booking #GVH-50001 arrived from public booking engine for Room 207 (Deluxe King Suite).',
        type: 'NEW_ONLINE_BOOKING',
        targetRoles: ['HOTEL_MANAGER', 'RECEPTIONIST']
      },
      {
        title: 'VIP Diplomatic Arrival Today',
        message: 'H.E. Fatoumata Diallo in-house in Presidential Suite 407. Butler and limousine service active.',
        type: 'UPCOMING_ARRIVAL',
        targetRoles: ['HOTEL_MANAGER', 'RECEPTIONIST']
      },
      {
        title: 'Maintenance Ticket In-Progress',
        message: 'Room 308 AC repair in progress by Kassahun Girma. Room blocked from availability.',
        type: 'MAINTENANCE_ALERT',
        targetRoles: ['HOTEL_MANAGER', 'RECEPTIONIST', 'MAINTENANCE']
      }
    ]);
  });

const setup = async (): Promise<void> => {
  const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = process.env;
  if (!email || !password || password.length < 12) {
    console.error('[Setup] Put ADMIN_EMAIL and ADMIN_PASSWORD (at least 12 characters) in backend/.env first.');
    process.exitCode = 1;
    return;
  }
  await seed({ name: 'Administrator', email: email.trim().toLowerCase(), password, role: 'SUPER_ADMIN' });
  console.log(`[Setup] Done. Sign in as ${email} with the password from ADMIN_PASSWORD, then add the other staff.`);
};

const main = async (): Promise<void> => {
  if (process.argv.includes('--setup')) {
    await setup().catch((error) => {
      console.error('[Setup]', (error?.cause ?? error).message);
      process.exitCode = 1;
    });
    return pool.end();
  }
  const { hostname } = new URL(process.env.DATABASE_URL!);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname) && !process.argv.includes('--delete-everything')) {
    console.error(
      `[Seed] Stopped: the database is on ${hostname}, not on this computer. The seed deletes all bookings, guests and payments.\n` +
        'If you are sure, run it again with: npm run seed -- --delete-everything'
    );
    process.exitCode = 1;
  } else {
    try {
      await seed();
      console.log('[Seed] Done. Demo staff accounts:');
      for (const { role, email, password } of DEMO_STAFF) console.log(`  ${role?.padEnd(18)}${email.padEnd(36)}${password}`);
    } catch (error: any) {
      const reason = error?.cause ?? error;
      console.error(reason?.code === '42P01' ? '[Seed] The tables are missing. Please run "npm run db:migrate" first.' : reason);
      process.exitCode = 1;
    }
  }
  await pool.end();
};

main();
