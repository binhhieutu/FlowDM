const { app, BrowserWindow, ipcMain, dialog, shell, Menu, Notification, powerMonitor, clipboard, Tray, nativeImage } = require('electron');
const { readLaunchLinks, exportLinks } = require('./desktop/library.cjs');
const { createFtpBrowser } = require('./desktop/ftp-browse.cjs');
const { openFile } = require('./desktop/open-file.cjs');
const { recoverPublished } = require('./core/storage.cjs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { DownloadManager } = require('./core/download-manager.cjs');
const { FileSync } = require('./core/file-sync.cjs');
const { createBridge } = require('./bridge/server.cjs');
const { createBrowserSetup } = require('./browser/setup.cjs');
const { createBrowserAdmission } = require('./browser/admission.cjs');
const { createCredentialRebind } = require('./browser/credential-rebind.cjs');
const { mediaToolStatus } = require('./tools/media-tools.cjs');
const { SystemPowerAdapter } = require('./core/power-actions.cjs');
const { BatchService, selectedUrls } = require('./core/batch-service.cjs');
const { randomUUID } = require('node:crypto');
const { ClipboardWatcher } = require('./core/clipboard-policy.cjs');
const { assertProfileReady } = require('./tools/profile-snapshot.cjs');
const { manualUpdateInfo } = require('./tools/update-manifest.cjs');
const { createReleaseCheck } = require('./tools/release-check.cjs');
const { createSignedUpdate } = require('./tools/signed-update.cjs');
const { createDropTarget } = require('./desktop/drop-target.cjs');
const { localizedMenu } = require('./ui/desktop-options.js');
const { menuTemplate } = require('./desktop/menu.cjs');
const { notificationState } = require('./ui/library-model.js');

const dataDir = process.env.FLOWDM_DATA_DIR || path.join(app.getPath('userData'), 'state');
if (process.env.FLOWDM_DATA_DIR) app.setPath('userData', path.dirname(dataDir));
const downloadDir = process.env.FLOWDM_DOWNLOAD_DIR || path.join(app.getPath('downloads'), 'FlowDM');
const uiFile = path.join(__dirname, 'ui', 'index.html');
let manager; let win; let bridge; let browserSetup; let credentialRebind; let closing = false; let bridgeError = null;
let batches; let stagedBatch = null; let fileSync; let ftpBrowser;
let clipboardWatcher;
let tray; let rendererReady = false; let rendererResponsive = false; let handlersReady = false;
const launchLinks = readLaunchLinks(process.argv);
let pendingLinks = launchLinks.length ? [launchLinks] : [];
let desktopIntegration;
function openExternalLinks(links) {
  if (closing) return;
  if (links.length && pendingLinks.length < 32) pendingLinks=[...pendingLinks,links];
  if (!win && handlersReady) createWindow();
  showWindow(); flushLinks();
}
let pendingCommands = [];
const exportsInProgress = new Set();
function exportFile(work) {
  manager.cancelPower();
  const op = Promise.resolve().then(work);
  exportsInProgress.add(op);
  return op.finally(() => exportsInProgress.delete(op));
}
function canShowCountdown() {
  return !closing && rendererReady && rendererResponsive && win && !win.isDestroyed() && !win.webContents.isDestroyed() && !win.webContents.isCrashed();
}
function cancelCountdown() {
  const state=manager?.powerInfo();
  if (state && state.action!=='notify' && ['countdown','dispatching'].includes(state.status)) manager.cancelPower();
}
function showWindow() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}
function sendCommand(command) {
  if (!rendererReady || !win || win.isDestroyed()) {
    pendingCommands = [...pendingCommands.slice(-15), command]; return;
  }
  win.webContents.send('flow:command', command);
}
function flushLinks() {
  if (!rendererReady || !pendingLinks.length) return;
  for (const links of pendingLinks) win.webContents.send('flow:openLinks', links);
  pendingLinks = [];
}
function setTray(enabled) {
  if (typeof enabled !== 'boolean') throw Error('Tùy chọn khay hệ thống không hợp lệ.');
  if (!enabled) { tray?.destroy(); tray = null; return false; }
  if (tray) return true;
  const icon = nativeImage.createFromPath(path.join(__dirname,'../assets/icon.png')).resize({width:20,height:20});
  const created = new Tray(icon);
  created.setToolTip('FlowDM');
  created.on('click', showWindow);
  created.setContextMenu(Menu.buildFromTemplate([
    { label:'Mở FlowDM', click:showWindow },
    { label:'Thêm liên kết', click:()=>{ showWindow(); sendCommand('add-link'); } },
    { label:'Tạm dừng tất cả', click:()=>sendCommand('pause-all') },
    { label:'Tiếp tục tất cả', click:()=>sendCommand('resume-all') },
    { type:'separator' }, { label:'Thoát FlowDM', click:()=>app.quit() }
  ]));
  tray = created; return true;
}

