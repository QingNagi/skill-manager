const defaultValue = `# Hello Markdown Editor

This is a **WYSIWYG** markdown editor.

## Features

- Render and edit directly
- Support lists, tables, code blocks
- Agent-assisted content generation (coming soon)

## Try it

Click anywhere to start editing. Use the toolbar to format text.
`;

const editor = new toastui.Editor({
  el: document.querySelector('#editor-container'),
  height: '100%',
  initialEditType: 'wysiwyg',
  previewStyle: 'vertical',
  initialValue: defaultValue,
  usageStatistics: false,
  toolbarItems: [
    ['heading', 'bold', 'italic', 'strike'],
    ['hr', 'quote'],
    ['ul', 'ol', 'task'],
    ['table', 'link', 'code', 'codeblock'],
    ['scrollSync'],
  ],
});

// Expose APIs for Python bridge
window.getMarkdown = function () {
  return editor.getMarkdown();
};

window.loadMarkdown = function (content) {
  editor.setMarkdown(content, false);
};

window.getHtml = function () {
  return editor.getHTML();
};

window.insertMarkdown = function (content) {
  editor.replaceSelection(content);
};

window.saveCurrentFile = async function () {
  if (!activeFilePath) return false;
  const content = editor.getMarkdown();
  try {
    const res = await fetch('/api/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ markdown: content, file_path: activeFilePath }),
    });
    const data = await res.json();
    if (data.ok) {
      lastSavedContent = content;
      const fileObj = openFiles.find(f => f.path === activeFilePath);
      if (fileObj) {
        fileObj.savedContent = content;
        fileObj.cachedContent = undefined;
      }
      renderTabs();
      return true;
    }
  } catch (e) {
    console.error('Save failed:', e);
  }
  return false;
};

function getEditorScroll() {
  const selectors = ['.toastui-editor-main', '.toastui-editor-ww-container', '.toastui-editor-md-container', '.toastui-editor .ProseMirror'];
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el && el.scrollTop > 0) return el.scrollTop;
  }
  return 0;
}

function setEditorScroll(pos) {
  const selectors = ['.toastui-editor-main', '.toastui-editor-ww-container', '.toastui-editor-md-container', '.toastui-editor .ProseMirror'];
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el) el.scrollTop = pos;
  }
}

function restoreScrollFor(fileObj) {
  if (!fileObj) return;
  const pos = fileObj.scrollPosition !== undefined ? fileObj.scrollPosition : 0;
  const tryRestore = (attempt = 0) => {
    setEditorScroll(pos);
    if (attempt < 12) {
      setTimeout(() => tryRestore(attempt + 1), 25 + attempt * 15);
    }
  };
  requestAnimationFrame(() => tryRestore(0));
}

function cacheCurrentTabState() {
  if (!activeFilePath) return;
  const currentFile = openFiles.find(f => f.path === activeFilePath);
  if (!currentFile) return;
  if (isUnsaved()) {
    currentFile.cachedContent = editor.getMarkdown();
  } else {
    currentFile.cachedContent = undefined;
  }
  currentFile.scrollPosition = getEditorScroll();
}

function syncOpenFilesWithDOM() {
  const newOrder = [];
  tabBar.querySelectorAll('.tab').forEach(t => {
    const path = t.dataset.path;
    const fileObj = openFiles.find(f => f.path === path);
    if (fileObj) newOrder.push(fileObj);
  });
  openFiles.length = 0;
  openFiles.push(...newOrder);
}

// ------------------------------------------------------------------
// 主题切换
// ------------------------------------------------------------------

let isDark = false;

function applyTheme(dark) {
  isDark = dark;
  const body = document.body;
  const editorContainer = document.getElementById('editor-container');
  const themeIcon = document.getElementById('theme-icon');

  if (dark) {
    body.classList.add('dark');
    editorContainer.classList.add('toastui-editor-dark');
    themeIcon.innerHTML = '&#9728;'; // sun (click to switch to light)
  } else {
    body.classList.remove('dark');
    editorContainer.classList.remove('toastui-editor-dark');
    themeIcon.innerHTML = '&#9790;'; // moon (click to switch to dark)
  }

  localStorage.setItem('editor-theme', dark ? 'dark' : 'light');
}

function toggleTheme() {
  applyTheme(!isDark);
}

// 初始化主题
const savedTheme = localStorage.getItem('editor-theme');
if (savedTheme === 'dark') {
  applyTheme(true);
} else if (savedTheme === 'light') {
  applyTheme(false);
} else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
  applyTheme(true);
} else {
  applyTheme(false);
}

