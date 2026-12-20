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
import { compareSortValues, type SortMode, type SortValue } from "./sort/compare.ts";
import { pinReadmeFirst } from "./sort/pin.ts";
import {
  planAppend,
  planTopInsert,
  renumber,
  type PriorityItem,
} from "./priority/plan.ts";
import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  type PluginSettings,
} from "./settings.ts";
import { PrioritySorterSettingTab } from "./ui/settings-tab.ts";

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
const SORT_IDS: Record<SortMode, string> = {
  priority: "priority-sorter-priority",
  ctime: "priority-sorter-ctime",
};

function readType(fm: Record<string, unknown> | undefined): string {
  const raw = fm?.type;
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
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

export default class PrioritySorterPlugin extends Plugin {
  settings: PluginSettings = { ...DEFAULT_SETTINGS };

  private explorerUninstallers = new Map<object, ReturnType<typeof around>>();
  private menuUninstaller: ReturnType<typeof around> | null = null;
  private explorerPatched = false;
  private readonly timers = new Map<string, number>();
  private writeQueue: Promise<void> = Promise.resolve();
  /** 拖动开始到落位后持续标记的项（跨 DOM 重绘）。 */
  private trackedPath: string | null = null;
  private trackedTimer: number | null = null;
  private trackedInterval: number | null = null;
  private explorerListenersAttached = false;
  private baselineNodeClasses: string[] = [];
  private baselineSelfClasses: string[] = [];
  private trackedNodeClasses: string[] = [];
  private trackedSelfClasses: string[] = [];
  private trackedNodeStyle: Record<string, string> = {};
  private trackedSelfStyle: Record<string, string> = {};
  private originalNodeStyle = new Map<string, string>();
  private originalSelfStyle = new Map<string, string>();
  private readonly styledElements = new Set<HTMLElement>();

  async onload(): Promise<void> {
    await this.loadPluginSettings();
    this.registerEvents();
    this.registerCommands();
    this.repatch();
    this.addSettingTab(new PrioritySorterSettingTab(this.app, this));
  }

  onunload(): void {
    this.unpatch();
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
            return plugin.sortItems(items, mode, folder.path === "/");
          };
        },
        setSortOrder(original) {
          return async function (this: FileExplorerViewLike, order: string) {
            await original.call(this, order);
            if (!Object.values(SORT_IDS).includes(order)) {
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

  private activeSortMode(): SortMode | "" {
    return this.settings.enabled ? this.settings.activeSort : "";
  }

  private async setActiveSort(mode: SortMode | ""): Promise<void> {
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

    const modes: { mode: SortMode; title: string }[] = [
      { mode: "priority", title: "按 priority 排序" },
      { mode: "ctime", title: "按 ctime 排序" },
    ];
    for (const { mode, title } of modes) {
      menu.addItem((item) => {
        item
          .setTitle(title)
          .setIcon("arrow-up-down")
          .setChecked(active === mode)
          .setSection(CUSTOM_SORT_SECTION)
          .onClick(async () => {
            await this.setActiveSort(mode);
            this.getExplorerView()?.sort();
            this.applyTracked();
          });
      });
    }

    const first = items.findIndex((item) => item.section === CUSTOM_SORT_SECTION);
    if (first > 0) {
      const [item] = items.splice(first, 1);
      items.unshift(item);
    }
  }

  // ---------------------------------------------------------------- 排序比较

  private sortItems(
    items: FileTreeItem[],
    mode: SortMode,
    isRoot: boolean,
  ): FileTreeItem[] {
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

  private sortValueOf(file: TAbstractFile): SortValue {
    let priority: number | null = null;
    if (file instanceof TFile) {
      priority = readPriority(this.frontmatterOf(file));
    } else if (file instanceof TFolder) {
      const readme = this.readmeOf(file);
      if (readme) priority = readPriority(this.frontmatterOf(readme));
    }
    // 这里取的是文件系统 stat.ctime（文件/文件夹对象的创建时间），
    // 不是 frontmatter 里的 ctime 字段——缺 priority 的笔记通常也没有 frontmatter ctime。
    const stat = (file as unknown as { stat?: { ctime: number } }).stat;
    const createdAt = stat && Number.isFinite(stat.ctime) ? stat.ctime : null;
    return { name: file.name, priority, createdAt };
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
              this.applyTracked();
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
        if (readType(fm) !== "note") return;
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
        if (!movedAcrossFolders(oldPath, file.path)) return;
        const target =
          file instanceof TFolder
            ? this.readmeOf(file)
            : file instanceof TFile
              ? file
              : null;
        if (!target) return;
        if (this.trackedPath === oldPath) {
        this.trackedPath = file.path;
        this.applyTracked();
      }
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
        if (readType(fm) !== "note") continue;
        out.push({ name: child.name, target: readme, priority: readPriority(fm) });
      } else if (child instanceof TFile) {
        // README.md 代表父文件夹，不参与父文件夹内部的序号分配。
        if (child.name === "README.md") continue;
        const fm = this.frontmatterOf(child);
        if (readType(fm) !== "note") continue;
        out.push({ name: child.name, target: child, priority: readPriority(fm) });
      }
    }
    return out;
  }

  private async assignPriority(file: TFile): Promise<void> {
    if (!this.settings.autoAssignPriority) return;
    if (!isManagedPath(file.path)) return;
    const fm = this.frontmatterOf(file);
    if (readType(fm) !== "note" || readPriority(fm) !== null) return;
    // README.md 代表其所在文件夹，序号应用在父文件夹的层级上。
    const isReadme = file.name === "README.md";
    if (isReadme && !file.parent) return;
    const parent = isReadme ? file.parent?.parent : file.parent;
    if (!parent) return;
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
    // 文件夹的 README 移动后，视觉上高亮的是文件夹本身。
    const displayPath =
      target.name === "README.md"
        ? target.parent?.path ?? target.path
        : target.path;
    await this.enqueueWrite(() => this.clearPriority(target));
    this.schedule(`renumber:${oldParentPath}`, () => {
      const oldParent = this.app.vault.getAbstractFileByPath(oldParentPath);
      void this.renumberParent(oldParent instanceof TFolder ? oldParent : null);
    }, 600);
    // clearPriority 会触发 metadataCache.changed，那里会按新层级重新分配。
    // 从拖动开始就持续标记同一项，直到落位后再延迟消失。
    this.trackPath(displayPath, 2000);
  }

  /** 拖动一开始就在文件树里标记该项，跨重绘持续保持。 */
  private attachExplorerListeners(view: FileExplorerViewLike): void {
    if (this.explorerListenersAttached) return;
    const container = (view as unknown as { containerEl?: HTMLElement }).containerEl;
    if (!container) return;
    this.explorerListenersAttached = true;
    container.addEventListener(
      "dragstart",
      (event) => {
        const target =
          event.target instanceof HTMLElement
            ? event.target.closest<HTMLElement>("[data-path]")
            : null;
        const path = target?.getAttribute("data-path");
        if (!path || !target) return;
        // 开始新的拖动前先还原上一次标记，避免多个元素永久残留样式。
        this.trackPath(path, null);
        this.baselineNodeClasses = Array.from(target.classList);
        const self = this.selfOf(target);
        this.baselineSelfClasses = self ? Array.from(self.classList) : [];
        // Obsidian 原生拖拽 class / 计算样式出现时机不固定：多次采样并合并。
        for (const delay of [0, 50, 150]) {
          this.schedule(`capture:${path}:${delay}`, () => {
            this.captureDragClasses(path);
            this.captureNativeStyle(path);
          }, delay);
        }
      },
      true,
    );
    container.addEventListener(
      "drag",
      () => {
        if (this.trackedPath) this.captureNativeStyle(this.trackedPath);
      },
      true,
    );
    for (const type of ["dragend", "drop"] as const) {
      container.addEventListener(
        type,
        () => {
          // 落位瞬间立刻恢复标记，不等后续重排。
          this.applyTracked();
          this.scheduleUntrack(2000);
        },
        true,
      );
    }
  }

  private selfOf(node: HTMLElement): HTMLElement | null {
    return node.classList.contains("tree-item-self")
      ? node
      : node.querySelector<HTMLElement>(".tree-item-self");
  }

  /** 取 Obsidian 自己在 dragstart 时加上的 class，原样延续，不引入自定义样式。 */
  private findTreeNode(path: string): HTMLElement | null {
    const view = this.getExplorerView() as unknown as {
      containerEl?: HTMLElement;
    } | null;
    const root = view?.containerEl ?? document;
    return (
      Array.from(root.querySelectorAll<HTMLElement>("[data-path]")).find(
        (candidate) => candidate.getAttribute("data-path") === path,
      ) ?? null
    );
  }

  private captureNativeStyle(path: string): void {
    if (this.trackedPath !== path) return;
    const node = this.findTreeNode(path);
    if (!node) return;
    const self = this.selfOf(node);
    this.trackedNodeStyle = snapshotStyle(getComputedStyle(node));
    this.trackedSelfStyle = self ? snapshotStyle(getComputedStyle(self)) : {};
    this.applyTracked();
  }

  private captureDragClasses(path: string): void {
    if (this.trackedPath !== path) return;
    const node = this.findTreeNode(path);
    if (!node) return;
    const self = this.selfOf(node);
    // 合并多次采样，避免 Obsidian 晚加 class 时漏掉。
    for (const cls of addedClassNames(node.classList, this.baselineNodeClasses)) {
      if (!this.trackedNodeClasses.includes(cls)) this.trackedNodeClasses.push(cls);
    }
    if (self) {
      for (const cls of addedClassNames(self.classList, this.baselineSelfClasses)) {
        if (!this.trackedSelfClasses.includes(cls)) this.trackedSelfClasses.push(cls);
      }
    }
    this.applyTracked();
  }

  private trackPath(path: string, autoRemoveMs: number | null): void {
    if (this.trackedTimer !== null) {
      window.clearTimeout(this.trackedTimer);
      this.trackedTimer = null;
    }
    this.clearTrackedClass();
    this.trackedPath = path;
    this.applyTracked(true);
    if (this.trackedInterval !== null) window.clearInterval(this.trackedInterval);
    this.trackedInterval = window.setInterval(() => this.applyTracked(), 100);
    // 兜底看门狗：即使 drop/dragend 没被捕获，也一定在 5s 内还原。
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
    this.clearTrackedClass();
    this.trackedPath = null;
    this.trackedNodeClasses = [];
    this.trackedSelfClasses = [];
    this.trackedNodeStyle = {};
    this.trackedSelfStyle = {};
    // 先还原旧元素的原始内联样式，再清空原始值表。
    for (const el of this.styledElements) {
      restoreInlineStyle(el, this.originalNodeStyle);
      restoreInlineStyle(el, this.originalSelfStyle);
    }
    this.styledElements.clear();
    this.originalNodeStyle.clear();
    this.originalSelfStyle.clear();
  }

  private clearTrackedClass(): void {
    if (!this.trackedPath) return;
    const view = this.getExplorerView() as unknown as {
      containerEl?: HTMLElement;
    } | null;
    const root = view?.containerEl ?? document;
    for (const node of Array.from(root.querySelectorAll<HTMLElement>("[data-path]"))) {
      if (node.getAttribute("data-path") !== this.trackedPath) continue;
      for (const cls of this.trackedNodeClasses) node.classList.remove(cls);
      const self = this.selfOf(node);
      if (self) {
        for (const cls of this.trackedSelfClasses) self.classList.remove(cls);
      }
      restoreInlineStyle(node, this.originalNodeStyle);
      if (self) restoreInlineStyle(self, this.originalSelfStyle);
      this.styledElements.delete(node);
      if (self) this.styledElements.delete(self);
      return;
    }
  }

  private applyTracked(scroll = false): void {
    if (!this.trackedPath) return;
    const view = this.getExplorerView() as unknown as {
      containerEl?: HTMLElement;
    } | null;
    const root = view?.containerEl ?? document;
    for (const node of Array.from(root.querySelectorAll<HTMLElement>("[data-path]"))) {
      if (node.getAttribute("data-path") !== this.trackedPath) continue;
      for (const cls of this.trackedNodeClasses) node.classList.add(cls);
      const self = this.selfOf(node);
      if (self) {
        for (const cls of this.trackedSelfClasses) self.classList.add(cls);
      }
      applyInlineStyle(node, this.trackedNodeStyle, this.originalNodeStyle);
      this.styledElements.add(node);
      if (self) {
        applyInlineStyle(self, this.trackedSelfStyle, this.originalSelfStyle);
        this.styledElements.add(self);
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
      const content = isRoot
        ? "---\ntype: note\n---\n"
        : "---\ntype: note\npriority: 1\n---\n";
      const created = await this.app.vault.create(path, content);
      if (isRoot) {
        // 根目录不置顶：等 metadataCache 就绪后走 assignPriority 的追加逻辑。
        this.schedule(`assign:${created.path}`, () => void this.assignPriority(created), 300);
      } else {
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

function addedClassNames(current: DOMTokenList, baseline: string[]): string[] {
  return Array.from(current).filter((cls) => !baseline.includes(cls));
}

const TRACKED_STYLE_PROPS = [
  "opacity",
  "background-color",
  "color",
  "box-shadow",
  "outline",
  "filter",
] as const;

function snapshotStyle(style: CSSStyleDeclaration): Record<string, string> {
  const out: Record<string, string> = {};
  for (const prop of TRACKED_STYLE_PROPS) {
    const value = style.getPropertyValue(prop);
    if (value !== "") out[prop] = value;
  }
  return out;
}

function applyInlineStyle(
  el: HTMLElement,
  values: Record<string, string>,
  original: Map<string, string>,
): void {
  for (const [prop, value] of Object.entries(values)) {
    if (!original.has(prop)) original.set(prop, el.style.getPropertyValue(prop));
    el.style.setProperty(prop, value);
  }
}

function restoreInlineStyle(el: HTMLElement, original: Map<string, string>): void {
  for (const [prop, value] of original) {
    if (value === "") el.style.removeProperty(prop);
    else el.style.setProperty(prop, value);
  }
  original.clear();
}
