import { App, PluginSettingTab, Setting } from "obsidian";
import type PrioritySorterPlugin from "../main.ts";

export class PrioritySorterSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: PrioritySorterPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const s = this.plugin.settings;

    new Setting(containerEl)
      .setName("启用文件树排序")
      .setDesc("关闭后插件不接管 Obsidian 文件资源管理器排序。")
      .addToggle((toggle) =>
        toggle.setValue(s.enabled).onChange(async (v) => {
          s.enabled = v;
          await this.plugin.savePluginSettings();
          this.plugin.repatch();
          this.plugin.refreshFolderReadme();
        }),
      );

    new Setting(containerEl)
      .setName("排序方式")
      .setDesc(
        "「按文件夹设置排序」启用后，每个文件夹按自身 README 的 sort 字段排序：" +
          "priority / name / ctime；未声明 sort 的文件夹保持 Obsidian 原生顺序。",
      )
      .addDropdown((drop) =>
        drop
          .addOption("", "原生排序")
          .addOption("custom", "按文件夹设置排序")
          .setValue(s.activeSort)
          .onChange(async (v) => {
            s.activeSort = v as typeof s.activeSort;
            await this.plugin.savePluginSettings();
            this.plugin.getExplorerView()?.sort();
          }),
      );

    new Setting(containerEl)
      .setName("自动分配 priority")
      .setDesc("仅在 README 声明 sort: priority 的文件夹中生效：type 变成 note 时自动置顶分配 priority，并让同级序号后移。")
      .addToggle((toggle) =>
        toggle.setValue(s.autoAssignPriority).onChange(async (v) => {
          s.autoAssignPriority = v;
          await this.plugin.savePluginSettings();
        }),
      );

    new Setting(containerEl)
      .setName("新建文件夹时创建 README")
      .setDesc("在文件夹内创建 README.md（type: note）作为该文件夹的排序载体。")
      .addToggle((toggle) =>
        toggle.setValue(s.createReadmeOnFolderCreate).onChange(async (v) => {
          s.createReadmeOnFolderCreate = v;
          await this.plugin.savePluginSettings();
        }),
      );

    new Setting(containerEl)
      .setName("点击文件夹打开 README")
      .setDesc("点击文件夹标题时打开其内部 README.md；展开/折叠仍点箭头。")
      .addToggle((toggle) =>
        toggle.setValue(s.openReadmeOnFolderClick).onChange(async (v) => {
          s.openReadmeOnFolderClick = v;
          await this.plugin.savePluginSettings();
        }),
      );

    new Setting(containerEl)
      .setName("在文件树隐藏 README")
      .setDesc("隐藏各文件夹的 README.md；打开 README 时高亮其对应文件夹。")
      .addToggle((toggle) =>
        toggle.setValue(s.hideReadme).onChange(async (v) => {
          s.hideReadme = v;
          await this.plugin.savePluginSettings();
          this.plugin.refreshFolderReadme();
        }),
      );
  }
}