document.getElementById('btn-theme').addEventListener('click', toggleTheme);

// 暴露给 Python
window.setTheme = function (theme) {
  applyTheme(theme === 'dark');
};

// ------------------------------------------------------------------
// Toolbar action bridge
// ------------------------------------------------------------------

async function triggerAction(type) {
  try {
    await fetch('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type }),
    });
  } catch (e) {
    console.error('Action failed:', e);
  }
}

document.getElementById('btn-open')?.addEventListener('click', () => triggerAction('open_file'));
document.getElementById('btn-open-folder')?.addEventListener('click', () => triggerAction('open_folder'));
document.getElementById('btn-save')?.addEventListener('click', () => triggerAction('save'));
document.getElementById('btn-save-as')?.addEventListener('click', () => triggerAction('save_as'));
document.getElementById('btn-versions')?.addEventListener('click', () => triggerAction('versions'));
document.getElementById('btn-save-version')?.addEventListener('click', () => triggerAction('save_version'));
document.getElementById('btn-settings')?.addEventListener('click', () => triggerAction('settings'));
document.getElementById('btn-export-html')?.addEventListener('click', () => triggerAction('export_html'));

// ------------------------------------------------------------------
// 编辑模式切换（WYSIWYG / Markdown 源码）
// ------------------------------------------------------------------

let currentEditMode = 'wysiwyg';

function toggleEditMode() {
  currentEditMode = currentEditMode === 'wysiwyg' ? 'markdown' : 'wysiwyg';
  editor.changeMode(currentEditMode);
  updateModeButton();
}

function updateModeButton() {
  const btn = document.getElementById('btn-mode');
  const icon = document.getElementById('mode-icon');
  if (!btn || !icon) return;
  if (currentEditMode === 'wysiwyg') {
    btn.title = 'Switch to Source';
    icon.innerHTML = '&#60;&#47;&#62;'; // </>
  } else {
    btn.title = 'Switch to WYSIWYG';
    icon.innerHTML = '&#9783;'; // split view-ish
  }
}

// 前端内嵌工具栏绑定
document.getElementById('btn-mode').addEventListener('click', toggleEditMode);

// 暴露给 Python
window.toggleEditMode = toggleEditMode;
window.getEditMode = function () {
  return editor.getCurrentMode();
};

window.toggleAndGetMode = function () {
  toggleEditMode();
  return currentEditMode;
};

// ------------------------------------------------------------------
// 文件树 / 项目管理
// ------------------------------------------------------------------

let currentProjectRoot = null;
var currentFilePath = null;

// 标签页管理
var openFiles = []; // [{path, name, cachedContent, savedContent}]
let activeFilePath = null;
let lastSavedContent = '';

const fileSidebar = document.getElementById('file-sidebar');
const fileTree = document.getElementById('file-tree');
const btnCollapseFiles = document.getElementById('btn-collapse-files');
const sidebarResizer = document.getElementById('sidebar-resizer');
const sidebarToggleFloating = document.getElementById('sidebar-toggle-floating');
const tabBar = document.getElementById('tab-bar');

let sidebarWidth = 260;
const SIDEBAR_MIN_WIDTH = 120;
const SIDEBAR_MAX_WIDTH = 500;
const SIDEBAR_COLLAPSE_THRESHOLD = 50; // 低于此值自动折叠（与 MIN_WIDTH 之间为"停顿"区）
let isResizingSidebar = false;

function collapseFileSidebar() {
  fileSidebar.classList.add('collapsed');
  sidebarResizer.classList.add('hidden');
  sidebarToggleFloating.classList.remove('hidden');
}

function expandFileSidebar() {
  fileSidebar.classList.remove('collapsed');
  // Force reflow to ensure the browser recalculates layout
  // before applying the new width, avoiding transition glitches.
  void fileSidebar.offsetWidth;
  fileSidebar.style.width = sidebarWidth + 'px';
  sidebarResizer.classList.remove('hidden');
  sidebarToggleFloating.classList.add('hidden');
}

function toggleFileSidebar() {
  if (fileSidebar.classList.contains('collapsed')) {
    expandFileSidebar();
  } else {
    collapseFileSidebar();
  }
}

if (btnCollapseFiles) {
  btnCollapseFiles.addEventListener('click', collapseFileSidebar);
}

if (sidebarToggleFloating) {
  sidebarToggleFloating.addEventListener('click', expandFileSidebar);
}

