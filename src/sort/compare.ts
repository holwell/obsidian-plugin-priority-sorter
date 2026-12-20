/** 文件资源管理器自定义排序的比较逻辑（纯函数，不引用 Obsidian）。 */

export type SortMode = "priority" | "ctime";

export interface SortValue {
  name: string;
  /** priority / ctime 缺失或非法 → null。 */
  priority: number | null;
  ctime: number | null;
}

export interface SortContext {
  /** 是否根目录（vault 一层）。 */
  isRoot?: boolean;
}

function missing(value: number | null): boolean {
  return value === null || !Number.isFinite(value);
}

function byValue(
  a: SortValue,
  b: SortValue,
  mode: SortMode,
  missingFirst: boolean,
): number {
  const av = mode === "priority" ? a.priority : a.ctime;
  const bv = mode === "priority" ? b.priority : b.ctime;
  if (missing(av) !== missing(bv)) {
    return missingFirst === missing(av) ? -1 : 1;
  }
  if (!missing(av) && !missing(bv) && av !== bv) {
    return (av as number) - (bv as number);
  }
  return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}

/**
 * 比较两个条目。
 *
 * 子目录：缺值排顶端，同值按名称兜底。
 * 根目录例外：缺值的文件/文件夹排底部，避免临时内容抢占顶部注意力；
 * 不硬编码任何固定文件夹顺序，PARA/Meta 等文件夹也靠各自 README 的 priority 排序。
 */
export function compareSortValues(
  a: SortValue,
  b: SortValue,
  mode: SortMode,
  context: SortContext = {},
): number {
  return byValue(a, b, mode, !context.isRoot);
}
