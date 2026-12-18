# 可选的 Winc 0.3.798 源码补丁

[补丁](winc-0.3.798-synctex.patch)针对 [Winc 0.3.798 的指定提交](https://github.com/DEEIX-AI/Winc/tree/328787a7f01c84ad57085677824131c46189eccc)。它只供开发或向上游移植时使用。安装 TexLab 插件不会应用这个补丁，也不会修改官方应用。

官方版和插件已经支持分栏、源码滚动同步和按住 ⌘ 单击 PDF 返回源码。官方版没有把 PDF 右键菜单、鼠标坐标或预览滚动位置开放给插件。此补丁给 Winc 本身增加以下功能。

| 已经打开 LaTeX 分栏时 | 行为 |
| --- | --- |
| Ctrl+Alt+F 或源码区右键“在 PDF 预览中定位当前行” | 用 SyncTeX 定位到当前源码行，在 PDF 中标记对应位置。 |
| Ctrl+Alt+B | 按 PDF 上的鼠标位置回源。指针没有落在页面上时取预览可视区域中心。 |
| PDF 右键“跳转到 LaTeX 源码” | 按右键位置回源。 |
| TexLab 编译成功 | 已存在且空闲的当前文档预览重新请求 PDF。运行中的预览任务保持不变。 |

macOS 的快捷键使用 Control 和 Option。需要编译时生成 SyncTeX。公式、浮动体或空白处有时只能定位到相邻的源码行。快捷键仅在 LaTeX 分栏中优先处理。

## 在独立源码目录里验证

从本插件仓库的根目录运行以下命令。使用 Winc 锁定的 Rust 版本。

```sh
git clone https://github.com/DEEIX-AI/Winc.git winc-source
git -C winc-source checkout --detach 328787a7f01c84ad57085677824131c46189eccc
git -C winc-source apply --check ../patches/winc-0.3.798-synctex.patch
git -C winc-source apply ../patches/winc-0.3.798-synctex.patch
cd winc-source
cargo test --locked -p winc-app --lib synctex_
cargo test --locked -p winc-preview --lib synctex::
```

补丁依据 Winc 项目的 GNU GPL v3 或更高版本授权，保留 Winc 作者和贡献者的权利。修改日期为 2026-12-18，内容涉及 LaTeX 分栏输入、菜单、定位标记、编译通知、本地化及相关测试。
