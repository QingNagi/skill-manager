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

// Expose APIs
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
  const fileHandle = fileHandleMap.get(activeFilePath);
  if (!fileHandle) {
    return await saveAs();
  }
  const content = editor.getMarkdown();
  try {
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();

    lastSavedContent = content;
    const fileObj = openFiles.find(f => f.path === activeFilePath);
    if (fileObj) {
      fileObj.savedContent = content;
      fileObj.cachedContent = undefined;
    }
    renderTabs();

    await fetch('/api/file/opened', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file_path: activeFilePath, content }),
    });
    return true;
  } catch (e) {
    console.error('Save failed:', e);
    alert('Failed to save file: ' + e.message);
    return false;
  }
};

let _cachedScrollEl = null;

function getScrollEl() {
  if (_cachedScrollEl && _cachedScrollEl.isConnected) return _cachedScrollEl;
  const selectors = ['.toastui-editor-main', '.toastui-editor-ww-container', '.toastui-editor-md-container', '.toastui-editor .ProseMirror'];
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el) { _cachedScrollEl = el; return el; }
  }
  return null;
}

function getEditorScroll() {
  const el = getScrollEl();
  return el ? el.scrollTop : 0;
}

function setEditorScroll(pos) {
  const el = getScrollEl();
  if (el) el.scrollTop = pos;
}

function restoreScrollFor(fileObj) {
  if (!fileObj) return;
  const pos = fileObj.scrollPosition !== undefined ? fileObj.scrollPosition : 0;
  let attempt = 0;
  const tryRestore = () => {
    setEditorScroll(pos);
    attempt++;
    if (attempt >= 3 || Math.abs(getEditorScroll() - pos) <= 2) return;
    setTimeout(tryRestore, 60);
  };
  requestAnimationFrame(tryRestore);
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
  const paths = [];
  tabBar.querySelectorAll('.tab').forEach(t => paths.push(t.dataset.path));
  const indexMap = new Map(openFiles.map((f, i) => [f.path, i]));
  const newOrder = [];
  for (const path of paths) {
    const idx = indexMap.get(path);
    if (idx !== undefined) newOrder.push(openFiles[idx]);
  }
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
    themeIcon.innerHTML = '&#9728;'; // sun
  } else {
    body.classList.remove('dark');
    editorContainer.classList.remove('toastui-editor-dark');
    themeIcon.innerHTML = '&#9790;'; // moon
  }

  localStorage.setItem('editor-theme', dark ? 'dark' : 'light');
}

function toggleTheme() {
  applyTheme(!isDark);
}

const savedTheme = localStorage.getItem('editor-theme');
if (savedTheme === 'dark') {
  applyTheme(true);
} else if (savedTheme === 'light') {
  applyTheme(false);
} else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
  applyTheme(true);
} else {
  applyTheme(true);
}

document.getElementById('btn-theme').addEventListener('click', toggleTheme);

window.setTheme = function (theme) {
  applyTheme(theme === 'dark');
};

// ------------------------------------------------------------------
// 工具栏事件绑定
// ------------------------------------------------------------------

document.getElementById('btn-open')?.addEventListener('click', openFile);
document.getElementById('btn-open-folder')?.addEventListener('click', openFolder);
document.getElementById('btn-save')?.addEventListener('click', () => window.saveCurrentFile());
document.getElementById('btn-save-as')?.addEventListener('click', saveAs);
document.getElementById('btn-versions')?.addEventListener('click', showVersions);
document.getElementById('btn-save-version')?.addEventListener('click', showCreateVersionDialog);
document.getElementById('btn-settings')?.addEventListener('click', showSettingsDialog);
document.getElementById('btn-export-html')?.addEventListener('click', exportHtml);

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
    icon.innerHTML = '&#60;&#47;&#62;';
  } else {
    btn.title = 'Switch to WYSIWYG';
    icon.innerHTML = '&#9783;';
  }
}

document.getElementById('btn-mode').addEventListener('click', toggleEditMode);

