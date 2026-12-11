// Free dish photos bundled with AscelTable (Wikimedia Commons, CC0 / CC BY / CC BY-SA;
// credits at /menu/credits.html). Owners pick one for a dish in the menu editor.
export const DISH_PHOTOS: [slug: string, name: string][] = [
  ['paneer-tikka', 'Paneer Tikka'], ['veg-spring-roll', 'Veg Spring Roll'], ['chicken-65', 'Chicken 65'], ['tandoori-chicken', 'Tandoori Chicken'],
  ['paneer-butter-masala', 'Paneer Butter Masala'], ['dal-makhani', 'Dal Makhani'], ['butter-chicken', 'Butter Chicken'], ['mutton-rogan-josh', 'Mutton Rogan Josh'],
  ['tandoori-roti', 'Tandoori Roti'], ['butter-naan', 'Butter Naan'], ['garlic-naan', 'Garlic Naan'], ['jeera-rice', 'Jeera Rice'],
  ['veg-biryani', 'Veg Biryani'], ['chicken-biryani', 'Chicken Biryani'], ['masala-chai', 'Masala Chai'], ['fresh-lime-soda', 'Fresh Lime Soda'],
  ['sweet-lassi', 'Sweet Lassi'], ['mineral-water', 'Mineral Water'], ['espresso', 'Espresso'], ['cappuccino', 'Cappuccino'],
  ['cafe-latte', 'Café Latte'], ['cold-coffee', 'Cold Coffee'], ['green-tea', 'Green Tea'], ['iced-tea', 'Iced Tea'],
  ['grilled-veg-sandwich', 'Grilled Veg Sandwich'], ['chicken-club-sandwich', 'Chicken Club Sandwich'], ['paneer-wrap', 'Wrap'], ['chocolate-brownie', 'Chocolate Brownie'],
  ['blueberry-cheesecake', 'Blueberry Cheesecake'], ['classic-veg-burger', 'Veg Burger'], ['crispy-chicken-burger', 'Chicken Burger'], ['double-cheese-burger', 'Cheeseburger'],
  ['margherita', 'Margherita Pizza'], ['farmhouse', 'Veg Pizza'], ['pepperoni', 'Pepperoni Pizza'], ['french-fries', 'French Fries'],
  ['peri-peri-fries', 'Seasoned Fries'], ['chicken-nuggets', 'Chicken Nuggets'], ['chocolate-shake', 'Chocolate Shake'], ['strawberry-shake', 'Strawberry Shake'],
];

export const photoUrl = (slug: string) => `/menu/${slug}.webp`;
const slugOf = (name: string) => name.toLowerCase().replace(/\s*\(.*?\)/g, '').replace(/é/g, 'e').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** The bundled photo for a dish name, if there is one ("Tandoori Chicken (Half)" → tandoori-chicken). */
export function photoFor(name: string): string {
  const slug = slugOf(name);
  return DISH_PHOTOS.some(([s]) => s === slug) ? photoUrl(slug) : '';
}

const libraryPhoto = /^\/menu\/[a-z0-9-]+\.webp$/;
const uploadedPhoto = /^\/photos\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:webp|jpg)$/;

/**
 * A dish photo is either from the bundled library or one this restaurant uploaded (served from R2 on our
 * own origin). Both stay same-origin, so the site's CSP never has to allow outside images.
 */
export function validPhoto(url: string, restaurantId?: string, demo = false) {
  if (!url || libraryPhoto.test(url)) return true;
  // The demo keeps uploads in the browser only; they never reach the server.
  if (demo && /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(url)) return url.length < 1_500_000;
  const m = uploadedPhoto.exec(url);
  return !!m && (!restaurantId || m[1] === restaurantId);
}
