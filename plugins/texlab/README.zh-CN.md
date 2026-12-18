# TexLab 使用指南

用 Winc 打开本地 LaTeX 或 BibTeX 工程。请在设置里启用插件和 LSP 模块，允许本插件运行 Node.js。首次启动语言服务器时，如果 Winc 提示确认，请检查工程及命令。安装需要 Winc 0.3.798+、Node.js 20+ 和 TexLab，测试版本为 5.26.0。支持从 Git 地址 `https://github.com/xuestrange/texlab-winc.git`、ZIP 或插件文件夹安装。

## 一键配置分栏预览

0.2.0 在 macOS 和 Linux 的常规本地安装中提供配置和恢复命令。先安装包含 `latexmk` 的 TeX 发行版，Linux 还需要 Poppler 的 `pdfinfo` 和 `pdftoppm`。打开本地 `.tex` 文件，在源码区右键选择 **TexLab · 配置分栏预览**，也可在命令面板搜索这个名称。选好以下选项并确认，插件会记住选择。

| 选项 | 首次默认值 | 作用 |
| --- | --- | --- |
| 始终使用白天模式（整个 Winc） | 开启 | 将整个 Winc 切换为浅色主题，影响所有窗口和项目。首次配置时关闭可保留原主题。若此前通过本命令启用了浅色主题，重新配置并关闭会恢复首次配置前的主题。 |
| 将编译设置替换为 XeLaTeX + SyncTeX，输出至 build/ | 关闭 | 开启会覆盖现有编译程序、参数、辅助文件目录、日志目录和 PDF 目录，清空自定义文件名。关闭会保留当前编译设置，包括此前已应用的 XeLaTeX 方案。 |

确认后，插件先备份 Winc 的 `config.json`，再将全局 `latex.path` 指向已安装的 `lib/main.mjs` 并授予脚本执行权限。它还会移除 `lsp.commands.latex` 和 `lsp.commands.bibtex` 的手动覆盖，让 Winc 使用插件声明的语言服务，清空外部阅读器命令和参数，关闭编译后正向搜索。启用插件本身不会执行这些配置操作。

Windows 目前提供 Winc 标准分栏，预览由 Winc 独立编译。macOS 和 Linux 跳过配置时也可使用标准分栏。

## 编译、分栏和双向定位

1. 在本地 `.tex` 文件中按 **F5** 保存并编译。首次安装默认使用 `latexmk -pdf`。F5 不会切换分栏。
2. 编译完成后，点击工具栏或编辑器右键菜单中的 **TexLab · 分栏预览 PDF**，也可选中文字后右键选择此项，或按 **Ctrl+Alt+F**（macOS 为 **Control+Option+F**）。这些入口都调用 Winc 的 `showPreviewSplit`，左侧编辑源码，右侧显示 PDF。它们只切换到分栏布局，不会按选区或光标行精确跳转。
3. 保留编译参数 `-synctex=1`。滚动左侧源码时，Winc 按视口顶部可见行对齐 PDF。使用 Vim 模式时，可在普通模式按 `zt` 把光标所在行移至窗口顶部，辅助同步。
4. 从 PDF 返回源码时，macOS 按住 **⌘** 单击 PDF 正文，其他系统按住 **Ctrl** 单击。目标位置需要有对应的 SyncTeX 数据。

### 刷新时如何选择 PDF

首次打开分栏或保存 `.tex` 时，Winc 会请求预览，无需开启 `texlab.build.onSave`。若在已保存的文件上按 F5 后画面未更新，请等编译结束后在源码中再按 **⌘S / Ctrl+S**。

配置后，插件会等待检测到的 TexLab 编译，检查 PDF 与主文件的修改时间，并在有可用的 `.fls` 时检查其中记录的常见依赖。它优先将最新 PDF 和可用的 `.log`、`.synctex.gz` 复制到 Winc 的预览缓存。若等待编译后仍未找到最新 PDF，请检查 F5 的输出目录和错误信息。

没有检测到编译且没有最新 PDF 时，插件会调用 `latexmk` 将结果写入缓存，保留 Winc 对项目配置文件的限制。这次编译可能与 F5 使用不同参数。若子文件无法识别主文件，可在子文件顶部添加 `% !TEX root = ../main.tex`，按实际路径修改。若预览需要指定 XeLaTeX，可在主文件顶部添加 `% !TEX program = xelatex`。

## 恢复原配置与查找备份

使用过配置命令的用户，停用或卸载插件前，请在命令面板执行 **TexLab · 恢复分栏配置前的设置**。该命令从首次配置前的记录恢复预览路径、两项语言服务器覆盖和外部阅读器设置。若配置命令曾替换编译方案，也会恢复原编译方案。若仍由插件指定浅色主题，也会恢复原主题。其他设置的后续更改会保留。

| 系统 | 备份目录 |
| --- | --- |
| macOS | `~/Library/Application Support/winc/backups/xuestrange.texlab/` |
| Linux | 默认在 `~/.config/winc/backups/xuestrange.texlab/`，设置了绝对路径 `XDG_CONFIG_HOME` 时改用其下的 `winc/backups/xuestrange.texlab/`。 |