window.toggleEditMode = toggleEditMode;
window.getEditMode = function () {
  return editor.getCurrentMode();
};

window.toggleAndGetMode = function () {
  toggleEditMode();
  return currentEditMode;
};

// ------------------------------------------------------------------
// File System Access API 文件管理
// ------------------------------------------------------------------

let currentProjectHandle = null;
const fileHandleMap = new Map(); // relativePath -> FileSystemFileHandle
const dirHandleMap = new Map();  // relativePath -> FileSystemDirectoryHandle

function checkFileApiSupport() {
  if (!('showOpenFilePicker' in window)) {
    alert('Your browser does not support the File System Access API. Please use Chrome or Edge.');
    return false;
  }
  return true;
}

async function openFile() {
  if (!checkFileApiSupport()) return;
  try {
    const [fileHandle] = await window.showOpenFilePicker({
      types: [{ description: 'Markdown Files', accept: { 'text/markdown': ['.md'] } }]
    });
    await loadFileFromHandle(fileHandle);
  } catch (e) {
    if (e.name !== 'AbortError') console.error('Open file failed:', e);
  }
}

const DB_NAME = 'markdown-editor-db';
const DB_VERSION = 1;
const STORE_NAME = 'handles';

async function initIndexedDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
  });
}

async function saveHandleToDB(key, handle) {
  try {
    const db = await initIndexedDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(handle, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    console.error('Save handle to DB failed:', e);
  }
}

async function getHandleFromDB(key) {
  try {
    const db = await initIndexedDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    console.error('Get handle from DB failed:', e);
    return null;
  }
}

async function openFolder() {
  if (!checkFileApiSupport()) return;
  try {
    const dirHandle = await window.showDirectoryPicker();
    currentProjectHandle = dirHandle;
    dirHandleMap.set('', dirHandle);
    await saveHandleToDB('projectHandle', dirHandle);
    const titleEl = document.getElementById('file-header-title');
    if (titleEl) titleEl.textContent = dirHandle.name;
    const tree = await buildFileTree(dirHandle, '');
    window._fileTreeData = tree;
    renderFileTree(tree, fileTree);
    expandFileSidebar();
  } catch (e) {
    if (e.name !== 'AbortError') console.error('Open folder failed:', e);
  }
}

async function buildFileTree(dirHandle, relativePath) {
  const result = [];
  const entries = [];
  for await (const entry of dirHandle.values()) {
    entries.push(entry);
  }
  entries.sort((a, b) => {
    const aDir = a.kind === 'directory';
    const bDir = b.kind === 'directory';
    if (aDir !== bDir) return bDir - aDir;
    return a.name.localeCompare(b.name);
  });

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const entryPath = relativePath ? `${relativePath}/${entry.name}` : entry.name;
    if (entry.kind === 'directory') {
      dirHandleMap.set(entryPath, entry);
      const children = await buildFileTree(entry, entryPath);
      result.push({ name: entry.name, path: entryPath, type: 'dir', expanded: false, children });
    } else {
      result.push({ name: entry.name, path: entryPath, type: 'file', fileType: entry.name.split('.').pop().toLowerCase() });
    }
  }
  return result;
}

function getExpandedPaths(nodes) {
  const paths = [];
  function walk(items) {
    for (const node of items) {
      if (node.type === 'dir') {
        if (node.expanded) {
          paths.push(node.path);
          walk(node.children);
        }
      }
    }
  }
  walk(nodes);
  return paths;
}

function applyExpandedPaths(nodes, paths) {
  function walk(items) {
    for (const node of items) {
      if (node.type === 'dir') {
        if (paths.includes(node.path)) {
          node.expanded = true;
        }
        walk(node.children);
      }
    }
  }
  walk(nodes);
}

async function refreshFileTree() {
  if (!currentProjectHandle) return;
  const expanded = getExpandedPaths(window._fileTreeData || []);
  dirHandleMap.clear();
  dirHandleMap.set('', currentProjectHandle);
  const tree = await buildFileTree(currentProjectHandle, '');
  applyExpandedPaths(tree, expanded);
  window._fileTreeData = tree;
  renderFileTree(tree, fileTree);
}

