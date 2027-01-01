'use strict';
(() => {
  const {fileType} = typeof module === 'object' ? require('./file-types.js') : window.flowFileTypes;
  const names = {video:'Video',audio:'Âm thanh',image:'Hình ảnh',pdf:'Tài liệu',word:'Tài liệu',sheet:'Tài liệu',slides:'Tài liệu',archive:'Tệp nén',disk:'Ảnh đĩa',installer:'Chương trình',code:'Mã nguồn',file:'Khác'};
  const categories = {Programs:'Chương trình',Archives:'Tệp nén',Videos:'Video',Music:'Âm thanh',Images:'Hình ảnh',Documents:'Tài liệu',Other:'Khác'};
  function matchCategory(task) {
    if (task.category) return Object.hasOwn(categories, task.category) ? categories[task.category] : task.category;
    return names[fileType(task.filename).kind];
  }
  const compare = new Intl.Collator('vi', { numeric:true, sensitivity:'base' });
  const columns = {
    name: t=>t.filename, size: t=>t.totalBytes,
    progress: t=>t.status==='completed' ? 1 : t.totalBytes ? t.downloadedBytes/t.totalBytes : null,
    speed: t=>t.speed || 0, status: t=>t.status, eta: t=>t.speed && t.totalBytes ? (t.totalBytes-t.downloadedBytes)/t.speed : null,
    created: t=>t.createdAt, note:t=>t.description || '', category:matchCategory, host:t=>new URL(t.url).hostname
  };
  function sortTasks(tasks, key, direction) {
    if (!Object.hasOwn(columns, key)) return tasks;
    return [...tasks].sort((a,b)=>{
      const x=columns[key](a), y=columns[key](b);
      if (x == null || y == null) return Number(x==null)-Number(y==null);
      return direction * (typeof x === 'number' ? x-y : compare.compare(x,y));
    });
  }
  function choose(ids, selection, anchor, id, event) {
    const index=ids.indexOf(id), start=ids.indexOf(anchor);
    if (index<0) return [];
    const toggle=event.ctrlKey||event.metaKey;
    const selected = new Set(selection);
    if (event.shiftKey && start>=0) {
      const range = new Set(ids.slice(Math.min(start,index), Math.max(start,index)+1));
      return ids.filter(key=>range.has(key) || (toggle && selected.has(key)));
    }
    if (toggle) return ids.filter(key=>key===id ? !selected.has(id) : selected.has(key));
    return [id];
  }
  function notificationState(task) {
    if (task?.status === 'failed') return 'failed';
    if (task?.status !== 'completed') return null;
    if (!task.postScan || ['skipped','passed'].includes(task.postScan.status)) return 'completed';
    return task.postScan.status === 'failed' ? 'scan-failed' : null;
  }
  const api={choose,sortTasks,matchCategory,notificationState};
  if (typeof module === 'object') module.exports=api; else window.libraryModel=api;
})();
