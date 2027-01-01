'use strict';
const english=new URLSearchParams(location.search).get('lang')==='en';
const statusLine=document.querySelector('span');
const idle=english?'Drop links here':'Thả liên kết vào đây';
statusLine.textContent=idle;
document.documentElement.lang=english?'en':'vi';
const closeButton=document.querySelector('button');
closeButton.ariaLabel=english?'Close':'Đóng';
closeButton.onclick=()=>window.close();
document.ondragover=event=>{event.preventDefault();document.body.classList.add('over');};
document.ondragleave=()=>document.body.classList.remove('over');
document.ondrop=async event=>{
  event.preventDefault();document.body.classList.remove('over');
  const data=event.dataTransfer;
  const text=data.files.length?'':data.getData('text/uri-list') || data.getData('text/plain');
  const ok=await window.dropLink(text);
  statusLine.textContent=ok?idle:english?'Invalid link':'Liên kết không hợp lệ';
  setTimeout(()=>{statusLine.textContent=idle;},2000);
};
