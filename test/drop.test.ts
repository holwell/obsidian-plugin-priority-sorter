import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveDropSide } from "../src/ui/drop.ts";

describe("resolveDropSide", () => {
  it("普通文件按中线判定 before/after", () => {
    assert.equal(
      resolveDropSide({ y: 10, height: 24, targetIsFolder: false, isRootLevel: false }),
      "before",
    );
    assert.equal(
      resolveDropSide({ y: 12, height: 24, targetIsFolder: false, isRootLevel: false }),
      "after",
    );
  });

  it("子目录的文件夹：只有上下 6px 边缘给插入线，中部放行原生移入", () => {
    const base = { height: 24, targetIsFolder: true, isRootLevel: false };
    assert.equal(resolveDropSide({ ...base, y: 3 }), "before");
    assert.equal(resolveDropSide({ ...base, y: 12 }), null);
    assert.equal(resolveDropSide({ ...base, y: 21 }), "after");
  });

  it("子目录文件夹行很矮时边缘收窄到 1/4 高度", () => {
    const base = { height: 16, targetIsFolder: true, isRootLevel: false };
    assert.equal(resolveDropSide({ ...base, y: 4 }), "before");
    assert.equal(resolveDropSide({ ...base, y: 8 }), null);
    assert.equal(resolveDropSide({ ...base, y: 12 }), "after");
  });

  it("根目录条目全是文件夹，整行按中线判定同级插入线（最外层可排序）", () => {
    const base = { height: 24, targetIsFolder: true, isRootLevel: true };
    assert.equal(resolveDropSide({ ...base, y: 3 }), "before");
    assert.equal(resolveDropSide({ ...base, y: 12 }), "after");
    assert.equal(resolveDropSide({ ...base, y: 21 }), "after");
  });
});
