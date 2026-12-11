// Shared entity shapes. Money is integer minor units (paise/cents). Rates are basis points (500 = 5%).

export type StaffRole = 'waiter' | 'kitchen' | 'cashier' | 'manager';
export type ActorRole = StaffRole | 'owner';
export type DeviceMode = 'floor' | 'kitchen' | 'cashier' | 'any';

export interface Base { id: string; rev?: number; updated_at?: string; deleted?: boolean }

export interface Restaurant { id: string; name: string; slug: string; settings: Settings; onboarded: boolean; status: 'active' | 'suspended' | 'closed'; plan: string; owner_email?: string }
export interface Staff extends Base { name: string; role: StaffRole; pin_hash: string; color: string; active: boolean; sort: number }
export interface Area extends Base { name: string; position: number; width: number; depth: number; floor: string }
export const fixtureKinds = ['round', 'square', 'rectangle', 'booth', 'bar', 'wall', 'partition', 'entrance', 'exit', 'kitchen', 'counter', 'plant'] as const;
export type FixtureKind = typeof fixtureKinds[number];
export const tableKinds: FixtureKind[] = ['round', 'square', 'rectangle', 'booth', 'bar'];
export const isTableKind = (kind: string) => (tableKinds as string[]).includes(kind);
export interface Fixture extends Base { area_id: string; kind: FixtureKind; label: string; x: number; y: number; w: number; h: number; angle: number; seats: number; color: string }
export interface Category extends Base { name: string; position: number; station: string; color: string }
export interface ItemOption { id: string; group: string; name: string; price: number }
export interface Item extends Base { category_id: string; name: string; short_code: string; description: string; price: number; tax_rate: number; diet: '' | 'veg' | 'nonveg' | 'egg' | 'vegan'; available: boolean; options: ItemOption[]; position: number; station: string; image: string }

export type OrderStatus = 'open' | 'billing' | 'closed' | 'void';
export type OrderType = 'dine_in' | 'takeaway' | 'delivery';
export interface Order extends Base { number: string; table_id: string | null; table_label: string; type: OrderType; status: OrderStatus; guests: number; staff_id: string | null; staff_name: string; note: string; customer_name: string; customer_phone: string; opened_at: string; bill_requested_at: string | null; closed_at: string | null; device_id: string | null }
export const itemStages = ['pending', 'sent', 'preparing', 'ready', 'served'] as const;
export type ItemStatus = typeof itemStages[number] | 'void';
export interface OrderItem extends Base { order_id: string; item_id: string | null; name: string; qty: number; unit_price: number; tax_rate: number; options: { name: string; price: number }[]; note: string; status: ItemStatus; station: string; kot_id: string | null; added_at: string; sent_at: string | null; started_at: string | null; ready_at: string | null; served_at: string | null; void_reason: string; staff_id: string | null }
export interface Kot extends Base { order_id: string; number: string; table_label: string; staff_name: string; sent_at: string }
export interface BillLine { name: string; qty: number; unit_price: number; tax_rate: number; amount: number; options?: string }
export interface TaxLine { name: string; rate: number; amount: number }
export interface Payment { method: 'cash' | 'card' | 'upi' | 'other'; amount: number; ref?: string; at: string }
export type BillStatus = 'open' | 'paid' | 'void';
export interface Bill extends Base { order_id: string; number: string; status: BillStatus; table_label: string; customer_name: string; customer_phone: string; lines: BillLine[]; taxes: TaxLine[]; subtotal: number; discount: number; discount_reason: string; service_charge: number; tax: number; round_off: number; total: number; payments: Payment[]; issued_at: string; paid_at: string | null; created_by: string | null; created_by_name: string; settled_by_name: string; void_reason: string; printed: number; device_id: string | null }
export interface Member { id: string; email: string; name: string; role: 'owner' | 'manager'; status: 'invited' | 'active' | 'removed'; clerk_user_id: string | null }
export interface Device { id: string; name: string; mode: DeviceMode; series: string; last_seen_at: string | null; revoked_at: string | null; created_at: string }

export interface GuestLine { item_id: string; name: string; qty: number; unit_price: number; options: { name: string; price: number }[]; note: string }
export type GuestRequestKind = 'order' | 'call' | 'bill';
export interface GuestRequest extends Base { table_id: string | null; table_label: string; kind: GuestRequestKind; status: 'new' | 'accepted' | 'declined' | 'done'; lines: GuestLine[]; note: string; total: number; created_at: string; handled_by: string | null; handled_name: string; handled_at: string | null; order_id: string | null; item_ids: string[] }

export type Entity = 'staff' | 'area' | 'fixture' | 'category' | 'item' | 'order' | 'order_item' | 'kot' | 'bill' | 'guest_request' | 'audit';
export const entities: Entity[] = ['staff', 'area', 'fixture', 'category', 'item', 'order', 'order_item', 'kot', 'bill', 'guest_request', 'audit'];
export interface Op { op_id: string; entity: Entity; row: Record<string, unknown> & { id: string }; at: string }

// ---------------------------------------------------------------- settings

export interface RolePermissions {
  takeOrders: boolean; sendKot: boolean; markServed: boolean; moveTable: boolean;
  generateBill: boolean; settleBill: boolean; applyDiscount: boolean; voidItem: boolean; voidBill: boolean; reprintBill: boolean;
  markUnavailable: boolean; kitchenView: boolean; viewSales: boolean;
}
export interface ManagerPermissions { menu: boolean; floor: boolean; staff: boolean; reports: boolean; devices: boolean }
export interface Settings {
  currency: string; locale: string; timezone: string;
  legalName: string; address: string; phone: string; email: string; taxId: string; taxIdLabel: string;
  businessType: 'restaurant' | 'cafe' | 'bar' | 'qsr' | 'cloud_kitchen' | 'bakery';
  /** enabled=false: the business does not charge GST/VAT; bills carry no tax lines and prices are final. */
  tax: { enabled: boolean; mode: 'exclusive' | 'inclusive'; defaultRate: number; split: boolean; splitNames: [string, string]; label: string };
  serviceCharge: number; roundOff: boolean; billFooter: string; billHeader: string;
  /** Bill design (see lib/bill-templates). staffPick lets anyone who prints bills choose another design per bill. */
  bill: { template: string; staffPick: boolean; autoPrint: boolean; showGuestCount: boolean };
  paymentMethods: Payment['method'][];
  features: { guestOrders: boolean; kitchenDisplay: boolean; cashierDesk: boolean; takeaway: boolean; delivery: boolean; askGuests: boolean; autoSendKot: boolean; pinEveryAction: boolean };
  permissions: Record<StaffRole, RolePermissions>;
  manager: ManagerPermissions;
  kitchenStations: string[];
  lockAfterMinutes: number;
}

export interface Me { user: { id: string; email: string; name: string }; memberships: { restaurant_id: string; name: string; slug: string; role: 'owner' | 'manager'; onboarded: boolean; status: string }[]; staff?: StaffAccess[] }
export interface StaffAccess { restaurant_id: string; restaurant_name: string; staff_id: string; staff_name: string; role: StaffRole }
export interface DeviceSession { token: string; id: string; restaurant_id: string; name: string; mode: DeviceMode; series: string; restaurant_name: string; billSeq?: number; kotSeq?: number; orderSeq?: number }
