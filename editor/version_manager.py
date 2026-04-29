import sqlite3
import os
import hashlib
import json
import time
from typing import List, Dict, Optional, Tuple
from diff_match_patch import diff_match_patch

DATA_DIR = os.path.join(os.path.expanduser("~"), ".markdown_editor")
os.makedirs(DATA_DIR, exist_ok=True)
DB_PATH = os.path.join(DATA_DIR, "versions.db")


def _file_hash(content: str) -> str:
    return hashlib.sha256(content.encode("utf-8")).hexdigest()


class VersionManager:
    """本地版本管理引擎：SQLite 存储快照，diff-match-patch 计算 Diff。"""

    def __init__(self):
        self.dmp = diff_match_patch()
        self._init_db()

    def _init_db(self):
        with sqlite3.connect(DB_PATH) as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS snapshots (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    file_path TEXT NOT NULL,
                    content TEXT NOT NULL,
                    content_hash TEXT NOT NULL,
                    type TEXT NOT NULL DEFAULT 'auto',
                    title TEXT,
                    description TEXT,
                    created_at REAL NOT NULL
                )
                """
            )
            # 迁移旧表：添加 title 列（如果不存在）
            cols = [row[1] for row in conn.execute("PRAGMA table_info(snapshots)").fetchall()]
            if "title" not in cols:
                conn.execute("ALTER TABLE snapshots ADD COLUMN title TEXT")
            conn.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_snap_file
                ON snapshots(file_path, created_at DESC)
                """
            )

    # ------------------------------------------------------------------ #
    # 快照管理
    # ------------------------------------------------------------------ #

    def create_snapshot(
        self,
        file_path: str,
        content: str,
        snapshot_type: str = "auto",
        title: str = "",
        description: str = "",
    ) -> int:
        """创建快照，返回快照 ID。"""
        if not file_path:
            raise ValueError("file_path is required")
        h = _file_hash(content)
        with sqlite3.connect(DB_PATH) as conn:
            cur = conn.execute(
                """
                INSERT INTO snapshots (file_path, content, content_hash, type, title, description, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (file_path, content, h, snapshot_type, title, description, time.time()),
            )
            conn.commit()
            return cur.lastrowid

    def list_snapshots(
        self, file_path: str, limit: int = 100, offset: int = 0
    ) -> List[Dict]:
        """获取某个文件的历史快照列表（按时间倒序）。"""
        with sqlite3.connect(DB_PATH) as conn:
            conn.row_factory = sqlite3.Row
            rows = conn.execute(
                """
                SELECT id, type, title, description, created_at
                FROM snapshots
                WHERE file_path = ?
                ORDER BY created_at DESC
                LIMIT ? OFFSET ?
                """,
                (file_path, limit, offset),
            ).fetchall()
            return [dict(r) for r in rows]

    def get_snapshot(self, snapshot_id: int) -> Optional[Dict]:
        """获取单个快照的完整内容。"""
        with sqlite3.connect(DB_PATH) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(
                "SELECT * FROM snapshots WHERE id = ?", (snapshot_id,)
            ).fetchone()
            return dict(row) if row else None

    def delete_snapshot(self, snapshot_id: int):
        with sqlite3.connect(DB_PATH) as conn:
            conn.execute("DELETE FROM snapshots WHERE id = ?", (snapshot_id,))
            conn.commit()

    # ------------------------------------------------------------------ #
    # Diff / 对比
    # ------------------------------------------------------------------ #

    def diff_snapshots(self, old_id: int, new_id: int) -> List[Tuple[str, str]]:
        """
        对比两个快照，返回结构化 Diff。
        返回: [("equal", "..."), ("insert", "..."), ("delete", "..."), ...]
        """
        old_snap = self.get_snapshot(old_id)
        new_snap = self.get_snapshot(new_id)
        if not old_snap or not new_snap:
            raise ValueError("snapshot not found")

        diffs = self.dmp.diff_main(old_snap["content"], new_snap["content"])
        self.dmp.diff_cleanupSemantic(diffs)

        result = []
        for op, text in diffs:
            tag = {0: "equal", 1: "insert", -1: "delete"}[op]
            result.append((tag, text))
        return result

    def diff_against_current(self, snapshot_id: int, current_content: str) -> List[Tuple[str, str]]:
        """对比快照与当前内容。"""
        snap = self.get_snapshot(snapshot_id)
        if not snap:
            raise ValueError("snapshot not found")
        diffs = self.dmp.diff_main(snap["content"], current_content)
        self.dmp.diff_cleanupSemantic(diffs)
        return [("equal", t) if o == 0 else ("insert", t) if o == 1 else ("delete", t) for o, t in diffs]

    # ------------------------------------------------------------------ #
    # 清理策略
    # ------------------------------------------------------------------ #

    def cleanup_old_snapshots(self, file_path: str, max_auto: int = 100):
        """LRU 清理旧自动快照，保留手动标记和 Agent 快照。"""
        with sqlite3.connect(DB_PATH) as conn:
            rows = conn.execute(
                """
                SELECT id FROM snapshots
                WHERE file_path = ? AND type = 'auto'
                ORDER BY created_at DESC
                """,
                (file_path,),
            ).fetchall()
            if len(rows) > max_auto:
                to_delete = [r[0] for r in rows[max_auto:]]
                placeholders = ",".join("?" for _ in to_delete)
                conn.execute(
                    f"DELETE FROM snapshots WHERE id IN ({placeholders})", to_delete
                )
                conn.commit()
                return len(to_delete)
            return 0

    # ------------------------------------------------------------------ #
    # 便捷方法
    # ------------------------------------------------------------------ #

    def open_snapshot(self, file_path: str, content: str) -> int:
        """打开文件时创建初始快照（仅当该文件没有任何快照时）。"""
        with sqlite3.connect(DB_PATH) as conn:
            row = conn.execute(
                "SELECT COUNT(*) FROM snapshots WHERE file_path = ?", (file_path,)
            ).fetchone()
            if row[0] == 0:
                return self.create_snapshot(
                    file_path, content, snapshot_type="open",
                    title="Initial Open", description="initial open"
                )
        return -1

    def auto_snapshot(self, file_path: str, content: str) -> int:
        """定时自动创建快照。"""
        self.cleanup_old_snapshots(file_path)
        return self.create_snapshot(
            file_path, content, snapshot_type="auto",
            title="Auto Save", description="timed autosave"
        )

    def agent_pre_snapshot(self, file_path: str, content: str) -> int:
        """Agent 修改前创建预修改快照。"""
        return self.create_snapshot(
            file_path, content, snapshot_type="agent_pre",
            title="Agent Pre-edit", description="agent pre-edit"
        )

    def agent_post_snapshot(self, file_path: str, content: str) -> int:
        """Agent 修改确认后创建快照。"""
        return self.create_snapshot(
            file_path, content, snapshot_type="agent_post",
            title="Agent Post-edit", description="agent post-edit"
        )
