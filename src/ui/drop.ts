/**
 * 同级拖拽落点判定（纯函数，不引用 Obsidian）。
 *
 * 返回 "before" / "after" 表示显示同级插入线并接管 drop；
 * 返回 null 表示放行 Obsidian 原生「移入文件夹」。
 */

export interface DropSideInput {
  /** 指针相对目标行顶部的纵坐标（event.clientY - rect.top）。 */
  y: number;
  /** 目标行高度（rect.height）。 */
  height: number;
  /** 目标是否为文件夹。 */
  targetIsFolder: boolean;
  /** 是否处于 vault 根目录层级（dragParentPath === "/"）。 */
  isRootLevel: boolean;
}

export function resolveDropSide(input: DropSideInput): "before" | "after" | null {
  const { y, height, targetIsFolder, isRootLevel } = input;
  // 子目录里的文件夹：只有贴近上下边缘才是同级插入线，
  // 行中部放行原生「移入该文件夹」。
  if (targetIsFolder && !isRootLevel) {
    const edge = Math.min(6, height / 4);
    if (y <= edge) return "before";
    if (y >= height - edge) return "after";
    return null;
  }
  // 根目录条目全是文件夹，且是 PARA 一级目录排序：
  // 整行按中线判定同级插入线，保证最外层可拖动排序。
  // 普通文件也按中线判定。
  return y < height / 2 ? "before" : "after";
}
