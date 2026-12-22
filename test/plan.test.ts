import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  planAppend,
  planFromOrder,
  planTopInsert,
  renumber,
  sortedByPriority,
} from "../src/priority/plan.ts";

describe("sortedByPriority", () => {
  it("缺值排顶端，其余按序号，同值按名称", () => {
    const out = sortedByPriority([
      { name: "c", priority: 2 },
      { name: "a", priority: null },
      { name: "b", priority: 1 },
    ]);
    assert.deepEqual(
      out.map((x) => x.name),
      ["a", "b", "c"],
    );
  });
});

describe("renumber", () => {
  it("连续编号 1..N", () => {
    const plan = renumber([
      { name: "c", priority: 9 },
      { name: "a", priority: 2 },
      { name: "b", priority: 5 },
    ]);
    assert.deepEqual([...plan.entries()], [
      ["a", 1],
      ["b", 2],
      ["c", 3],
    ]);
  });
});

describe("planTopInsert", () => {
  it("新条目取 1，已有整体后移一位", () => {
    const plan = planTopInsert(
      [
        { name: "a", priority: 1 },
        { name: "b", priority: 2 },
      ],
      "new",
    );
    assert.deepEqual([...plan.entries()], [
      ["new", 1],
      ["a", 2],
      ["b", 3],
    ]);
  });

  it("已有缺 priority 时也按当前顺序后移", () => {
    const plan = planTopInsert(
      [
        { name: "x", priority: null },
        { name: "a", priority: 1 },
      ],
      "new",
    );
    assert.deepEqual([...plan.entries()], [
      ["new", 1],
      ["x", 2],
      ["a", 3],
    ]);
  });
});

describe("planAppend", () => {
  it("追加到已有最大序号之后，且不改已有项", () => {
    const plan = planAppend(
      [
        { name: "a", priority: 1 },
        { name: "b", priority: 3 },
      ],
      "new",
    );
    assert.deepEqual([...plan.entries()], [["new", 4]]);
  });

  it("没有已有序号时从 1 开始", () => {
    const plan = planAppend([{ name: "x", priority: null }], "new");
    assert.deepEqual([...plan.entries()], [["new", 1]]);
  });
});

describe("planFromOrder", () => {
  it("缺 priority 的项也按插入顺序补全为连续序号", () => {
    const plan = planFromOrder(
      [
        { name: "a", priority: 1 },
        { name: "b", priority: null },
        { name: "c", priority: 3 },
      ],
      ["a", "b", "c"],
    );
    assert.deepEqual([...plan.entries()], [
      ["a", 1],
      ["b", 2],
      ["c", 3],
    ]);
  });

  it("按给定顺序编号，忽略未知名字", () => {
    const plan = planFromOrder(
      [
        { name: "a", priority: 1 },
        { name: "b", priority: 2 },
        { name: "c", priority: 3 },
      ],
      ["c", "x", "a", "b"],
    );
    assert.deepEqual([...plan.entries()], [
      ["c", 1],
      ["a", 2],
      ["b", 3],
    ]);
  });
});
