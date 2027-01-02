import assert from 'node:assert/strict';
import {test} from 'node:test';
import {queueHealth,run} from './run.mjs';

test('publisher samples both queues and reports full batches without job contents',()=>{
  const now = Date.now();
  const row = minutes => ({data:{created:new Date(now - minutes*60000)}});
  assert.deepEqual(queueHealth([],[],now),{saturated:false,oldestPendingMinutes:0});
  assert.deepEqual(queueHealth([row(-10),row(2)],Array(100).fill(row(42)),now),
    {saturated:true,oldestPendingMinutes:42});
});
test('publisher heartbeat tracks consecutive failed checks and recovers',async()=>{
  let heartbeat = {ready:true}, available = false;
  const db = {
    async read(){return {data:heartbeat};},
    async query(name,key,states){
      if (!available && states.includes('committed')) throw new Error('offline');
      return [];
    },
    async write(change){heartbeat = change.data;}
  };
  for (const count of [1,2]) {
    await assert.rejects(run(db,{},''),/retry/);
    assert.equal(heartbeat.failures,count);
  }
  available = true;
  await run(db,{},'');
  assert.equal(heartbeat.failures,0);
});
