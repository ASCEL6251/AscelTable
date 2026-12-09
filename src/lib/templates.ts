/** Starter menus for onboarding. Prices are in major currency units and get converted on import. */
export interface MenuTemplate { id: string; name: string; hint: string; categories: { name: string; station?: string; items: [name: string, price: number, diet?: string][] }[] }

export const menuTemplates: MenuTemplate[] = [
  {
    id: 'indian', name: 'Indian restaurant', hint: 'Starters, curries, breads, rice, drinks',
    categories: [
      { name: 'Starters', items: [['Paneer Tikka', 260, 'veg'], ['Veg Spring Roll', 180, 'veg'], ['Chicken 65', 280, 'nonveg'], ['Tandoori Chicken (Half)', 320, 'nonveg']] },
      { name: 'Main Course', items: [['Paneer Butter Masala', 290, 'veg'], ['Dal Makhani', 240, 'veg'], ['Butter Chicken', 340, 'nonveg'], ['Mutton Rogan Josh', 420, 'nonveg']] },
      { name: 'Breads', items: [['Tandoori Roti', 30, 'veg'], ['Butter Naan', 60, 'veg'], ['Garlic Naan', 80, 'veg']] },
      { name: 'Rice', items: [['Jeera Rice', 160, 'veg'], ['Veg Biryani', 240, 'veg'], ['Chicken Biryani', 300, 'nonveg']] },
      { name: 'Beverages', station: 'bar', items: [['Masala Chai', 40, 'veg'], ['Fresh Lime Soda', 80, 'veg'], ['Sweet Lassi', 90, 'veg'], ['Mineral Water', 20, 'veg']] },
    ],
  },
  {
    id: 'cafe', name: 'Café', hint: 'Coffee, tea, sandwiches, desserts',
    categories: [
      { name: 'Coffee', items: [['Espresso', 120, 'veg'], ['Cappuccino', 170, 'veg'], ['Café Latte', 180, 'veg'], ['Cold Coffee', 190, 'veg']] },
      { name: 'Tea', items: [['Masala Chai', 80, 'veg'], ['Green Tea', 110, 'veg'], ['Iced Tea', 150, 'veg']] },
      { name: 'Sandwiches', items: [['Grilled Veg Sandwich', 190, 'veg'], ['Chicken Club Sandwich', 260, 'nonveg'], ['Paneer Wrap', 220, 'veg']] },
      { name: 'Desserts', items: [['Chocolate Brownie', 160, 'egg'], ['Blueberry Cheesecake', 240, 'egg']] },
    ],
  },
  {
    id: 'qsr', name: 'Quick service', hint: 'Burgers, pizza, fries, shakes',
    categories: [
      { name: 'Burgers', items: [['Classic Veg Burger', 120, 'veg'], ['Crispy Chicken Burger', 170, 'nonveg'], ['Double Cheese Burger', 210, 'nonveg']] },
      { name: 'Pizza', items: [['Margherita', 250, 'veg'], ['Farmhouse', 320, 'veg'], ['Pepperoni', 380, 'nonveg']] },
      { name: 'Sides', items: [['French Fries', 100, 'veg'], ['Peri Peri Fries', 130, 'veg'], ['Chicken Nuggets (6)', 160, 'nonveg']] },
      { name: 'Shakes', items: [['Chocolate Shake', 150, 'veg'], ['Strawberry Shake', 150, 'veg']] },
    ],
  },
];

export interface CountryPreset { code: string; name: string; currency: string; locale: string; timezone: string; tax: { label: string; rate: number; split: boolean; splitNames: [string, string]; mode: 'exclusive' | 'inclusive' }; taxIdLabel: string }

export const countries: CountryPreset[] = [
  { code: 'IN', name: 'India', currency: 'INR', locale: 'en-IN', timezone: 'Asia/Kolkata', tax: { label: 'GST', rate: 500, split: true, splitNames: ['CGST', 'SGST'], mode: 'exclusive' }, taxIdLabel: 'GSTIN' },
  { code: 'AE', name: 'United Arab Emirates', currency: 'AED', locale: 'en-AE', timezone: 'Asia/Dubai', tax: { label: 'VAT', rate: 500, split: false, splitNames: ['', ''], mode: 'inclusive' }, taxIdLabel: 'TRN' },
  { code: 'GB', name: 'United Kingdom', currency: 'GBP', locale: 'en-GB', timezone: 'Europe/London', tax: { label: 'VAT', rate: 2000, split: false, splitNames: ['', ''], mode: 'inclusive' }, taxIdLabel: 'VAT no.' },
  { code: 'US', name: 'United States', currency: 'USD', locale: 'en-US', timezone: 'America/New_York', tax: { label: 'Sales tax', rate: 800, split: false, splitNames: ['', ''], mode: 'exclusive' }, taxIdLabel: 'EIN' },
  { code: 'SG', name: 'Singapore', currency: 'SGD', locale: 'en-SG', timezone: 'Asia/Singapore', tax: { label: 'GST', rate: 900, split: false, splitNames: ['', ''], mode: 'exclusive' }, taxIdLabel: 'GST reg. no.' },
  { code: 'BD', name: 'Bangladesh', currency: 'BDT', locale: 'en-IN', timezone: 'Asia/Dhaka', tax: { label: 'VAT', rate: 1500, split: false, splitNames: ['', ''], mode: 'exclusive' }, taxIdLabel: 'BIN' },
  { code: 'NP', name: 'Nepal', currency: 'NPR', locale: 'en-IN', timezone: 'Asia/Kathmandu', tax: { label: 'VAT', rate: 1300, split: false, splitNames: ['', ''], mode: 'exclusive' }, taxIdLabel: 'PAN' },
  { code: 'AU', name: 'Australia', currency: 'AUD', locale: 'en-AU', timezone: 'Australia/Sydney', tax: { label: 'GST', rate: 1000, split: false, splitNames: ['', ''], mode: 'inclusive' }, taxIdLabel: 'ABN' },
];
