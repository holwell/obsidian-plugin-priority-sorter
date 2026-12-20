/** 文件资源管理器自定义排序的比较逻辑（纯函数，不引用 Obsidian）。 */

export type SortMode = "priority" | "ctime";

export interface SortValue {
  name: string;
  /** priority 缺失 / 非法 → null，排顶端。 */
  priority: number | null;
  /** ctime 缺失 → null，排顶端。 */
  ctime: number | null;
}

function missing(value: number | null): boolean {
  return value === null || !Number.isFinite(value);
}

/**
 * 按当前模式比较两个条目。
 * 缺值一律排顶端；同值按名称（忽略大小写）兜底。
 */
export function compareSortValues(
  a: SortValue,
  b: SortValue,
  mode: SortMode,
): number {
  const av = mode === "priority" ? a.priority : a.ctime;
  const bv = mode === "priority" ? b.priority : b.ctime;
  if (missing(av) !== missing(bv)) return missing(av) ? -1 : 1;
  if (!missing(av) && !missing(bv) && av !== bv) {
    return (av as number) - (bv as number);
  }
  return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}
