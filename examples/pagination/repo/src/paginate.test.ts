import { describe, expect, it } from "vitest";
import { countPages, describeRange, paginate } from "./paginate";

describe("paginate", () => {
  it("rejects a non-positive page size", () => {
    expect(() => paginate(10, 1, 0)).toThrow(RangeError);
  });

  it("starts the first page at item 1", () => {
    const p = paginate(100, 1, 10);
    expect(p.from).toBe(1);
    expect(p.to).toBe(10);
    expect(p.hasPrev).toBe(false);
  });
});

describe("countPages", () => {
  it("counts an exact multiple", () => {
    expect(countPages(100, 10)).toBe(10);
  });
});

describe("describeRange", () => {
  it("says when there are no results", () => {
    expect(describeRange(paginate(0, 1), 0)).toBe("No results");
  });
});
