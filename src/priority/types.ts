/** 参与 priority 自动维护的类型白名单（纯函数，不引用 Obsidian）。 */

export const PRIORITY_TYPES = new Set(["note", "excalidraw"]);

export function readType(fm: Record<string, unknown> | undefined): string {
  const raw = fm?.type;
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

export function isPriorityType(fm: Record<string, unknown> | undefined): boolean {
  return PRIORITY_TYPES.has(readType(fm));
}
