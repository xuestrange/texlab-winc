# 验证范围与已知差异

## 0.2.0 测试记录

2026-12-18 在 macOS arm64 上运行 `npm test`，37 项通过，0 项失败，0 项跳过。Winc 0.3.798 的插件检查报告 0 个错误、0 个警告。以 TexLab 5.26.0 和 Node.js 26.15.1 测试。包括配置备份与恢复、中文文件名、不同输出目录、损坏或过时的 PDF、并发编译和 SyncTeX 正反向查询。

在官方 Winc 中启用插件，使用两页 XeLaTeX 测试文档。F5 返回编译成功，分栏显示白底 PDF。对比项目 `build/` 与 Winc 预览缓存，PDF、日志和 SyncTeX 文件分别完全一致。自动测试调用 SyncTeX 工具核对返回行号。另在未应用补丁的官方版本源码中，使用同一份预览缓存的 SyncTeX 文件，在离屏测试中向原生鼠标处理函数发送带 ⌘ 的点击事件。两页分别跳回第 10 行和第 13 行。桌面自动化点击时未能观察到光标移动，仍需区分离屏验证与真实键鼠操作。

[可选宿主补丁](patches/README.md)的 2 项分栏交互与刷新测试以及 Winc 的 2 项 SyncTeX 测试均通过。未将补丁装入官方应用。

## 0.1.0 测试记录

