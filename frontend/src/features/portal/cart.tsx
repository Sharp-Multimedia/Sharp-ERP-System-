import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import type { PortalProduct } from "./api";

export interface CartLine {
  product: PortalProduct;
  quantity: number;
}

interface CartApi {
  lines: CartLine[];
  count: number;
  total: number;
  /** bumps on every add, so the cart bar can play its "pop" */
  pulse: number;
  qtyOf: (id: string) => number;
  set: (product: PortalProduct, quantity: number) => void;
  add: (product: PortalProduct) => void;
  remove: (product: PortalProduct) => void;
  clear: () => void;
}

const CartContext = createContext<CartApi | null>(null);

/** Loose items (kg/litre) step by 0.5; packets by 1. */
export const stepFor = (p: PortalProduct) => (p.loose ? 0.5 : 1);

/** Cart kept on the phone (localStorage) so a refresh or a call doesn't lose it. */
export function CartProvider({ slug, children }: { slug: string; children: ReactNode }) {
  const key = `xspert-cart:${slug}`;
  const [lines, setLines] = useState<CartLine[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "[]") as CartLine[];
    } catch {
      return [];
    }
  });
  const [pulse, setPulse] = useState(0);

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(lines));
    } catch {
      /* storage full or blocked: cart still works for this visit */
    }
  }, [key, lines]);

  const set = useCallback((product: PortalProduct, quantity: number) => {
    const q = Math.max(0, Math.round(quantity * 1000) / 1000);
    setLines((ls) => {
      const rest = ls.filter((l) => l.product.id !== product.id);
      if (q === 0) return rest;
      const existing = ls.find((l) => l.product.id === product.id);
      return existing ? ls.map((l) => (l.product.id === product.id ? { ...l, quantity: q } : l)) : [...rest, { product, quantity: q }];
    });
  }, []);

  const api = useMemo<CartApi>(() => {
    const qtyOf = (id: string) => lines.find((l) => l.product.id === id)?.quantity ?? 0;
    return {
      lines,
      count: lines.length,
      total: lines.reduce((a, l) => a + l.quantity * Number(l.product.price), 0),
      pulse,
      qtyOf,
      set,
      add: (p) => {
        set(p, qtyOf(p.id) + stepFor(p));
        setPulse((n) => n + 1);
      },
      remove: (p) => set(p, qtyOf(p.id) - stepFor(p)),
      clear: () => setLines([]),
    };
  }, [lines, pulse, set]);

  return <CartContext.Provider value={api}>{children}</CartContext.Provider>;
}

export function useCart() {
  const c = useContext(CartContext);
  if (!c) throw new Error("useCart outside CartProvider");
  return c;
}
