import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compareSortValues } from "../src/sort/compare.ts";

describe("compareSortValues", () => {
  it("priority 升序", () => {
    const a = { name: "a", priority: 2, ctime: 1 };
    const b = { name: "b", priority: 1, ctime: 2 };
    assert.equal(compareSortValues(a, b, "priority") > 0, true);
    assert.equal(compareSortValues(b, a, "priority") < 0, true);
  });

  it("缺 priority 排顶端", () => {
    const missing = { name: "new", priority: null, ctime: 1 };
    const first = { name: "first", priority: 1, ctime: 2 };
    assert.equal(compareSortValues(missing, first, "priority") < 0, true);
    assert.equal(compareSortValues(first, missing, "priority") > 0, true);
  });

  it("ctime 升序，缺值排顶端", () => {
    const missing = { name: "x", priority: 1, ctime: null };
    const old = { name: "y", priority: 1, ctime: 100 };
    assert.equal(compareSortValues(missing, old, "ctime") < 0, true);
  });

  it("同值按名称兜底（忽略大小写）", () => {
    const a = { name: "Alpha", priority: 1, ctime: 5 };
    const b = { name: "beta", priority: 1, ctime: 5 };
    assert.equal(compareSortValues(a, b, "priority") < 0, true);
  });
});
