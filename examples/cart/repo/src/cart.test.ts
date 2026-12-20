import { describe, expect, it } from "vitest";
import { shipping, subtotal, total } from "./cart";

describe("subtotal", () => {
  it("adds price times quantity", () => {
    expect(subtotal([{ price: 100, qty: 2 }, { price: 50, qty: 1 }])).toBe(250);
  });
});

describe("shipping", () => {
  it("charges the fee below the free-shipping minimum", () => {
    expect(shipping(499)).toBe(40);
  });
});

describe("total", () => {
  it("adds shipping when there is no coupon", () => {
    expect(total([{ price: 100, qty: 1 }])).toBe(140);
  });
});