// 拖拽调整侧边栏宽度
if (sidebarResizer) {
  sidebarResizer.addEventListener('mousedown', (e) => {
    if (fileSidebar.classList.contains('collapsed')) return;
    isResizingSidebar = true;
    fileSidebar.style.transition = 'none';
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    e.preventDefault();
  });
}

document.addEventListener('mousemove', (e) => {
  if (!isResizingSidebar) return;
  let newWidth = e.clientX;

  // 自动折叠：拖到折叠阈值以下时收起侧边栏
  if (newWidth < SIDEBAR_COLLAPSE_THRESHOLD) {
    isResizingSidebar = false;
    fileSidebar.style.transition = '';
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    collapseFileSidebar();
    return;
  }

  // 停顿效果：在最小宽度和折叠阈值之间保持最小宽度
  if (newWidth < SIDEBAR_MIN_WIDTH) {
    newWidth = SIDEBAR_MIN_WIDTH;
  }
  if (newWidth > SIDEBAR_MAX_WIDTH) newWidth = SIDEBAR_MAX_WIDTH;
  sidebarWidth = newWidth;
  fileSidebar.style.width = newWidth + 'px';
});

document.addEventListener('mouseup', () => {
  if (isResizingSidebar) {
    isResizingSidebar = false;
    fileSidebar.style.transition = '';
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }
});

function renderFileTree(tree, container, level = 0) {
  container.innerHTML = '';
  if (!tree || tree.length === 0) {
    container.innerHTML = '<div class="file-tree-empty">Open a folder to see files</div>';
    return;
  }

  for (const node of tree) {
    const item = document.createElement('div');
    const isDir = node.type === 'dir';

    item.className = 'file-tree-item' + (isDir ? ' file-tree-dir' : '');
    if (node.path === activeFilePath) {
      item.classList.add('active');
    }
    item.style.paddingLeft = (12 + level * 12) + 'px';

    const icon = isDir ? (node.expanded ? '\ud83d\udcc2' : '\ud83d\udcc1') : '\ud83d\udcc4';
    item.innerHTML = `<span class="icon">${icon}</span><span class="name">${escapeHtml(node.name)}</span>`;

    item.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isDir) {
        node.expanded = !node.expanded;
        const childrenContainer = item.nextElementSibling;
        if (childrenContainer) {
          childrenContainer.classList.toggle('collapsed', !node.expanded);
        }
        // 重新渲染图标
        const newIcon = node.expanded ? '\ud83d\udcc2' : '\ud83d\udcc1';
        item.querySelector('.icon').textContent = newIcon;
      } else {
        switchToFile(node.path);
      }
    });

    container.appendChild(item);

    if (isDir && node.children && node.children.length > 0) {
      const childrenContainer = document.createElement('div');
      childrenContainer.className = 'file-tree-children' + (node.expanded ? '' : ' collapsed');
      renderFileTree(node.children, childrenContainer, level + 1);
      container.appendChild(childrenContainer);
    }
  }
}

// ------------------------------------------------------------------
// 标签页管理
// ------------------------------------------------------------------

function getFileNameFromPath(path) {
  if (!path) return 'Untitled';
  return path.replace(/\\/g, '/').split('/').pop();
}

function normalizeContent(content) {
  if (content === undefined || content === null) return '';
  return content.replace(/\r/g, '');
}

function isUnsaved() {
  if (!activeFilePath) return false;
  return normalizeContent(editor.getMarkdown()) !== normalizeContent(lastSavedContent);
}