// Electron may append launch flags or reorder argv in the primary process.
// Parse the original argv once and revalidate its payload at the receiver.
if (!app.requestSingleInstanceLock({ links: launchLinks })) app.quit();
else {
  app.on('open-url',(event,url)=>{
    event.preventDefault();
    const links=readLaunchLinks([url]);
    if (links.length) openExternalLinks(links);
  });
  app.on('second-instance', (_event, argv, _cwd, extra) => {
    const links = readLaunchLinks(Array.isArray(extra?.links) ? ['--add', ...extra.links] : argv);
    openExternalLinks(links);
  });
  app.whenReady().then(async () => {
    await assertProfileReady(dataDir);
    const nativePower = new SystemPowerAdapter({ quit: () => app.quit(), notify: message => {
      if (!Notification.isSupported()) throw Error('Thông báo desktop chưa được hệ điều hành hỗ trợ.');
      new Notification(message).show();
    } });
    const powerAdapter = { perform(action, options) {
      if (action !== 'notify' && (!canShowCountdown() || !win.isVisible() || win.isMinimized() ||
          fileSync?.active || ftpBrowser?.busy || batches?.projects?.running || batches?.saving ||
          exportsInProgress.size || batches?.listGrabs()[0]?.status === 'running')) {
        throw Error('FlowDM đang bận hoặc không thể hiển thị đếm ngược. Đã hủy hành động.');
      }
      return nativePower.perform(action, options);
    } };
    manager = new DownloadManager({ dataDir, downloadDir, maxConcurrent: 3, powerAdapter });
    manager.on('power', () => { if (!canShowCountdown()) cancelCountdown(); });
    await manager.init();
    fileSync = new FileSync(manager, { dataDir });
    await fileSync.init();
    clipboardWatcher = new ClipboardWatcher({ readText: () => clipboard.readText(), tasks: () => manager.list(), onSuggest: value => { if (win && !win.isDestroyed()) win.webContents.send('flow:clipboardSuggestion', value); } });
    clipboardWatcher.setEnabled(manager.preferenceInfo().settings.clipboard.enabled);
    manager.on('preferences', value => { clipboardWatcher.setEnabled(value.settings.clipboard.enabled); if (win && !win.isDestroyed()) win.webContents.send('flow:preferences', value); });
    batches = new BatchService(manager, { dataDir });
    batches.on('change', value => { if (win && !win.isDestroyed()) win.webContents.send('flow:grabChanged', value); });
    await batches.init();
    credentialRebind = createCredentialRebind(manager);
    browserSetup = createBrowserSetup({ appDir: app.getAppPath(), dataDir, userDataDir: app.getPath('userData'), executablePath: process.execPath });
    const admission = createBrowserAdmission(manager);
    bridge = await createBridge({ dataDir, onAdd: input => manager.network(() => admission(input)),
      onPreviewBatch: input => {
        const urls = selectedUrls(input.urls); manager.cancelPower();
        const previewId = randomUUID(); stagedBatch = { text: urls.join('\n') };
        if (!handlersReady) return { previewId, count: urls.length };
        if (!win || win.isDestroyed()) createWindow();
        if (!win.webContents.isLoadingMainFrame()) { win.webContents.send('flow:batchPreview', stagedBatch); stagedBatch = null; }
        win.show(); win.focus(); return { previewId, count: urls.length };
      },
      onCredentialRequests: input => ({ requests: credentialRebind.requests(input.origin) }),
      onRebindCredentials: (input, context) => manager.network(() => credentialRebind.prepare(input, context)),
      onCommitCredentials: (input, context) => credentialRebind.commit(input, context),
      onCancelCredentials: input => credentialRebind.cancel(input)
    }).catch(error => { bridgeError = error.message; return null; });
    installHandlers(); handlersReady = true; createWindow();
    manager.on('change', tasks => { if (win && !win.isDestroyed()) win.webContents.send('flow:changed', tasks); });
    manager.on('queues', queues => { if (win && !win.isDestroyed()) win.webContents.send('flow:queues', queues); });
    let lastCountdown = null;
    manager.on('power', value => {
      if (!canShowCountdown()) return;
      if (value.status === 'countdown' && value.action !== 'notify' && lastCountdown !== value.intentId) showWindow();
      lastCountdown = value.status === 'countdown' ? value.intentId : null;
      win.webContents.send('flow:power', value);
    });
    for (const event of ['suspend', 'resume']) powerMonitor.on(event, () => { manager.cancelPower(); if (event === 'resume') manager._pump(); });
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  }).catch(error => { dialog.showErrorBox('FlowDM không thể khởi động', error.message); app.exit(1); });
}

