export type UUID = string;

export interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export type Language = "en" | "mr" | "hi";

export interface User {
  id: UUID;
  email: string;
  full_name: string;
  phone: string;
  preferred_language: Language;
  is_platform_admin: boolean;
}

export interface MembershipStore {
  id: UUID;
  name: string;
  code: string;
  permissions: string[];
}

/** Plan / trial status sent with every membership, for the app-shell trial banner. */
export interface SubscriptionSummary {
  status: "trialing" | "active" | "past_due" | "cancelled";
  plan: string;
  trial_ends_at: string | null;
  trial_days: number;
  /** Whole days left (rounded up); 0 once ended; null when not trialing. */
  trial_days_left: number | null;
  trial_expired: boolean;
}

export interface MembershipSummary {
  id: UUID;
  organization: { id: UUID; name: string; slug: string; business_type?: string; subscription?: SubscriptionSummary | null };
  role: { id: UUID; code: string; name: string };
  all_stores: boolean;
  permissions: string[];
  stores: MembershipStore[];
  /** Counters this user bills on (counter login); empty for owners/managers */
  counters?: { id: UUID; code: string; name: string; store: UUID }[];
}

export interface Me {
  user: User;
  memberships: MembershipSummary[];
}

export interface Subscription {
  status: "trialing" | "active" | "past_due" | "cancelled";
  trial_ends_at: string | null;
  current_period_end: string | null;
  plan: {
    code: string;
    name: string;
    max_stores: number | null;
    max_users: number | null;
    max_devices: number | null;
  };
}

export interface Organization {
  id: UUID;
  name: string;
  slug: string;
  legal_name: string;
  gstin: string;
  email: string;
  phone: string;
  address: string;
  state_code: string;
  default_language: Language;
  currency: string;
  timezone: string;
  business_type: string;
  created_at: string;
  subscription: Subscription | null;
  usage: { stores: number; users: number; devices: number };
}

export type StoreType = "kirana" | "supermarket" | "hypermarket" | "warehouse";

export interface BillingCounter {
  id: UUID;
  store: UUID;
  code: string;
  name: string;
  is_active: boolean;
  /** Counter login: POS opens on this counter for this user */
  assigned_user: UUID | null;
  assigned_user_name: string;
  assigned_user_email: string;
  created_at: string;
}

export interface Store {
  id: UUID;
  name: string;
  code: string;
  store_type: StoreType;
  gstin: string;
  phone: string;
  email: string;
  address_line1: string;
  address_line2: string;
  city: string;
  state: string;
  state_code: string;
  pincode: string;
  is_active: boolean;
  allow_negative_stock: boolean;
  block_expired_sales: boolean;
  near_expiry_days: number;
  receipt_width: 58 | 80;
  receipt_footer: string;
  counters: BillingCounter[];
  created_at: string;
}

export type StoreInput = Partial<Omit<Store, "id" | "counters" | "created_at">> & {
  initial_counters?: { code: string; name: string }[];
};

export interface Role {
  id: UUID;
  code: string;
  name: string;
  description: string;
  permissions: string[];
  is_system: boolean;
  is_owner: boolean;
  member_count: number;
}

export interface PermissionGroup {
  group: string;
  permissions: string[];
}

export interface Member {
  id: UUID;
  email: string;
  full_name: string;
  phone: string;
  role: UUID;
  role_name: string;
  all_stores: boolean;
  is_active: boolean;
  store_access: { store: UUID; store_name: string; role: UUID | null }[];
  created_at: string;
}

