'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { constants } = require('node:fs');
const windows = require('./windows-publication.cjs');

const FAT32_MAX_BYTES = 0xffffffff;
const FAT_TYPES = new Set(['FAT','FAT16','FAT32','EXFAT']);
const MISSING_LINK = new Set(['EOPNOTSUPP','ENOTSUP','ENOSYS','EPERM','EXDEV','EINVAL']);
const verifiedMoves = new WeakMap();

function publicationCapabilities(fileSystemType = 'unknown') {
  const type = String(fileSystemType).toUpperCase();
  const fat = FAT_TYPES.has(type);
  const maxFileBytes = fat && type !== 'EXFAT' ? FAT32_MAX_BYTES : null;
  if (fat) {
    const windowsMove = process.platform === 'win32';
    return {supported:windowsMove ? null : false, requiresProbe:windowsMove, maxFileBytes,
      method:windowsMove ? 'windows-move' : null,
      reason:windowsMove ? 'Requires a successful Windows same-directory move probe' : 'No verified FAT/exFAT publication method on this platform'};
  }
  const knownHardLinks = ['NTFS','EXT4','APFS','BTRFS','XFS'].includes(type);
  return {supported:knownHardLinks ? true : null, requiresProbe:true, method:'hard-link', maxFileBytes,
    reason:'A successful destination hard-link probe is still required'};
}
function validatePublicationSize(fileSystemType, size) {
  if (size !== undefined && size !== null && (!Number.isSafeInteger(size) || size < 0)) throw Error('Invalid publication size');
  const maximum = publicationCapabilities(fileSystemType).maxFileBytes;
  if (maximum !== null && size > maximum) throw Object.assign(Error('FAT32 files cannot exceed 4294967295 bytes'), { code:'FILE_TOO_LARGE_FOR_FILESYSTEM' });
}
function unsupported() {
  return Object.assign(Error('No verified no-overwrite publication method on this destination filesystem'), {code:'UNSUPPORTED_DESTINATION_FILESYSTEM'});
}
function requireCapability(options) {
  validatePublicationSize(options.fileSystemType,options.size);
  if (publicationCapabilities(options.fileSystemType).supported === false) throw unsupported();
}
async function unlinkOwn(filename) {
  await fs.unlink(filename).catch(error=>{if (error.code !== 'ENOENT') throw error;});
}
async function verifiedMove(source,target,size) {
  await windows.moveNoReplace(source,target);
  const remaining = await fs.lstat(source).catch(error=>{if(error.code!=='ENOENT') throw error;return null;});
  const result = await fs.lstat(target).catch(error=>{if(error.code!=='ENOENT') throw error;return null;});
  if (remaining || !result?.isFile() || result.isSymbolicLink() || result.size !== size) {
    throw Object.assign(Error('The completed Windows move could not be verified'),{code:'WINDOWS_MOVE_FAILED'});
  }
}
async function moveProbe(source,target,linkError,size) {
  // Windows can map CreateHardLink on a FAT volume to EISDIR for a regular file.
  if (!MISSING_LINK.has(linkError.code) && !(process.platform === 'win32' && linkError.code === 'EISDIR')) throw linkError;
  if (process.platform !== 'win32' || linkError.code === 'EXDEV') throw unsupported();
  // A permission error alone never enables the fallback. Require a local FAT
  // volume, where hard links are unavailable, and an actual successful move.
  const fileSystemType = await windows.localFileSystem(source).catch(()=>null);
  if (!FAT_TYPES.has(fileSystemType)) throw unsupported();
  validatePublicationSize(fileSystemType,size);
  await verifiedMove(source,target,Buffer.byteLength('FlowDM')).catch(()=>{throw unsupported();});
  return Object.freeze({method:'windows-move',fileSystemType,maxFileBytes:publicationCapabilities(fileSystemType).maxFileBytes});
}
async function preflightPublication(destination, options = {}) {
  requireCapability(options);
  const source = path.join(path.dirname(destination),'.flowdm-preflight-'+crypto.randomUUID()+'.tmp');
  const target = source+'.link';
  const handle = await fs.open(source,'wx',0o600);
  let removeSource = true, removeTarget = false;
  try {
    try { await handle.writeFile('FlowDM'); await handle.sync(); } finally { await handle.close(); }
    try { await fs.link(source,target); }
    catch (error) {
      const decision = await moveProbe(source,target,error,options.size);
      removeSource = false; removeTarget = true;
      verifiedMoves.set(decision,destination);
      return decision;
    }
    removeTarget = true;
    return Object.freeze({method:'hard-link',fileSystemType:'unknown',maxFileBytes:null});
  } finally {
    await Promise.all([removeSource && unlinkOwn(source),removeTarget && unlinkOwn(target)]);
  }
}
async function publish(partial, destination, options = {}) {
  requireCapability(options);
  // Trust only an actual successful probe in this process for this exact path.
  // A caller-provided filesystem label cannot select the native move operation.
  const move = verifiedMoves.get(options) === destination;
  let size;
  if (move) {
    const stat = await fs.lstat(partial);
    if (!stat.isFile() || stat.isSymbolicLink()) throw Error('Invalid publication source');
    validatePublicationSize(options.fileSystemType,stat.size);
    size = stat.size;
  }
  const staging = path.join(path.dirname(destination),'.flowdm-'+crypto.randomUUID()+'.tmp');
  let cleanup = true;
  try {
    try { await fs.copyFile(partial,staging,constants.COPYFILE_EXCL); }
    catch (error) { if (error.code === 'EEXIST') cleanup = false; throw error; }
    const handle = await fs.open(staging,'r+');
    try { await handle.sync(); } finally { await handle.close(); }
    if (move) {
      await verifiedMove(staging,destination,size);
      cleanup = false;
    } else await fs.link(staging,destination);
    await fs.unlink(partial);
  } finally { if (cleanup) await unlinkOwn(staging); }
}
module.exports = {publicationCapabilities,validatePublicationSize,preflightPublication,publish};