function renderTabs() {
  if (!tabBar) return;
  tabBar.innerHTML = '';
  if (openFiles.length === 0) return;

  for (const file of openFiles) {
    const tab = document.createElement('div');
    const isActive = file.path === activeFilePath;
    let unsaved = false;
    if (isActive) {
      unsaved = isUnsaved();
    } else if (file.cachedContent !== undefined) {
      unsaved = file.cachedContent !== file.savedContent;
    }

    tab.className = 'tab' + (isActive ? ' active' : '') + (unsaved ? ' unsaved' : '');
    tab.dataset.path = file.path;
    tab.draggable = true;

    tab.innerHTML = `
      <span class="tab-name">${escapeHtml(file.name)}</span>
      <span class="tab-close" data-close="${file.path}">&times;</span>
    `;

    tab.addEventListener('dragstart', (e) => {
      tab.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', file.path);
    });

    tab.addEventListener('dragend', () => {
      tab.classList.remove('dragging');
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('drag-over'));
    });

    tab.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const draggingTab = document.querySelector('.tab.dragging');
      if (!draggingTab || draggingTab === tab) return;

      tab.classList.add('drag-over');
      const rect = tab.getBoundingClientRect();
      const insertBeforeTarget = e.clientX < rect.left + rect.width / 2;
      const refNode = insertBeforeTarget ? tab : tab.nextSibling;

      // 只有当插入位置真正变化时才移动 DOM，CSS transition 会自动产生平滑动画
      if (draggingTab.nextSibling !== refNode) {
        tabBar.insertBefore(draggingTab, refNode);
        syncOpenFilesWithDOM();
      }
    });

    tab.addEventListener('dragleave', () => {
      tab.classList.remove('drag-over');
    });

    tab.addEventListener('drop', (e) => {
      e.preventDefault();
      tab.classList.remove('drag-over');
      // DOM 与 openFiles 已在 dragover 中实时同步，无需重新渲染
    });

    tab.addEventListener('click', (e) => {
      if (e.target.classList.contains('tab-close')) {
        e.stopPropagation();
        closeTab(file.path);
      } else {
        activateTab(file.path);
      }
    });

    tabBar.appendChild(tab);
  }
}

async function openTab(newPath, content) {
  const existing = openFiles.find(f => f.path === newPath);
  if (existing) {
    await activateTab(newPath);
    return;
  }

  cacheCurrentTabState();

  openFiles.push({ path: newPath, name: getFileNameFromPath(newPath), cachedContent: undefined, savedContent: undefined, scrollPosition: 0 });
  await _loadFileIntoEditor(newPath, content);
}

async function activateTab(newPath) {
  if (newPath === activeFilePath) return;

  cacheCurrentTabState();

  const targetFile = openFiles.find(f => f.path === newPath);
  let content = '';

  if (targetFile && targetFile.cachedContent !== undefined) {
    // 安全检查：如果缓存内容和已保存内容实质相同，清除缓存，从磁盘读取
    if (normalizeContent(targetFile.cachedContent) === normalizeContent(targetFile.savedContent || '')) {
      targetFile.cachedContent = undefined;
    } else {
      content = targetFile.cachedContent;
      lastSavedContent = targetFile.savedContent || '';
      activeFilePath = newPath;
      currentFilePath = newPath;
      editor.setMarkdown(content, false);
      restoreScrollFor(targetFile);

      if (window._fileTreeData) {
        renderFileTree(window._fileTreeData, fileTree);
      }
      loadVersionList();
      renderTabs();
      return;
    }
  }

  const res = await fetch('/api/file/switch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ new_path: newPath }),
  });
  const data = await res.json();
  if (!data.ok) {
    alert(data.error || 'Failed to switch file');
    return;
  }
  content = data.content || '';

  activeFilePath = newPath;
  currentFilePath = newPath;

  editor.setMarkdown(content, false);
  restoreScrollFor(targetFile);
  // 同步编辑器实际内容（TUI Editor 可能已规范化换行符等）
  lastSavedContent = editor.getMarkdown();
  if (targetFile) {
    targetFile.savedContent = lastSavedContent;
  }

  if (window._fileTreeData) {
    renderFileTree(window._fileTreeData, fileTree);
  }
  loadVersionList();
  renderTabs();
}

async function closeTab(filePath) {
  const idx = openFiles.findIndex(f => f.path === filePath);
  if (idx === -1) return;

  const isCurrent = filePath === activeFilePath;
  if (isCurrent) {
    cacheCurrentTabState();
  }

  const closingFile = openFiles[idx];
  const hasUnsaved = closingFile.cachedContent !== undefined && closingFile.cachedContent !== closingFile.savedContent;

  if (hasUnsaved) {
    const action = await showSaveConfirmDialog('close');
    if (action === 'cancel') return;
    if (action === 'save') {
      if (!isCurrent) {
        cacheCurrentTabState();
        await activateTab(filePath);
      }
      const content = editor.getMarkdown();
      try {
        const res = await fetch('/api/file/save_disk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ file_path: filePath, content }),
        });
        const data = await res.json();
        if (!data.ok) {
          alert(data.error || 'Failed to save file');
          return;
        }
        // 更新前端状态
        const fileObj = openFiles.find(f => f.path === filePath);
        if (fileObj) {
          fileObj.savedContent = content;
          fileObj.cachedContent = undefined;
        }
        if (filePath === activeFilePath) {
          lastSavedContent = content;
        }
      } catch (e) {
        console.error('Save to disk failed:', e);
        alert('Failed to save file');
        return;
      }
    }
    // discard: continue closing without saving
  }

  // Re-find index in case activateTab was called above
  const currentIdx = openFiles.findIndex(f => f.path === filePath);
  if (currentIdx === -1) return;
  const nowCurrent = filePath === activeFilePath;

  openFiles.splice(currentIdx, 1);

  if (nowCurrent) {
    if (openFiles.length > 0) {
      // 切换到左侧或右侧的标签
      const newIdx = Math.min(currentIdx, openFiles.length - 1);
      const nextPath = openFiles[newIdx].path;
      await activateTab(nextPath);
    } else {
      activeFilePath = null;
      currentFilePath = null;
      editor.setMarkdown('');
      lastSavedContent = editor.getMarkdown();
      loadVersionList();
    }
  }

  if (window._fileTreeData) {
    renderFileTree(window._fileTreeData, fileTree);
  }
  renderTabs();
}

