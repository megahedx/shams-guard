const assert = require('node:assert/strict');
const flow = require('../nodered/flows.json');
const state = new Map();
const run = (id,msg) => {
  const code=flow.find(n=>n.id===id).func;
  return Function('msg','context','env','node',code)(msg,state,{get:()=> 'secret'},console);
};
for(const n of flow){
  for(const group of n.wires || []) for(const id of group) assert(flow.some(node=>node.id===id));
  if(n.func) Function('msg','context','env','node',n.func);
}
const [meter,reply]=run('meter',{payload:Buffer.from('{"pLoadReportedKw":3.35}'),res:{}});
assert.equal(JSON.parse(meter.payload).pLoadReportedKw,3.35);
assert.equal(reply.statusCode,'2.04');
assert.equal(run('meter',{payload:'bad',res:{}})[1].statusCode,'4.00');
const msg={payload:{data:Buffer.from([1,101,3,132,2,103,255,246,3,0,51]).toString('base64')},req:{headers:{}}};
assert.equal(run('decode',msg)[1].statusCode,403);
msg.req.headers.authorization='Bearer secret';
assert.deepEqual(JSON.parse(run('decode',msg)[0].payload),{irradianceWm2:900,tPanelC:-1,soilingIndex:0.2});
const payload={pPvKw:0,pBattKw:3.6,pLoadReportedKw:.9,pLossKw:.25};
for(const sampleId of [1,1,2]) assert.equal(run('rule',{payload:{...payload,sampleId}}),undefined);
const [event,request]=run('rule',{payload:{...payload,sampleId:3}});
assert.equal(JSON.parse(event.payload).code,'PHYSICS_VIOLATION_SPOOF');
assert.equal(request.headers.Authorization,'Bearer secret');
