import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/index.js';

function makeDb(rows) {
  const batches=[];
  return {
    batches,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            all: async () => ({ results: rows.filter(row => args.includes(row.id)) }),
            first: async () => null,
            run: async () => ({ meta: { changes: 1 } }),
            sql,args,
          };
        },
      };
    },
    async batch(statements) { batches.push(statements); return statements.map(() => ({ success:true })); },
  };
}
const req=(body,token='admin')=>new Request('https://preview.example/api/admin/video-sources/review-bulk',{
  method:'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body),
});

test('bulk review requires admin authentication',async()=>{
 const response=await worker.fetch(req({action:'reject',reason:'Review',source_ids:['a']},''),{RIGHTS_DB:makeDb([]),ADMIN_TOKEN:'admin'});
 assert.equal(response.status,401);
});

test('bulk reject updates only the explicitly selected pending records in one batch',async()=>{
 const db=makeDb([{id:'a',status:'pending_review'},{id:'b',status:'pending_review'}]);
 const response=await worker.fetch(req({action:'reject',reason:'Không đủ căn cứ',source_ids:['a','b','a']}),{RIGHTS_DB:db,ADMIN_TOKEN:'admin'});
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{ok:true,action:'reject',applied:2,source_ids:['a','b'],status:'rejected'});
 assert.equal(db.batches.length,1);
 assert.equal(db.batches[0].length,6);
});

test('bulk review fails closed without changing any item if one selected record is not pending',async()=>{
 const db=makeDb([{id:'a',status:'pending_review'},{id:'b',status:'blocked'}]);
 const response=await worker.fetch(req({action:'reject',reason:'Review',source_ids:['a','b']}),{RIGHTS_DB:db,ADMIN_TOKEN:'admin'});
 assert.equal(response.status,409);
 assert.equal(db.batches.length,0);
 const result=await response.json();
 assert.deepEqual(result.not_pending,['b']);
 assert.equal(result.applied,0);
});