async function _loadFileIntoEditor(filePath, content) {
  if (content === undefined) {
    const res = await fetch('/api/file/switch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ new_path: filePath }),
    });
    const data = await res.json();
    if (!data.ok) {
      alert(data.error || 'Failed to load file');
      return;
    }
    content = data.content || '';
  }

  activeFilePath = filePath;
  currentFilePath = filePath;

  editor.setMarkdown(content, false);
  // 同步编辑器实际内容（TUI Editor 可能已规范化换行符等）
  lastSavedContent = editor.getMarkdown();

  const fileObj = openFiles.find(f => f.path === filePath);
  restoreScrollFor(fileObj);
  if (fileObj) {
    fileObj.savedContent = lastSavedContent;
  }

  // 创建初始快照（使用 TUI Editor 规范化后的 Markdown，确保与后续快照格式一致）
  const normalizedSnapshot = editor.getMarkdown();
  await fetch('/api/file/opened', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ file_path: filePath, content: normalizedSnapshot }),
  });

  if (window._fileTreeData) {
    renderFileTree(window._fileTreeData, fileTree);
  }
  loadVersionList();
  renderTabs();
}

async function saveAndSwitch(path) {
  const content = editor.getMarkdown();
  await fetch('/api/file/switch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      current_path: path,
      current_content: content,
      save_current: true,
      new_path: null,
    }),
  });
  lastSavedContent = content;
}

async function switchToFile(newPath) {
  await openTab(newPath);
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ------------------------------------------------------------------
// 保存确认对话框
// ------------------------------------------------------------------

let _saveConfirmResolve = null;

function showSaveConfirmDialog(targetName) {
  return new Promise((resolve) => {
    _saveConfirmResolve = resolve;
    const dialog = document.getElementById('save-confirm-dialog');
    const msg = document.getElementById('save-confirm-msg');
    msg.textContent = targetName === 'close'
      ? 'Current file has unsaved changes. Save before closing?'
      : `Current file has unsaved changes. What would you like to do before switching to "${targetName}"?`;
    dialog.classList.remove('hidden');
  });
}

function hideSaveConfirmDialog() {
  const dialog = document.getElementById('save-confirm-dialog');
  dialog.classList.add('hidden');
}

const btnSaveAndSwitch = document.getElementById('btn-save-and-switch');
if (btnSaveAndSwitch) btnSaveAndSwitch.addEventListener('click', () => {
  hideSaveConfirmDialog();
  if (_saveConfirmResolve) {
    _saveConfirmResolve('save');
    _saveConfirmResolve = null;
  }
});

const btnDiscardAndSwitch = document.getElementById('btn-discard-and-switch');
if (btnDiscardAndSwitch) btnDiscardAndSwitch.addEventListener('click', () => {
  hideSaveConfirmDialog();
  if (_saveConfirmResolve) {
    _saveConfirmResolve('discard');
    _saveConfirmResolve = null;
  }
});

const btnCancelSwitch = document.getElementById('btn-cancel-switch');
if (btnCancelSwitch) btnCancelSwitch.addEventListener('click', () => {
  hideSaveConfirmDialog();
  if (_saveConfirmResolve) {
    _saveConfirmResolve('cancel');
    _saveConfirmResolve = null;
  }
});

// 暴露给 Python 的文件树加载接口
window.loadFileTree = function (root, tree) {
  currentProjectRoot = root;
  window._fileTreeData = tree;
  renderFileTree(tree, fileTree);
};

window.expandFileSidebar = function () {
  expandFileSidebar();
};

window.setCurrentFilePath = function (path) {
  currentFilePath = path;
  activeFilePath = path;
  // 如果不在标签列表中，添加它
  let fileObj = openFiles.find(f => f.path === path);
  if (!fileObj) {
    fileObj = { path, name: getFileNameFromPath(path), cachedContent: undefined, savedContent: undefined, scrollPosition: 0 };
    openFiles.push(fileObj);
  }
  // 同步编辑器实际内容（TUI Editor 可能已规范化换行符等）
  const actual = editor.getMarkdown();
  lastSavedContent = actual;
  fileObj.savedContent = actual;
  if (window._fileTreeData) {
    renderFileTree(window._fileTreeData, fileTree);
  }
  renderTabs();
  // 创建初始快照（使用 TUI Editor 规范化后的 Markdown，确保与后续快照格式一致）
  const normalizedSnapshot2 = editor.getMarkdown();
  fetch('/api/file/opened', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ file_path: path, content: normalizedSnapshot2 }),
  });
};

