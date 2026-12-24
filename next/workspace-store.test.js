import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WorkspaceStore } from './workspace-store.js';

function setup(t) {
  const directory=mkdtempSync(join(tmpdir(),'sp-workspace-test-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const masterKey=randomBytes(32).toString('hex');
  return {directory,masterKey,store:new WorkspaceStore({directory,masterKey})};
}
test('independent credentials and platform accounts remain tenant isolated',t=>{
  const {store}=setup(t);
  const a=store.createWorkspace(),b=store.createWorkspace();
  assert.equal(store.authenticate(a.token),a.id);
  assert.equal(store.authenticate(b.token),b.id);
  assert.equal(store.authenticate(a.token.replace(a.id,b.id)),null);
  store.saveAccount(a.id,{platform:'tiktok',accountId:'123',username:'test-a',token:'fake-a'});
  store.saveAccount(b.id,{platform:'tiktok',accountId:'123',username:'test-b',token:'fake-b'});
  assert.equal(store.getAccount(a.id,'tiktok','123').token,'fake-a');
  assert.equal(store.getAccount(b.id,'tiktok','123').token,'fake-b');
  assert.deepEqual(store.listAccounts(a.id),[{platform:'tiktok',accountId:'123',username:'test-a'}]);
  assert.equal(store.getAccount(a.id,'instagram','123'),null);
  store.removeAccount(a.id,'tiktok','123');
  assert.equal(store.getAccount(a.id,'tiktok','123'),null);
  assert.equal(store.getAccount(b.id,'tiktok','123').token,'fake-b');
});
test('API credential rotation and revocation invalidate the previous credential',t=>{
  const {store}=setup(t);const a=store.createWorkspace();
  const replacement=store.rotateToken(a.id);
  assert.equal(store.authenticate(a.token),null);
  assert.equal(store.authenticate(replacement),a.id);
  store.revokeToken(a.id);
  assert.equal(store.authenticate(replacement),null);
});
test('persistence is encrypted; wrong key or swapped record fails closed',t=>{
  const {store,directory,masterKey}=setup(t);
  const a=store.createWorkspace(),b=store.createWorkspace();
  store.saveAccount(a.id,{platform:'instagram',accountId:'123',username:'example',token:'unique-fake-secret'});
  const aPath=join(directory,a.id+'.enc'),bPath=join(directory,b.id+'.enc');
  const raw=readFileSync(aPath,'utf8');
  assert.ok(!raw.includes('unique-fake-secret')&&!raw.includes(a.token));
  assert.equal(new WorkspaceStore({directory,masterKey}).authenticate(a.token),a.id);
  assert.throws(()=>new WorkspaceStore({directory,masterKey:randomBytes(32).toString('hex')}).authenticate(a.token));
  writeFileSync(bPath,raw);
  assert.throws(()=>store.authenticate(b.token));
});
test('malformed credentials, traversal and short keys rejected',t=>{
  const {store,directory}=setup(t);
  assert.equal(store.authenticate('bad'),null);
  assert.throws(()=>store.listAccounts('../anything'));
  assert.throws(()=>new WorkspaceStore({directory,masterKey:'weak'}));
});
