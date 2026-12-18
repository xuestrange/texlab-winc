# TexLab for Winc

在 [Winc](https://github.com/DEEIX-AI/Winc) 中使用 [TexLab](https://github.com/latex-lsp/texlab) 编辑 LaTeX 和 BibTeX。**0.2.0 支持在同一窗口左侧编辑源码、右侧查看 PDF**，无需安装外部阅读器。插件移植自 [texlab-vscode 5.26.0](https://github.com/latex-lsp/texlab-vscode/tree/c8d3ecd629616aee74a31ce4280436f9b6ab7343)，保留全部 44 项设置的键名、有效默认值、枚举选项和 8 个命令，提供简体中文和英文界面。

[English guide](plugins/texlab/README.md) · [设置与命令](plugins/texlab/README.zh-CN.md) · [测试与已知差异](TESTING.md)

## 安装

1. 使用 Winc 0.3.798 或更高版本，安装 Node.js 20+ 和 TexLab，推荐 TexLab 5.26.0。macOS 可用 `brew install node texlab graphviz`。编译还需要 MacTeX 或其他包含 `latexmk` 的 TeX 发行版。
2. 在 Winc 打开 **设置 → 插件 → 添加插件 → Git 地址**，粘贴下面的仓库地址。

   ```text
   https://github.com/xuestrange/texlab-winc.git
   ```

3. 选择 **TexLab**，启用插件和 LSP 模块，允许插件运行 `node`。打开本地 `.tex` 文件，按提示确认语言服务。插件 ID 为 `xuestrange.texlab`。
4. macOS 和 Linux 用户在源码区右键选择 **TexLab · 配置分栏预览**，也可在命令面板搜索这个名称。选择下列选项并确认。插件会备份并更新 Winc 设置，自动配置预览程序及执行权限，无需手动填写路径。

| 配置选项 | 首次默认值 | 作用 |
| --- | --- | --- |
| 始终使用白天模式（整个 Winc） | 开启 | 整个编辑器使用浅色主题，包括所有项目。想保留原主题，请关闭。 |
| 将编译设置替换为 XeLaTeX + SyncTeX，输出至 build/ | 关闭 | 开启后会覆盖现有编译程序、参数、输出目录和自定义文件名。已有可用的编译设置时可保持关闭。 |

配置命令会更新全局 `latex.path`，移除 LaTeX 和 BibTeX 的手动语言服务器覆盖，关闭 TexLab 的外部阅读器配置。Linux 还需要 Poppler 的 `pdfinfo` 和 `pdftoppm`。Windows 请跳过第 4 步，使用 Winc 标准分栏，由 Winc 独立编译预览。

## 在 Winc 里看编译后的 PDF

1. 在 `.tex` 文件按 **F5** 保存并编译。默认使用 `latexmk -pdf`，F5 保持当前布局。
2. 点击工具栏或右键菜单里的 **TexLab · 分栏预览 PDF**，也可按 **Ctrl+Alt+F**（macOS 为 **Control+Option+F**）。三个入口都调用 Winc 的 `showPreviewSplit`，显示左侧源码与右侧 PDF。它们不会按光标行跳转，也不会调用外部阅读器。启用 Vim 后，若组合键被拦截，在 macOS 的 VS Code 键位方案下还可按 **⌘K** 再按 **V**。
3. 启用 SyncTeX 时，PDF 会跟随源码视口顶部的行。Vim 用户可在普通模式按 `zt` 将光标行移至顶部。反向定位时，在 PDF 正文上按住 **⌘** 单击（其他系统为 **Ctrl** 单击）。

首次打开分栏和保存 `.tex` 时，Winc 会请求预览。插件优先复用 F5 生成的最新 PDF 和可用的 `.log`、`.synctex.gz`。若检测到正在编译，则等待 TexLab 完成。没有可复用的 PDF 且未检测到正在编译时，插件调用 `latexmk`，将预览结果写入 Winc 缓存。若文件没有未保存的改动，F5 完成后预览可能仍显示旧内容，请回到源码按 **⌘S / Ctrl+S**。

如需按光标行定位、在 PDF 上右键回源或为回源单独绑定快捷键，仓库另附 [Winc 0.3.798 源码补丁](patches/README.md)。官方版保留上述原生操作，插件安装时不会打补丁。

## 恢复设置

使用过配置命令的用户，停用或卸载插件前，请在命令面板运行 **TexLab · 恢复分栏配置前的设置**。它将受管理的设置恢复至首次配置前的值，保留其他设置的后续更改。每次配置和恢复前都会保存完整的 `config.json` 原文。

- macOS 备份目录为 `~/Library/Application Support/winc/backups/xuestrange.texlab/`。
- Linux 默认为 `~/.config/winc/backups/xuestrange.texlab/`。设置过 `XDG_CONFIG_HOME` 时使用其下的 `winc/backups/xuestrange.texlab/`。

备份文件、选项与恢复范围详见[中文指南](plugins/texlab/README.zh-CN.md)。

## 从 VS Code 迁移

单项可直接在 Winc 的 TexLab 设置页填写。数组使用 JSON 文本，例如 `["-xelatex","-synctex=1","-interaction=nonstopmode","%f"]`。留空的可空项对应 `null`。

仓库提供只读转换工具。以下 macOS 示例从 VS Code 的用户设置中选取已显式配置的 TexLab 键，输出 Winc 的配置片段，支持注释和末尾逗号。

```sh
node tools/convert.mjs "$HOME/Library/Application Support/Code/User/settings.json"
```

只合并输出中的 `plugins.settings["xuestrange.texlab"]`，保留其他配置。工具不修改任何编辑器文件。默认跳过外部阅读器和编译后正向搜索设置。需要保留时加上 `--external`。升级时若已有阅读器设置，请关闭 `texlab.build.forwardSearchAfter`，避免 F5 启动外部程序。请检查自定义程序、参数以及 `--shell-escape` 等选项，编译前确认工程来源可信。

## 开发

```sh
npm run build
npm run check
npm test
npm run package
```

没有第三方 npm 依赖。Winc 的安装器只打包清单引用的程序文件，因此仓库同时包含 `src/` 和生成的单文件入口。修改源码后请重新生成。安装 Git 版或 ZIP 版均无需执行构建命令。命令需要本地工作区及常规 Winc 安装目录。

本项目是独立移植版，采用 GPL-3.0-only。上游归属与修改说明见 [LICENSE-NOTICE](plugins/texlab/LICENSE-NOTICE)。
