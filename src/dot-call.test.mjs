import test from 'node:test';
import assert from 'node:assert/strict';
import { activateCall, dotURL } from './dot-call.mjs';
function fake({start=1,end=0,after=1,target='https://chatgpt.com/c/test'} = {}) {
  let clicks=0;
  const locator = key => ({
    count: async () => key==='start'?start:end,
    isVisible: async () => true,
    isEnabled: async () => true,
    click: async () => { clicks++; end=after; }
  });
  return {page:{url:()=>target,locator},clicks:()=>clicks};
}
const opts={origin:'https://chatgpt.com',pathname:'/c/test',startSelector:'start',endSelector:'end',timeout:330};
test('clicks once and confirms the active UI',async()=>{
  const f=fake(); assert.equal((await activateCall(f.page,opts)).started,true); assert.equal(f.clicks(),1);
});
test('does not click if a call is already open',async()=>{
  const f=fake({end:1}); assert.equal((await activateCall(f.page,opts)).started,false); assert.equal(f.clicks(),0);
});
test('times out without retrying when call is not confirmed',async()=>{
  const f=fake({after:0}); await assert.rejects(activateCall(f.page,opts),/not|no active-call/); assert.equal(f.clicks(),1);
});
test('refuses ambiguous controls',async()=>{
  const f=fake({start:2}); await assert.rejects(activateCall(f.page,opts),/Multiple call controls/); assert.equal(f.clicks(),0);
});
test('refuses a different conversation or domain',async()=>{
  for (const target of ['https://chatgpt.com/c/other','https://example.com/c/test']) {
    const f=fake({target}); await assert.rejects(activateCall(f.page,opts),/Unexpected page/); assert.equal(f.clicks(),0);
  }
  assert.throws(()=>dotURL('https://chatgpt.com.example/c/test'));
  assert.equal(dotURL('https://chatgpt.com/c/test').pathname,'/c/test');
});

