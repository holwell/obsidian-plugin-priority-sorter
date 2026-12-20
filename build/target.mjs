import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(here, "..");

export const DEFAULT_PLUGIN_DIR =
  "/mnt/e/ObsidianVault/.obsidian/plugins/priority-sorter";
export const CONFIG_FILE = join(projectRoot, "workdir.json");

export function resolvePluginDir() {
  const fromEnv = process.env.PRIORITY_SORTER_PLUGIN_DIR;
  if (typeof fromEnv === "string" && fromEnv.trim() !== "") {
    return { dir: normalize(fromEnv), source: "env" };
  }
  if (existsSync(CONFIG_FILE)) {
    try {
      const cfg = JSON.parse(readFileSync(CONFIG_FILE, "utf8"));
      if (typeof cfg.pluginDir === "string" && cfg.pluginDir.trim() !== "") {
        return { dir: normalize(cfg.pluginDir), source: "config" };
      }
    } catch (error) {
      console.warn(
        `[build] workdir.json 读取失败，回退默认路径：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
  return { dir: normalize(DEFAULT_PLUGIN_DIR), source: "default" };
}

function normalize(p) {
  return p.replace(/\\/g, "/").replace(/\/+$/, "");
}
