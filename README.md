# Priority Sorter

Obsidian 文件资源管理器排序插件：每个文件夹在自己的 `README.md` 里声明 `sort`，插件按声明排序；未声明的文件夹保持 Obsidian 原生顺序。完整设计见 ObsidianVault 的 `Meta/文件排序设计.md`。

## 功能

- 排序菜单只增加一项 **「按文件夹设置排序」**，原生排序方式照常保留。选中后逐个文件夹读取 README 的 `sort`：
  - `priority`：按 frontmatter `priority` 升序；
  - `name`：按名称（忽略大小写）升序；`name-reverse`：按名称降序；
  - `ctime`：按 **frontmatter 的 `ctime` 倒序**（最新日期在最上面）；`ctime-reverse`：升序（最旧在最上面）。
  - 缺失或非法值 = 未声明 → 该文件夹完全交给 Obsidian 原生排序，插件不重排、不写字段。
- **priority 写入是 opt-in**：只有声明 `sort: priority` 的文件夹，插件才维护其中笔记的 `priority`；其他文件夹不写、不改，已有字段原样保留但不再参与排序。
- 根目录没有 README，固定用 `priority` 维持 PARA 一级目录顺序（显式约定）。
- `priority` 采用序号语义：`1` 是第 1 位。子目录中缺 `priority` 的文件、没有 README 的文件夹排在顶端。
- 根目录例外：只把缺 `priority` 的文件/文件夹排底部，且这些缺值项按文件系统创建时间升序，最新创建的在最底部；子目录缺值项排顶端，按创建时间降序，最新创建的在最顶部。不硬编码任何固定文件夹顺序。
- 修改 frontmatter 后 300ms 自动重排文件树，无需手动点排序。
- 新建文件夹时自动在文件夹内创建 `README.md`（`type: note`），作为该文件夹的排序声明载体；README 不参与所在文件夹内部的排序，固定置顶。只有父目录是 priority 管理时才预写 `priority: 1`。
- 普通文件在 `type` 变成 `note` 时分配 `priority`：**子目录置顶**，已有项后移；**根目录追加到已有 priority 项尾部**，已有项不变。短时新建合并为一次重排。
- 删除文件/文件夹后，只重排其所在层级（该层文件 + 该层子目录的 README），不递归子目录。同级改名不触发重排。
- 跨层级移动（拖到别的文件夹）：先清除该项的 `priority`，再按新层级规则重新分配——子目录置顶（README 之后），根目录追加到已有 priority 尾部；同时重排原层级。
- **同级拖动重排**：拖到同级文件上/下半部显示插入线；子目录中拖到同级文件夹的**上下边缘**显示插入线（文件夹行中部仍触发 Obsidian 原生「移入文件夹」）。根目录条目全是文件夹，整行按中线判定同级插入线，保证最外层可拖动排序。松开后按新显示顺序把该层 priority 连续化为 1..N。放行原生「移入文件夹」时会清空落点状态，避免残留落点拦截原生移动。
- README.md 是文件夹的绑定笔记，文件树行设为原生不可拖动（`draggable=false`），悬停 title 提示原因。
- **README 与文件夹绑定**（可在设置页开关）：
  - 点击文件夹标题打开其内部 `README.md`；展开/折叠仍点箭头，重命名输入框不拦截。根目录 `README.md` 只是普通笔记，不参与绑定。
  - 在文件树隐藏各文件夹内的 `README.md` 行（只隐藏嵌套 README），排序与 priority 数据不受影响。
  - 隐藏 README 时，打开 README 会在文件树高亮其所属的**文件夹**行（`.priority-sorter-active-folder`）；关闭隐藏时恢复 Obsidian 原生对 README 行的高亮。
- 命令 `整理 priority 序号（全局）`：低频操作，按当前顺序把每一层连续化为 1..N。
- 不排序 FSRS 卡片，不给卡片写 `priority`；不改文件名、不移动文件。

## 字段与顺序

文件夹 README 的声明（`sort` 描述的是**这个文件夹内部**怎么排，不是这个文件夹自己在父级排第几）：

```yaml
---
type: note
sort: name
priority: 1
aliases: []
tags: []
ctime: 2026-12-20T18:00:00
mtime: 2026-12-20T18:00:00
committed: false
id: <uuid>
---
```

`sort` 与 `priority` 都是跨类型字段，归本插件所有。写入时调用共享包 `obsidian-frontmatter-order` 的 `reorder`，字段顺序为 `aliases → tags → type → sort → addReverseCard → priority → ctime → mtime → committed → id → data → 其他`。README 保持 `type: note`，不因为声明排序方式而改为新类型。

## 开发

```bash
pnpm install
pnpm check
pnpm test
pnpm build
pnpm build-to-workdir
```

- 部署目录优先级：环境变量 `PRIORITY_SORTER_PLUGIN_DIR` > `workdir.json` 的 `pluginDir` > 默认 `/mnt/e/ObsidianVault/.obsidian/plugins/priority-sorter`。
- 依赖 `monkey-around` 用于 patch `FileExplorerView.getSortedFolderItems` 与排序菜单；`obsidian-frontmatter-order#v0.3.0` 用于字段顺序。
- 构建脚本会同时查找 pnpm 提升与 `.pnpm` 内部的 esbuild 平台二进制。

## 实现要点

- `FileExplorerView.getSortedFolderItems`：先取原生结果；读取当前文件夹 README 的 `sort`，未声明则原样返回。
- `FileExplorerView.setSortOrder`：用户切回原生排序时清空自定义偏好。
- `Menu.prototype.showAtMouseEvent / showAtPosition`：在排序菜单注入一项「按文件夹设置排序」，按 `section` 去重并提到最前。
- 比较器：文件读自身 frontmatter/stat；文件夹读 `README.md`。`name` / `name-reverse` 无缺值规则；`priority` 模式子目录缺值排顶端、根目录缺值排底部；`ctime` / `ctime-reverse` 缺 ctime 一律排底部；同值按名称。
- 写入：同路径串行 `processFrontMatter`；只对 `sort: priority` 文件夹内 `type: note` 的文件和 README 写。

## 已知取舍

- 旧设置里的全局 `priority` / `ctime` 会在加载时迁移为 `custom`（按文件夹设置排序）。
- 序号语义意味着置顶新建会改写同级后续项的 `priority`，也会更新它们的 `mtime`；因此不提供 `按 mtime 排序`。
- 依赖 Obsidian 内部文件树结构，升级 Obsidian 可能需要适配；参考实现 Bartender / Flexplorer 也标注为实验性。
- 跨文件夹拖拽保持 Obsidian 原生移动语义；同级拖拽重排已实现。
- 文件夹改名不会联动修改 README 内容或名称（README 固定在文件夹内，随文件夹移动）。
- mdBook 式软序号（`1. / 1.1`）只保留字段模型设计，当前不实现渲染器。
