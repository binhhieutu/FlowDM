'use strict';
const { execFile } = require('node:child_process');
const path = require('node:path').win32;

// No path is interpolated into these scripts, their arguments, or their output.
// DriveInfo addresses drive roots only. Refuse network drives and mounted
// subvolumes rather than infer their filesystem from an unrelated parent.
const FORMAT = [
  "$ErrorActionPreference = 'Stop'",
  '$info = [IO.FileInfo]::new($env:FLOWDM_MOVE_SOURCE)',
  '$drive = [IO.DriveInfo]::new($info.Directory.Root.FullName)',
  'if ($drive.DriveType -notin @([IO.DriveType]::Fixed,[IO.DriveType]::Removable)) { exit 1 }',
  'for ($dir=$info.Directory; $null -ne $dir; $dir=$dir.Parent) { if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) { exit 1 } }',
  '[Console]::WriteLine($drive.DriveFormat)'
].join('\n');
const MOVE = [
  "$ErrorActionPreference = 'Stop'",
  "try { [IO.File]::Move($env:FLOWDM_MOVE_SOURCE, $env:FLOWDM_MOVE_TARGET); [Console]::WriteLine('MOVED') }",
  'catch { $code = $_.Exception.GetBaseException().HResult -band 65535; if ($code -in @(80,183)) { exit $code }; exit 1 }'
].join('\n');

function localPath(filename) {
  if (typeof filename !== 'string' || !/^[a-z]:\\/i.test(filename) || path.normalize(filename) !== filename ||
      filename.slice(3).split('\\').some(part => !part || /[<>:"/|?*\x00-\x1f]|[. ]$/.test(part) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) {
    throw Error('Expected a normalized local Windows path');
  }
}
async function invoke(script, data, { execute = execFile, systemRoot = process.env.SystemRoot || process.env.SYSTEMROOT } = {}) {
  if (typeof systemRoot !== 'string' || !/^[a-z]:\\(?:[a-z0-9 _-]+\\)*Windows$/i.test(systemRoot)
      || path.normalize(systemRoot) !== systemRoot) throw Error('Invalid Windows system directory');
  const executable = path.join(systemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const args = ['-NoLogo','-NoProfile','-NonInteractive','-Command',script];
  const env = { SystemRoot:systemRoot, WINDIR:systemRoot, SystemDrive:systemRoot.slice(0,2), ...data };
  return new Promise((resolve,reject) => {
    execute(executable,args,{env,cwd:path.dirname(executable),shell:false,windowsHide:true,timeout:10000,maxBuffer:8192},(error,stdout)=>{
      if (!error) return resolve(stdout.trim().toUpperCase());
      const exists = script === MOVE && [80,183].includes(error.code);
      reject(Object.assign(Error(exists ? 'Destination already exists' : 'Windows could not verify or move the staged file'),
        {code:exists ? 'EEXIST' : 'WINDOWS_MOVE_FAILED'}));
    });
  });
}
async function localFileSystem(filename,options) {
  localPath(filename);
  return invoke(FORMAT,{FLOWDM_MOVE_SOURCE:filename},options);
}
async function moveNoReplace(source,target,options) {
  localPath(source); localPath(target);
  if (path.dirname(source) !== path.dirname(target) || source.toLowerCase() === target.toLowerCase()) {
    throw Error('Publication requires different files in the same directory');
  }
  const result = await invoke(MOVE,{FLOWDM_MOVE_SOURCE:source,FLOWDM_MOVE_TARGET:target},options);
  if (result !== 'MOVED') throw Object.assign(Error('Missing Windows move confirmation'),{code:'WINDOWS_MOVE_FAILED'});
}
module.exports = {localFileSystem,moveNoReplace};
