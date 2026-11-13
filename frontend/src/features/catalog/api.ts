import { useQuery } from "@tanstack/react-query";

import { useSession } from "@/features/auth/session";
import { api } from "@/lib/api";
import type { Brand, Category, Product, TaxRate, Unit } from "@/types/api";

export function useUnits() {
  const session = useSession();
  return useQuery({ queryKey: session.key("units"), queryFn: () => api<Unit[]>("/units/"), staleTime: 300_000 });
}

export function useTaxRates() {
  const session = useSession();
  return useQuery({ queryKey: session.key("tax-rates"), queryFn: () => api<TaxRate[]>("/tax-rates/"), staleTime: 300_000 });
}

export function useCategories() {
  const session = useSession();
  return useQuery({ queryKey: session.key("categories"), queryFn: () => api<Category[]>("/categories/"), staleTime: 60_000 });
}

export function useBrands() {
  const session = useSession();
  return useQuery({ queryKey: session.key("brands"), queryFn: () => api<Brand[]>("/brands/"), staleTime: 60_000 });
}

/** Product name in the UI language, falling back to English. */
export function localName(p: Pick<Product, "name" | "translations">, lang: string) {
  return (lang === "mr" || lang === "hi" ? p.translations[lang] : undefined) || p.name;
}

/** Categories sorted by their full path, for pickers. */
export const sortedCategories = (cats: Category[] | undefined) =>
  [...(cats ?? [])].sort((a, b) => a.path.localeCompare(b.path));

export const DECIMAL_RE = /^\d+(\.\d{1,2})?$/;
export const QTY_RE = /^\d+(\.\d{1,3})?$/;
export const FACTOR_RE = /^\d+(\.\d{1,4})?$/;
