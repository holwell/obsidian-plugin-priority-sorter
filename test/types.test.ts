import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isPriorityType, readType } from "../src/priority/types.ts";

describe("isPriorityType", () => {
  it("白名单内的类型参与 priority 维护", () => {
    assert.equal(isPriorityType({ type: "note" }), true);
    assert.equal(isPriorityType({ type: "excalidraw" }), true);
  });

  it("大小写与空白不敏感", () => {
    assert.equal(isPriorityType({ type: " EXCALIDRAW " }), true);
    assert.equal(isPriorityType({ type: "Note" }), true);
  });

  it("未定型与白名单外的类型不参与", () => {
    assert.equal(isPriorityType({ type: "" }), false);
    assert.equal(isPriorityType(undefined), false);
    assert.equal(isPriorityType({ type: "card" }), false);
    assert.equal(isPriorityType({ type: "post" }), false);
  });

  it("readType 归一化", () => {
    assert.equal(readType({ type: " Note " }), "note");
    assert.equal(readType({}), "");
  });
});
