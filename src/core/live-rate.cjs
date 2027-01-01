'use strict';
const { setTimeout: delay } = require('node:timers/promises');
const { performance } = require('node:perf_hooks');
const { integer } = require('./policy.cjs');
const { effectiveRate } = require('./transfer-limits.cjs');
const { effectiveQueueRate } = require('./queue-scheduler.cjs');

// Every HTTP worker reserves time on the same clock. Retiring an old rate
// wakes sleepers but leaves the transport, range checkpoint and writer intact.
async function pace(runtime, count, signal) {
  while (runtime.speedLimit) {
    const now = performance.now();
    const clock = runtime.pacing ??= { next:now, change:new AbortController() };
    clock.next = Math.max(clock.next,now) + count * 1000 / runtime.speedLimit;
    const deadline = clock.next;
    const abort = AbortSignal.any([signal, clock.change.signal]);
    try {
      while (deadline > performance.now()) {
        await delay(Math.min(2 ** 30, Math.ceil(deadline-performance.now())),undefined,{signal:abort});
      }
      return;
    } catch (error) {
      if (signal.aborted || !clock.change.signal.aborted) throw error;
    }
  }
}
async function paceResponse(response,runtime,count,signal) {
  const socket=response.socket;
  const timeout=socket?.timeout;
  if (timeout) socket.setTimeout(0);
  try { await pace(runtime,count,signal); }
  finally {
    // A pooled socket may already have been returned and assigned to another request.
    if (timeout && socket===response.socket && !socket.destroyed) socket.setTimeout(timeout);
  }
}
async function setSpeedLimit(manager,id,value) {
  manager._ready();
  const speedLimit=integer(value,0,1024**3,'Speed limit');
  const task=manager._require(id);
  if ((task.mediaType && task.mediaType!=='direct') || !['queued','paused','downloading','failed'].includes(task.status)) {
    throw Error('Chỉ đổi tốc độ trực tiếp cho tệp HTTP hoặc HTTPS chưa hoàn tất.');
  }
  const previous=task.speedLimit;
  task.speedLimit=speedLimit;
  try { await manager._persist(); }
  catch (error) { task.speedLimit=previous; throw error; }
  const rate=effectiveRate(manager.preferences.value.limits,effectiveQueueRate(manager.queueState.require(task.queueId), task));
  const runtime=manager.running.get(id);
  if (runtime && rate!==runtime.speedLimit) {
    const old=runtime.pacing;
    runtime.speedLimit=rate;
    runtime.pacing=null;
    old?.change.abort();
  }
  manager._notify();
  return { speedLimit, effective:rate };
}
module.exports={paceResponse,setSpeedLimit};
