import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { pinReadmeFirst } from "../src/sort/pin.ts";

describe("pinReadmeFirst", () => {
  it("README.md 固定在最前，其余保持原顺序", () => {
    const out = pinReadmeFirst([
      { name: "b.md" },
      { name: "README.md" },
      { name: "a.md" },
    ]);
    assert.deepEqual(
      out.map((item) => item.name),
      ["README.md", "b.md", "a.md"],
    );
  });

  it("没有 README 时原样返回新数组", () => {
    const input = [{ name: "a.md" }, { name: "b.md" }];
    const out = pinReadmeFirst(input);
    assert.deepEqual(out, input);
    assert.notEqual(out, input);
  });
});