async function createFileInDir(dirPath, fileName) {
  const dirHandle = dirHandleMap.get(dirPath);
  if (!dirHandle) {
    alert('Directory not found');
    return;
  }
  try {
    await dirHandle.getFileHandle(fileName, { create: true });
    await refreshFileTree();
  } catch (e) {
    alert('Failed to create file: ' + e.message);
  }
}

async function createFolderInDir(dirPath, folderName) {
  const dirHandle = dirHandleMap.get(dirPath);
  if (!dirHandle) {
    alert('Directory not found');
    return;
  }
  try {
    await dirHandle.getDirectoryHandle(folderName, { create: true });
    await refreshFileTree();
  } catch (e) {
    alert('Failed to create folder: ' + e.message);
  }
}

async function resolveFileHandle(rootHandle, relativePath) {
  const parts = relativePath.split('/');
  let handle = rootHandle;
  for (let i = 0; i < parts.length - 1; i++) {
    handle = await handle.getDirectoryHandle(parts[i]);
  }
  handle = await handle.getFileHandle(parts[parts.length - 1]);
  return handle;
}

async function loadFileFromHandle(fileHandle, relativePath) {
  const file = await fileHandle.getFile();
  const content = await file.text();
  const path = relativePath || fileHandle.name;
  fileHandleMap.set(path, fileHandle);
  await openTab(path, content);
}

async function saveAs() {
  if (!checkFileApiSupport()) return false;
  try {
    const fileHandle = await window.showSaveFilePicker({
      suggestedName: activeFilePath ? getFileNameFromPath(activeFilePath) : 'untitled.md',
      types: [{ description: 'Markdown', accept: { 'text/markdown': ['.md'] } }]
    });
    const content = editor.getMarkdown();
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();

    const newPath = fileHandle.name;
    if (activeFilePath) {
      const oldPath = activeFilePath;
      const fileObj = openFiles.find(f => f.path === oldPath);
      if (fileObj) {
        fileObj.path = newPath;
        fileObj.name = getFileNameFromPath(newPath);
      }
      fileHandleMap.delete(oldPath);
      fileHandleMap.set(newPath, fileHandle);

      activeFilePath = newPath;
      currentFilePath = newPath;

      const tab = tabBar.querySelector(`.tab[data-path="${oldPath}"]`);
      if (tab) tab.dataset.path = newPath;
    } else {
      fileHandleMap.set(newPath, fileHandle);
      openFiles.push({ path: newPath, name: getFileNameFromPath(newPath), cachedContent: undefined, savedContent: content, scrollPosition: 0 });
      activeFilePath = newPath;
      currentFilePath = newPath;
    }

    lastSavedContent = content;
    renderTabs();
    updateFileTreeActive();
    return true;
  } catch (e) {
    if (e.name !== 'AbortError') console.error('Save As failed:', e);
    return false;
  }
}

async function exportHtml() {
  if (!checkFileApiSupport()) return;
  const html = editor.getHTML();
  try {
    const fileHandle = await window.showSaveFilePicker({
      suggestedName: (activeFilePath ? getFileNameFromPath(activeFilePath).replace(/\.md$/i, '') : 'export') + '.html',
      types: [{ description: 'HTML', accept: { 'text/html': ['.html'] } }]
    });
    const writable = await fileHandle.createWritable();
    await writable.write(html);
    await writable.close();
  } catch (e) {
    if (e.name !== 'AbortError') console.error('Export HTML failed:', e);
  }
}

async function saveFileByPath(filePath) {
  const fileHandle = fileHandleMap.get(filePath);
  if (!fileHandle) return false;
  const fileObj = openFiles.find(f => f.path === filePath);
  const content = fileObj ? (fileObj.cachedContent !== undefined ? fileObj.cachedContent : fileObj.savedContent) : '';
  if (content === undefined) return false;
  try {
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();
    if (fileObj) {
      fileObj.savedContent = content;
      fileObj.cachedContent = undefined;
    }
    if (filePath === activeFilePath) {
      lastSavedContent = content;
    }
    return true;
  } catch (e) {
    console.error('Save failed:', e);
    alert('Failed to save file: ' + e.message);
    return false;
  }
}

