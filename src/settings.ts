/** 插件设置（data.json）。 */

export const SCHEMA_VERSION = 1;

export type SortModeSetting = "" | "priority" | "ctime";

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
  if (obj.activeSort === "priority" || obj.activeSort === "ctime") {
    out.activeSort = obj.activeSort;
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