2026-12-18 在 macOS arm64、Winc 0.3.798、TexLab 5.26.0、Node.js 26.15.1 上验证。基准为 [texlab-vscode 5.26.0 的清单](https://github.com/latex-lsp/texlab-vscode/blob/c8d3ecd629616aee74a31ce4280436f9b6ab7343/package.json) 和 [Winc 0.3.798 的插件定义](https://github.com/DEEIX-AI/Winc/blob/328787a7f01c84ad57085677824131c46189eccc/crates/winc-config/plugin.schema.json)。

使用全新的临时 Winc 配置目录和一个本地 TeX 工程启动独立窗口。TexLab 跟踪日志记录了 Winc 发起的初始化、打开文档、行内提示、文档符号和诊断。另行调用插件入口，通过同一个正在运行的会话执行编译、查找环境和依赖图请求。XeLaTeX 写入了 PDF 和 SyncTeX 文件，SyncTeX 能从源文件定位到页面坐标。测试未修改日常 Winc 配置。

## 0.2.0 分栏预览手动回归步骤

以下是复现步骤和预期行为。运行时请使用独立的 Winc 配置目录和临时工程。

1. 按[安装说明](README.md)启用插件。在 macOS 或 Linux 的本地 `.tex` 文件中右键选择 **TexLab · 配置分栏预览**。先关闭两个选项并确认，检查原主题和编译方案是否保持不变。确认 `latex.path` 指向有执行权限的插件入口，LaTeX 与 BibTeX 的手动服务器覆盖和外部阅读器配置已清除。Windows 只检查标准分栏。
2. 再次从命令面板配置分栏，开启白天模式和 XeLaTeX 选项。检查整个 Winc 是否采用浅色主题，F5 是否在 `build/` 中生成 PDF 和 `.synctex.gz`。再次关闭两项时，预期主题恢复原值、编译方案保持当前值。
3. 在多页文档中分别用工具栏、编辑器右键菜单的 **TexLab · 分栏预览 PDF** 和 Ctrl+Alt+F（macOS 为 Control+Option+F）显示分栏。检查左侧源码和右侧 PDF 是否同时可见。这些入口只请求分栏布局。使用适配器时，可对照 F5 的 PDF 与 Winc 缓存中的 PDF 内容。
4. 滚动源码，检查 PDF 是否跟随视口顶部的行。Vim 普通模式下按 `zt` 把当前行移到顶部，再观察同步。macOS 按住 ⌘ 单击 PDF 正文，其他系统按住 Ctrl 单击，检查是否按 SyncTeX 数据返回相应源码。
5. 修改正文并保存，检查预览刷新。若只按 F5 重新编译已保存的文件，在编译完成后再按 ⌘S 或 Ctrl+S 触发预览更新。
6. 在没有可复用 PDF 的新工程中直接打开分栏，检查适配器是否保留 Winc 对项目配置文件的限制，并将预览产物写入缓存。
7. 修改一项与预览无关的编辑器设置，然后从命令面板执行 **TexLab · 恢复分栏配置前的设置**。核对受管理的设置是否恢复到首次配置前，同时保留无关更改。检查 Winc 配置目录下的 `backups/xuestrange.texlab/` 是否保留各次 `config-*.json` 原文并移除 `preview-before.json`。

## 可重复测试

使用 Node.js 20+。完整测试需要在 PATH 中提供 texlab、latexmk、pdflatex、xelatex、synctex、latexindent 和 Graphviz 的 dot。Winc 清单校验与打包另需安装 winc 命令行。测试需要在临时目录创建进程间通信套接字或命名管道。缺少依赖时部分测试会标记为跳过，请检查测试摘要。

```sh
npm run build
npm run check
npm test
npm run package
```

若在旁边检出了指定提交的 texlab-vscode，可运行 `node tools/generate.mjs ../texlab-vscode/package.json` 重新导入。生成器会核对该文件的 SHA-256。普通构建只读取仓库内的快照。

| 测试文件 | 主要断言 |
| --- | --- |
| `test/manifest.test.mjs` | 全部设置键、枚举、有效默认值、设置传递、命令、快捷键、本地化和 VS Code 用户设置迁移。 |
| `test/commands.test.mjs` | 真实 TexLab、pdfLaTeX 和 XeLaTeX，含空格及中文路径，未保存编辑、根文档、依赖图、取消、自动正向搜索、两类清理和错误。 |
| `test/lsp.test.mjs` | 模拟 Winc 客户端，对接真实服务器。验证补全和解析、定义、悬停、引用、重命名、高亮、提示、符号、链接、折叠、两种格式化、增量诊断、保存编译和跨进程取消。 |
| `test/bridge.test.mjs` | 消息分帧、Unicode 和 CRLF、编辑范围、服务器参数、图形生成、无效输入及转义。 |
| `test/setup.test.mjs` | 临时安装目录中的 JSONC 原文备份、主题与编译方案、恢复范围、保留其他设置和无效配置处理。 |
| `test/preview.test.mjs` | PDF 复用、SyncTeX 双向查询、输出目录与自定义文件名、缓存路径限制、等待编译和失败时保留上次可用的 PDF。 |

## 与 VS Code 的差异

- 从 0.2.0 开始，Ctrl+Alt+F、右键菜单的分栏项和工具栏预览按钮调用 Winc 的 [`showPreviewSplit`](https://github.com/DEEIX-AI/Winc/blob/328787a7f01c84ad57085677824131c46189eccc/crates/winc-app/src/app/input/actions.rs#L584)。F5 单独执行 TexLab 编译。Winc 在[首次显示和保存时请求预览](https://github.com/DEEIX-AI/Winc/blob/328787a7f01c84ad57085677824131c46189eccc/crates/winc-app/src/app/preview/latex.rs#L168-L205)，并根据[源码视口和 PDF 点击位置进行同步](https://github.com/DEEIX-AI/Winc/blob/328787a7f01c84ad57085677824131c46189eccc/crates/winc-app/src/app/preview/latex.rs#L664-L729)。分栏操作本身不会定位到光标行。按选区起点调用外部阅读器的命令仍可手动配置。设置转换工具默认跳过外部阅读器配置，`--external` 可保留这些设置。
- 设置页使用 Winc 的控件。列表以 JSON 文本输入，可空值以留空表示。Winc 负责快捷键冲突处理、语言服务器启停、悬停内容渲染和补全排序。VS Code 特有的编辑器默认值、复杂自动配对和未命名文档模式无法通过清单逐项复制。
- 状态栏常驻取消按钮，编译进度由 Winc 的 LSP 界面展示。环境选择使用系统列表，依赖图使用本地 HTML。TexLab 能返回折叠范围和文档链接，但 Winc 0.3.798 使用自己的折叠与链接界面。
- 使用本机 Node.js 和 TexLab。插件包不包含语言服务器二进制文件。常规本地安装目录之外的开发目录、便携版和远程工作区未验证。Linux 与 Windows 有启动适配，未实机测试。
- 自动测试使用独立接收程序核对阅读器收到的行号、PDF 和源文件路径，并用真实 SyncTeX 查询页面。未自动点击图形界面里的所有菜单、热键和 Skim 阅读器。
