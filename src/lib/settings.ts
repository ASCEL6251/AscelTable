import type { ActorRole, RolePermissions, Settings, StaffRole } from './types';

const none: RolePermissions = {
  takeOrders: false, sendKot: false, markServed: false, moveTable: false,
  generateBill: false, settleBill: false, applyDiscount: false, voidItem: false, voidBill: false, reprintBill: false,
  markUnavailable: false, kitchenView: false, viewSales: false,
};
export const allPermissions: RolePermissions = Object.fromEntries(Object.keys(none).map((k) => [k, true])) as unknown as RolePermissions;

export const permissionLabels: Record<keyof RolePermissions, [string, string]> = {
  takeOrders: ['Take orders', 'Open tables and add items'],
  sendKot: ['Send to kitchen', 'Fire KOTs to the kitchen display'],
  markServed: ['Mark served', 'Confirm dishes reached the table'],
  moveTable: ['Move or merge tables', 'Shift a running order to another table'],
  generateBill: ['Generate bill', 'Print or show the bill to the guest'],
  settleBill: ['Settle payment', 'Record cash, card or UPI and close the table'],
  applyDiscount: ['Apply discount', 'Reduce the bill amount'],
  voidItem: ['Void items', 'Cancel items that were sent to the kitchen'],
  voidBill: ['Void bills', 'Cancel a generated bill'],
  reprintBill: ['Reprint bills', 'Print a settled bill again'],
  markUnavailable: ['Mark items sold out', 'Hide a dish when stock runs out'],
  kitchenView: ['Kitchen display', 'Open the kitchen ticket board'],
  viewSales: ['View today’s sales', 'See shift totals on this device'],
};

export const defaultSettings: Settings = {
  currency: 'INR', locale: 'en-IN', timezone: 'Asia/Kolkata',
  legalName: '', address: '', phone: '', email: '', taxId: '', taxIdLabel: 'GSTIN',
  businessType: 'restaurant',
  tax: { enabled: true, mode: 'exclusive', defaultRate: 500, split: true, splitNames: ['CGST', 'SGST'], label: 'GST' },
  serviceCharge: 0, roundOff: true, billFooter: 'Thank you for dining with us!', billHeader: '',
  bill: { template: 'thermal-80', staffPick: true, autoPrint: false, showGuestCount: false },
  paymentMethods: ['cash', 'upi', 'card'],
  features: { guestOrders: true, kitchenDisplay: true, cashierDesk: false, takeaway: true, delivery: false, askGuests: true, autoSendKot: false, pinEveryAction: false },
  permissions: {
    waiter: { ...none, takeOrders: true, sendKot: true, markServed: true, moveTable: true, generateBill: true, markUnavailable: false },
    cashier: { ...none, takeOrders: true, sendKot: true, markServed: true, moveTable: true, generateBill: true, settleBill: true, applyDiscount: true, reprintBill: true, viewSales: true },
    kitchen: { ...none, kitchenView: true, markUnavailable: true },
    manager: { ...allPermissions },
  },
  manager: { menu: true, floor: true, staff: true, reports: true, devices: false },
  kitchenStations: ['kitchen'],
  lockAfterMinutes: 0,
};

/** Fills gaps in stored settings with defaults so old workspaces keep working when new settings appear. */
export function normalizeSettings(raw: unknown): Settings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>;
  const perms = (s.permissions ?? {}) as Partial<Settings['permissions']>;
  return {
    ...defaultSettings, ...s,
    tax: { ...defaultSettings.tax, ...(s.tax ?? {}) },
    bill: { ...defaultSettings.bill, ...(s.bill ?? {}) },
    features: { ...defaultSettings.features, ...(s.features ?? {}) },
    manager: { ...defaultSettings.manager, ...(s.manager ?? {}) },
    permissions: {
      waiter: { ...defaultSettings.permissions.waiter, ...(perms.waiter ?? {}) },
      cashier: { ...defaultSettings.permissions.cashier, ...(perms.cashier ?? {}) },
      kitchen: { ...defaultSettings.permissions.kitchen, ...(perms.kitchen ?? {}) },
      manager: { ...defaultSettings.permissions.manager, ...(perms.manager ?? {}) },
    },
    paymentMethods: s.paymentMethods?.length ? s.paymentMethods : defaultSettings.paymentMethods,
    kitchenStations: s.kitchenStations?.length ? s.kitchenStations : defaultSettings.kitchenStations,
  };
}

export function can(settings: Settings, role: ActorRole, permission: keyof RolePermissions): boolean {
  if (role === 'owner') return true;
  if (role === 'cashier' && !settings.features.cashierDesk) return false;
  return settings.permissions[role as StaffRole]?.[permission] === true;
}

export const roleLabels: Record<ActorRole, string> = { owner: 'Owner', manager: 'Manager', waiter: 'Waiter', cashier: 'Cashier', kitchen: 'Chef / kitchen' };