export interface Device {
  id: UUID;
  identifier: UUID;
  name: string;
  store: UUID;
  store_name: string;
  counter: UUID | null;
  counter_code: string | null;
  status: "active" | "revoked";
  user_agent: string;
  registered_by_name: string | null;
  last_seen_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface AuditEntry {
  id: UUID;
  created_at: string;
  action: string;
  entity_type: string;
  entity_id: string;
  summary: string;
  changes: Record<string, unknown>;
  actor: UUID | null;
  actor_name: string | null;
  actor_email: string | null;
  store: UUID | null;
  store_name: string | null;
  ip_address: string | null;
  request_id: string;
}

export interface UserSession {
  id: UUID;
  ip_address: string | null;
  user_agent: string;
  created_at: string;
  last_seen_at: string;
  is_current: boolean;
}

// ------------------------------------------------------------------ catalogue

export interface Unit {
  id: UUID;
  code: string;
  name: string;
  dimension: "count" | "weight" | "volume" | "length";
  allow_fraction: boolean;
  is_active: boolean;
}

export interface TaxRate {
  id: UUID;
  name: string;
  rate: string;
  cess_rate: string;
  is_active: boolean;
}

export interface Category {
  id: UUID;
  name: string;
  parent: UUID | null;
  path: string;
  is_active: boolean;
  product_count: number;
}

export interface Brand {
  id: UUID;
  name: string;
  is_active: boolean;
}

export type ProductStatus = "active" | "inactive" | "discontinued";

export interface Product {
  id: UUID;
  sku: string;
  name: string;
  translations: Partial<Record<"mr" | "hi", string>>;
  category: UUID | null;
  category_name: string | null;
  brand: UUID | null;
  brand_name: string | null;
  base_unit: UUID;
  base_unit_code: string;
  tax_rate: UUID;
  tax_rate_value: string;
  hsn_code: string;
  mrp: string;
  selling_price: string;
  /** null when the viewer may not see cost prices */
  purchase_price: string | null;
  price_includes_tax: boolean;
  track_batches: boolean;
  track_expiry: boolean;
  track_serials: boolean;
  warranty_months: number;
  size: string;
  color: string;
  design_code: string;
  min_stock: string;
  max_stock: string;
  status: ProductStatus;
  image: string | null;
  description: string;
  barcodes: { barcode: string; unit: UUID | null; unit_code: string | null }[];
  conversions: { unit: UUID; unit_code: string; factor: string; selling_price: string | null }[];
  created_at: string;
  updated_at: string;
}

export interface PriceHistoryEntry {
  id: number;
  field: "mrp" | "selling_price" | "purchase_price";
  old_value: string | null;
  new_value: string | null;
  store: UUID | null;
  store_name: string | null;
  changed_by_name: string | null;
  source: string;
  created_at: string;
}

export interface StoreProductSettings {
  store: UUID;
  selling_price: string | null;
  min_stock: string | null;
  max_stock: string | null;
  is_available: boolean;
}

export interface ImportResult {
  rows: number;
  created: number;
  updated: number;
  applied: boolean;
  errors: { row: number; field: string; message: string }[];
}

// ------------------------------------------------------------------ inventory

export interface ProductBrief {
  id: UUID;
  sku: string;
  name: string;
  translations: Partial<Record<"mr" | "hi", string>>;
  base_unit_code: string;
  track_batches: boolean;
  track_expiry: boolean;
  track_serials?: boolean;
}

export type Bucket = "sellable" | "quarantine" | "damaged";

export interface StockRow {
  product: ProductBrief;
  sellable: string;
  quarantine: string;
  damaged: string;
  min_stock: string;
  max_stock: string;
  stock_value: string | null;
  status: "ok" | "low" | "out";
}

export interface BatchBalance {
  id: UUID;
  product: ProductBrief;
  store: UUID;
  store_name: string;
  batch: UUID;
  batch_no: string;
  expiry_date: string | null;
  mfg_date: string | null;
  received_at: string;
  bucket: Bucket;
  quantity: string;
  cost_price: string | null;
  mrp: string;
}

export interface Movement {
  id: UUID;
  created_at: string;
  product: ProductBrief;
  store: UUID;
  store_name: string;
  batch: UUID;
  batch_no: string;
  bucket: Bucket;
  movement_type: string;
  quantity: string;
  balance_after: string;
  unit_cost: string | null;
  source_type: string;
  source_id: string;
  reason: string;
  actor_name: string | null;
}

export type AdjustmentKind = "opening" | "increase" | "decrease" | "damage" | "quarantine" | "release" | "write_off" | "expiry";

export interface Adjustment {
  id: UUID;
  number: string;
  store: UUID;
  store_name: string;
  kind: AdjustmentKind;
  reason: string;
  created_by_name: string | null;
  created_at: string;
  lines: { id: UUID; product: ProductBrief; batch: UUID; batch_no: string; expiry_date: string | null; quantity: string; unit_cost: string }[];
}

export interface StockCount {
  id: UUID;
  number: string;
  store: UUID;
  store_name: string;
  status: "draft" | "submitted" | "approved" | "rejected";
  note: string;
  created_by_name: string | null;
  created_at: string;
  submitted_by_name: string | null;
  submitted_at: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string;
  line_count: number;
  lines: {
    id: UUID;
    product: ProductBrief;
    batch: UUID;
    batch_no: string;
    expiry_date: string | null;
    system_quantity: string;
    counted_quantity: string | null;
    variance: string | null;
  }[];
}

export interface Transfer {
  id: UUID;
  number: string;
  from_store: UUID;
  from_store_name: string;
  to_store: UUID;
  to_store_name: string;
  status: "draft" | "dispatched" | "received" | "cancelled";
  note: string;
  created_by_name: string | null;
  created_at: string;
  dispatched_at: string | null;
  received_at: string | null;
  lines: { id: UUID; product: ProductBrief; batch: UUID; batch_no: string; expiry_date: string | null; quantity: string }[];
}

export interface InventoryAlerts {
  low_stock_count: number;
  near_expiry_count: number;
  expired_count: number;
  low_stock: StockRow[];
  near_expiry: BatchBalance[];
  expired: BatchBalance[];
}

// ------------------------------------------------------------------ purchasing

export interface Supplier {
  id: UUID;
  name: string;
  code: string;
  contact_person: string;
  phone: string;
  email: string;
  gstin: string;
  state_code: string;
  address: string;
  payment_terms_days: number;
  opening_balance: string;
  is_active: boolean;
  notes: string;
  balance: string | null;
  created_at: string;
}

export interface LedgerEntry {
  id: number;
  kind: string;
  amount: string;
  source_id: string;
  description: string;
  created_at: string;
}

export type POStatus = "draft" | "pending_approval" | "approved" | "partially_received" | "received" | "closed" | "cancelled";

export interface PurchaseOrderItem {
  id: UUID;
  product: ProductBrief;
  unit: UUID;
  unit_code: string;
  factor: string;
  quantity: string;
  unit_cost: string;
  tax_rate: string;
  ordered_base_quantity: string;
  received_base_quantity: string;
  invoiced_base_quantity: string;
  pending_base_quantity: string;
}

export interface PurchaseOrder {
  id: UUID;
  number: string;
  status: POStatus;
  store: UUID;
  store_name: string;
  supplier: UUID;
  supplier_name: string;
  order_date: string;
  expected_date: string | null;
  notes: string;
  subtotal: string;
  tax_total: string;
  total: string;
  created_by_name: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  created_at: string;
  items: PurchaseOrderItem[];
}

export interface GoodsReceiptItem {
  id: UUID;
  po_item: UUID | null;
  product: ProductBrief;
  unit: UUID;
  unit_code: string;
  factor: string;
  quantity: string;
  free_quantity: string;
  base_quantity: string;
  unit_cost: string;
  discount_amount: string;
  tax_rate: string;
  taxable_amount: string;
  tax_amount: string;
  batch_no: string;
  mfg_date: string | null;
  expiry_date: string | null;
  mrp: string | null;
  batch: UUID | null;
  invoiced_base_quantity: string;
}

export interface GoodsReceipt {
  id: UUID;
  number: string;
  status: "draft" | "posted";
  store: UUID;
  store_name: string;
  supplier: UUID;
  supplier_name: string;
  purchase_order: UUID | null;
  purchase_order_number: string | null;
  received_date: string;
  supplier_reference: string;
  notes: string;
  subtotal: string;
  tax_total: string;
  total: string;
  created_by_name: string | null;
  posted_by_name: string | null;
  posted_at: string | null;
  created_at: string;
  items: GoodsReceiptItem[];
}

export interface UninvoicedItem {
  id: UUID;
  receipt: UUID;
  receipt_number: string;
  received_date: string;
  product: ProductBrief;
  billable_base_quantity: string;
  base_unit_cost: string;
  tax_rate: string;
}

export interface SupplierInvoice {
  id: UUID;
  supplier: UUID;
  supplier_name: string;
  store: UUID;
  store_name: string;
  invoice_number: string;
  invoice_date: string;
  due_date: string | null;
  subtotal: string;
  tax_total: string;
  round_off: string;
  total: string;
  paid_amount: string;
  balance_due: string;
  status: "unpaid" | "partial" | "paid";
  notes: string;
  created_at: string;
  items: { id: UUID; receipt_item: UUID; receipt_number: string; product: ProductBrief; base_quantity: string; unit_cost: string; tax_rate: string; taxable_amount: string; tax_amount: string }[];
}

export interface SupplierPayment {
  id: UUID;
  supplier: UUID;
  supplier_name: string;
  invoice: UUID | null;
  invoice_number: string | null;
  amount: string;
  method: "cash" | "bank_transfer" | "upi" | "cheque" | "other";
  reference: string;
  paid_on: string;
  notes: string;
  created_at: string;
}

export interface PurchaseReturn {
  id: UUID;
  number: string;
  store: UUID;
  store_name: string;
  supplier: UUID;
  supplier_name: string;
  reason: string;
  total: string;
  created_at: string;
  items: { id: UUID; product: ProductBrief; batch: UUID; batch_no: string; bucket: Bucket; base_quantity: string; unit_cost: string; tax_rate: string; amount: string }[];
}

export interface ReorderRow {
  product: ProductBrief;
  on_hand: string;
  min_stock: string;
  max_stock: string;
  suggested_quantity: string;
  last_supplier: { id: UUID; name: string } | null;
  last_unit_cost: string;
}

// ------------------------------------------------------------------ sales & pos

export interface CashierShift {
  id: UUID;
  store: UUID;
  store_name: string;
  counter: UUID;
  counter_code: string;
  counter_name: string;
  cashier: UUID;
  cashier_name: string;
  cashier_email: string;
  status: "open" | "closed";
  opened_at: string;
  opening_cash: string;
  closed_at: string | null;
  counted_cash: string | null;
  expected_cash: string | null;
  variance: string | null;
  closing_note: string;
  summary: Record<string, string>;
}

export interface POSInvoiceItem {
  id: UUID;
  line_no: number;
  product: UUID;
  product_name: string;
  sku: string;
  hsn_code: string;
  unit: UUID;
  unit_code: string;
  factor: string;
  quantity: string;
  unit_price: string;
  mrp: string;
  line_discount: string;
  taxable_amount: string;
  tax_rate: string;
  cgst: string;
  sgst: string;
  igst: string;
  line_total: string;
  serial_numbers?: string[];
  warranty_months?: number;
}

export interface POSPayment {
  id: UUID;
  method: "cash" | "upi" | "card" | "other";
  amount: string;
  status: "pending" | "confirmed" | "failed" | "refunded";
  reference: string;
  created_at: string;
}

export interface POSInvoice {
  id: UUID;
  number: string;
  /** Bill edits: this bill corrects `revised_from`; `revised_to` is the bill that replaced this one */
  revised_from: UUID | null;
  revised_from_number: string;
  revised_to: { id: UUID; number: string } | null;
  cancel_reason: string;
  client_uuid: string;
  status: "completed" | "cancelled";
  payment_status: "paid" | "pending" | "partial" | "credit";
  billed_at: string;
  store: UUID;
  store_name: string;
  store_code: string;
  counter: UUID;
  counter_code: string;
  shift: UUID;
  cashier: UUID;
  cashier_name: string;
  customer: UUID | null;
  customer_name: string;
  customer_phone: string;
  items_total: string;
  discount_total: string;
  bill_discount: string;
  taxable_total: string;
  cgst_total: string;
  sgst_total: string;
  igst_total: string;
  cess_total: string;
  round_off: string;
  grand_total: string;
  paid_total: string;
  /** Digital payments awaiting confirmation */
  pending_total: string;
  /** Unpaid part put on the customer's account */
  credit_total: string;
  cash_tendered: string;
  change_given: string;
  notes: string;
  items: POSInvoiceItem[];
  payments: POSPayment[];
}

export interface Customer {
  id: UUID;
  name: string;
  phone: string;
  email: string;
  address: string;
  gstin: string;
  state_code: string;
  preferred_language: string;
  credit_allowed: boolean;
  consent_whatsapp?: boolean;
  credit_limit: string;
  loyalty_points: string;
  balance: string;
  /** Completed bills only */
  bills: number;
  total_spent: string;
  last_visit: string | null;
  is_active: boolean;
  created_at: string;
}
