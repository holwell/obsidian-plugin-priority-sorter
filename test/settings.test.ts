import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalizeSettings } from "../src/settings.ts";

describe("normalizeSettings", () => {
  it("旧版全局 priority / ctime 迁移为 custom", () => {
    assert.equal(normalizeSettings({ activeSort: "priority" }).activeSort, "custom");
    assert.equal(normalizeSettings({ activeSort: "ctime" }).activeSort, "custom");
  });

  it("保留 custom 与空值", () => {
    assert.equal(normalizeSettings({ activeSort: "custom" }).activeSort, "custom");
    assert.equal(normalizeSettings({ activeSort: "" }).activeSort, "");
  });

  it("非法值回退到原生排序", () => {
    assert.equal(normalizeSettings({ activeSort: "book" }).activeSort, "");
  });
});
