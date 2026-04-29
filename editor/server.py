import os
import json
from flask import Flask, send_from_directory, request, jsonify
from threading import Thread
from werkzeug.serving import make_server

from .version_manager import VersionManager, DATA_DIR

web_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), "web")
app = Flask(__name__, static_folder=web_dir)

_state = {
    "markdown": "# Hello Markdown Editor\n\nStart editing in WYSIWYG mode.\n",
    "file_path": None,
}

version_mgr = VersionManager()

# ------------------------------------------------------------------ #
# 配置管理
# ------------------------------------------------------------------ #

SETTINGS_PATH = os.path.join(DATA_DIR, "settings.json")
DEFAULT_SETTINGS = {
    "auto_snapshot_interval_minutes": 5,
    "max_auto_snapshots": 100,
}


def load_settings():
    if os.path.isfile(SETTINGS_PATH):
        try:
            with open(SETTINGS_PATH, "r", encoding="utf-8") as f:
                settings = json.load(f)
            # 补全默认值
            for k, v in DEFAULT_SETTINGS.items():
                if k not in settings:
                    settings[k] = v
            return settings
        except Exception:
            pass
    return dict(DEFAULT_SETTINGS)


def save_settings(settings):
    with open(SETTINGS_PATH, "w", encoding="utf-8") as f:
        json.dump(settings, f, ensure_ascii=False, indent=2)


@app.route("/")
def index():
    return send_from_directory(web_dir, "index.html")


@app.route("/<path:path>")
def static_files(path):
    return send_from_directory(web_dir, path)


@app.route("/api/content", methods=["GET", "POST"])
def content():
    if request.method == "POST":
        data = request.get_json(silent=True) or {}
        if "markdown" in data:
            _state["markdown"] = data["markdown"]
        return jsonify({"ok": True})
    return jsonify({"markdown": _state["markdown"]})


@app.route("/api/save", methods=["POST"])
def save():
    data = request.get_json(silent=True) or {}
    _state["markdown"] = data.get("markdown", _state["markdown"])
    _state["file_path"] = data.get("file_path", _state["file_path"])
    return jsonify({"ok": True, "path": _state["file_path"]})


# ------------------------------------------------------------------ #
# 版本管理 API
# ------------------------------------------------------------------ #

@app.route("/api/snapshots", methods=["POST"])
def create_snapshot():
    data = request.get_json(silent=True) or {}
    file_path = data.get("file_path") or _state.get("file_path")
    content = data.get("content", _state.get("markdown", ""))
    snap_type = data.get("type", "manual")
    title = data.get("title", "")
    description = data.get("description", "")
    if not file_path:
        return jsonify({"ok": False, "error": "file_path is required"}), 400
    snap_id = version_mgr.create_snapshot(file_path, content, snap_type, title, description)
    return jsonify({"ok": True, "id": snap_id})


@app.route("/api/snapshots", methods=["GET"])
def list_snapshots():
    file_path = request.args.get("file_path") or _state.get("file_path")
    if not file_path:
        return jsonify({"ok": False, "error": "file_path is required"}), 400
    snapshots = version_mgr.list_snapshots(file_path)
    return jsonify({"ok": True, "snapshots": snapshots})


@app.route("/api/snapshots/<int:snap_id>", methods=["GET"])
def get_snapshot(snap_id):
    snap = version_mgr.get_snapshot(snap_id)
    if not snap:
        return jsonify({"ok": False, "error": "snapshot not found"}), 404
    return jsonify({"ok": True, "snapshot": snap})


@app.route("/api/snapshots/<int:snap_id>/diff", methods=["POST"])
def diff_snapshot(snap_id):
    data = request.get_json(silent=True) or {}
    current_content = data.get("content")
    if current_content is not None:
        diffs = version_mgr.diff_against_current(snap_id, current_content)
    else:
        other_id = data.get("other_id")
        if not other_id:
            return jsonify({"ok": False, "error": "other_id or content required"}), 400
        diffs = version_mgr.diff_snapshots(snap_id, int(other_id))
    return jsonify({"ok": True, "diffs": diffs})


@app.route("/api/snapshots/<int:snap_id>/rollback", methods=["POST"])
def rollback_snapshot(snap_id):
    """回滚到指定快照，并将回滚后的内容作为新版本追加。"""
    data = request.get_json(silent=True) or {}
    file_path = data.get("file_path") or _state.get("file_path")
    snap = version_mgr.get_snapshot(snap_id)
    if not snap:
        return jsonify({"ok": False, "error": "snapshot not found"}), 404

    content = snap["content"]
    if file_path:
        # 将当前内容保存为新快照（回滚保护）
        current = data.get("current_content", _state.get("markdown", ""))
        version_mgr.create_snapshot(
            file_path, current, snapshot_type="auto",
            title="Before Rollback", description="before rollback"
        )
        # 回滚后的内容也作为新版本
        version_mgr.create_snapshot(
            file_path, content, snapshot_type="auto",
            title=f"Rollback to #{snap_id}", description=f"rollback to #{snap_id}"
        )

    _state["markdown"] = content
    return jsonify({"ok": True, "content": content})


