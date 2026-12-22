/** priority 序号分配（纯函数，不引用 Obsidian）。 */

import { compareSortValues } from "../sort/compare.ts";

export interface PriorityItem {
  name: string;
  priority: number | null;
}

/** 按 priority 升序排列；缺值排顶端，同值按名称。 */
export function sortedByPriority<T extends PriorityItem>(items: T[]): T[] {
  return [...items].sort((a, b) =>
    compareSortValues(
      { name: a.name, priority: a.priority, createdAt: null, ctime: null },
      { name: b.name, priority: b.priority, createdAt: null, ctime: null },
      "priority",
    ),
  );
}

/** 把已有条目按当前顺序连续编号为 1..N。 */
export function renumber<T extends PriorityItem>(items: T[]): Map<string, number> {
  const plan = new Map<string, number>();
  sortedByPriority(items).forEach((item, index) => {
    plan.set(item.name, index + 1);
  });
  return plan;
}

/**
 * 新条目置顶：新条目取 1，已有条目按原顺序后移一位。
 * 返回 name → 目标 priority 的完整计划。
 */
export function planTopInsert<T extends PriorityItem>(
  items: T[],
  newName: string,
): Map<string, number> {
  const plan = new Map<string, number>();
  plan.set(newName, 1);
  sortedByPriority(items).forEach((item, index) => {
    plan.set(item.name, index + 2);
  });
  return plan;
}

/**
 * 新条目追加到已有 priority 项的尾部（根目录行为）。
 * 只写新条目；已有项不变，缺值项仍按缺值规则排在其后。
 */
export function planAppend<T extends PriorityItem>(
  items: T[],
  newName: string,
): Map<string, number> {
  let max = 0;
  for (const item of items) {
    if (item.priority !== null && Number.isFinite(item.priority)) {
      max = Math.max(max, item.priority);
    }
  }
  return new Map([[newName, max + 1]]);
}

/**
 * 按给定名称顺序连续编号（同级拖拽重排用）。
 * 不在 names 中的项不写入；names 中找不到的名字忽略。
 */
export function planFromOrder<T extends PriorityItem>(
  items: T[],
  names: string[],
): Map<string, number> {
  const known = new Set(items.map((item) => item.name));
  const plan = new Map<string, number>();
  for (const name of names) {
    if (!known.has(name)) continue;
    plan.set(name, plan.size + 1);
  }
  return plan;
}
