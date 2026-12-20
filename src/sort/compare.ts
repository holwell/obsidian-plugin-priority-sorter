/** 文件资源管理器自定义排序的比较逻辑（纯函数，不引用 Obsidian）。 */

export type SortMode = "priority" | "ctime";

export interface SortValue {
  name: string;
  /** priority 缺失或非法 → null。 */
  priority: number | null;
  /** **文件系统**创建时间（TAbstractFile.stat.ctime），不是 frontmatter 的 ctime。 */
  createdAt: number | null;
}

export interface SortContext {
  /** 是否根目录（vault 一层）。 */
  isRoot?: boolean;
}

function missing(value: number | null): boolean {
  return value === null || !Number.isFinite(value);
}

/**
 * 比较两个条目。
 *
 * 有排序值：一律按数值升序，同值按名称兜底。
 *
 * 缺值（没有 priority / 无 README 的文件夹）：
 * - 子目录：排顶端，且**文件系统创建时间越新的越靠前**（createdAt 降序）；
 * - 根目录：排底部，且**文件系统创建时间越新的越靠后**（createdAt 升序），像逐节进站。
 *
 * 不硬编码任何固定文件夹顺序；PARA/Meta 文件夹也靠各自 README 的 priority 排序。
 */
export function compareSortValues(
  a: SortValue,
  b: SortValue,
  mode: SortMode,
  context: SortContext = {},
): number {
  const av = mode === "priority" ? a.priority : a.createdAt;
  const bv = mode === "priority" ? b.priority : b.createdAt;
  const aMissing = missing(av);
  const bMissing = missing(bv);
  const isRoot = context.isRoot === true;

  if (aMissing !== bMissing) {
    return isRoot === aMissing ? 1 : -1;
  }

  if (aMissing && bMissing) {
    // 两个都缺值：按文件系统创建时间排；子目录新的在前（降序），根目录新的在后（升序）。
    const ac = a.createdAt;
    const bc = b.createdAt;
    if (missing(ac) !== missing(bc)) {
      return isRoot === missing(ac) ? 1 : -1;
    }
    if (!missing(ac) && !missing(bc) && ac !== bc) {
      return isRoot ? (ac as number) - (bc as number) : (bc as number) - (ac as number);
    }
    return byName(a, b);
  }

  if (av !== bv) {
    return (av as number) - (bv as number);
  }
  return byName(a, b);
}

function byName(a: SortValue, b: SortValue): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}
