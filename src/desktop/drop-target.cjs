'use strict';
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { readLaunchLinks } = require('./library.cjs');
const key = 'CommandOrControl+Shift+F9';
function dropLinks(raw) {
  if (typeof raw !== 'string' || raw.length > 524288) return [];
  const lines = raw.split(/\r?\n/).map(line=>line.trim()).filter(line=>line && !line.startsWith('#'));
  if (!lines.length || lines.length > 1000 || lines.some(line=>! /^(?:https?|ftps?|ftps\+implicit):\/\//i.test(line))) return [];
  return readLaunchLinks(['--add',...lines]);
}
function checkPreferences(value) {
  if (!value || !['vi','en'].includes(value.lang) || typeof value.drop !== 'boolean' || typeof value.shortcut !== 'boolean') {
    throw Error('Tùy chọn tích hợp không hợp lệ.');
  }
  return {lang:value.lang,drop:value.drop,shortcut:value.shortcut};
}
function createDropTarget({BrowserWindow,ipcMain,globalShortcut,clipboard,onLinks,onMenu,onClosed}) {
  let target, registered=false, language='vi';
  const file=path.join(__dirname,'../ui/drop.html');
  const accept = text => {
    const links=dropLinks(text);
    if (!links.length) return false;
    onLinks(links);return true;
  };
  ipcMain.handle('flow:drop', (event,text) => {
    if (!target || target.isDestroyed() || event.sender !== target.webContents ||
        event.senderFrame !== target.webContents.mainFrame || event.senderFrame.url.split('?')[0] !== pathToFileURL(file).href) return false;
    return accept(text);
  });
  function destroy() {
    const old=target;target=null;
    if (old && !old.isDestroyed()) old.destroy();
  }
  async function open(lang) {
    const box=new BrowserWindow({width:202,height:58,show:false,frame:false,resizable:false,skipTaskbar:true,
      alwaysOnTop:true,backgroundColor:'#173c65',title:'FlowDM',
      webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true, preload:path.join(__dirname,'../drop-preload.cjs')}});
    target=box;
    box.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    box.webContents.on('will-navigate',event=>event.preventDefault());
    box.on('closed',()=>{if (target===box){target=null;onClosed();}});
    try {
      await box.loadFile(file,{query:{lang}});
      if (target===box && !box.isDestroyed()) box.showInactive();
    } catch {
      if(target===box) {destroy();throw Error('Không mở được cửa sổ thả liên kết.');}
    }
  }
  function unregister(){
    if (registered) globalShortcut.unregister(key);
    registered=false;
  }
  async function configure(input){
    const next=checkPreferences(input);
    if (!next.drop || language!==next.lang) destroy();
    language=next.lang;onMenu(language);
    if (!next.shortcut) unregister();
    else if(!registered) {
      try { registered=globalShortcut.register(key,()=>{if(!accept(clipboard.readText()))onLinks([]);}); }
      catch {registered=false;}
    }
    if (next.drop && !target) await open(language);
    return {lang:language,drop:!!target,shortcut:registered};
  }
  return {configure,dispose(){unregister();destroy();}};
}
module.exports={dropLinks,checkPreferences,createDropTarget};
