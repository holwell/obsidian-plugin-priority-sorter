/**
 * Priority Sorter 插件入口。
 *
 * v0.1：在文件资源管理器排序菜单增加「按 priority / ctime 排序」，
 * 并给 type: note 的文件与文件夹 README 分配/重排 priority。
 * 不排序 FSRS 卡片，不提供拖拽排序（v0.2 预留）。
 */
import { around } from "monkey-around";
import {
  Menu,
  normalizePath,
  Plugin,
  TAbstractFile,
  TFile,
  TFolder,
} from "obsidian";
import { reorder } from "obsidian-frontmatter-order";
import {
  isManagedFolderPath,
  isManagedPath,
  movedAcrossFolders,
  parentPathOf,
} from "./lib/paths.ts";
import {
  compareSortValues,
  parseCtimeValue,
  parseSortMode,
  type SortMode,
  type SortValue,
} from "./sort/compare.ts";
import { pinReadmeFirst } from "./sort/pin.ts";
import {
  planAppend,
  planFromOrder,
  planTopInsert,
  renumber,
  sortedByPriority,
  type PriorityItem,
} from "./priority/plan.ts";
import { isPriorityType } from "./priority/types.ts";
import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  type PluginSettings,
} from "./settings.ts";
import { PrioritySorterSettingTab } from "./ui/settings-tab.ts";
import { resolveDropSide } from "./ui/drop.ts";

interface FileTreeItem {
  file: TAbstractFile;
}

interface FileExplorerViewLike {
  getSortedFolderItems(folder: TFolder): FileTreeItem[];
  setSortOrder(order: string): void;
  sort(): void;
}

interface NumberedChild extends PriorityItem {
  target: TFile;
}

const CUSTOM_SORT_SECTION = "priority-sorter-sort";
const README_HIDE_CLASS = "priority-sorter-hide-readme";
const README_ACTIVE_FOLDER_CLASS = "priority-sorter-active-folder";
const CUSTOM_SORT_ID = "priority-sorter-custom";


/** 是否是某个文件夹的绑定 README（根目录下的 README.md 只是普通笔记）。 */
function isFolderReadmePath(path: string): boolean {
  return path.includes("/") && path.split("/").pop() === "README.md";
}

