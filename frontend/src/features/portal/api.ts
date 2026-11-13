import { useQuery } from "@tanstack/react-query";
import { createContext, useContext } from "react";

import { api, type RequestOptions } from "@/lib/api";

/** All customer-app calls go to /api/v1/portal/<shop-slug>/… and are authorised by the shopper's session only. */
export const PortalContext = createContext<{ slug: string }>({ slug: "" });
export const usePortal = () => useContext(PortalContext);

export function usePortalApi() {
  const { slug } = usePortal();
  // storeId: null drops any staff X-Store header if a staff member is also signed in on this browser
  return <T,>(path: string, opts: RequestOptions = {}) => api<T>(`/portal/${slug}${path}`, { storeId: null, ...opts });
}

export const pkey = (slug: string, ...parts: unknown[]) => ["portal", slug, ...parts];

export interface Shop {
  name: string;
  slug: string;
  phone: string;
  signed_in: boolean;
  stores: { id: string; name: string; phone: string; address: string }[];
}

export interface Me {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  loyalty_points: string;
  balance: string;
  bills: number;
  total_spent: string;
  member_since: string;
  must_change_password: boolean;
  shop: { name: string; slug: string };
}

export interface BillRow {
  id: string;
  number: string;
  billed_at: string;
  status: "completed" | "cancelled";
  store: string;
  grand_total: string;
  credit_total: string;
  items_count: number;
  payment_status: string;
}

export interface BillDetail extends BillRow {
  taxable_total: string;
  gst: string;
  discount_total: string;
  round_off: string;
  paid_total: string;
  payments: string[];
  items: { name: string; quantity: string; unit: string; rate: string; amount: string }[];
}

export interface PortalProduct {
  id: string;
  name: string;
  names: Record<string, string>;
  category: string;
  unit: string;
  loose: boolean;
  price: string;
  mrp: string;
  image: string | null;
  in_stock: boolean;
}

export type OrderStatus = "placed" | "confirmed" | "ready" | "out_for_delivery" | "completed" | "cancelled";

export interface OrderRow {
  id: string;
  number: string;
  status: OrderStatus;
  fulfilment: "pickup" | "delivery";
  store: string;
  total: string;
  created_at: string;
  items_count: number;
  history: { status: OrderStatus; at: string; by: string }[];
  invoice: string | null;
}

export interface OrderDetail extends OrderRow {
  address: string;
  note: string;
  cancel_reason: string;
  items: { product: string; name: string; unit: string; quantity: string; rate: string; amount: string }[];
}

export function useShop() {
  const { slug } = usePortal();
  const papi = usePortalApi();
  return useQuery({ queryKey: pkey(slug, "shop"), queryFn: () => papi<Shop>("/shop/"), staleTime: 300_000 });
}

export function useMe() {
  const { slug } = usePortal();
  const papi = usePortalApi();
  return useQuery({ queryKey: pkey(slug, "me"), queryFn: () => papi<Me>("/me/"), retry: false });
}

/** Product name in the shopper's language when the shop has it. */
export const pname = (p: { name: string; names?: Record<string, string> }, lang: string) => p.names?.[lang] || p.name;
