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
      .setName("默认排序方式")
      .setDesc("文件资源管理器排序菜单中当前生效的自定义排序。")
      .addDropdown((drop) =>
        drop
          .addOption("", "原生排序")
          .addOption("priority", "按 priority 排序")
          .addOption("ctime", "按 ctime 排序")
          .setValue(s.activeSort)
          .onChange(async (v) => {
            s.activeSort = v as typeof s.activeSort;
            await this.plugin.savePluginSettings();
            this.plugin.getExplorerView()?.sort();
          }),
      );

    new Setting(containerEl)
      .setName("自动分配 priority")
      .setDesc("type 变成 note 时自动置顶分配 priority，并让同级序号后移。")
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
