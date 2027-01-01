'use strict';
const path=require('node:path');
const { recoverPublished }=require('../core/storage.cjs');

// Use a narrow list of viewer formats. Scripts, shortcuts and executables
// must be inspected in the file manager instead.
function canView(task) {
  return task?.status==='completed' && task.category!=='Programs' &&
    (!task.postScan || ['passed','skipped'].includes(task.postScan.status)) &&
    /\.(?:pdf|txt|png|jpe?g|gif|webp|bmp|avif|mp4|mkv|webm|mov|avi|m4v|ts|m2ts|mp3|m4a|flac|wav|ogg|opus|aac)$/i.test(task.filename) &&
    path.basename(task.path)===task.filename;
}

async function openFile({manager,dialog,shell,win,task}) {
  if (!canView(task)) throw Error('Hãy kiểm tra tệp này bằng lệnh Mở vị trí.');
  const choice=await dialog.showMessageBox(win,{
    type:'question',title:'Mở tệp',message:'Mở tệp bằng ứng dụng mặc định?',
    detail:task.path+'\nChỉ mở tệp từ nguồn bạn tin cậy.',
    buttons:['Hủy','Mở tệp'],defaultId:0,cancelId:0,noLink:true
  });
  if (choice.response!==1) return false;
  if (!await recoverPublished(task)) throw Error('Tệp đã thay đổi hoặc không còn ở vị trí đã lưu.');
  const current=manager.tasks.get(task.id);
  if (!canView(current) || current.path!==task.path || current.sha256!==task.sha256) throw Error('Trạng thái tệp đã thay đổi.');
  const error=await shell.openPath(task.path);
  if (error) throw Error('Không thể mở tệp bằng ứng dụng mặc định.');
  return true;
}
module.exports={openFile,canView};
