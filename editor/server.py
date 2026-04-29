import os
import json
from flask import Flask, send_from_directory, request, jsonify
from threading import Thread
from werkzeug.serving import make_server

from .version_manager import VersionManager, DATA_DIR

web_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), "web")
app = Flask(__name__, static_folder=web_dir)

version_mgr = VersionManager()

# ------------------------------------------------------------------ #
# 配置管理
# ------------------------------------------------------------------ #

SETTINGS_PATH = os.path.join(DATA_DIR, "settings.json")
DEFAULT_SETTINGS = {
    "auto_snapshot_interval_minutes": 5,
    "max_auto_snapshots": 100,
    "ai_api_key": "",
    "ai_base_url": "",
    "ai_model": "",
}


def load_settings():
    if os.path.isfile(SETTINGS_PATH):
        try:
            with open(SETTINGS_PATH, "r", encoding="utf-8") as f:
                settings = json.load(f)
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


# ------------------------------------------------------------------ #
# 版本管理 API
# ------------------------------------------------------------------ #

@app.route("/api/snapshots", methods=["POST"])
def create_snapshot():
    data = request.get_json(silent=True) or {}
    file_path = data.get("file_path")
    content = data.get("content", "")
    snap_type = data.get("type", "manual")
    title = data.get("title", "")
    description = data.get("description", "")
    if not file_path:
        return jsonify({"ok": False, "error": "file_path is required"}), 400
    snap_id = version_mgr.create_snapshot(file_path, content, snap_type, title, description)
    return jsonify({"ok": True, "id": snap_id})


@app.route("/api/snapshots", methods=["GET"])
def list_snapshots():
    file_path = request.args.get("file_path")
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
    file_path = data.get("file_path")
    snap = version_mgr.get_snapshot(snap_id)
    if not snap:
        return jsonify({"ok": False, "error": "snapshot not found"}), 404

    content = snap["content"]
    if file_path:
        current = data.get("current_content", "")
        version_mgr.create_snapshot(
            file_path, current, snapshot_type="auto",
            title="Before Rollback", description="before rollback"
        )
        version_mgr.create_snapshot(
            file_path, content, snapshot_type="auto",
            title=f"Rollback to #{snap_id}", description=f"rollback to #{snap_id}"
        )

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
    file_path = data.get("file_path")
    if not file_path:
        return jsonify({"ok": False, "error": "file_path is required"}), 400
    deleted = version_mgr.cleanup_old_snapshots(file_path, max_auto=data.get("max_auto", 100))
    return jsonify({"ok": True, "deleted": deleted})


@app.route("/api/file/opened", methods=["POST"])
def file_opened():
    """通知后端某个文件已被打开，创建初始快照（仅当该文件无任何快照时）。"""
    data = request.get_json(silent=True) or {}
    file_path = data.get("file_path")
    content = data.get("content", "")
    if not file_path:
        return jsonify({"ok": False, "error": "file_path is required"}), 400
    snap_id = version_mgr.open_snapshot(file_path, content)
    return jsonify({"ok": True, "id": snap_id})


@app.route("/api/snapshots/agent_pre", methods=["POST"])
def agent_pre_snapshot():
    data = request.get_json(silent=True) or {}
    file_path = data.get("file_path")
    content = data.get("content", "")
    if not file_path:
        return jsonify({"ok": False, "error": "file_path is required"}), 400
    snap_id = version_mgr.agent_pre_snapshot(file_path, content)
    return jsonify({"ok": True, "id": snap_id})


# ------------------------------------------------------------------ #
# Server thread
# ------------------------------------------------------------------ #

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
