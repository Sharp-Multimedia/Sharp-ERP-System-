import { Hammer, Pill, Shirt, Footprints, ShoppingBasket, Smartphone, Store, Package, type LucideIcon } from "lucide-react";

import { useAuth } from "@/features/auth/session";

/** Must match apps.tenancy.models.BusinessType. */
export const BUSINESS_TYPES = ["grocery", "supermarket", "clothing", "footwear", "mobile", "hardware", "medical", "other"] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const BUSINESS_TYPE_ICON: Record<BusinessType, LucideIcon> = {
  grocery: ShoppingBasket,
  supermarket: Store,
  clothing: Shirt,
  footwear: Footprints,
  mobile: Smartphone,
  hardware: Hammer,
  medical: Pill,
  other: Package,
};

/** Size / colour / design fields and the "create all sizes & colours" builder. */
export const usesVariants = (t?: string | null) => t === "clothing" || t === "footwear";
/** IMEI / serial number tracking and warranty. */
export const usesSerials = (t?: string | null) => t === "mobile";
/** Batch & expiry switched on by default for new products. */
export const usesExpiry = (t?: string | null) => t === "medical";

/** The signed-in business's type ("grocery" until known). */
export function useBusinessType(): BusinessType {
  const { session } = useAuth();
  return (session?.membership?.organization.business_type as BusinessType | undefined) ?? "grocery";
}
