import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  compareSortValues,
  parseCtimeValue,
  parseSortMode,
} from "../src/sort/compare.ts";

function v(
  name: string,
  priority: number | null = null,
  createdAt: number | null = null,
  ctime: number | null = null,
) {
  return { name, priority, createdAt, ctime };
}

describe("compareSortValues", () => {
  it("priority 升序", () => {
    const a = v("a", 2, 1);
    const b = v("b", 1, 2);
    assert.equal(compareSortValues(a, b, "priority") > 0, true);
    assert.equal(compareSortValues(b, a, "priority") < 0, true);
  });

  it("缺 priority 排顶端", () => {
    const missing = v("new", null, 1);
    const first = v("first", 1, 2);
    assert.equal(compareSortValues(missing, first, "priority") < 0, true);
    assert.equal(compareSortValues(first, missing, "priority") > 0, true);
  });

  it("同值按名称兜底（忽略大小写）", () => {
    const a = v("Alpha", 1, 5);
    const b = v("beta", 1, 5);
    assert.equal(compareSortValues(a, b, "priority") < 0, true);
  });

  it("name 模式只按名称，忽略 priority 与时间", () => {
    const a = v("Alpha", 9, 1);
    const b = v("beta", 1, 999);
    assert.equal(compareSortValues(a, b, "name") < 0, true);
    assert.equal(compareSortValues(b, a, "name") > 0, true);
  });

  it("name-reverse 按名称降序", () => {
    const a = v("Alpha");
    const b = v("beta");
    assert.equal(compareSortValues(a, b, "name-reverse") > 0, true);
    assert.equal(compareSortValues(b, a, "name-reverse") < 0, true);
  });

  it("ctime 按 frontmatter ctime 倒序：最新在最上面", () => {
    const newer = v("newer", null, null, 200);
    const older = v("older", null, null, 100);
    assert.equal(compareSortValues(newer, older, "ctime") < 0, true);
    assert.equal(compareSortValues(older, newer, "ctime") > 0, true);
  });

  it("ctime-reverse 按 frontmatter ctime 升序：最旧在最上面", () => {
    const newer = v("newer", null, null, 200);
    const older = v("older", null, null, 100);
    assert.equal(compareSortValues(older, newer, "ctime-reverse") < 0, true);
    assert.equal(compareSortValues(newer, older, "ctime-reverse") > 0, true);
  });

  it("ctime 缺值一律排底部（两个方向）", () => {
    const missing = v("x", null, null, null);
    const dated = v("y", null, null, 100);
    assert.equal(compareSortValues(missing, dated, "ctime") > 0, true);
    assert.equal(compareSortValues(missing, dated, "ctime-reverse") > 0, true);
  });

  it("ctime 相同时按名称兜底", () => {
    const a = v("Alpha", null, null, 100);
    const b = v("beta", null, null, 100);
    assert.equal(compareSortValues(a, b, "ctime") < 0, true);
  });

  it("ctime 模式不使用文件系统 createdAt", () => {
    const a = v("a", null, 999, 100);
    const b = v("b", null, 1, 200);
    assert.equal(compareSortValues(a, b, "ctime") > 0, true);
  });
});

describe("parseCtimeValue", () => {
  it("解析 Obsidian 无时区的本地时间字符串", () => {
    const t = parseCtimeValue("2026-12-16T16:20:00");
    assert.equal(t, new Date(2026, 11, 16, 16, 20, 0).getTime());
  });

  it("空值、非法值与布尔返回 null", () => {
    assert.equal(parseCtimeValue(undefined), null);
    assert.equal(parseCtimeValue(""), null);
    assert.equal(parseCtimeValue("not-a-date"), null);
    assert.equal(parseCtimeValue(true), null);
  });
});

describe("parseSortMode", () => {
  it("识别五种合法值并归一化大小写与空白", () => {
    assert.equal(parseSortMode("priority"), "priority");
    assert.equal(parseSortMode(" Name "), "name");
    assert.equal(parseSortMode("Name-Reverse"), "name-reverse");
    assert.equal(parseSortMode("CTIME"), "ctime");
    assert.equal(parseSortMode(" ctime-reverse "), "ctime-reverse");
  });

  it("缺失或非法值返回 null，交给原生排序", () => {
    assert.equal(parseSortMode(undefined), null);
    assert.equal(parseSortMode(""), null);
    assert.equal(parseSortMode(true), null);
    assert.equal(parseSortMode("book"), null);
    assert.equal(parseSortMode("priority-reverse"), null);
  });
});

describe("根目录例外", () => {
  const temp = v("tmp", null, null);
  const numbered = v("note.md", 1, 10);

  it("根目录缺值项排底部", () => {
    assert.equal(
      compareSortValues(temp, numbered, "priority", { isRoot: true }) > 0,
      true,
    );
  });

  it("根目录有 priority 的项仍按数值升序", () => {
    const second = v("b.md", 2, 5);
    assert.equal(
      compareSortValues(second, numbered, "priority", { isRoot: true }) > 0,
      true,
    );
  });

  it("非根目录仍保持缺值排顶端", () => {
    assert.equal(compareSortValues(temp, numbered, "priority") < 0, true);
  });

  it("根目录缺值之间按 文件系统创建时间升序：最新创建的在最底部", () => {
    const older = v("old", null, 100);
    const newer = v("new", null, 200);
    assert.equal(
      compareSortValues(newer, older, "priority", { isRoot: true }) > 0,
      true,
    );
  });

  it("子目录缺值之间按 文件系统创建时间降序：最新创建的在最顶部", () => {
    const older = v("old", null, 100);
    const newer = v("new", null, 200);
    assert.equal(compareSortValues(newer, older, "priority") < 0, true);
  });
});