// ------------------------------------------------------------------
// 版本管理
// ------------------------------------------------------------------

let selectedSnapshotId = null;

const versionSidebar = document.getElementById('version-sidebar');
const versionList = document.getElementById('version-list');
const versionDiff = document.getElementById('version-diff');
const btnCollapseVersions = document.getElementById('btn-collapse-versions');
const versionToggleFloating = document.getElementById('version-toggle-floating');
const versionResizer = document.getElementById('version-resizer');
const btnBackToList = document.getElementById('btn-back-to-list');
const btnRollback = document.getElementById('btn-rollback');

let versionSidebarWidth = 320;
const VERSION_SIDEBAR_MIN_WIDTH = 120;
const VERSION_SIDEBAR_MAX_WIDTH = 500;
const VERSION_SIDEBAR_COLLAPSE_THRESHOLD = 50; // 低于此值自动折叠（与 MIN_WIDTH 之间为"停顿"区）
let isResizingVersionSidebar = false;

function showVersions() {
  versionSidebar.classList.remove('hidden');
  versionSidebar.classList.remove('collapsed');
  versionSidebar.style.width = versionSidebarWidth + 'px';
  versionToggleFloating.classList.add('hidden');
  if (versionResizer) versionResizer.classList.remove('hidden');
  loadVersionList();
}

function collapseVersionSidebar() {
  versionSidebar.classList.add('collapsed');
  versionSidebar.style.width = '0px';
  versionToggleFloating.classList.remove('hidden');
  if (versionResizer) versionResizer.classList.add('hidden');
  showListView();
}

function expandVersionSidebar() {
  versionSidebar.classList.remove('collapsed');
  void versionSidebar.offsetWidth;
  versionSidebar.style.width = versionSidebarWidth + 'px';
  versionToggleFloating.classList.add('hidden');
  if (versionResizer) versionResizer.classList.remove('hidden');
}

function showListView() {
  versionList.classList.remove('hidden');
  versionDiff.classList.add('hidden');
  btnBackToList.classList.add('hidden');
  btnRollback.classList.add('hidden');
}

function showDiffView() {
  versionList.classList.add('hidden');
  versionDiff.classList.remove('hidden');
  btnBackToList.classList.remove('hidden');
  btnRollback.classList.remove('hidden');
}

if (btnCollapseVersions) {
  btnCollapseVersions.addEventListener('click', collapseVersionSidebar);
}

if (versionToggleFloating) {
  versionToggleFloating.addEventListener('click', expandVersionSidebar);
}

// 拖拽调整版本侧边栏宽度
if (versionResizer) {
  versionResizer.addEventListener('mousedown', (e) => {
    isResizingVersionSidebar = true;
    versionSidebar.style.transition = 'none';
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    e.preventDefault();
  });
}

document.addEventListener('mousemove', (e) => {
  if (!isResizingVersionSidebar) return;
  let newWidth = window.innerWidth - e.clientX;

  // 自动折叠：拖到折叠阈值以下时收起侧边栏
  if (newWidth < VERSION_SIDEBAR_COLLAPSE_THRESHOLD) {
    isResizingVersionSidebar = false;
    versionSidebar.style.transition = '';
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    collapseVersionSidebar();
    return;
  }

  // 停顿效果：在最小宽度和折叠阈值之间保持最小宽度
  if (newWidth < VERSION_SIDEBAR_MIN_WIDTH) {
    newWidth = VERSION_SIDEBAR_MIN_WIDTH;
  }
  if (newWidth > VERSION_SIDEBAR_MAX_WIDTH) newWidth = VERSION_SIDEBAR_MAX_WIDTH;
  versionSidebarWidth = newWidth;
  versionSidebar.style.width = newWidth + 'px';
});