@app.route("/api/settings", methods=["GET", "POST"])
def settings_api():
    if request.method == "POST":
        data = request.get_json(silent=True) or {}
        current = load_settings()
        for k, v in data.items():
            if k in DEFAULT_SETTINGS:
                current[k] = v
        save_settings(current)
        return jsonify({"ok": True, "settings": current})
    return jsonify({"ok": True, "settings": load_settings()})


@app.route("/api/snapshots/cleanup", methods=["POST"])
def cleanup_snapshots():
    data = request.get_json(silent=True) or {}
    file_path = data.get("file_path") or _state.get("file_path")
    if not file_path:
        return jsonify({"ok": False, "error": "file_path is required"}), 400
    deleted = version_mgr.cleanup_old_snapshots(file_path, max_auto=data.get("max_auto", 100))
    return jsonify({"ok": True, "deleted": deleted})


# ------------------------------------------------------------------ #
# 项目文件管理 API
# ------------------------------------------------------------------ #

@app.route("/api/project/open", methods=["POST"])
def open_project():
    data = request.get_json(silent=True) or {}
    root = data.get("root")
    if not root or not os.path.isdir(root):
        return jsonify({"ok": False, "error": "invalid root directory"}), 400

    tree = _build_file_tree(root)
    _state["project_root"] = root
    return jsonify({"ok": True, "root": root, "tree": tree})


@app.route("/api/project/files", methods=["GET"])
def get_project_files():
    root = _state.get("project_root")
    if not root:
        return jsonify({"ok": False, "error": "no project opened"}), 400
    tree = _build_file_tree(root)
    return jsonify({"ok": True, "root": root, "tree": tree})


def _build_file_tree(root):
    """递归构建 Markdown 文件树，仅包含 .md 文件和包含 .md 文件的目录。"""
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
            children = _build_file_tree(full_path)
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


@app.route("/api/file/switch", methods=["POST"])
def switch_file():
    """切换到新文件。仅在用户明确要求保存时才写入当前文件。"""
    data = request.get_json(silent=True) or {}
    current_path = data.get("current_path")
    current_content = data.get("current_content", "")
    save_current = data.get("save_current", False)
    new_path = data.get("new_path")

    # 仅在用户选择保存时写入当前文件（不自动创建版本记录）
    if save_current and current_path:
        try:
            with open(current_path, "w", encoding="utf-8") as f:
                f.write(current_content)
        except Exception as e:
            return jsonify({"ok": False, "error": f"save current file failed: {e}"}), 500

    # 读取新文件
    content = ""
    if new_path and os.path.isfile(new_path):
        try:
            with open(new_path, "r", encoding="utf-8") as f:
                content = f.read()
        except Exception as e:
            return jsonify({"ok": False, "error": f"read new file failed: {e}"}), 500

    _state["file_path"] = new_path
    _state["markdown"] = content
    return jsonify({"ok": True, "content": content})


@app.route("/api/file/save_disk", methods=["POST"])
def save_disk():
    """直接写入磁盘。用于前端关闭标签时保存文件。"""
    data = request.get_json(silent=True) or {}
    path = data.get("file_path")
    content = data.get("content", "")
    if not path:
        return jsonify({"ok": False, "error": "file_path is required"}), 400
    try:
        with open(path, "w", encoding="utf-8") as f:
            f.write(content)
        _state["markdown"] = content
        _state["file_path"] = path
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 500


@app.route("/api/file/opened", methods=["POST"])
def file_opened():
    """通知后端某个文件已被打开，创建初始快照（仅当该文件无任何快照时）。"""
    data = request.get_json(silent=True) or {}
    file_path = data.get("file_path") or _state.get("file_path")
    content = data.get("content", _state.get("markdown", ""))
    if not file_path:
        return jsonify({"ok": False, "error": "file_path is required"}), 400
    snap_id = version_mgr.open_snapshot(file_path, content)
    return jsonify({"ok": True, "id": snap_id})


# ------------------------------------------------------------------ #
# Agent 预修改快照
# ------------------------------------------------------------------ #

@app.route("/api/snapshots/agent_pre", methods=["POST"])
def agent_pre_snapshot():
    data = request.get_json(silent=True) or {}
    file_path = data.get("file_path") or _state.get("file_path")
    content = data.get("content", _state.get("markdown", ""))
    if not file_path:
        return jsonify({"ok": False, "error": "file_path is required"}), 400
    snap_id = version_mgr.agent_pre_snapshot(file_path, content)
    return jsonify({"ok": True, "id": snap_id})


# ------------------------------------------------------------------ #
# Action queue for JS -> Python bridge
# ------------------------------------------------------------------ #
_action_queue = []


@app.route("/api/action", methods=["POST"])
def action():
    data = request.get_json(silent=True) or {}
    _action_queue.append(data)
    return jsonify({"ok": True})


def get_next_action():
    if _action_queue:
        return _action_queue.pop(0)
    return None


class ServerThread(Thread):
    def __init__(self, port: int = 0):
        super().__init__(daemon=True)
        self.port = port
        self._server = make_server("127.0.0.1", port, app, threaded=True)
        self.actual_port = self._server.server_address[1]

    def run(self):
        self._server.serve_forever()

    def shutdown(self):
        self._server.shutdown()
