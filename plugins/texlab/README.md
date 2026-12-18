# TexLab for Winc

[中文指南](README.zh-CN.md) · [Source and tests](https://github.com/xuestrange/texlab-winc)

An independent GPL-3.0-only port of [texlab-vscode 5.26.0](https://github.com/latex-lsp/texlab-vscode) for local Winc projects. Requires Winc 0.3.798 or later, Node.js 20+ and an installed TexLab server. Install a TeX distribution with latexmk for builds, latexindent for the default LaTeX formatter and ChkTeX for extra checks. Graphviz renders the interactive dependency graph. Without dot, the original DOT is still available.

## Getting started

In Winc, open Settings → Plugins → Add Plugin and enter the Git URL `https://github.com/xuestrange/texlab-winc.git`. Alternatively choose a ZIP or the plugin folder. Enable TexLab, allow Node, enable LSP and approve the language server when prompted. Set `texlab.server.path` if TexLab is outside PATH. Winc may ask for approval again when settings change.

## Set up split preview in the plugin

In 0.2.0 on macOS and Linux, open a local `.tex` file. Right-click in the editor or use the command palette and choose **TexLab · Configure split PDF preview**. Review the options and confirm. Winc remembers your choices. Linux also needs Poppler's `pdfinfo` and `pdftoppm`.

| Option | Initial default | Effect |
| --- | --- | --- |
| Always use light mode throughout Winc | On | Applies a light theme to the entire editor across all projects. Turn it off to keep your original theme. Turning it off after an earlier setup restores your original theme. |
| Replace build recipe with XeLaTeX + SyncTeX in build/ | Off | Replaces the build command and arguments, redirects PDF, log and auxiliary files to `./build`, and clears any custom output filename. Leave it off to keep the current recipe. |

Once confirmed, setup backs up Winc's `config.json`, makes the adapter executable and sets the global `latex.path` to the installed script. It removes manual `lsp.commands.latex` and `lsp.commands.bibtex` overrides so Winc can use the plugin's servers. It also clears the external viewer command and arguments and disables automatic external forward search.

Windows supports Winc's standard split preview. Winc compiles its own preview on Windows and on systems where you skip setup. If you skip setup, check for manual language server overrides that may mask the plugin.

## Build and navigate the PDF

1. Press **F5** to save and build. F5 leaves the current layout unchanged.
2. Choose **TexLab · Split PDF preview** in the toolbar or the editor context menu, or press **Ctrl+Alt+F** (**Control+Option+F** on macOS). All three invoke Winc's `showPreviewSplit` action. Winc displays the source on the left and the PDF on the right. This action does not jump to the cursor or selection.
3. With `-synctex=1`, the PDF follows the top visible source line as you scroll. In Vim normal mode, press `zt` to move the cursor line to the top of the viewport. To jump back to the source, **Cmd-click** the PDF text on macOS or **Ctrl-click** on other platforms.

Winc requests a preview when you first open the pane and when you save a `.tex` file. Leave `texlab.build.onSave` off unless you also want TexLab to build on save. If F5 runs on an unchanged file and the preview is stale, press **Cmd+S / Ctrl+S** in the source after the build to refresh it.

The adapter waits for any TexLab build it detects, then copies an up-to-date PDF and available `.log` and `.synctex.gz` files to Winc's preview cache. If that build produces no current PDF, check its output path and errors. If there is no current PDF or active build, the adapter runs `latexmk` with Winc's project configuration restrictions, writing output to the cache. The compiler arguments may differ from F5. Use `% !TEX program = xelatex` in the main file to request XeLaTeX. In a chapter, `% !TEX root = ../main.tex` can identify the main document.

## Restore settings and find backups

If you ran setup, use **TexLab · Restore pre-preview settings** in the command palette before disabling or uninstalling the plugin. This restores the preview path, language server overrides and external viewer settings from the first setup. It also restores the original build recipe and theme if setup replaced them. Changes to unrelated settings are preserved. Leaving the XeLaTeX option off on a subsequent setup keeps the current recipe. Use the restore command to undo a previous replacement.

- On macOS, backups are in `~/Library/Application Support/winc/backups/xuestrange.texlab/`.
- On Linux, the default is `~/.config/winc/backups/xuestrange.texlab/`. An absolute `XDG_CONFIG_HOME` replaces `~/.config`.

Before each setup or restore, the plugin saves a complete copy of `config.json` as `config-*.json`. These copies preserve comments and formatting that are lost when the plugin rewrites the live JSON file. A successful restore removes `preview-before.json` and keeps the full copies. Treat the backups as private.

## Optional external forward search

The split preview needs no external viewer. When upgrading, turn off `texlab.build.forwardSearchAfter` to avoid launching a previously configured viewer on F5. The repository's `tools/convert.mjs` skips external viewer settings by default. Add `--external` to retain them. To send the selection start to an external viewer manually, configure `texlab.forwardSearch.executable` and `texlab.forwardSearch.args`, then run the forward search command from the palette. The shortcut still opens the split preview.

## Other commands and settings

Search the command palette for LaTeX to cancel builds, clean auxiliary files, clean all artifacts including the PDF, change the innermost environment, choose an enclosing environment or inspect the dependency graph. The stop button is in the status bar. Choose environments with the system picker on macOS, Zenity on Linux or Windows Forms on Windows. Install the Winc CLI to jump to the selected line.

The settings page preserves all 44 upstream keys. Enter arrays as JSON and leave nullable fields empty. If you customize `texlab.build.args`, keep the output directory in sync with the PDF, log and auxiliary directory settings. Only run tools in trusted projects. Log files may contain your source.

## Integration

The bundled Node script proxies stdio LSP to TexLab and answers configuration requests. Normal language features use Winc's native UI. TexLab commands use a private local socket or named pipe to reach the matching live server. If the server is unavailable, manual commands can use an isolated server. Environment changes are applied by Winc to the unchanged editor revision and can be undone. Document commands require a file path and have Winc's 16 MiB document input limit. Use a standard local install. Remote workspaces, portable paths and development symlinks are outside the tested scope.