function createWindow() {
  rendererReady = false;
  win = new BrowserWindow({ width: 1220, height: 820, minWidth: 880, minHeight: 620, title: 'FlowDM', backgroundColor: '#f3f6fa', icon: path.join(__dirname, '../assets/icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true } });
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate(process.platform, sendCommand)));
  win.on('close', event => { if (tray && !closing) { event.preventDefault(); win.hide(); } });
  for (const event of ['hide','minimize','closed']) win.on(event,cancelCountdown);
  win.on('unresponsive', () => { rendererResponsive = false; cancelCountdown(); });
  win.on('responsive', () => { rendererResponsive = true; });
  for (const event of ['did-start-loading','render-process-gone']) {
    win.webContents.on(event, () => { rendererReady = false; cancelCountdown(); });
  }
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  win.webContents.session.setPermissionCheckHandler(() => false);
  win.loadFile(uiFile);
  win.webContents.on('did-finish-load', () => {
    rendererResponsive = true;
    rendererReady = true;
    pendingCommands.forEach(sendCommand); pendingCommands = []; flushLinks();
    if (stagedBatch) { win.webContents.send('flow:batchPreview', stagedBatch); stagedBatch = null; }
  });
  win.on('closed', () => { win = null; rendererReady = false; desktopIntegration?.dispose(); });
}

function installHandlers() {
  const handle = (channel, action) => ipcMain.handle(`flow:${channel}`, async (event, input) => {
    if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame || event.senderFrame.url !== pathToFileURL(uiFile).href) {
      return { ok: false, error: 'Nguồn yêu cầu không hợp lệ.' };
    }
    try { return { ok: true, data: await action(input) }; }
    catch (error) { return { ok: false, error: error.message }; }
  });
  handle('info', async () => ({ version: app.getVersion(), platform: process.platform, downloadDir, bridgeAvailable: !!bridge, bridgeError, browser: await browserSetup.info(), mediaTools: await mediaToolStatus() }));
  desktopIntegration=createDropTarget({ BrowserWindow,ipcMain,clipboard,globalShortcut:require('electron').globalShortcut,
    onMenu:lang=>Menu.setApplicationMenu(Menu.buildFromTemplate(localizedMenu(menuTemplate(process.platform,sendCommand),lang))),
    onLinks:openExternalLinks,onClosed:()=>{ if (rendererReady) win.webContents.send('flow:dropClosed'); } });
  handle('configureIntegration',input=>desktopIntegration.configure(input));
  const hasProxy=()=>Boolean(manager.proxy || manager.configuring);
  const checkRelease=createReleaseCheck({currentVersion:app.getVersion(),hasProxy});
  const signed=createSignedUpdate({currentVersion:app.getVersion(),cacheRoot:app.getPath('userData'),hasProxy,checkRelease});
  handle('updateInfo', () => signed.info());
  handle('checkRelease', checkRelease);
  handle('stageUpdate', input => exportFile(() => signed.stage(input)));
  handle('cancelUpdate', () => signed.cancel());
  app.once('before-quit', () => signed.cancel());
  handle('openReleasePage', async () => { await shell.openExternal(manualUpdateInfo(app.getVersion()).releasePage); return true; });
  handle('browserInfo', () => browserSetup.info());
  handle('browserExport', async browser => { const directory = await browserSetup.prepareExtension(browser); const error = await shell.openPath(directory); if (error) throw new Error(error); return directory; });
  handle('browserConnect', input => browserSetup.connect(input || {}));
  handle('browserDisconnect', browser => browserSetup.disconnect(browser));
  handle('list', () => manager.list());
  handle('preferences', () => manager.preferenceInfo());
  handle('rescan', input => { if (!input || Object.keys(input).join(',') !== 'id' || typeof input.id !== 'string') throw Error('Invalid scan request'); return manager.rescan(input.id); });
  ftpBrowser = createFtpBrowser(manager);
  handle('browseFtp', input => { manager.cancelPower(); return ftpBrowser.list(input); });
  handle('cancelFtpBrowse', () => ftpBrowser.cancel());
  app.once('before-quit', () => ftpBrowser.cancel());
  const rtsp = require('./media/rtsp.cjs').createRtspRecorder(manager, downloadDir);
  handle('recordRtsp', input => exportFile(() => rtsp.record(input)));
  handle('cancelRtsp', () => rtsp.cancel());
  app.once('before-quit', () => rtsp.cancel());
  handle('configure', input => {
    if (rtsp.busy) throw Error('Dừng ghi RTSP trước khi đổi cài đặt.');
    if (Object.hasOwn(input || {}, 'proxy')) {
      if (ftpBrowser.busy) throw Error('Dừng duyệt FTP trước khi đổi proxy.');
      if (signed.busy) throw Error('Dừng tải bản cập nhật trước khi đổi proxy.');
      if (batches.archiving || batches.listGrabs()[0]?.status === 'running') throw Error('Stop Site Grabber before changing proxy');
    }
    return manager.configure(input);
  });
  handle('bindFtp', input => { if (!input || Object.keys(input).some(k => !['id', 'credentials'].includes(k)) || typeof input.id !== 'string') throw Error('Invalid FTP binding'); return manager.bindFtpCredentials(input.id, input.credentials); });
  handle('allowDirect', input => { if (!input || Object.keys(input).join(',') !== 'id' || typeof input.id !== 'string') throw Error('Invalid route change'); return manager.allowDirect(input.id); });
  handle('chooseScanner', async () => { const result = await dialog.showOpenDialog(win, { title: 'Chọn executable antivirus', properties: ['openFile'], ...(process.platform === 'win32' ? { filters: [{ name: 'Executable', extensions: ['exe'] }] } : {}) }); return result.canceled ? null : result.filePaths[0]; });
  handle('previewBatch', input => batches.previewBatch(input));
  handle('submitBatch', input => batches.submitBatch(input));
  handle('startGrab', input => { manager.cancelPower(); return manager.network(() => batches.startGrab(input)); });
  handle('cancelGrab', input => batches.cancelGrab(input));
  handle('saveOffline', input => exportFile(() => batches.saveOffline(input, options => dialog.showSaveDialog(win, options))));
  handle('saveArchive', input => exportFile(() => batches.saveArchive(input, options => dialog.showOpenDialog(win, options))));
  handle('listGrabs', () => batches.listGrabs());
  handle('listSync', () => fileSync.list());
  handle('saveSync', input => fileSync.save(input));
  handle('removeSync', input => fileSync.remove(input));
  handle('runSync', input => { manager.cancelPower(); return fileSync.run(input); });
  handle('listGrabProjects', () => batches.listProjects());
  handle('saveGrabProject', input => batches.saveProject(input));
  handle('removeGrabProject', input => batches.removeProject(input));
  handle('readGrabProject', input => batches.readProject(input));
  handle('tray', setTray);
  handle('notifyTask', id => {
    const task = manager.tasks.get(id);
    const state = notificationState(task);
    if (!state) throw Error('Trạng thái tải đã thay đổi.');
    if (!Notification.isSupported()) throw Error('Hệ điều hành chưa hỗ trợ thông báo.');
    const titles = {completed:'Tải hoàn tất',failed:'Tải thất bại','scan-failed':'Quét tệp thất bại. Kiểm tra trước khi mở'};
    const note = new Notification({title:'FlowDM · ' + titles[state], body:task.filename});
    note.on('click',showWindow); note.show(); return true;
  });
  handle('editTask', input => {
    if (!input || typeof input.id !== 'string' || Object.keys(input).some(k => !['id','patch'].includes(k))) throw Error('Thông tin chỉnh sửa không hợp lệ.');
    return manager.editTask(input.id,input.patch);
  });
  handle('bindHttp', input => {
    if (!input || typeof input.id !== 'string' || Object.keys(input).some(k => !['id','credentials'].includes(k))) throw Error('Thông tin đăng nhập không hợp lệ.');
    return manager.bindHttpCredentials(input.id,input.credentials).catch(error=>{throw Error(manager._safeError(error));});
  });
  handle('exportLinks', input => exportFile(async () => {
    const { text, skipped } = exportLinks(manager.list(),input);
    if (!text) throw Error('Tất cả liên kết đã chọn đều có tham số. Hãy kiểm tra trước khi cho phép xuất.');
    const result = await dialog.showSaveDialog(win,{ title:'Xuất danh sách liên kết',defaultPath:'FlowDM-links.txt',filters:[{name:'Tệp văn bản',extensions:['txt']}] });
    if (result.canceled) return null;
    if (!/\.txt$/i.test(result.filePath)) throw Error('Hãy chọn tệp .txt mới.');
    try { await fs.writeFile(result.filePath,text,{flag:'wx',mode:0o600}); }
    catch (error) { if (error.code === 'EEXIST') throw Error('Tên tệp đã tồn tại. Hãy chọn tên mới.'); throw error; }
    return { count: input.ids.length - skipped, skipped };
  }));
  const queueInput = (input, keys) => {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !keys.includes(key)) || typeof input.id !== 'string') throw Error('Thông tin hàng đợi không hợp lệ.');
    return input;
  };
  handle('listQueues', () => manager.listQueues());
  handle('createQueue', input => manager.createQueue(input));
  handle('updateQueue', input => { queueInput(input, ['id', 'patch']); return manager.updateQueue(input.id, input.patch); });
  for (const method of ['deleteQueue', 'pauseQueue', 'resumeQueue']) handle(method, input => { queueInput(input, ['id']); return manager[method](input.id); });
  handle('reorderQueue', input => { queueInput(input, ['id', 'taskIds']); return manager.reorderQueue(input.id, input.taskIds); });
  handle('moveTask', input => { queueInput(input, ['id', 'queueId', 'beforeTaskId']); return manager.moveTask(input.id, input.queueId, input.beforeTaskId); });
  handle('powerInfo', () => manager.powerInfo());
  handle('cancelPower', () => manager.cancelPower());
  handle('requestCredentials', input => {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).join(',') !== 'id' || typeof input.id !== 'string') throw Error('Thông tin kết nối lại không hợp lệ.');
    if (!bridge) throw Error('Cầu nối trình duyệt chưa sẵn sàng.');
    return credentialRebind.request(input.id);
  });
  handle('add', input => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Thông tin tải không hợp lệ.');
    const allowed = ['url', 'filename', 'connections', 'directory', 'startAt', 'speedLimit', 'mediaType', 'selection', 'catalogId', 'queueId', 'ftpCredentials', 'ftpMode', 'allowDuplicate', 'httpCredentials', 'description', 'startPaused'];
    if (Object.keys(input).some(key => !allowed.includes(key))) throw new Error('Tham số không được hỗ trợ.');
    if (input.allowDuplicate !== undefined && typeof input.allowDuplicate !== 'boolean') throw Error('Invalid duplicate consent');
    return manager.add({ ...input, checkDuplicate: true });
  });
  handle('action', async input => {
    if (!input || !['pause', 'resume', 'cancel', 'remove', 'reveal','verify','drag','open'].includes(input.action) || typeof input.id !== 'string') throw new Error('Thao tác không hợp lệ.');
    const task = manager.list().find(item => item.id === input.id);
    if (!task) throw new Error('Không tìm thấy tệp tải.');
    if (input.action === 'open') return openFile({manager,dialog,shell,win,task});
    if (input.action === 'verify') {
      if (task.status !== 'completed') throw Error('Tệp chưa hoàn tất.');
      return recoverPublished(task);
    }
    if (input.action === 'drag') {
      if (task.status !== 'completed' || ['failed','pending','running'].includes(task.postScan?.status)) throw Error('Tệp chưa sẵn sàng để kéo ra ngoài.');
      const stat = await fs.lstat(task.path);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== task.downloadedBytes) throw Error('Tệp đã thay đổi.');
      win.webContents.startDrag({file:task.path,icon:nativeImage.createFromPath(path.join(__dirname,'../assets/icon.png')).resize({width:32,height:32})});
      return true;
    }
    if (input.action === 'reveal') {
      if (task.status !== 'completed') throw new Error('Tệp chưa hoàn tất.');
      shell.showItemInFolder(task.path); return true;
    }
    return manager[input.action](input.id);
  });
  handle('refreshSource', input => {
    if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.id !== 'string' || typeof input.url !== 'string' || Object.keys(input).some(key => !['id', 'url'].includes(key))) throw Error('Thông tin cập nhật liên kết không hợp lệ.');
    return manager.network(() => manager.refreshSource(input.id, { url: input.url })).catch(error => { throw Error(manager._safeError(error)); });
  });
  handle('setConnections', input => {
    if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.id !== 'string' || Object.keys(input).some(key => !['id', 'connections'].includes(key))) throw Error('Thông tin số kết nối không hợp lệ.');
    return manager.setConnections(input.id, input.connections).catch(error => { throw Error(manager._safeError(error)); });
  });
  handle('setSpeedLimit', input => {
    if (!input || typeof input.id !== 'string' || Object.keys(input).some(key=>!['id','speedLimit'].includes(key))) throw Error('Giới hạn không hợp lệ.');
    return manager.setSpeedLimit(input.id,input.speedLimit);
  });
  handle('inspectMedia', input => {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['url', 'mediaType'].includes(key))) throw Error('Thông tin kiểm tra media không hợp lệ.');
    manager.cancelPower();
    return manager.inspectMedia(input).catch(error => { throw Error(manager._safeError(error)); });
  });
  handle('addPlaylist', input => manager.addPlaylist(input));
  handle('chooseDirectory', async () => {
    const result = await dialog.showOpenDialog(win, { title: 'Chọn thư mục lưu', defaultPath: downloadDir, properties: ['openDirectory', 'createDirectory'] });
    return result.canceled ? null : result.filePaths[0];
  });
  handle('openFolder', async () => { const result = await shell.openPath(downloadDir); if (result) throw new Error(result); return true; });
}

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', event => {
  if (closing || !manager) return;
  event.preventDefault(); closing = true;
  setTray(false);
  desktopIntegration?.dispose();
  clipboardWatcher?.close();
  Promise.allSettled([...exportsInProgress, fileSync?.close(), batches?.close(), credentialRebind?.close(), manager.close(), bridge?.close(), browserSetup?.waitForIdle()]).then(() => app.quit());
});
