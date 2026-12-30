/** Photos for dishes that have no picture of their own in the menu. */
const DISH_IMAGE_MAP: Record<string, string> = {
  'Special Doro Wat Deluxe': 'https://images.unsplash.com/photo-1541518763669-27fef04b14ea?auto=format&fit=crop&w=800&q=80',
  'Shekla Special Tibs': 'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=800&q=80',
  'Beyaynetu Royale (Vegan Platter)': 'https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=800&q=80',
  'Special Shiro Tegabino': 'https://images.unsplash.com/photo-1546833999-b9f581a1996d?auto=format&fit=crop&w=800&q=80',
  'Pan-Seared Nile Perch': 'https://images.unsplash.com/photo-1519708227418-c8fd9a32b7a2?auto=format&fit=crop&w=800&q=80',
  'Fettuccine Truffle Alfredo': 'https://images.unsplash.com/photo-1645112411341-6c4fd023714a?auto=format&fit=crop&w=800&q=80',
  'Grand View Club Sandwich': 'https://images.unsplash.com/photo-1528735602780-2552fd46c7af?auto=format&fit=crop&w=800&q=80',
  'Crispy Calamari & Tiger Prawns': 'https://images.unsplash.com/photo-1599488615731-7e5c2823ff28?auto=format&fit=crop&w=800&q=80',
  'Charcoal Grilled Ribeye (300g)': 'https://images.unsplash.com/photo-1558030006-450675393462?auto=format&fit=crop&w=800&q=80',
  'Herb-Crusted Lamb Rack': 'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=800&q=80',
  'Traditional Ethiopian Coffee Ceremony': 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?auto=format&fit=crop&w=800&q=80',
  'Warm Chocolate Lava Cake': 'https://images.unsplash.com/photo-1606313564200-e75d5e30476c?auto=format&fit=crop&w=800&q=80',
  'Tiramisu Della Casa': 'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?auto=format&fit=crop&w=800&q=80',
  'Rift Valley Cabernet Sauvignon (Bottle)': 'https://images.unsplash.com/photo-1510812431401-41d2bd2722f3?auto=format&fit=crop&w=800&q=80',
  'Acacia Sunset Cocktail': 'https://images.unsplash.com/photo-1514362545857-3bc16c4c7d1b?auto=format&fit=crop&w=800&q=80',
  'Fresh Mango & Avocado Sprizz': 'https://images.unsplash.com/photo-1553530666-ba11a7da3888?auto=format&fit=crop&w=800&q=80',
};

const CATEGORY_IMAGE_FALLBACKS: Record<string, string> = {
  'Traditional Ethiopian': 'https://images.unsplash.com/photo-1541518763669-27fef04b14ea?auto=format&fit=crop&w=800&q=80',
  'International Mains': 'https://images.unsplash.com/photo-1645112411341-6c4fd023714a?auto=format&fit=crop&w=800&q=80',
  'Prime Steaks & Grills': 'https://images.unsplash.com/photo-1558030006-450675393462?auto=format&fit=crop&w=800&q=80',
  'Specialty Coffee & Desserts': 'https://images.unsplash.com/photo-1606313564200-e75d5e30476c?auto=format&fit=crop&w=800&q=80',
  'Wines & Signature Cocktails': 'https://images.unsplash.com/photo-1514362545857-3bc16c4c7d1b?auto=format&fit=crop&w=800&q=80',
};

export const DEFAULT_DISH_IMAGE = 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=800&q=80';

export const dishImage = (dish: any): string => {
  if (dish.image) return dish.image;
  const name = (dish.name || '').toLowerCase();
  const match = Object.entries(DISH_IMAGE_MAP).find(([key]) => {
    const known = key.toLowerCase();
    return name && (name.includes(known) || known.includes(name));
  });
  return match?.[1] || CATEGORY_IMAGE_FALLBACKS[dish.category?.name] || DEFAULT_DISH_IMAGE;
};