// ------------------------------------------------------------------
// 文件树 / 项目管理
// ------------------------------------------------------------------

let currentFilePath = null;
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
const SIDEBAR_COLLAPSE_THRESHOLD = 50;
let isResizingSidebar = false;

function collapseFileSidebar() {
  fileSidebar.classList.add('collapsed');
  sidebarResizer.classList.add('hidden');
  sidebarToggleFloating.classList.remove('hidden');
}

function expandFileSidebar() {
  fileSidebar.classList.remove('collapsed');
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

const btnNewFileRoot = document.getElementById('btn-new-file-root');
if (btnNewFileRoot) {
  btnNewFileRoot.addEventListener('click', async (e) => {
    e.stopPropagation();
    const name = prompt('Enter file name:');
    if (name) await createFileInDir('', name);
  });
}

const btnNewFolderRoot = document.getElementById('btn-new-folder-root');
if (btnNewFolderRoot) {
  btnNewFolderRoot.addEventListener('click', async (e) => {
    e.stopPropagation();
    const name = prompt('Enter folder name:');
    if (name) await createFolderInDir('', name);
  });
}

if (sidebarToggleFloating) {
  sidebarToggleFloating.addEventListener('click', expandFileSidebar);
}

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
  if (newWidth < SIDEBAR_COLLAPSE_THRESHOLD) {
    isResizingSidebar = false;
    fileSidebar.style.transition = '';
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    collapseFileSidebar();
    return;
  }
  if (newWidth < SIDEBAR_MIN_WIDTH) newWidth = SIDEBAR_MIN_WIDTH;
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

    const isMd = !isDir && node.name.toLowerCase().endsWith('.md');
    item.className = 'file-tree-item' + (isDir ? ' file-tree-dir' : '') + (!isDir && !isMd ? ' file-tree-other' : '');
    if (node.path === activeFilePath && isMd) {
      item.classList.add('active');
    }
    item.style.paddingLeft = (12 + level * 12) + 'px';
    item.dataset.path = node.path;

    const icon = isDir ? (node.expanded ? '📂' : '📁') : (isMd ? '📄' : '📎');
    const svgNewFile = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg>`;
    const svgNewFolder = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><line x1="12" y1="11" x2="12" y2="17"/><line x1="9" y1="14" x2="15" y2="14"/></svg>`;
    const actionsHtml = isDir
      ? `<span class="file-tree-actions"><span class="file-tree-action" data-action="new-file" title="New File">${svgNewFile}</span><span class="file-tree-action" data-action="new-folder" title="New Folder">${svgNewFolder}</span></span>`
      : '';
    item.innerHTML = `<span class="icon">${icon}</span><span class="name">${escapeHtml(node.name)}</span>${actionsHtml}`;

    item.addEventListener('click', async (e) => {
      e.stopPropagation();
      const actionBtn = e.target.closest('.file-tree-action');
      if (actionBtn) {
        const action = actionBtn.dataset.action;
        const name = prompt(action === 'new-file' ? 'Enter file name:' : 'Enter folder name:');
        if (!name) return;
        if (action === 'new-file') {
          await createFileInDir(node.path, name);
        } else {
          await createFolderInDir(node.path, name);
        }
        return;
      }
      if (isDir) {
        node.expanded = !node.expanded;
        const childrenContainer = item.nextElementSibling;
        if (childrenContainer) {
          childrenContainer.classList.toggle('collapsed', !node.expanded);
        }
        const newIcon = node.expanded ? '📂' : '📁';
        item.querySelector('.icon').textContent = newIcon;
      } else if (isMd) {
        if (currentProjectHandle) {
          try {
            const fileHandle = await resolveFileHandle(currentProjectHandle, node.path);
            fileHandleMap.set(node.path, fileHandle);
            await loadFileFromHandle(fileHandle, node.path);
          } catch (err) {
            alert('Failed to open file: ' + err.message);
          }
        }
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

function updateFileTreeActive() {
  if (!fileTree) return;
  fileTree.querySelectorAll('.file-tree-item').forEach(item => {
    item.classList.toggle('active', item.dataset.path === activeFilePath);
  });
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

let _lastDragOverTime = 0;

function renderTabs() {
  if (!tabBar) return;
  if (openFiles.length === 0) {
    tabBar.innerHTML = '';
    return;
  }

  const existing = new Map();
  tabBar.querySelectorAll('.tab').forEach(tab => {
    existing.set(tab.dataset.path, tab);
  });

  const fragment = document.createDocumentFragment();

  for (const file of openFiles) {
    const isActive = file.path === activeFilePath;
    let unsaved = false;
    if (isActive) {
      unsaved = isUnsaved();
    } else if (file.cachedContent !== undefined) {
      unsaved = file.cachedContent !== file.savedContent;
    }

    const className = 'tab' + (isActive ? ' active' : '') + (unsaved ? ' unsaved' : '');
    let tab = existing.get(file.path);

    if (!tab) {
      tab = document.createElement('div');
      tab.className = className;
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
        tabBar.querySelectorAll('.tab').forEach(t => t.classList.remove('drag-over'));
      });

      tab.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const now = performance.now();
        if (now - _lastDragOverTime < 40) return;
        _lastDragOverTime = now;
        const draggingTab = tabBar.querySelector('.tab.dragging');
        if (!draggingTab || draggingTab === tab) return;

        tab.classList.add('drag-over');
        const rect = tab.getBoundingClientRect();
        const insertBeforeTarget = e.clientX < rect.left + rect.width / 2;
        const refNode = insertBeforeTarget ? tab : tab.nextSibling;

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
      });

      tab.addEventListener('click', (e) => {
        if (e.target.classList.contains('tab-close')) {
          e.stopPropagation();
          closeTab(file.path);
        } else {
          activateTab(file.path);
        }
      });

      fragment.appendChild(tab);
    } else {
      existing.delete(file.path);
      if (tab.className !== className) {
        tab.className = className;
      }
    }
  }

  existing.forEach(tab => tab.remove());

  if (fragment.childNodes.length > 0) {
    tabBar.appendChild(fragment);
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
        updateFileTreeActive();
      }
      loadVersionList();
      renderTabs();
      return;
    }
  }

  const fileHandle = fileHandleMap.get(newPath);
  if (fileHandle) {
    try {
      const file = await fileHandle.getFile();
      content = await file.text();
    } catch (e) {
      alert('Failed to read file: ' + e.message);
      return;
    }
  }

  activeFilePath = newPath;
  currentFilePath = newPath;

  editor.setMarkdown(content, false);
  restoreScrollFor(targetFile);
  lastSavedContent = editor.getMarkdown();
  if (targetFile) {
    targetFile.savedContent = lastSavedContent;
  }

  if (window._fileTreeData) {
    updateFileTreeActive();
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
      const saved = await saveFileByPath(filePath);
      if (!saved) return;
    }
  }

  const currentIdx = openFiles.findIndex(f => f.path === filePath);
  if (currentIdx === -1) return;
  const nowCurrent = filePath === activeFilePath;

  openFiles.splice(currentIdx, 1);
  fileHandleMap.delete(filePath);

  if (nowCurrent) {
    if (openFiles.length > 0) {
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
    updateFileTreeActive();
  }
  renderTabs();
}

