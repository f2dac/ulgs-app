"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { PLANS, isPlanId, type PlanId } from "@/lib/plans";

export interface CartItem {
  planId: PlanId;
  quantity: number;
}

interface CartCtx {
  items: CartItem[];
  count: number;
  subtotal: number;
  add(planId: PlanId): void;
  setQuantity(planId: PlanId, q: number): void;
  remove(planId: PlanId): void;
  clear(): void;
  open: boolean;
  setOpen(v: boolean): void;
}

const Ctx = createContext<CartCtx | null>(null);
const KEY = "ulgs-cart-v1";

function load(): CartItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as CartItem[];
    return raw.filter((i) => isPlanId(i.planId) && Number.isInteger(i.quantity) && i.quantity > 0);
  } catch {
    return [];
  }
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => setItems(load()), []);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(items));
    } catch {
      /* private mode */
    }
  }, [items]);

  const add = useCallback((planId: PlanId) => {
    setItems((prev) => {
      const plan = PLANS[planId];
      // Only one Enterprise billing cadence per cart: picking one replaces the other.
      let next = plan.tier === "enterprise" ? prev.filter((i) => PLANS[i.planId].tier !== "enterprise") : [...prev];
      const found = next.find((i) => i.planId === planId);
      if (found) {
        next = next.map((i) =>
          i.planId === planId ? { ...i, quantity: plan.allowQuantity ? Math.min(10, i.quantity + 1) : 1 } : i,
        );
      } else next.push({ planId, quantity: 1 });
      return next;
    });
    setOpen(true);
  }, []);

  const value = useMemo<CartCtx>(
    () => ({
      items,
      count: items.reduce((n, i) => n + i.quantity, 0),
      subtotal: items.reduce((n, i) => n + PLANS[i.planId].amount * i.quantity, 0),
      add,
      setQuantity: (planId, q) =>
        setItems((prev) =>
          prev.map((i) =>
            i.planId === planId ? { ...i, quantity: PLANS[planId].allowQuantity ? Math.max(1, Math.min(10, q)) : 1 } : i,
          ),
        ),
      remove: (planId) => setItems((prev) => prev.filter((i) => i.planId !== planId)),
      clear: () => setItems([]),
      open,
      setOpen,
    }),
    [items, add, open],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useCart outside CartProvider");
  return v;
}
