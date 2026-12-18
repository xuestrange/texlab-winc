# TexLab 使用指南

用 Winc 打开本地 LaTeX 或 BibTeX 工程。请在设置里启用插件和 LSP 模块，允许本插件运行 Node.js。首次启动语言服务器时，如果 Winc 提示确认，请检查工程及命令。安装需要 Winc 0.3.798+、Node.js 20+ 和 TexLab，测试版本为 5.26.0。支持从 Git 地址 `https://github.com/xuestrange/texlab-winc.git`、ZIP 或插件文件夹安装。

## 常用操作

在命令面板搜索“LaTeX”。如果另一个 LaTeX 插件也提供编译命令，选择来自 TexLab 的命令。

| 操作 | 入口和行为 |
| --- | --- |
| 编译文件 | F5。先保存当前文件，再用 TexLab 确定根文档并调用编译工具。 |
| 取消编译 | 命令面板或状态栏停止按钮。回到发起编译的文件执行。 |
| 正向搜索 | Ctrl+Alt+F，macOS 为 Control+Option+F。也可从编辑器右键菜单调用。 |
| 清理辅助文件 | 调用 TexLab 的 latexmk 清理功能，保留最终 PDF。 |
| 清理全部编译产物 | 包括最终 PDF。请确认没有需要保留的产物。 |
| 更改环境名 | 将光标放在环境中，输入新名称，成对更新最内层的 begin 和 end，可撤销。 |
| 查找所在环境 | 从嵌套环境列表选择目标并跳到开始位置。需要系统选择框及 Winc 命令行。 |
| 显示依赖图 | 在浏览器本地页面拖动、缩放、查看或保存 DOT。安装 Graphviz 的 dot 可绘制图形。 |

补全、悬停、引用、转到定义、重命名、行内提示、诊断、大纲、工作区符号和格式化通过 Winc 语言服务使用。格式化默认分别使用 latexindent 和 TexLab。ChkTeX 的额外检查需要安装 chktex。生成树来自当前服务器已加载的文档，建议在同一个项目中打开主文件和子文件。没有活动语言服务时，手动命令会临时启动 TexLab，依赖图可能只包含部分文件。

## 设置与示例

44 项设置均以 `texlab.` 开头。字符串直接填写，枚举使用下拉框，布尔值使用开关，数组填写 JSON。可空项留空。更改服务器路径、日志或启动设置后，如未生效，请在 Winc 中执行“重新启动语言服务器”，按需重新确认。

以下示例适用于 MacTeX、XeLaTeX 和 Skim。表中给出设置页应填写的值，数组无需再包一层引号。

| 设置 | 值 |
| --- | --- |
| `texlab.build.executable` | `latexmk` |
| `texlab.build.args` | `["-xelatex","-synctex=1","-interaction=nonstopmode","-file-line-error","-output-directory=./build","%f"]` |
| `texlab.build.auxDirectory` | `./build` |
| `texlab.build.logDirectory` | `./build` |
| `texlab.build.pdfDirectory` | `./build` |
| `texlab.forwardSearch.executable` | `/Applications/Skim.app/Contents/SharedSupport/displayline` |
| `texlab.forwardSearch.args` | `["-r","%l","%p","%f"]` |
| `texlab.build.forwardSearchAfter` | 开启 |
| `texlab.experimental.citationCommands` | `["\\citep","\\citet","\\autocite"]` |

`%f` 表示源文件，`%p` 表示 PDF，`%l` 表示行号。输出目录参数和三项目录设置应保持一致。需要保存后编译时再启用 `texlab.build.onSave`。自定义环境数组示例为 `[{"name":"claim","displayName":"命题","label":true}]`。标签前缀数组形如 `[["\\eqref","eq:"]]`。

## 故障排查

- 手动编译正常但没有补全时，检查 LSP 是否已启用并允许启动。用户指定的 `lsp.commands.latex` 和 `lsp.commands.bibtex` 会覆盖插件声明，恢复对应语言的默认服务器即可。无须全局开启自动启动。
- 找不到程序时，确认 Winc 能访问 `node`，并把 `texlab.server.path` 设为实际 TexLab 可执行文件的完整路径。
- 查找环境在 macOS 使用系统列表，Linux 需要 Zenity，Windows 使用 PowerShell 和 Windows Forms。无法调用选择框时，会在通知里列出环境。跳转依赖 Winc 命令行。
- 诊断、图标、折叠和跳转由 Winc 渲染。状态栏停止按钮在支持的文件中常驻。自定义命令需要有路径的文件，接受未保存的缓冲区内容，受 Winc 16 MiB 输入上限约束。
- 跟踪日志可能包含源码和本地路径。分享日志前请检查内容。仅在信任的项目中运行外部编译、格式化或检查工具。
