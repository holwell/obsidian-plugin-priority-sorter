import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isManagedFolderPath,
  isManagedPath,
  movedAcrossFolders,
  parentPathOf,
} from "../src/lib/paths.ts";

describe("isManagedFolderPath", () => {
  it("普通文件夹受管理，点目录不管理", () => {
    assert.equal(isManagedFolderPath("Resources/FsrsCards"), true);
    assert.equal(isManagedFolderPath(".obsidian/plugins"), false);
    assert.equal(isManagedFolderPath("/"), true);
  });
});

describe("parentPathOf", () => {
  it("取父目录路径，根返回 /", () => {
    assert.equal(parentPathOf("a.md"), "/");
    assert.equal(parentPathOf("Projects/x/README.md"), "Projects/x");
    assert.equal(parentPathOf("Projects/x"), "Projects");
  });
});

describe("isManagedPath", () => {
  it("仍然只收 .md", () => {
    assert.equal(isManagedPath("a.md"), true);
    assert.equal(isManagedPath("Projects"), false);
  });
});

describe("movedAcrossFolders", () => {
  it("跨层级移动为真，同级改名/重排为假", () => {
    assert.equal(movedAcrossFolders("A/x.md", "B/x.md"), true);
    assert.equal(movedAcrossFolders("A/x.md", "A/y.md"), false);
    assert.equal(movedAcrossFolders("A/x.md", "x.md"), true);
  });
});
