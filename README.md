# TexLab for Winc

在 [Winc](https://github.com/DEEIX-AI/Winc) 中使用 [TexLab](https://github.com/latex-lsp/texlab) 编辑 LaTeX 和 BibTeX。移植自 [texlab-vscode 5.26.0](https://github.com/latex-lsp/texlab-vscode/tree/c8d3ecd629616aee74a31ce4280436f9b6ab7343)，保留全部 44 项设置的键名、有效默认值、枚举选项、8 个命令和 2 个快捷键。提供简体中文和英文界面。

[English guide](plugins/texlab/README.md) · [设置与命令](plugins/texlab/README.zh-CN.md) · [测试与已知差异](TESTING.md)

## 安装

1. 使用 Winc 0.3.798 或更高版本，安装 Node.js 20+ 和 TexLab，推荐 TexLab 5.26.0。macOS 可用 `brew install node texlab graphviz`。编译还需要 MacTeX 或其他包含 `latexmk` 的 TeX 发行版。
2. 在 Winc 打开 **设置 → 插件 → 添加插件 → Git 地址**，粘贴下面的仓库地址。

   ```text
   https://github.com/xuestrange/texlab-winc.git
   ```

3. 选择 **TexLab**，启用插件，允许它运行 `node`。打开本地的 `.tex` 或 `.bib` 文件，按提示启用语言服务。插件 ID 为 `xuestrange.texlab`。
4. 如果以前手动设置了 `lsp.commands.latex` 或 `lsp.commands.bibtex`，请先备份配置，再将相应语言的服务器恢复为默认。Winc 优先使用手动命令，直接执行 `texlab` 会绕过插件的设置。保留其他语言的配置，也可以继续使用原有的 Winc LaTeX 插件。

**按 F5 编译**。在 LaTeX 文件里按 **Ctrl+Alt+F** 做正向搜索，macOS 使用 **Control+Option+F**。先配置支持 SyncTeX 的阅读器。默认编译配方为 `latexmk -pdf`，不会自动启用 XeLaTeX、保存即编译或正向搜索。

## 从 VS Code 迁移

单项可直接在 Winc 的 TexLab 设置页填写。数组使用 JSON 文本，例如 `["-xelatex","-synctex=1","-interaction=nonstopmode","%f"]`。留空的可空项对应 `null`。

仓库提供只读转换工具。以下 macOS 示例从 VS Code 的用户设置中选取已显式配置的 TexLab 键，输出 Winc 的配置片段，支持注释和末尾逗号。

```sh
node tools/convert.mjs "$HOME/Library/Application Support/Code/User/settings.json"
```

只合并输出中的 `plugins.settings["xuestrange.texlab"]`，保留其他配置。工具不修改任何编辑器文件。请检查自定义程序、参数以及 `--shell-escape` 等选项，编译前确认工程来源可信。

## 开发

```sh
npm run build
npm run check
npm test
npm run package
```

没有第三方 npm 依赖。Winc 的安装器只打包清单引用的程序文件，因此仓库同时包含 `src/` 和生成的单文件入口。修改源码后请重新生成。安装 Git 版或 ZIP 版均无需执行构建命令。命令需要本地工作区及常规 Winc 安装目录。

本项目是独立移植版，采用 GPL-3.0-only。上游归属与修改说明见 [LICENSE-NOTICE](plugins/texlab/LICENSE-NOTICE)。