document.addEventListener('mouseup', () => {
  if (isResizingVersionSidebar) {
    isResizingVersionSidebar = false;
    versionSidebar.style.transition = '';
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }
});
if (btnBackToList) btnBackToList.addEventListener('click', showListView);

btnRollback.addEventListener('click', async () => {
  if (!selectedSnapshotId) return;
  const current = editor.getMarkdown();
  const res = await fetch(`/api/snapshots/${selectedSnapshotId}/rollback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ current_content: current }),
  });
  const data = await res.json();
  if (data.ok) {
    editor.setMarkdown(data.content, false);
    showListView();
    loadVersionList();
  } else {
    alert(data.error || 'Rollback failed');
  }
});

async function loadVersionList() {
  if (!currentFilePath) {
    versionList.innerHTML = '<div class="version-empty">Open a file to see history</div>';
    return;
  }
  const res = await fetch(`/api/snapshots?file_path=${encodeURIComponent(currentFilePath)}`);
  const data = await res.json();
  if (!data.ok) {
    versionList.innerHTML = `<div class="version-empty">${data.error}</div>`;
    return;
  }
  renderVersionList(data.snapshots);
}

function renderVersionList(snapshots) {
  if (!snapshots.length) {
    versionList.innerHTML = '<div class="version-empty">No saved versions yet.<br>Click "Save Version" to create one.</div>';
    return;
  }
  versionList.innerHTML = '<div class="version-timeline">' + snapshots.map((s, idx) => {
    const date = new Date(s.created_at * 1000).toLocaleString();
    const isLast = idx === snapshots.length - 1;
    return `
      <div class="version-timeline-item version-type-${s.type}" data-id="${s.id}">
        <div class="version-timeline-dot"></div>
        ${!isLast ? '<div class="version-timeline-line"></div>' : ''}
        <div class="version-timeline-content">
          <div class="version-timeline-header">
            <span class="version-timeline-title">${escapeHtml(s.title || 'Untitled')}</span>
            <span class="version-timeline-time">${date}</span>
          </div>
          <div class="version-timeline-desc">${escapeHtml(s.description || '')}</div>
        </div>
      </div>
    `;
  }).join('') + '</div>';

  versionList.querySelectorAll('.version-timeline-item').forEach(item => {
    item.addEventListener('click', () => {
      const id = parseInt(item.dataset.id);
      viewDiff(id);
    });
  });
}

let _currentDiffSnapshotTitle = '';

async function viewDiff(snapshotId) {
  selectedSnapshotId = snapshotId;
  const current = editor.getMarkdown();
  const res = await fetch(`/api/snapshots/${snapshotId}/diff`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: current }),
  });
  const data = await res.json();
  if (!data.ok) {
    alert(data.error || 'Diff failed');
    return;
  }
  // 获取快照标题
  const snapRes = await fetch(`/api/snapshots/${snapshotId}`);
  const snapData = await snapRes.json();
  _currentDiffSnapshotTitle = (snapData.ok && snapData.snapshot.title) ? snapData.snapshot.title : `Version #${snapshotId}`;
  renderDiff(data.diffs, _currentDiffSnapshotTitle);
  showDiffView();
}

function renderDiff(diffs, snapshotTitle) {
  const titleHtml = snapshotTitle
    ? `<div class="diff-header">Comparing with: <strong>${escapeHtml(snapshotTitle)}</strong></div>`
    : '';
  const html = diffs.map(([tag, text]) => {
    const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    if (tag === 'equal') return `<span class="diff-equal">${escaped}</span>`;
    if (tag === 'insert') return `<span class="diff-insert">${escaped}</span>`;
    if (tag === 'delete') return `<span class="diff-delete">${escaped}</span>`;
    return escaped;
  }).join('');
  versionDiff.innerHTML = titleHtml + `<pre class="diff-view">${html}</pre>`;
}

// ------------------------------------------------------------------
// 创建版本对话框
// ------------------------------------------------------------------

function showCreateVersionDialog() {
  if (!activeFilePath) {
    alert('Please open a file first.');
    return;
  }
  const dialog = document.getElementById('create-version-dialog');
  document.getElementById('version-title').value = '';
  document.getElementById('version-desc').value = '';
  dialog.classList.remove('hidden');
  document.getElementById('version-title').focus();
}

function hideCreateVersionDialog() {
  document.getElementById('create-version-dialog').classList.add('hidden');
}

const btnCreateVersionConfirm = document.getElementById('btn-create-version-confirm');
if (btnCreateVersionConfirm) btnCreateVersionConfirm.addEventListener('click', async () => {
  const title = document.getElementById('version-title').value.trim();
  const desc = document.getElementById('version-desc').value.trim();
  if (!title) {
    alert('Please enter a version title.');
    return;
  }
  hideCreateVersionDialog();
  const content = editor.getMarkdown();
  try {
    const res = await fetch('/api/snapshots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        file_path: activeFilePath,
        content,
        type: 'manual',
        title,
        description: desc,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      loadVersionList();
    } else {
      alert(data.error || 'Failed to save version');
    }
  } catch (e) {
    console.error('Save version failed:', e);
  }
});

const btnCreateVersionCancel = document.getElementById('btn-create-version-cancel');
if (btnCreateVersionCancel) btnCreateVersionCancel.addEventListener('click', hideCreateVersionDialog);

// ------------------------------------------------------------------
// 设置对话框
// ------------------------------------------------------------------

let _appSettings = {
  auto_snapshot_interval_minutes: 5,
  max_auto_snapshots: 100,
};

function showSettingsDialog() {
  const dialog = document.getElementById('settings-dialog');
  document.getElementById('setting-auto-interval').value = _appSettings.auto_snapshot_interval_minutes;
  dialog.classList.remove('hidden');
}

function hideSettingsDialog() {
  document.getElementById('settings-dialog').classList.add('hidden');
}

document.getElementById('btn-settings-save').addEventListener('click', async () => {
  const interval = parseInt(document.getElementById('setting-auto-interval').value, 10);
  if (isNaN(interval) || interval < 1 || interval > 60) {
    alert('Please enter a valid interval between 1 and 60 minutes.');
    return;
  }
  _appSettings.auto_snapshot_interval_minutes = interval;

  try {
    await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(_appSettings),
    });
    restartAutoSnapshot();
    hideSettingsDialog();
  } catch (e) {
    console.error('Save settings failed:', e);
  }
});

