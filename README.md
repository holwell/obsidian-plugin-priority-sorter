# Priority Sorter

Obsidian 文件资源管理器排序插件：按 frontmatter `priority` 或 `ctime` 排序；文件夹通过自身的 `README.md` 参与排序。完整设计见 ObsidianVault 的 `Meta/文件排序设计.md`。

## 功能（v0.1）

- 在文件资源管理器的排序菜单中增加 **按 priority 排序** 与 **按 ctime 排序** 两项；原生排序方式照常保留。
- `priority` 采用序号语义：`1` 是第 1 位。子目录中缺 `priority` 的文件、没有 README 的文件夹排在顶端。
- 根目录例外：只把缺 `priority` 的文件/文件夹排底部，且这些缺值项按**文件系统创建时间**（`stat.ctime`，不是 frontmatter 的 ctime 字段）升序，最新创建的在最底部；子目录缺值项排顶端，按文件系统创建时间降序，最新创建的在最顶部。不硬编码任何固定文件夹顺序，PARA/Meta 文件夹也靠各自 README 的 priority 自行排序。
- 修改 frontmatter 后 300ms 自动重排文件树，无需手动点排序。
- 新建文件夹时自动在文件夹内创建 `README.md`（`type: note`），作为该文件夹的排序载体。README 不参与所在文件夹内部的 priority 排序，固定置顶。
- 新建文件夹的 README 序号：**根目录**追加到已有 priority 项尾部（`max + 1`），**子目录**置顶为 `1`。
- 普通文件在 `type` 变成 `note` 时分配 `priority`：**子目录置顶**，已有项后移；**根目录追加到已有 priority 项尾部**，已有项不变。短时新建合并为一次重排。
- 删除文件/文件夹后，只重排其所在层级（该层文件 + 该层子目录的 README），不递归子目录。同级改名不触发重排。
- 跨层级移动（拖到别的文件夹）：先清除该项的 `priority`，再按新层级规则重新分配——子目录置顶（README 之后），根目录追加到已有 priority 尾部；同时重排原层级。
- **同级拖动重排**：拖到同级文件上/下半部显示插入线；拖到同级文件夹的**上下边缘**显示插入线（文件夹行中部仍触发 Obsidian 原生「移入文件夹」）。松开后按新显示顺序把该层 priority 连续化为 1..N。
- README.md 是文件夹的绑定笔记，文件树行设为原生不可拖动（`draggable=false`），悬停 title 提示原因；不再用弹窗打断操作。
- **README 与文件夹绑定**（可在设置页开关）：
  - 点击文件夹标题打开其内部 `README.md`；展开/折叠仍点箭头，重命名输入框不拦截。根目录 `README.md` 只是普通笔记，不参与绑定。
  - 在文件树隐藏各文件夹内的 `README.md` 行（只隐藏嵌套 README，根目录 `README.md` 不受影响），排序与 priority 数据不受影响。
  - 隐藏 README 时，打开 README 会在文件树高亮其所属的**文件夹**行（`.priority-sorter-active-folder`），语义与「README 代表文件夹」一致；关闭隐藏时恢复 Obsidian 原生对 README 行的高亮。
- **跨层级移动与排序分两步**：跨层级拖动不显示插入线、不参与排序，只做原生移动 + 清除旧 priority + 按新层级置顶/追加；进入目标文件夹后再在同级别拖一次完成排序。这样避免展开子树时「横线落在父文件夹末尾还是子文件后面」的歧义。拖动落点提示**直接复用 Obsidian 原生 `is-being-dragged` class**（加在 `.tree-item-self` 上）：dragstart 即存在，落位后由插件在新节点上恢复，2s 后从标记集合统一移除；不写内联样式、不注入 CSS，视觉与原生拖拽完全一致。
- 命令 `整理 priority 序号（全局）`：低频操作，按当前顺序把每一层连续化为 1..N。
- 不排序 FSRS 卡片，不给卡片写 `priority`；不改文件名、不移动文件。
- 不提供拖拽排序（v0.2 预留）与紧凑目录树 CSS（用 vault CSS snippet）。

## 字段与顺序

```yaml
---
type: note
priority: 1
aliases: []
tags: []
ctime: 2026-12-20T18:00:00
mtime: 2026-12-20T18:00:00
committed: false
id: <uuid>
---
```

`priority` 是跨类型字段，归本插件所有；写入时调用共享包 `obsidian-frontmatter-order` 的 `reorder`，字段顺序为 `aliases → tags → type → addReverseCard → priority → ctime → mtime → committed → id → data → 其他`。

## 开发

```bash
pnpm install
pnpm check
pnpm test
pnpm build
pnpm build-to-workdir
```

- 部署目录优先级：环境变量 `PRIORITY_SORTER_PLUGIN_DIR` > `workdir.json` 的 `pluginDir` > 默认 `/mnt/e/ObsidianVault/.obsidian/plugins/priority-sorter`。
- 依赖 `monkey-around` 用于 patch `FileExplorerView.getSortedFolderItems` 与排序菜单；`obsidian-frontmatter-order` 用于字段顺序。

## 实现要点

- `FileExplorerView.getSortedFolderItems`：先取原生结果，再按当前自定义排序规则重排；未启用自定义排序时原样返回。
- `FileExplorerView.setSortOrder`：用户切回原生排序时清空自定义排序偏好。
- `Menu.prototype.showAtMouseEvent / showAtPosition`：在排序菜单注入两个自定义项，按 `section` 去重并提到最前。
- 比较器：文件读自身 frontmatter/stat；文件夹读 `README.md`。子目录缺值排顶端；根目录缺值排底部；同值按名称。
- 写入：同路径串行 `processFrontMatter`；只写 `type: note` 的文件和 README。

## 已知取舍

- 序号语义意味着置顶新建会改写同级后续项的 `priority`，也会更新它们的 `mtime`；因此不提供 `按 mtime 排序`。
- 依赖 Obsidian 内部文件树结构，升级 Obsidian 可能需要适配；参考实现 Bartender / Flexplorer 也标注为实验性。
- 跨文件夹拖拽保持 Obsidian 原生移动语义；同级拖拽重排已实现。
- 文件夹改名不会联动修改 README 内容或名称（README 固定在文件夹内，随文件夹移动）。
