import sys
from PySide6.QtWidgets import QMainWindow, QWidget, QVBoxLayout, QHBoxLayout, QPushButton, QFileDialog, QMessageBox, QApplication
from PySide6.QtWebEngineWidgets import QWebEngineView
from PySide6.QtCore import QUrl, Qt
from PySide6.QtGui import QShortcut, QKeySequence, QFont

from .server import ServerThread


class MarkdownEditorWindow(QMainWindow):
    def __init__(self):
        super().__init__()
        self.setWindowTitle("Markdown Editor")
        self.setGeometry(100, 100, 1400, 900)

        # 设置全局字体：英文 Times New Roman，中文宋体
        app = QApplication.instance()
        if app:
            font = QFont("Times New Roman", 10)
            font.setStyleHint(QFont.StyleHint.Serif)
            app.setFont(font)

        # Start local Flask server
        self.server = ServerThread(port=0)
        self.server.start()
        self.server_url = f"http://127.0.0.1:{self.server.actual_port}"

        # Central widget
        central = QWidget()
        self.setCentralWidget(central)
        layout = QVBoxLayout(central)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(0)

        # Toolbar
        toolbar = QHBoxLayout()
        toolbar.setContentsMargins(8, 8, 8, 8)
        toolbar.setSpacing(8)

        self.btn_open = QPushButton("Open")
        self.btn_open_folder = QPushButton("Open Folder")
        self.btn_save = QPushButton("Save")
        self.btn_save_as = QPushButton("Save As")
        self.btn_versions = QPushButton("Version History")
        self.btn_mode = QPushButton("Source")
        self.btn_theme = QPushButton("Dark")
        self.btn_export_html = QPushButton("Export HTML")
        self.btn_save_version = QPushButton("Save Version")
        self.btn_settings = QPushButton("Settings")

        toolbar.addWidget(self.btn_open)
        toolbar.addWidget(self.btn_open_folder)
        toolbar.addWidget(self.btn_save)
        toolbar.addWidget(self.btn_save_as)
        toolbar.addWidget(self.btn_versions)
        toolbar.addWidget(self.btn_save_version)
        toolbar.addStretch()
        toolbar.addWidget(self.btn_settings)
        toolbar.addWidget(self.btn_mode)
        toolbar.addWidget(self.btn_theme)
        toolbar.addWidget(self.btn_export_html)

        # Connect toolbar actions
        self.btn_open.clicked.connect(self.on_open)
        self.btn_open_folder.clicked.connect(self.on_open_folder)
        self.btn_save.clicked.connect(self.on_save)
        self.btn_save_as.clicked.connect(self.on_save_as)
        self.btn_versions.clicked.connect(self.on_versions)
        self.btn_save_version.clicked.connect(self.on_save_version)
        self.btn_settings.clicked.connect(self.on_settings)
        self.btn_mode.clicked.connect(self.on_mode_toggle)
        self.btn_theme.clicked.connect(self.on_theme_toggle)
        self.btn_export_html.clicked.connect(self.on_export_html)

        self.is_dark = False
        self.project_root = None

        toolbar_widget = QWidget()
        toolbar_widget.setLayout(toolbar)
        layout.addWidget(toolbar_widget)

        # Web view (TUI Editor)
        self.web_view = QWebEngineView()
        self.web_view.load(QUrl(self.server_url))
        layout.addWidget(self.web_view, 1)

        self.current_file_path = None
        self._force_close = False

        # Ctrl+S 快捷键
        shortcut_save = QShortcut(QKeySequence("Ctrl+S"), self)
        shortcut_save.activated.connect(self.on_save)

    def on_open(self):
        path, _ = QFileDialog.getOpenFileName(self, "Open Markdown", "", "Markdown Files (*.md);;All Files (*)")
        if path:
            try:
                with open(path, "r", encoding="utf-8") as f:
                    content = f.read()
                js = f"window.loadMarkdown({repr(content)}); window.setCurrentFilePath({repr(path)});"
                self.web_view.page().runJavaScript(js)
                self.current_file_path = path
                self.setWindowTitle(f"Markdown Editor - {path}")
                # 如果已打开项目，刷新文件树以高亮当前文件
                if self.project_root:
                    self._refresh_file_tree()
            except Exception as e:
                QMessageBox.critical(self, "Error", f"Failed to open file:\n{e}")

    def on_open_folder(self):
        folder = QFileDialog.getExistingDirectory(self, "Open Project Folder")
        if not folder:
            return
        self.project_root = folder
        import json
        tree = self._scan_md_files(folder)
        tree_json = json.dumps(tree, ensure_ascii=False)
        js = f"window.loadFileTree({repr(folder)}, {tree_json}); window.expandFileSidebar();"
        self.web_view.page().runJavaScript(js)
        self.setWindowTitle(f"Markdown Editor - {folder}")

    def _scan_md_files(self, root):
        import os
        result = []
        try:
            entries = sorted(os.listdir(root), key=lambda x: (not os.path.isdir(os.path.join(root, x)), x.lower()))
        except OSError:
            return result
        for entry in entries:
            if entry.startswith('.'):
                continue
            full_path = os.path.join(root, entry)
            if os.path.isdir(full_path):
                children = self._scan_md_files(full_path)
                if children:
                    result.append({
                        "name": entry,
                        "path": full_path,
                        "type": "dir",
                        "expanded": False,
                        "children": children,
                    })
            elif entry.lower().endswith(".md"):
                result.append({
                    "name": entry,
                    "path": full_path,
                    "type": "file",
                })
        return result

    def _refresh_file_tree(self):
        if not self.project_root:
            return
        import json
        tree = self._scan_md_files(self.project_root)
        tree_json = json.dumps(tree, ensure_ascii=False)
        js = f"window.loadFileTree({repr(self.project_root)}, {tree_json});"
        self.web_view.page().runJavaScript(js)

    def on_save(self, on_complete=None):
        def callback(path_from_js):
            if path_from_js:
                self._do_save(path_from_js, on_complete)
            else:
                self.on_save_as(on_complete)
        self.web_view.page().runJavaScript("window.currentFilePath;", callback)

    def on_save_as(self, on_complete=None):
        path, _ = QFileDialog.getSaveFileName(self, "Save Markdown", "", "Markdown Files (*.md);;All Files (*)")
        if path:
            if not path.lower().endswith(".md"):
                path += ".md"
            self._do_save(path, on_complete)
            self.current_file_path = path
            js = f"window.setCurrentFilePath({repr(path)});"
            self.web_view.page().runJavaScript(js)
            self.setWindowTitle(f"Markdown Editor - {path}")
        elif on_complete:
            on_complete()

    def _do_save(self, path: str, on_complete=None):
        def callback(content):
            try:
                with open(path, "w", encoding="utf-8") as f:
                    f.write(content)
                # 同步前端 lastSavedContent 与缓存状态
                import json
                js = (
                    f"window.lastSavedContent = {json.dumps(content)}; "
                    f"const fileObj = window.openFiles.find(f => f.path === {repr(path)}); "
                    f"if (fileObj) {{ fileObj.savedContent = {json.dumps(content)}; fileObj.cachedContent = undefined; }} "
                    f"renderTabs();"
                )
                self.web_view.page().runJavaScript(js)
                # 创建 manual 快照
                import requests
                try:
                    requests.post(
                        f"{self.server_url}/api/save",
                        json={"markdown": content, "file_path": path},
                        timeout=2
                    )
                except Exception:
                    pass
                if on_complete:
                    on_complete()
            except Exception as e:
                QMessageBox.critical(self, "Error", f"Failed to save file:\n{e}")

        self.web_view.page().runJavaScript("window.getMarkdown();", callback)

    def on_versions(self):
        self.web_view.page().runJavaScript("window.showVersionHistory();")

    def on_save_version(self):
        self.web_view.page().runJavaScript("window.showCreateVersionDialog();")

    def on_settings(self):
        self.web_view.page().runJavaScript("window.showSettingsDialog();")

    def on_mode_toggle(self):
        def callback(mode):
            new_text = "WYSIWYG" if mode == "markdown" else "Source"
            self.btn_mode.setText(new_text)
        self.web_view.page().runJavaScript("window.toggleAndGetMode();", callback)

    def on_theme_toggle(self):
        self.is_dark = not self.is_dark
        theme = "dark" if self.is_dark else "light"
        self.btn_theme.setText("Light" if self.is_dark else "Dark")
        js = f"window.setTheme('{theme}');"
        self.web_view.page().runJavaScript(js)

    def on_export_html(self):
        path, _ = QFileDialog.getSaveFileName(self, "Export HTML", "", "HTML Files (*.html);;All Files (*)")
        if path:
            if not path.lower().endswith(".html"):
                path += ".html"
            def callback(html):
                try:
                    with open(path, "w", encoding="utf-8") as f:
                        f.write(html)
                except Exception as e:
                    QMessageBox.critical(self, "Error", f"Failed to export HTML:\n{e}")
            self.web_view.page().runJavaScript("window.getHtml();", callback)

    def closeEvent(self, event):
        if self._force_close:
            self.server.shutdown()
            event.accept()
            return

        event.ignore()

        def handle_check(result):
            has_unsaved = bool(result)
            if has_unsaved:
                reply = QMessageBox.question(
                    self, "Unsaved Changes",
                    "There are unsaved changes. Save before closing?",
                    QMessageBox.StandardButton.Save | QMessageBox.StandardButton.Discard | QMessageBox.StandardButton.Cancel
                )
                if reply == QMessageBox.StandardButton.Save:
                    def after_save():
                        self._force_close = True
                        self.close()
                    self.on_save(after_save)
                elif reply == QMessageBox.StandardButton.Discard:
                    self._force_close = True
                    self.close()
                # Cancel: do nothing
            else:
                self._force_close = True
                self.close()

        self.web_view.page().runJavaScript(
            "!!window.openFiles && window.openFiles.some(f => f.cachedContent !== undefined && f.cachedContent !== f.savedContent);",
            handle_check
        )
