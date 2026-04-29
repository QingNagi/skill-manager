# Markdown Editor

一款基于 **Python + PySide6 + Flask** 的桌面端 Markdown 编辑器，支持**渲染态直接编辑**（WYSIWYG）、**本地版本管理**（类 Git）、**暗黑/亮色主题切换**和 **Agent 内容辅助**（开发中）。

---

## 功能特性

- **WYSIWYG 渲染态编辑**：基于 TUI Editor，在渲染后的界面中直接点击、输入、编辑，无需记忆 Markdown 语法
- **源码/WYSIWYG 双模式切换**：一键切换渲染态与 Markdown 源码编辑模式
- **本地版本管理**：SQLite 存储历史快照，支持手动创建带标题/描述的版本、自动定时快照、Diff 对比、一键回滚、流程线时间线展示
- **动漫风暗黑/亮色主题**：以天蓝/aqua为基调的亮色模式，深蓝黑霓虹风格的暗黑模式，支持自动检测系统主题偏好
- **强调色自定义**：Settings 中支持切换主题强调色（Sky Blue / Aqua / Orange / Red / Green），亮色/暗色模式均有独立配色映射
- **文件管理**：打开文件/文件夹、保存/另存为、导出 HTML、多标签页编辑
- **可拖拽文件树**：左侧项目文件树支持拖拽调整宽度，支持折叠/展开
- **软件设置**：支持修改自动快照间隔、主题强调色等配置，持久化保存
- **Agent 内容辅助**（开发中）：续写、润色、扩写、翻译、智能插入

---

## 技术架构

```
PySide6 MainWindow
├── Qt Toolbar (Open / Save / Versions / Mode / Theme / Export)
├── QWebEngineView ──→ http://127.0.0.1:xxxx/
│   └── TUI Editor (WYSIWYG) + 版本历史侧边栏
└── Flask 本地服务
    ├── 静态文件 (web/index.html, editor.js, style.css)
    ├── REST API (content / save / snapshots)
    └── 版本管理引擎 (SQLite + diff-match-patch)
```

### 核心设计决策

| 设计点 | 方案 | 原因 |
|--------|------|------|
| 桌面框架 | PySide6 (Qt) | Python 原生 GUI，跨平台，`QWebEngineView` 可内嵌现代 Web 编辑器 |
| 编辑器 | TUI Editor (CDN) | 成熟稳定的 WYSIWYG Markdown 编辑器，无需 Node 构建 |
| 核心逻辑语言 | Python | 用户熟悉 Python 生态，文件/版本/Agent 逻辑全部用 Python 实现 |
| 通信方式 | `runJavaScript` + Flask API | JS-Python 双向桥接：Python 调用前端 API，前端通过 `fetch` 调用本地服务 |
| 版本存储 | SQLite | 结构化查询、事务安全，存储在 `~/.markdown_editor/versions.db` |
| Diff 计算 | diff-match-patch | Google 开源库，实时语义化 Diff，无需预存增量 |
| 主题方案 | `body.dark` CSS 类 | 覆盖 TUI Editor 全部 UI 元素 + 自定义组件，两套完整样式 |

---

## 安装

### 环境要求

- Python 3.10+
- Windows / macOS / Linux

### 安装依赖

```bash
pip install -r requirements.txt
```

依赖列表：
- `PySide6>=6.5.0` — Qt 桌面框架
- `flask>=3.0.0` — 本地 HTTP 服务
- `requests>=2.31.0` — HTTP 请求（Agent API 用）
- `diff-match-patch>=20200713` — Diff 计算

---

## 使用方法

### 启动应用

```bash
python main.py
```

### 基本操作

| 功能 | 操作 |
|------|------|
| 打开文件 | 点击 **Open** 或拖入 `.md` 文件 |
| 打开文件夹 | 点击 **Open Folder** 加载项目文件树 |
| 保存 | 点击 **Save**（Ctrl+S） |
| 另存为 | 点击 **Save As** |
| 创建版本 | 点击 **Save Version**，输入标题与描述 |
| 查看版本历史 | 点击 **Version History** |
| 软件设置 | 点击 **Settings** 修改自动快照间隔、主题强调色等 |
| 切换编辑模式 | 点击 **Source** / **WYSIWYG** |
| 切换主题 | 点击 **Dark** / **Light** |
| 导出 HTML | 点击 **Export HTML** |

### 版本管理

1. 点击 **Save Version** 手动创建版本快照，需输入版本标题和更新描述
2. 点击 **Version History** 打开右侧侧边栏，以**流程线时间线**查看所有版本
3. 点击任意版本节点查看与当前内容的 **Diff 对比**（绿色新增 / 红色删除）
4. 点击 **Rollback** 回滚到该版本，当前内容会自动保存为新快照（不丢失历史）

