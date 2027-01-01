const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('dropLink', text=>ipcRenderer.invoke('flow:drop',text));
