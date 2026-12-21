/** 插件设置（data.json）。 */

export const SCHEMA_VERSION = 1;

/** 全局只切换「按文件夹设置排序」开/关；具体比较方式由各文件夹 README 的 sort 决定。 */
export type SortModeSetting = "" | "custom";

export interface PluginSettings {
  enabled: boolean;
  activeSort: SortModeSetting;
  autoAssignPriority: boolean;
  createReadmeOnFolderCreate: boolean;
  openReadmeOnFolderClick: boolean;
  hideReadme: boolean;
}

export const DEFAULT_SETTINGS: PluginSettings = {
  enabled: true,
  activeSort: "",
  autoAssignPriority: true,
  createReadmeOnFolderCreate: true,
  openReadmeOnFolderClick: true,
  hideReadme: true,
};

export function normalizeSettings(raw: unknown): PluginSettings {
  const out = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.enabled === "boolean") out.enabled = obj.enabled;
  if (
    obj.activeSort === "custom" ||
    obj.activeSort === "priority" ||
    obj.activeSort === "ctime"
  ) {
    // 旧版的 priority / ctime 是全局比较方式；新版统一为「按文件夹设置排序」。
    out.activeSort = "custom";
  } else if (obj.activeSort === "") {
    out.activeSort = "";
  }
  if (typeof obj.autoAssignPriority === "boolean") {
    out.autoAssignPriority = obj.autoAssignPriority;
  }
  if (typeof obj.createReadmeOnFolderCreate === "boolean") {
    out.createReadmeOnFolderCreate = obj.createReadmeOnFolderCreate;
  }
  if (typeof obj.openReadmeOnFolderClick === "boolean") {
    out.openReadmeOnFolderClick = obj.openReadmeOnFolderClick;
  }
  if (typeof obj.hideReadme === "boolean") {
    out.hideReadme = obj.hideReadme;
  }
  return out;
}