### 自动时间快照

- 编辑器会按照 **Settings** 中设置的间隔（默认 5 分钟）自动保存当前编辑状态
- 仅在内容发生变化时才会创建新的自动快照，避免重复记录
- 自动快照以灰色节点展示在时间线中，可与手动版本一起查看或回滚
- 自动快照数量上限为 100 个，超出后按 LRU 自动清理旧记录

### 多标签页

- 从文件树点击文件或打开新文件时，会自动在标签栏创建新标签
- 标签栏显示未保存状态（红点提示）
- 切换标签时保留每个文件的编辑状态（包括未保存修改），无需确认即可自由切换
- 支持关闭当前标签后自动切换到相邻标签

### 编辑模式说明

- **WYSIWYG 模式**：直接渲染态编辑，所见即所得
- **Source 模式**：纯 Markdown 源码编辑，适合高级用户精细调整

---

## 项目结构

```
markdown-editor/
├── main.py                 # 应用入口
├── requirements.txt        # Python 依赖
├── README.md               # 本文件
├── editor/                 # Python 核心模块
│   ├── __init__.py
│   ├── app_window.py       # PySide6 主窗口（工具栏 + WebView）
│   ├── server.py           # Flask 本地服务（API + 静态文件）
│   └── version_manager.py  # 版本管理引擎（SQLite + Diff）
└── web/                    # 前端资源
    ├── index.html          # 页面框架
    ├── editor.js           # TUI Editor 初始化 + 主题/模式/版本管理逻辑
    └── style.css           # 亮色/暗色两套完整主题样式
```

---

## 配置与数据

- **版本数据库**：`~/.markdown_editor/versions.db`（SQLite）
- **软件设置**：`~/.markdown_editor/settings.json`，支持配置自动快照间隔、主题强调色等
- **主题偏好**：保存在浏览器 `localStorage` 中
- **自动快照上限**：默认保留最近 100 个自动快照，手动标记版本无上限
- **强调色配置**：`accent_color` 可选 `sky` / `aqua` / `orange` / `red` / `green`

### 已知问题修复

- **文件树侧边栏折叠恢复**：修复侧边栏收起后浮动恢复按钮偶发失效的问题，优化 flex 折叠兼容性与按钮层级
- **版本历史侧边栏折叠恢复**：版本历史侧边栏支持折叠/展开，折叠后可在编辑器右侧通过浮动按钮恢复打开
- **版本历史侧边栏拖拽调整**：新增专用拖拽条，支持拖动调整版本历史侧边栏宽度
- **侧边栏拖拽折叠停顿**：拖动到最小宽度后继续拖拽不会立刻折叠，而是经过一段"停顿区"（50px~120px）后才自动收起
- **动漫风格 UI 全面改版**：引入 Nunito/Quicksand 圆体字体，天蓝/aqua/橙/红/绿霓虹配色，渐变按钮与发光时间线节点，更大圆角与 hover 上浮动效
- **多标签页切换优化**：切换文件时不再弹出保存确认，改为内存缓存机制保留每个标签的编辑状态
- **Settings 强调色选择**：新增主题强调色选择器（Sky Blue / Aqua / Orange / Red / Green），亮色/暗色模式均有独立配色映射，通过 CSS 变量动态生效

---

## 开发计划

- [x] WYSIWYG 渲染态编辑
- [x] 文件打开/保存/导出
- [x] 本地版本管理（手动版本 / 自动快照 / Diff / 回滚 / 流程线时间线 / 侧边栏折叠展开 / 拖拽调整宽度）
- [x] 暗黑/亮色主题切换
- [x] 源码/WYSIWYG 模式切换
- [x] 文件树侧边栏（可拖拽 / 折叠恢复）
- [x] 多标签页编辑（未保存提示 / 切换无确认 / 状态缓存）
- [x] 软件设置（自动快照间隔 / 主题强调色配置）
- [x] 动漫风格 UI 全面改版（天蓝/aqua/橙/红/绿霓虹配色 / 渐变按钮 / 发光时间线）
- [x] 主题强调色自定义（Sky Blue / Aqua / Orange / Red / Green）
- [ ] Agent 内容辅助（续写 / 润色 / 扩写 / 翻译）
- [ ] Agent 修改 Diff 预览与确认
- [ ] 斜杠命令菜单（`/` 快速插入块）
- [ ] 打包发布（PyInstaller）

---

## License

MIT
