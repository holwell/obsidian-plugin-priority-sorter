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
  /** 根目录固定置顶的文件夹（按给定顺序）。 */
  fixedNames?: readonly string[];
}

/** 根目录固定置顶的 6 个一级目录（PARA + Meta）。 */
export const ROOT_FIXED_FOLDERS = [
  "InBox",
  "Projects",
  "Areas",
  "Resources",
  "Archives",
  "Meta",
] as const;

function missing(value: number | null): boolean {
  return value === null || !Number.isFinite(value);
}

function byName(a: SortValue, b: SortValue): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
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
  return byName(a, b);
}

/**
 * 比较两个条目。
 *
 * 默认（子目录）：缺值排顶端，同值按名称兜底。
 * 根目录例外：PARA + Meta 六个固定文件夹按固定顺序置顶；
 * 其余缺值项（临时文件夹/文件）排底部，不抢顶部注意力。
 */
export function compareSortValues(
  a: SortValue,
  b: SortValue,
  mode: SortMode,
  context: SortContext = {},
): number {
  if (context.isRoot) {
    const fixed = context.fixedNames ?? ROOT_FIXED_FOLDERS;
    const ai = fixed.indexOf(a.name as (typeof fixed)[number]);
    const bi = fixed.indexOf(b.name as (typeof fixed)[number]);
    if (ai !== -1 || bi !== -1) {
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    }
    return byValue(a, b, mode, false);
  }
  return byValue(a, b, mode, true);
}