document.getElementById('btn-settings-cancel').addEventListener('click', hideSettingsDialog);

// ------------------------------------------------------------------
// 自动时间快照
// ------------------------------------------------------------------

let _autoSnapshotTimer = null;
let _lastAutoSnapshotContent = null;

async function initAutoSnapshot() {
  try {
    const res = await fetch('/api/settings');
    const data = await res.json();
    if (data.ok && data.settings) {
      _appSettings = { ..._appSettings, ...data.settings };
    }
  } catch (e) {
    console.error('Load settings failed:', e);
  }
  restartAutoSnapshot();
}

function restartAutoSnapshot() {
  if (_autoSnapshotTimer) {
    clearInterval(_autoSnapshotTimer);
    _autoSnapshotTimer = null;
  }
  const ms = (_appSettings.auto_snapshot_interval_minutes || 5) * 60 * 1000;
  _autoSnapshotTimer = setInterval(doAutoSnapshot, ms);
}

async function doAutoSnapshot() {
  if (!activeFilePath) return;
  const content = editor.getMarkdown();
  // 避免重复保存相同内容
  if (content === _lastAutoSnapshotContent) return;
  try {
    const res = await fetch('/api/snapshots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        file_path: activeFilePath,
        content,
        type: 'auto',
        title: 'Auto Save',
        description: `autosave at ${new Date().toLocaleString()}`,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      _lastAutoSnapshotContent = content;
      // 如果版本侧边栏打开，刷新列表
      if (!versionSidebar.classList.contains('hidden')) {
        loadVersionList();
      }
    }
  } catch (e) {
    console.error('Auto snapshot failed:', e);
  }
}

// 启动时初始化自动快照
initAutoSnapshot();

// 暴露给 Python 的开关函数
window.showVersionHistory = function (filePath) {
  if (filePath) currentFilePath = filePath;
  showVersions();
};

window.hideVersionHistory = collapseVersionSidebar;
window.showCreateVersionDialog = showCreateVersionDialog;
window.showSettingsDialog = showSettingsDialog;

// ------------------------------------------------------------------
// 快捷键：阻止浏览器默认 Ctrl+S，交给 Qt 处理
// ------------------------------------------------------------------

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
  }
});