async function _loadFileIntoEditor(filePath, content) {
  if (content === undefined) {
    const fileHandle = fileHandleMap.get(filePath);
    if (fileHandle) {
      try {
        const file = await fileHandle.getFile();
        content = await file.text();
      } catch (e) {
        alert('Failed to load file: ' + e.message);
        return;
      }
    } else {
      content = '';
    }
  }

  activeFilePath = filePath;
  currentFilePath = filePath;

  editor.setMarkdown(content, false);
  lastSavedContent = editor.getMarkdown();

  const fileObj = openFiles.find(f => f.path === filePath);
  restoreScrollFor(fileObj);
  if (fileObj) {
    fileObj.savedContent = lastSavedContent;
  }

  const normalizedSnapshot = editor.getMarkdown();
  await fetch('/api/file/opened', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ file_path: filePath, content: normalizedSnapshot }),
  });

  if (window._fileTreeData) {
    updateFileTreeActive();
  }
  loadVersionList();
  renderTabs();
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

// 暴露的文件树加载接口
window.loadFileTree = function (root, tree) {
  window._fileTreeData = tree;
  renderFileTree(tree, fileTree);
};

window.expandFileSidebar = function () {
  expandFileSidebar();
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
const VERSION_SIDEBAR_COLLAPSE_THRESHOLD = 50;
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
  if (newWidth < VERSION_SIDEBAR_COLLAPSE_THRESHOLD) {
    isResizingVersionSidebar = false;
    versionSidebar.style.transition = '';
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    collapseVersionSidebar();
    return;
  }
  if (newWidth < VERSION_SIDEBAR_MIN_WIDTH) newWidth = VERSION_SIDEBAR_MIN_WIDTH;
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
    body: JSON.stringify({ current_content: current, file_path: activeFilePath }),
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
  if (versionSidebar.classList.contains('hidden')) return;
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
  ai_api_key: '',
  ai_base_url: '',
  ai_model: '',
};

