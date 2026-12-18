# TexLab for Winc

[中文指南](README.zh-CN.md) · [Source and tests](https://github.com/xuestrange/texlab-winc)

An independent GPL-3.0-only port of [texlab-vscode 5.26.0](https://github.com/latex-lsp/texlab-vscode) for local Winc projects. Requires Winc 0.3.798 or later, Node.js 20+ and an installed TexLab server. Install a TeX distribution with latexmk for builds, latexindent for the default LaTeX formatter and ChkTeX for extra checks. Graphviz renders the interactive dependency graph. Without dot, the original DOT is still available.

## Getting started

In Winc, open Settings → Plugins → Add Plugin and enter the Git URL `https://github.com/xuestrange/texlab-winc.git`. Alternatively choose a ZIP or the plugin folder. Enable TexLab, allow Node, enable LSP and approve the language server when prompted. Restore the default LaTeX and BibTeX servers if explicit `lsp.commands` overrides are masking the plugin. Set `texlab.server.path` if TexLab is outside PATH. Winc may ask for approval again when settings change.

Use **F5** to save and build. **Ctrl+Alt+F** performs a forward search from the selection start. Set a SyncTeX viewer first. With Skim, use `/Applications/Skim.app/Contents/SharedSupport/displayline` and `["-r","%l","%p","%f"]`. On macOS, Alt means Option.

Search the command palette for LaTeX to cancel builds, clean auxiliary files, clean all artifacts including the PDF, change the innermost environment, choose an enclosing environment or inspect the dependency graph. The stop button is in the status bar. Choose environments with the system picker on macOS, Zenity on Linux or Windows Forms on Windows. Install the Winc CLI to jump to the selected line.

The settings page preserves all 44 upstream keys. Enter arrays as JSON and leave nullable fields empty. For example, set `texlab.build.args` to `["-xelatex","-synctex=1","-interaction=nonstopmode","%f"]` for XeLaTeX. Only run tools in trusted projects. Log files may contain your source.

## Integration

The bundled Node script proxies stdio LSP to TexLab and answers configuration requests. Normal language features use Winc's native UI. Each background command uses a private local socket or named pipe to reach the matching live server. If the server is unavailable, manual commands can use an isolated server. Environment changes are applied by Winc to the unchanged editor revision and can be undone. Commands require a file path and have Winc's 16 MiB document input limit. Use a standard local install. Remote workspaces, portable paths and development symlinks are outside the tested scope.
