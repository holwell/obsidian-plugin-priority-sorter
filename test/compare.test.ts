import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compareSortValues, parseSortMode } from "../src/sort/compare.ts";

describe("compareSortValues", () => {
  it("priority 升序", () => {
    const a = { name: "a", priority: 2, createdAt: 1 };
    const b = { name: "b", priority: 1, createdAt: 2 };
    assert.equal(compareSortValues(a, b, "priority") > 0, true);
    assert.equal(compareSortValues(b, a, "priority") < 0, true);
  });

  it("缺 priority 排顶端", () => {
    const missing = { name: "new", priority: null, createdAt: 1 };
    const first = { name: "first", priority: 1, createdAt: 2 };
    assert.equal(compareSortValues(missing, first, "priority") < 0, true);
    assert.equal(compareSortValues(first, missing, "priority") > 0, true);
  });

  it("文件系统创建时间升序，缺值排顶端", () => {
    const missing = { name: "x", priority: 1, createdAt: null };
    const old = { name: "y", priority: 1, createdAt: 100 };
    assert.equal(compareSortValues(missing, old, "ctime") < 0, true);
  });

  it("同值按名称兜底（忽略大小写）", () => {
    const a = { name: "Alpha", priority: 1, createdAt: 5 };
    const b = { name: "beta", priority: 1, createdAt: 5 };
    assert.equal(compareSortValues(a, b, "priority") < 0, true);
  });

  it("name 模式只按名称，忽略 priority 与创建时间", () => {
    const a = { name: "Alpha", priority: 9, createdAt: 1 };
    const b = { name: "beta", priority: 1, createdAt: 999 };
    assert.equal(compareSortValues(a, b, "name") < 0, true);
    assert.equal(compareSortValues(b, a, "name") > 0, true);
  });
});

describe("parseSortMode", () => {
  it("识别三种合法值并归一化大小写与空白", () => {
    assert.equal(parseSortMode("priority"), "priority");
    assert.equal(parseSortMode(" Name "), "name");
    assert.equal(parseSortMode("CTIME"), "ctime");
  });

  it("缺失或非法值返回 null，交给原生排序", () => {
    assert.equal(parseSortMode(undefined), null);
    assert.equal(parseSortMode(""), null);
    assert.equal(parseSortMode(true), null);
    assert.equal(parseSortMode("book"), null);
  });
});

describe("根目录例外", () => {
  const temp = { name: "tmp", priority: null, createdAt: null };
  const numbered = { name: "note.md", priority: 1, createdAt: 10 };

  it("根目录缺值项排底部", () => {
    assert.equal(
      compareSortValues(temp, numbered, "priority", { isRoot: true }) > 0,
      true,
    );
  });

  it("根目录有 priority 的项仍按数值升序", () => {
    const second = { name: "b.md", priority: 2, createdAt: 5 };
    assert.equal(
      compareSortValues(second, numbered, "priority", { isRoot: true }) > 0,
      true,
    );
  });

  it("非根目录仍保持缺值排顶端", () => {
    assert.equal(compareSortValues(temp, numbered, "priority") < 0, true);
  });

  it("根目录缺值之间按 文件系统创建时间升序：最新创建的在最底部", () => {
    const older = { name: "old", priority: null, createdAt: 100 };
    const newer = { name: "new", priority: null, createdAt: 200 };
    assert.equal(
      compareSortValues(newer, older, "priority", { isRoot: true }) > 0,
      true,
    );
  });

  it("子目录缺值之间按 文件系统创建时间降序：最新创建的在最顶部", () => {
    const older = { name: "old", priority: null, createdAt: 100 };
    const newer = { name: "new", priority: null, createdAt: 200 };
    assert.equal(compareSortValues(newer, older, "priority") < 0, true);
  });
});
