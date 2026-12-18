# 验证范围与已知差异

## 测试环境

2026-12-18 在 macOS arm64、Winc 0.3.798、TexLab 5.26.0、Node.js 26.15.1 上验证。基准为 [texlab-vscode 5.26.0 的清单](https://github.com/latex-lsp/texlab-vscode/blob/c8d3ecd629616aee74a31ce4280436f9b6ab7343/package.json) 和 [Winc 0.3.798 的插件定义](https://github.com/DEEIX-AI/Winc/blob/328787a7f01c84ad57085677824131c46189eccc/crates/winc-config/plugin.schema.json)。

使用全新的临时 Winc 配置目录和一个本地 TeX 工程启动独立窗口。TexLab 跟踪日志记录了 Winc 发起的初始化、打开文档、行内提示、文档符号和诊断。另行调用插件入口，通过同一个正在运行的会话执行编译、查找环境和依赖图请求。XeLaTeX 写入了 PDF 和 SyncTeX 文件，SyncTeX 能从源文件定位到页面坐标。测试未修改日常 Winc 配置。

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

## 与 VS Code 的差异

- 设置页使用 Winc 的控件。列表以 JSON 文本输入，可空值以留空表示。Winc 负责快捷键冲突处理、语言服务器启停、悬停内容渲染和补全排序。VS Code 特有的编辑器默认值、复杂自动配对和未命名文档模式无法通过清单逐项复制。
- 状态栏常驻取消按钮，编译进度由 Winc 的 LSP 界面展示。环境选择使用系统列表，依赖图使用本地 HTML。TexLab 能返回折叠范围和文档链接，但 Winc 0.3.798 使用自己的折叠与链接界面。
- 使用本机 Node.js 和 TexLab。插件包不包含语言服务器二进制文件。常规本地安装目录之外的开发目录、便携版和远程工作区未验证。Linux 与 Windows 有启动适配，未实机测试。
- 自动测试使用独立接收程序核对阅读器收到的行号、PDF 和源文件路径，并用真实 SyncTeX 查询页面。未自动点击图形界面里的所有菜单、热键和 Skim 阅读器。
