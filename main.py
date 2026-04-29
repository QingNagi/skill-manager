import sys
from PySide6.QtWidgets import QApplication
from editor.app_window import MarkdownEditorWindow


def main():
    app = QApplication(sys.argv)
    window = MarkdownEditorWindow()
    window.show()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