function readPriority(fm: Record<string, unknown> | undefined): number | null {
  const raw = fm?.priority;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim() !== "") {
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/** 参与 priority 序号分配/重排：白名单类型，或已有 priority（兼容 type 未定型的旧项）。 */
function participatesInPriority(fm: Record<string, unknown> | undefined): boolean {
  return isPriorityType(fm) || readPriority(fm) !== null;
}

export default class PrioritySorterPlugin extends Plugin {
  settings: PluginSettings = { ...DEFAULT_SETTINGS };

  private explorerUninstallers = new Map<object, ReturnType<typeof around>>();
  private menuUninstaller: ReturnType<typeof around> | null = null;
  private explorerPatched = false;
  private readonly timers = new Map<string, number>();
  private writeQueue: Promise<void> = Promise.resolve();
  /** 拖动落点提示：只用自有 class，绝不改 Obsidian 原生 class/内联样式。 */
  private trackedPath: string | null = null;
  private trackedTimer: number | null = null;
  private trackedInterval: number | null = null;
  private readonly markedElements = new Set<HTMLElement>();
  private explorerContainerEl: HTMLElement | null = null;
  private readonly attachedContainers = new WeakSet<HTMLElement>();
  private readonly activeFolderMarks = new Set<HTMLElement>();
  private draggingPath: string | null = null;
  private dragParentPath: string | null = null;
  private dropTargetPath: string | null = null;
  private dropSide: "before" | "after" | null = null;
  private dropIndicatorEl: HTMLElement | null = null;
  private readmeObserver: MutationObserver | null = null;

  async onload(): Promise<void> {
    await this.loadPluginSettings();
    this.registerEvents();
    this.registerCommands();
    this.repatch();
    this.addSettingTab(new PrioritySorterSettingTab(this.app, this));
  }

  onunload(): void {
    this.unpatch();
    this.readmeObserver?.disconnect();
    this.readmeObserver = null;
    this.explorerContainerEl?.classList.remove(README_HIDE_CLASS);
    this.clearActiveFolderMarks();
    this.untrack();
    for (const id of this.timers.values()) window.clearTimeout(id);
    this.timers.clear();
  }

  // ---------------------------------------------------------------- 设置

  async loadPluginSettings(): Promise<void> {
    const raw = await this.loadData();
    this.settings = normalizeSettings(raw);
  }

  async savePluginSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  /** 设置变更后重新应用 README 隐藏与文件夹高亮。 */
  refreshFolderReadme(): void {
    const view = this.getExplorerView() as unknown as {
      containerEl?: HTMLElement;
    } | null;
    if (view?.containerEl) this.explorerContainerEl = view.containerEl;
    this.applyReadmeVisibility();
    if (this.explorerContainerEl) this.decorateReadmes(this.explorerContainerEl);
    this.syncActiveReadmeFolder();
  }

  // ---------------------------------------------------------------- 文件树 patch

  repatch(): void {
    this.unpatch();
    if (!this.settings.enabled) return;
    this.patchExplorer();
    this.patchSortMenu();
  }

  getExplorerView(): FileExplorerViewLike | null {
    const leaf = this.app.workspace.getLeavesOfType("file-explorer")[0];
    return (leaf?.view as unknown as FileExplorerViewLike) ?? null;
  }

  private patchExplorer(): void {
    if (this.explorerPatched) return;
    this.explorerPatched = true;
    const plugin = this;

    const applyPatch = (view: FileExplorerViewLike | null): void => {
      if (!view) return;
      const proto = Object.getPrototypeOf(view) as FileExplorerViewLike;
      if (this.explorerUninstallers.has(proto)) return;
      const uninstaller = around(proto, {
        getSortedFolderItems(original) {
          return function (this: FileExplorerViewLike, folder: TFolder) {
            const items = original.call(this, folder);
            const mode = plugin.activeSortMode();
            if (mode === "") return items;
            return plugin.sortItems(items, folder, folder.path === "/");
          };
        },
        setSortOrder(original) {
          return async function (this: FileExplorerViewLike, order: string) {
            await original.call(this, order);
            if (order !== CUSTOM_SORT_ID) {
              await plugin.setActiveSort("");
            }
          };
        },
      });
      this.explorerUninstallers.set(proto, uninstaller);
      this.attachExplorerListeners(view);
    };

    applyPatch(this.getExplorerView());
    let timer: number | null = null;
    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        if (timer !== null) window.clearTimeout(timer);
        timer = window.setTimeout(() => applyPatch(this.getExplorerView()), 100);
      }),
    );
  }

  private patchSortMenu(): void {
    if (this.menuUninstaller) return;
    const plugin = this;
    this.menuUninstaller = around(Menu.prototype, {
      showAtMouseEvent(original) {
        return function (this: Menu, ...args: unknown[]) {
          plugin.addSortItems(this, (args[0] as MouseEvent | undefined)?.target);
          const result = (original as any).apply(this, args);
          plugin.addSortItems(this, (args[0] as MouseEvent | undefined)?.target);
          return result;
        };
      },
      showAtPosition(original) {
        return function (this: Menu, ...args: unknown[]) {
          plugin.addSortItems(this, (args[1] as HTMLElement | undefined) ?? undefined);
          const result = (original as any).apply(this, args);
          plugin.addSortItems(this, (args[1] as HTMLElement | undefined) ?? undefined);
          return result;
        };
      },
    });
  }

  private unpatch(): void {
    for (const uninstaller of this.explorerUninstallers.values()) uninstaller();
    this.explorerUninstallers.clear();
    this.explorerPatched = false;
    this.menuUninstaller?.();
    this.menuUninstaller = null;
  }

  private activeSortMode(): "custom" | "" {
    return this.settings.enabled ? this.settings.activeSort : "";
  }

  private async setActiveSort(mode: "custom" | ""): Promise<void> {
    if (this.settings.activeSort === mode) return;
    this.settings.activeSort = mode;
    await this.savePluginSettings();
  }

  private addSortItems(menu: Menu, trigger?: EventTarget | null): void {
    if (!(trigger instanceof HTMLElement)) return;
    const sortButton = trigger.closest(".clickable-icon");
    if (!sortButton) return;

    const items = (menu as unknown as { items: unknown[] }).items as {
      section?: string;
      checked?: boolean;
      setChecked(value: boolean): unknown;
    }[];
    for (let i = items.length - 1; i >= 0; i--) {
      if (items[i].section === CUSTOM_SORT_SECTION) items.splice(i, 1);
    }
    const active = this.activeSortMode();
    if (active !== "") {
      const current = items.find((item) => item.checked);
      current?.setChecked(false);
    }

    menu.addItem((item) => {
      item
        .setTitle("按文件夹设置排序")
        .setIcon("arrow-up-down")
        .setChecked(active === "custom")
        .setSection(CUSTOM_SORT_SECTION)
        .onClick(async () => {
          await this.setActiveSort("custom");
          this.getExplorerView()?.sort();
          this.applyMark();
        });
    });

    const first = items.findIndex((item) => item.section === CUSTOM_SORT_SECTION);
    if (first > 0) {
      const [item] = items.splice(first, 1);
      items.unshift(item);
    }
  }

  // ---------------------------------------------------------------- 排序比较

  private sortItems(
    items: FileTreeItem[],
    folder: TFolder,
    isRoot: boolean,
  ): FileTreeItem[] {
    const mode = this.sortModeOf(folder);
    // 未声明 sort 的文件夹：完全交给 Obsidian 原生排序，插件不重排也不置顶 README。
    if (mode === null) return items;
    // README.md 是文件夹自身的绑定笔记，不参与同级排序，固定置顶。
    const wrapped = items.map((item) => ({ item, name: item.file.name }));
    const pinned = pinReadmeFirst(wrapped)
      .filter((entry) => entry.name === "README.md")
      .map((entry) => entry.item);
    const rest = wrapped.filter((entry) => entry.name !== "README.md");
    const values = rest.map(({ item }) => ({
      item,
      value: this.sortValueOf(item.file),
    }));
    values.sort((a, b) => compareSortValues(a.value, b.value, mode, { isRoot }));
    return [...pinned, ...values.map((v) => v.item)];
  }

  /**
   * 读取文件夹 README 的 `sort` 声明。
   * 根目录没有 README，固定用 priority 维持 PARA 一级目录顺序。
   */
  private sortModeOf(folder: TFolder): SortMode | null {
    const readme = this.readmeOf(folder);
    if (!readme) return folder.path === "/" ? "priority" : null;
    return parseSortMode(this.frontmatterOf(readme)?.sort);
  }

  /** 只有声明 `sort: priority` 的文件夹才由本插件维护 priority 序号。 */
  private priorityManaged(folder: TFolder | null): boolean {
    return folder !== null && this.sortModeOf(folder) === "priority";
  }

  private sortValueOf(file: TAbstractFile): SortValue {
    let priority: number | null = null;
    let ctime: number | null = null;
    if (file instanceof TFile) {
      const fm = this.frontmatterOf(file);
      priority = readPriority(fm);
      ctime = parseCtimeValue(fm?.ctime);
    } else if (file instanceof TFolder) {
      const readme = this.readmeOf(file);
      if (readme) {
        const fm = this.frontmatterOf(readme);
        priority = readPriority(fm);
        ctime = parseCtimeValue(fm?.ctime);
      }
    }
    // 这里取的是文件系统 stat.ctime（文件/文件夹对象的创建时间），
    // 不是 frontmatter 里的 ctime 字段——缺 priority 的笔记通常也没有 frontmatter ctime。
    const stat = (file as unknown as { stat?: { ctime: number } }).stat;
    const createdAt = stat && Number.isFinite(stat.ctime) ? stat.ctime : null;
    return { name: file.name, priority, createdAt, ctime };
  }

  private readmeOf(folder: TFolder): TFile | null {
    const child = folder.children.find(
      (f) => f instanceof TFile && f.name === "README.md",
    );
    return child instanceof TFile ? child : null;
  }

  private frontmatterOf(file: TFile): Record<string, unknown> | undefined {
    return this.app.metadataCache.getFileCache(file)?.frontmatter as
      | Record<string, unknown>
      | undefined;
  }

  // ---------------------------------------------------------------- priority 写入

  private registerEvents(): void {
    this.registerEvent(
      this.app.vault.on("create", (file) => {
        if (file instanceof TFolder) {
          this.schedule(`readme:${file.path}`, () => void this.createReadme(file), 300);
        } else if (file instanceof TFile) {
          this.schedule(`assign:${file.path}`, () => void this.assignPriority(file), 600);
        }
      }),
    );
    this.registerEvent(
      this.app.metadataCache.on("changed", (file) => {
        if (!(file instanceof TFile)) return;
        if (!isManagedPath(file.path)) return;

        // 自定义排序依赖 frontmatter，原生文件树不会因 frontmatter 变化重排；
        // 这里防抖后主动 sort 一次。metadataCache.changed 在文件保存后触发，
        // 不是每次按键，开销可控。
        if (this.activeSortMode() !== "") {
          this.schedule("sort:tree", () => {
            try {
              this.getExplorerView()?.sort();
              this.applyMark();
            } catch (error) {
              console.warn(
                `[priority-sorter] 文件树重排失败：${
                  error instanceof Error ? error.message : String(error)
                }`,
              );
            }
          }, 300);
        }

        const fm = this.frontmatterOf(file);
        if (!isPriorityType(fm)) return;
        if (readPriority(fm) === null) {
          this.schedule(`assign:${file.path}`, () => void this.assignPriority(file), 600);
        } else if (file.parent) {
          // 修改已有 priority：只重排所在层级，不递归子目录。
          this.schedule(`renumber:${file.parent.path}`, () => {
            void this.renumberParent(file.parent);
          }, 600);
        }
      }),
    );
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (this.trackedPath === oldPath) {
          this.trackedPath = file.path;
          this.applyMark();
        }
        if (!movedAcrossFolders(oldPath, file.path)) return;
        const target =
          file instanceof TFolder
            ? this.readmeOf(file)
            : file instanceof TFile
              ? file
              : null;
        if (!target) return;
        this.schedule(`move:${target.path}`, () => {
          void this.relocate(target, oldPath);
        }, 600);
      }),
    );
    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        // 删除事件里 file.parent 可能已失效，按路径重新取父目录。
        const parentPath = file.parent?.path ?? parentPathOf(file.path);
        this.schedule(`renumber:${parentPath}`, () => {
          const current = this.app.vault.getAbstractFileByPath(parentPath);
          void this.renumberParent(current instanceof TFolder ? current : null);
        }, 600);
      }),
    );
    // 打开 README 时把文件树高亮转移到它绑定的文件夹。
    this.registerEvent(
      this.app.workspace.on("file-open", () => {
        this.schedule("readme-folder-active", () => this.syncActiveReadmeFolder(true), 60);
      }),
    );
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        this.schedule("readme-folder-active", () => this.syncActiveReadmeFolder(false), 60);
      }),
    );
  }

  /** 低频全局操作：按当前顺序把每一层连续化为 1..N。 */
  private registerCommands(): void {
    this.addCommand({
      id: "normalize-priorities",
      name: "整理 priority 序号（全局）",
      callback: () => void this.normalizeAll(),
    });
  }

  private async normalizeAll(): Promise<void> {
    const folders: TFolder[] = [];
    const walk = (folder: TFolder): void => {
      folders.push(folder);
      for (const child of folder.children) {
        if (child instanceof TFolder) walk(child);
      }
    };
    walk(this.app.vault.getRoot());
    for (const folder of folders) {
      await this.renumberParent(folder);
    }
  }

  private schedule(key: string, fn: () => void, delay: number): void {
    const existing = this.timers.get(key);
    if (existing !== undefined) window.clearTimeout(existing);
    const id = window.setTimeout(() => {
      this.timers.delete(key);
      fn();
    }, delay);
    this.timers.set(key, id);
  }

  private enqueueWrite(fn: () => Promise<void>): Promise<void> {
    const next = this.writeQueue.then(fn, fn);
    this.writeQueue = next;
    return next;
  }

  private collectNumberedChildren(parent: TFolder): NumberedChild[] {
    const out: NumberedChild[] = [];
    for (const child of parent.children) {
      if (child instanceof TFolder) {
        const readme = this.readmeOf(child);
        if (!readme) continue;
        const fm = this.frontmatterOf(readme);
        if (!participatesInPriority(fm)) continue;
        out.push({ name: child.name, target: readme, priority: readPriority(fm) });
      } else if (child instanceof TFile) {
        // README.md 代表父文件夹，不参与父文件夹内部的序号分配。
        if (child.name === "README.md") continue;
        const fm = this.frontmatterOf(child);
        if (!participatesInPriority(fm)) continue;
        out.push({ name: child.name, target: child, priority: readPriority(fm) });
      }
    }
    return out;
  }

  private async assignPriority(file: TFile): Promise<void> {
    if (!this.settings.autoAssignPriority) return;
    if (!isManagedPath(file.path)) return;
    const fm = this.frontmatterOf(file);
    if (!isPriorityType(fm) || readPriority(fm) !== null) return;
    // README.md 代表其所在文件夹，序号应用在父文件夹的层级上。
    const isReadme = file.name === "README.md";
    if (isReadme && !file.parent) return;
    const parent = isReadme ? file.parent?.parent : file.parent;
    if (!parent) return;
    if (!this.priorityManaged(parent)) return;
    const newName = isReadme ? file.parent!.name : file.name;

    const existing = this.collectNumberedChildren(parent).filter(
      (item) => item.name !== newName,
    );
    // 根目录：新 note 追加到已有 priority 项尾部；子目录：置顶。
    const plan =
      parent.path === "/"
        ? planAppend(existing, newName)
        : planTopInsert(existing, newName);
    await this.applyPlan(plan, existing, file, newName);
  }

  private async renumberParent(parent: TFolder | null): Promise<void> {
    if (!parent) return;
    if (!this.priorityManaged(parent)) return;
    const items = this.collectNumberedChildren(parent);
    const plan = renumber(items);
    await this.applyPlan(plan, items, null);
  }

  private async applyPlan(
    plan: Map<string, number>,
    items: NumberedChild[],
    addedFile: TFile | null,
    addedName?: string,
  ): Promise<void> {
    for (const [name, value] of plan) {
      const target =
        name === (addedName ?? addedFile?.name)
          ? addedFile
          : items.find((item) => item.name === name)?.target;
      if (!target) continue;
      if (readPriority(this.frontmatterOf(target)) === value) continue;
      await this.enqueueWrite(() => this.setPriority(target, value));
    }
  }

  /** 跨层级移动：清掉旧 priority，让新层级按新建规则重新分配。 */
  private async relocate(target: TFile, oldPath: string): Promise<void> {
    const oldParentPath = parentPathOf(oldPath);
    await this.enqueueWrite(() => this.clearPriority(target));
    this.schedule(`renumber:${oldParentPath}`, () => {
      const oldParent = this.app.vault.getAbstractFileByPath(oldParentPath);
      void this.renumberParent(oldParent instanceof TFolder ? oldParent : null);
    }, 600);
    // clearPriority 会触发 metadataCache.changed，那里会按新层级重新分配。
    // 文件夹移动时视觉目标是文件夹本身，不是 README。
    const displayPath =
      target.name === "README.md"
        ? target.parent?.path ?? target.path
        : target.path;
    this.startTracking(displayPath, 2000);
  }

  private attachExplorerListeners(view: FileExplorerViewLike): void {
    const container = (view as unknown as { containerEl?: HTMLElement }).containerEl;
    if (!container) return;
    this.explorerContainerEl = container;
    this.applyReadmeVisibility();
    this.decorateReadmes(container);
    this.syncActiveReadmeFolder();
    if (this.attachedContainers.has(container)) return;
    this.attachedContainers.add(container);
    this.readmeObserver?.disconnect();
    this.readmeObserver = new MutationObserver(() => {
      this.decorateReadmes(container);
      this.syncActiveReadmeFolder();
    });
    this.readmeObserver.observe(container, { childList: true, subtree: true });
    container.addEventListener(
      "click",
      (event) => this.onExplorerClick(event),
      true,
    );
    container.addEventListener(
      "dragstart",
      (event) => {
        const target =
          event.target instanceof HTMLElement
            ? event.target.closest<HTMLElement>("[data-path]")
            : null;
        const path = target?.getAttribute("data-path");
        if (!path) return;
        // 兜底：正常情况 README 行已被设为不可拖动，不会走到这里。
        if (isFolderReadmePath(path)) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        this.draggingPath = path;
        this.dragParentPath = parentPathOf(path);
        this.startTracking(path);
      },
      true,
    );
    container.addEventListener(
      "dragover",
      (event) => this.onDragOver(event),
      true,
    );
    container.addEventListener(
      "drop",
      (event) => {
        if (this.dropTargetPath && this.dropSide) {
          event.preventDefault();
          event.stopPropagation();
          void this.reorderSameLevel();
        }
        this.clearDropState();
        this.scheduleUntrack(2000);
      },
      true,
    );
    container.addEventListener(
      "dragend",
      () => {
        this.clearDropState();
        this.scheduleUntrack(2000);
      },
      true,
    );
  }

  /** 只在同级兄弟项之间给出插入指示；跨层级交给 Obsidian 原生移动。 */
  private onDragOver(event: DragEvent): void {
    if (!this.draggingPath || !this.dragParentPath) return;
    const target =
      event.target instanceof HTMLElement
        ? event.target.closest<HTMLElement>("[data-path]")
        : null;
    const path = target?.getAttribute("data-path");
    if (!target || !path || path === this.draggingPath) {
      this.clearDropTarget();
      return;
    }
    if (parentPathOf(path) !== this.dragParentPath) {
      this.clearDropTarget();
      return;
    }
    const rect = target.getBoundingClientRect();
    const targetIsFolder =
      this.app.vault.getAbstractFileByPath(path) instanceof TFolder;
    const side = resolveDropSide({
      y: event.clientY - rect.top,
      height: rect.height,
      targetIsFolder,
      isRootLevel: this.dragParentPath === "/",
    });
    if (side === null) {
      // 放行原生「移入文件夹」：必须清空落点状态，否则 drop 时
      // 残留的 dropTargetPath/dropSide 会拦截原生移动。
      this.clearDropTarget();
      return;
    }
    this.dropTargetPath = path;
    this.dropSide = side;
    if (this.dropIndicatorEl !== target) {
      this.clearDropIndicator();
      this.dropIndicatorEl = target;
    }
    target.dataset.prioritySorterDrop = side;
    event.preventDefault();
  }

  private clearDropIndicator(): void {
    if (this.dropIndicatorEl) delete this.dropIndicatorEl.dataset.prioritySorterDrop;
    this.dropIndicatorEl = null;
  }

  /** 只清落点（插入线与目标），保留 draggingPath/dragParentPath 供后续 dragover 继续判定。 */
  private clearDropTarget(): void {
    this.clearDropIndicator();
    this.dropTargetPath = null;
    this.dropSide = null;
  }

  private clearDropState(): void {
    this.clearDropTarget();
    this.draggingPath = null;
    this.dragParentPath = null;
  }

  /** 同级拖拽：按落点重排该层 priority（1..N）。 */
  private async reorderSameLevel(): Promise<void> {
    if (!this.draggingPath || !this.dropTargetPath || !this.dropSide) return;
    if (!this.dragParentPath) return;
    const parent = this.app.vault.getAbstractFileByPath(this.dragParentPath);
    if (!(parent instanceof TFolder)) return;
    if (!this.priorityManaged(parent)) return;
    const draggedName = this.draggingPath.split("/").pop() ?? "";
    const targetName = this.dropTargetPath.split("/").pop() ?? "";
    const items = this.collectNumberedChildren(parent);
    const order = sortedByPriority(items)
      .map((item) => item.name)
      .filter((name) => name !== draggedName);
    if (!order.includes(targetName)) return;
    const index = order.indexOf(targetName) + (this.dropSide === "after" ? 1 : 0);
    order.splice(index, 0, draggedName);
    await this.applyPlan(planFromOrder(items, order), items, null);
  }

  /** 点击文件夹标题打开其绑定 README；折叠箭头、重命名输入框不拦截。 */
  private onExplorerClick(event: MouseEvent): void {
    if (!this.settings.enabled || !this.settings.openReadmeOnFolderClick) return;
    if (event.button !== 0) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (!target) return;
    if (
      target.closest(
        ".collapse-icon, .tree-item-icon, .clickable-icon, input, textarea, [contenteditable='true']",
      )
    ) {
      return;
    }
    const row = target.closest<HTMLElement>("[data-path]");
    const path = row?.getAttribute("data-path");
    if (!path) return;
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFolder)) return;
    const readme = this.readmeOf(file);
    if (!readme) return;
    event.preventDefault();
    event.stopPropagation();
    const leaf = this.app.workspace.getLeaf(
      event.ctrlKey || event.metaKey ? "tab" : false,
    );
    void leaf.openFile(readme);
  }

  private applyReadmeVisibility(): void {
    const container = this.explorerContainerEl;
    if (!container) return;
    const hide = this.settings.enabled && this.settings.hideReadme;
    container.classList.toggle(README_HIDE_CLASS, hide);
  }

  private clearActiveFolderMarks(): void {
    for (const el of this.activeFolderMarks) {
      el.classList.remove(README_ACTIVE_FOLDER_CLASS);
    }
    this.activeFolderMarks.clear();
  }

  /** 隐藏 README 时，打开 README 高亮其所属文件夹，而不是已隐藏的 README 行。 */
  private syncActiveReadmeFolder(reveal = false): void {
    this.clearActiveFolderMarks();
    if (!this.settings.enabled || !this.settings.hideReadme) return;
    const container = this.explorerContainerEl;
    if (!container) return;
    const active = this.app.workspace.getActiveFile();
    if (!active || active.name !== "README.md") return;
    const parent = active.parent;
    if (!parent || parent.path === "/" || parent.path === "") return;
    const row = Array.from(
      container.querySelectorAll<HTMLElement>("[data-path]"),
    ).find((el) => el.getAttribute("data-path") === parent.path);
    if (!row) return;
    const self = row.classList.contains("tree-item-self")
      ? row
      : row.querySelector<HTMLElement>(".tree-item-self");
    if (!self) return;
    self.classList.add(README_ACTIVE_FOLDER_CLASS);
    this.activeFolderMarks.add(self);
    if (reveal) row.scrollIntoView({ block: "nearest" });
  }

  /** README 行设为原生不可拖动，并用 title 提示原因（不再弹 Notice 打断操作）。 */
  private decorateReadmes(root: ParentNode): void {
    for (const node of Array.from(root.querySelectorAll<HTMLElement>("[data-path]"))) {
      const path = node.getAttribute("data-path") ?? "";
      if (!isFolderReadmePath(path)) continue;
      node.draggable = false;
      if (!node.getAttribute("title")) {
        node.setAttribute("title", "README.md 是文件夹的绑定笔记，不能拖动");
      }
    }
  }

  private startTracking(path: string, autoRemoveMs: number | null = null): void {
    this.clearMarks();
    if (this.trackedTimer !== null) window.clearTimeout(this.trackedTimer);
    if (this.trackedInterval !== null) window.clearInterval(this.trackedInterval);
    this.trackedPath = path;
    this.applyMark(true);
    this.trackedInterval = window.setInterval(() => this.applyMark(), 100);
    // 兜底：即使 drop 没捕获，5s 后也一定清理。
    this.schedule("track-watchdog", () => this.untrack(), 5000);
    if (autoRemoveMs !== null) this.scheduleUntrack(autoRemoveMs);
  }

  private scheduleUntrack(delay: number): void {
    const watchdog = this.timers.get("track-watchdog");
    if (watchdog !== undefined) {
      window.clearTimeout(watchdog);
      this.timers.delete("track-watchdog");
    }
    if (this.trackedTimer !== null) window.clearTimeout(this.trackedTimer);
    this.trackedTimer = window.setTimeout(() => this.untrack(), delay);
  }

  private untrack(): void {
    const watchdog = this.timers.get("track-watchdog");
    if (watchdog !== undefined) {
      window.clearTimeout(watchdog);
      this.timers.delete("track-watchdog");
    }
    if (this.trackedTimer !== null) {
      window.clearTimeout(this.trackedTimer);
      this.trackedTimer = null;
    }
    if (this.trackedInterval !== null) {
      window.clearInterval(this.trackedInterval);
      this.trackedInterval = null;
    }
    this.trackedPath = null;
    this.clearMarks();
    this.clearDropState();
  }

  private clearMarks(): void {
    for (const el of this.markedElements) el.classList.remove("is-being-dragged");
    this.markedElements.clear();
  }

  private applyMark(scroll = false): void {
    if (!this.trackedPath) return;
    const view = this.getExplorerView() as unknown as {
      containerEl?: HTMLElement;
    } | null;
    const root = view?.containerEl ?? document;
    for (const node of Array.from(root.querySelectorAll<HTMLElement>("[data-path]"))) {
      if (node.getAttribute("data-path") !== this.trackedPath) continue;
      const self = node.classList.contains("tree-item-self")
        ? node
        : node.querySelector<HTMLElement>(".tree-item-self");
      if (self) {
        // 直接复用 Obsidian 拖拽时加在 tree-item-self 上的原生 class。
        self.classList.add("is-being-dragged");
        this.markedElements.add(self);
      }
      if (scroll) node.scrollIntoView({ block: "nearest" });
      return;
    }
  }

  private async clearPriority(file: TFile): Promise<void> {
    try {
      await this.app.fileManager.processFrontMatter(file, (raw: unknown) => {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
        const fm = raw as Record<string, unknown>;
        if (!Object.prototype.hasOwnProperty.call(fm, "priority")) return;
        delete fm.priority;
        const ordered = reorder(fm);
        for (const key of Object.keys(fm)) delete fm[key];
        Object.assign(fm, ordered);
      });
    } catch (error) {
      console.warn(
        `[priority-sorter] 清除 priority 失败 ${file.path}：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async setPriority(file: TFile, value: number): Promise<void> {
    try {
      await this.app.fileManager.processFrontMatter(file, (raw: unknown) => {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
        const fm = raw as Record<string, unknown>;
        fm.priority = value;
        const ordered = reorder(fm);
        for (const key of Object.keys(fm)) delete fm[key];
        Object.assign(fm, ordered);
      });
    } catch (error) {
      console.warn(
        `[priority-sorter] 写入 priority 失败 ${file.path}：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async createReadme(folder: TFolder): Promise<void> {
    if (!this.settings.createReadmeOnFolderCreate) return;
    if (!isManagedFolderPath(folder.path)) return;
    if (this.readmeOf(folder)) return;
    const base = folder.path === "/" ? "" : folder.path.replace(/\/+$/, "");
    const path = normalizePath(`${base}/README.md`);
    if (this.app.vault.getAbstractFileByPath(path)) return;
    try {
      const isRoot = folder.parent?.path === "/";
      const managed = this.priorityManaged(folder.parent);
      const content = !isRoot && managed
        ? "---\ntype: note\npriority: 1\n---\n"
        : "---\ntype: note\n---\n";
      const created = await this.app.vault.create(path, content);
      if (isRoot) {
        // 根目录不置顶：等 metadataCache 就绪后走 assignPriority 的追加逻辑。
        this.schedule(`assign:${created.path}`, () => void this.assignPriority(created), 300);
      } else if (managed) {
        await this.renumberParent(folder.parent);
      }
    } catch (error) {
      console.warn(
        `[priority-sorter] 创建 README 失败 ${path}：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

