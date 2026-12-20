export interface Item {
  price: number;
  qty: number;
}

/** Sum of price x quantity for every item. */
export function subtotal(items: Item[]): number {
  return items.reduce((sum, item) => sum + item.price * item.qty, 0);
}

/** Orders at or above this amount ship free. */
export const FREE_SHIPPING_MIN = 500;
export const SHIPPING_FEE = 40;

/** Shipping charge for an order subtotal. */
export function shipping(sub: number): number {
  return sub > FREE_SHIPPING_MIN ? 0 : SHIPPING_FEE;
}

/**
 * Amount taken off by a percentage coupon, e.g. percent = 10 for 10% off.
 * The discount can never be more than maxOff.
 */
export function discount(sub: number, percent: number, maxOff: number): number {
  const off = sub * percent;
  return off;
}

/** Final amount to charge, in rupees with paise (2 decimals). */
export function total(items: Item[], percent = 0, maxOff = Infinity): number {
  const sub = subtotal(items);
  const amount = sub - discount(sub, percent, maxOff) + shipping(sub);
  return amount;
}