function showSettingsDialog() {
  const dialog = document.getElementById('settings-dialog');
  document.getElementById('setting-auto-interval').value = _appSettings.auto_snapshot_interval_minutes;
  document.getElementById('setting-ai-api-key').value = _appSettings.ai_api_key || '';
  document.getElementById('setting-ai-base-url').value = _appSettings.ai_base_url || '';
  document.getElementById('setting-ai-model').value = _appSettings.ai_model || '';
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
  _appSettings.ai_api_key = document.getElementById('setting-ai-api-key').value.trim();
  _appSettings.ai_base_url = document.getElementById('setting-ai-base-url').value.trim();
  _appSettings.ai_model = document.getElementById('setting-ai-model').value.trim();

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
      if (!versionSidebar.classList.contains('hidden')) {
        loadVersionList();
      }
    }
  } catch (e) {
    console.error('Auto snapshot failed:', e);
  }
}

initAutoSnapshot();

window.showVersionHistory = function (filePath) {
  if (filePath) currentFilePath = filePath;
  showVersions();
};

window.hideVersionHistory = collapseVersionSidebar;
window.showCreateVersionDialog = showCreateVersionDialog;
window.showSettingsDialog = showSettingsDialog;

// ------------------------------------------------------------------
// 快捷键与页面生命周期
// ------------------------------------------------------------------

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    window.saveCurrentFile();
  }
});

window.addEventListener('beforeunload', (e) => {
  const hasUnsaved = openFiles.some(f => f.cachedContent !== undefined && f.cachedContent !== f.savedContent);
  if (hasUnsaved) {
    e.preventDefault();
    e.returnValue = '';
  }
});

// ------------------------------------------------------------------
// 启动时尝试从 IndexedDB 恢复上次打开的项目文件夹
// ------------------------------------------------------------------

async function restoreProjectFromDB() {
  try {
    const handle = await getHandleFromDB('projectHandle');
    if (!handle) return;
    const permission = await handle.requestPermission({ mode: 'readwrite' });
    if (permission !== 'granted') return;
    currentProjectHandle = handle;
    dirHandleMap.set('', handle);
    const titleEl = document.getElementById('file-header-title');
    if (titleEl) titleEl.textContent = handle.name;
    const tree = await buildFileTree(handle, '');
    window._fileTreeData = tree;
    renderFileTree(tree, fileTree);
    expandFileSidebar();
  } catch (e) {
    console.error('Restore project from DB failed:', e);
  }
}

restoreProjectFromDB();
