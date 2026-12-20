/**
 * README.md 是文件夹自身的绑定笔记，不参与该文件夹内的 priority 排序。
 * 固定置顶，与排序模式无关（纯函数，不引用 Obsidian）。
 */
export function pinReadmeFirst<T extends { name: string }>(items: T[]): T[] {
  const readmes = items.filter((item) => item.name === "README.md");
  const rest = items.filter((item) => item.name !== "README.md");
  return [...readmes, ...rest];
}