每次配置或恢复前，插件都会将当时的完整设置原文保存为 `config-*.json`。写回的 `config.json` 会重新排版，原有注释可从备份中找回。`preview-before.json` 供恢复命令使用，成功恢复后删除，历次完整备份仍保留。备份可能包含私人配置，请妥善保存。

## 常用操作

在命令面板搜索“LaTeX”。如果另一个 LaTeX 插件也提供编译命令，选择来自 TexLab 的命令。

| 操作 | 入口和行为 |
| --- | --- |
| 编译文件 | F5。先保存当前文件，再用 TexLab 确定根文档并调用编译工具。 |
| 取消编译 | 命令面板或状态栏停止按钮。回到发起编译的文件执行。 |
| 分栏预览 | 工具栏按钮、右键菜单或 Ctrl+Alt+F，调用 Winc 的 `showPreviewSplit`。 |
| 正向搜索 | 在命令面板手动调用 TexLab 的正向搜索，需显式配置外部阅读器。 |
| 清理辅助文件 | 调用 TexLab 的 latexmk 清理功能，保留最终 PDF。 |
| 清理全部编译产物 | 包括最终 PDF。请确认没有需要保留的产物。 |
| 更改环境名 | 将光标放在环境中，输入新名称，成对更新最内层的 begin 和 end，可撤销。 |
| 查找所在环境 | 从嵌套环境列表选择目标并跳到开始位置。需要系统选择框及 Winc 命令行。 |
| 显示依赖图 | 在浏览器本地页面拖动、缩放、查看或保存 DOT。安装 Graphviz 的 dot 可绘制图形。 |

补全、悬停、引用、转到定义、重命名、行内提示、诊断、大纲、工作区符号和格式化通过 Winc 语言服务使用。格式化默认分别使用 latexindent 和 TexLab。ChkTeX 的额外检查需要安装 chktex。生成树来自当前服务器已加载的文档，建议在同一个项目中打开主文件和子文件。没有活动语言服务时，手动命令会临时启动 TexLab，依赖图可能只包含部分文件。

## 设置与示例

沿用上游的 44 项设置均以 `texlab.` 开头。字符串直接填写，枚举使用下拉框，布尔值使用开关，数组填写 JSON。可空项留空。更改服务器路径、日志或启动设置后，如未生效，请在 Winc 中执行“重新启动语言服务器”，按需重新确认。

在配置命令中勾选 XeLaTeX 后，插件会自动应用下表中的编译与阅读器设置。也可以在插件设置页单独修改，数组无需再包一层引号。

| 设置 | 值 |
| --- | --- |
| `texlab.build.executable` | `latexmk` |
| `texlab.build.args` | `["-xelatex","-synctex=1","-interaction=nonstopmode","-file-line-error","-output-directory=./build","%f"]` |
| `texlab.build.auxDirectory` | `./build` |
| `texlab.build.logDirectory` | `./build` |
| `texlab.build.pdfDirectory` | `./build` |
| `texlab.build.filename` | 留空 |
| `texlab.forwardSearch.executable` | 留空 |
| `texlab.forwardSearch.args` | `[]` |
| `texlab.build.forwardSearchAfter` | 关闭 |

`%f` 表示源文件，`%p` 表示 PDF，`%l` 表示行号。输出目录参数和三项目录设置应保持一致。需要保存后编译时再启用 `texlab.build.onSave`。可将 `texlab.experimental.citationCommands` 设为 `["\\citep","\\citet","\\autocite"]`。自定义环境数组示例为 `[{"name":"claim","displayName":"命题","label":true}]`。标签前缀数组形如 `[["\\eqref","eq:"]]`。

### 从旧版升级或迁移设置

原生分栏无需外部阅读器。若旧配置仍会启动 Skim，请关闭 `texlab.build.forwardSearchAfter`，并将上表中两个 `texlab.forwardSearch.*` 设置恢复默认值。仓库的 `tools/convert.mjs` 默认跳过这些设置，加上 `--external` 可保留原来的外部阅读器配置。

若需要按光标行定位到外部阅读器，可手动填写 `texlab.forwardSearch.executable` 和 `texlab.forwardSearch.args`，再从命令面板执行“正向搜索”。**Ctrl+Alt+F** 仍会打开 Winc 分栏。

## 故障排查

- 手动编译正常但没有补全时，检查 LSP 是否已启用并允许启动。用户指定的 `lsp.commands.latex` 和 `lsp.commands.bibtex` 会覆盖插件声明，恢复对应语言的默认服务器即可。无须全局开启自动启动。
- 找不到程序时，确认 Winc 能访问 `node`，并把 `texlab.server.path` 设为实际 TexLab 可执行文件的完整路径。
- 查找环境在 macOS 使用系统列表，Linux 需要 Zenity，Windows 使用 PowerShell 和 Windows Forms。无法调用选择框时，会在通知里列出环境。跳转依赖 Winc 命令行。
- 诊断、图标、折叠和跳转由 Winc 渲染。状态栏停止按钮在支持的文件中常驻。自定义命令需要有路径的文件，接受未保存的缓冲区内容，受 Winc 16 MiB 输入上限约束。
- 跟踪日志可能包含源码和本地路径。分享日志前请检查内容。仅在信任的项目中运行外部编译、格式化或检查工具。
