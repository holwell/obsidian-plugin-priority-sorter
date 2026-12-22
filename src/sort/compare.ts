/** 文件资源管理器自定义排序的比较逻辑（纯函数，不引用 Obsidian）。 */

/** 文件夹 README 中 `sort` 字段可声明的比较方式。 */
export type SortMode =
  | "priority"
  | "name"
  | "name-reverse"
  | "ctime"
  | "ctime-reverse";

export const SORT_MODES: readonly SortMode[] = [
  "priority",
  "name",
  "name-reverse",
  "ctime",
  "ctime-reverse",
];

/** 解析 README frontmatter 的 `sort`；缺失或非法返回 null（表示交给 Obsidian 原生排序）。 */
export function parseSortMode(raw: unknown): SortMode | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim().toLowerCase();
  return SORT_MODES.includes(value as SortMode) ? (value as SortMode) : null;
}

export interface SortValue {
  name: string;
  /** priority 缺失或非法 → null。 */
  priority: number | null;
  /** **文件系统**创建时间（TAbstractFile.stat.ctime），仅用于 priority 缺值时兜底。 */
  createdAt: number | null;
  /** **frontmatter** 的 `ctime` 解析成毫秒时间戳；缺失或非法 → null。 */
  ctime: number | null;
}

export interface SortContext {
  /** 是否根目录（vault 一层）。 */
  isRoot?: boolean;
}

/** 把 frontmatter 的 `ctime` 解析成毫秒时间戳；无法解析返回 null。 */
export function parseCtimeValue(raw: unknown): number | null {
  if (raw instanceof Date) {
    const t = raw.getTime();
    return Number.isFinite(t) ? t : null;
  }
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "") return null;
    const t = Date.parse(trimmed);
    return Number.isFinite(t) ? t : null;
  }
  return null;
}

function missing(value: number | null): boolean {
  return value === null || !Number.isFinite(value);
}

/**
 * 比较两个条目。
 *
 * - `name`：按名称升序；`name-reverse`：按名称降序。
 * - `ctime`：按 frontmatter 的 `ctime` **倒序**（新 → 旧，最新日期在最上面）；
 *   `ctime-reverse`：按 frontmatter 的 `ctime` 升序（旧 → 新）。缺 ctime 一律排底部。
 * - `priority`：数值升序；同值按名称兜底。缺值（没有 priority / 无 README 的文件夹）：
 *   子目录排顶端（文件系统创建时间越新越靠前），根目录排底部（越新越靠后）。
 *
 * 不硬编码任何固定文件夹顺序；PARA/Meta 文件夹也靠各自 README 的 priority 排序。
 */
export function compareSortValues(
  a: SortValue,
  b: SortValue,
  mode: SortMode,
  context: SortContext = {},
): number {
  if (mode === "name") return byName(a, b);
  if (mode === "name-reverse") return -byName(a, b);
  if (mode === "ctime" || mode === "ctime-reverse") {
    return compareByCtime(a, b, mode === "ctime" ? -1 : 1);
  }

  const av = a.priority;
  const bv = b.priority;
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

function compareByCtime(a: SortValue, b: SortValue, direction: number): number {
  const av = a.ctime;
  const bv = b.ctime;
  const aMissing = missing(av);
  const bMissing = missing(bv);
  if (aMissing !== bMissing) return aMissing ? 1 : -1;
  if (aMissing && bMissing) return byName(a, b);
  if (av !== bv) return ((av as number) - (bv as number)) * direction;
  return byName(a, b);
}

function byName(a: SortValue, b: SortValue): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}
