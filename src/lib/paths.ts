/** 路径作用域判断（纯函数，不引用 Obsidian）。 */

function hasDotSegment(path: string): boolean {
  const normalized = path.replace(/\\/g, "/").replace(/^\/+/, "");
  return normalized
    .split("/")
    .some((segment) => segment !== "" && segment.startsWith("."));
}

/** 受管理的 .md 文件：非点目录、非点文件。 */
export function isManagedPath(path: string): boolean {
  const normalized = path.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized.toLowerCase().endsWith(".md")) return false;
  return !hasDotSegment(path);
}

/** 受管理的文件夹：只排除点目录，不要求 .md 后缀。 */
export function isManagedFolderPath(path: string): boolean {
  return !hasDotSegment(path);
}

/** 取父目录路径；vault 根返回 "/"。 */
export function parentPathOf(path: string): string {
  const normalized = path.replace(/\\/g, "/").replace(/\/+$/, "");
  const index = normalized.lastIndexOf("/");
  return index <= 0 ? "/" : normalized.slice(0, index);
}

/** 是否为跨层级移动（同一文件夹内改名不算）。 */
export function movedAcrossFolders(oldPath: string, newPath: string): boolean {
  return parentPathOf(oldPath) !== parentPathOf(newPath);
}
