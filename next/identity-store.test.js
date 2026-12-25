import test from 'node:test';
import assert from 'node:assert/strict';
import { IdentityStore } from './identity-store.js';
const idA='a'.repeat(32),idB='b'.repeat(32);
test('issuer and subject isolate identities and never re-provision the same user',t=>{
 const store=new IdentityStore(':memory:');t.after(()=>store.close());
 assert.equal(store.workspace('https://issuer-a.example','same',()=>idA),idA);
 assert.equal(store.workspace('https://issuer-a.example','same',()=>{throw Error('unexpected')}),idA);
 assert.equal(store.workspace('https://issuer-b.example','same',()=>idB),idB);
 assert.throws(()=>store.workspace('https://issuer-c.example','same',()=>idA));
});
test('sessions only authenticate their own workspace and support logout',t=>{
 const store=new IdentityStore(':memory:');t.after(()=>store.close());
 store.workspace('issuer','one',()=>idA);store.workspace('issuer','two',()=>idB);
 const a=store.session(idA), b=store.session(idB);assert.equal(store.authenticate(a),idA);assert.equal(store.authenticate(b),idB);
 store.revoke(a);assert.equal(store.authenticate(a),null);assert.equal(store.authenticate(b),idB);
 assert.equal(store.authenticate('bad'),null);
});
test('OAuth transaction is purpose bound, single use and expires',async t=>{
 const store=new IdentityStore(':memory:');t.after(()=>store.close());
 const token=store.pending('tiktok',{workspace:idA,state:'sample'});
 assert.equal(store.consume(token,'instagram'),null);
 assert.deepEqual(store.consume(token,'tiktok'),{workspace:idA,state:'sample'});
 assert.equal(store.consume(token,'tiktok'),null);
 const expired=store.pending('oidc',{test:true},1);
 await new Promise(r=>setTimeout(r,5));assert.equal(store.consume(expired,'oidc'),null);
});
