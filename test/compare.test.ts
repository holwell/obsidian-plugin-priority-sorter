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

describe("根目录例外", () => {
  const fixed = { name: "Meta", priority: null, ctime: null };
  const temp = { name: "tmp", priority: null, ctime: null };
  const numbered = { name: "note.md", priority: 1, ctime: 10 };

  it("固定文件夹按 PARA+Meta 顺序置顶", () => {
    assert.equal(
      compareSortValues(fixed, { name: "InBox", priority: null, ctime: null }, "priority", {
        isRoot: true,
      }) > 0,
      true,
    );
  });

  it("固定文件夹优先于有 priority 的文件", () => {
    assert.equal(
      compareSortValues(fixed, numbered, "priority", { isRoot: true }) < 0,
      true,
    );
  });

  it("根目录缺值项排底部", () => {
    assert.equal(
      compareSortValues(temp, numbered, "priority", { isRoot: true }) > 0,
      true,
    );
  });

  it("非根目录仍保持缺值排顶端", () => {
    assert.equal(compareSortValues(temp, numbered, "priority") < 0, true);
  });
});
