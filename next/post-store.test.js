import test from 'node:test';
import assert from 'node:assert/strict';
import { PostStore } from './post-store.js';
import { validateDraft,validateTikTokChoices } from './publishing.js';
const draft={videoUrl:'https://media.example/verified/clip.mp4',caption:'Sample',privacyLevel:'SELF_ONLY',allowComment:false,allowDuet:false,allowStitch:false,ownBrand:false,brandedContent:false};
test('approved media URL boundaries and explicit preferences',()=>{
 const prefix=['https://media.example/verified'];
 assert.equal(validateDraft(draft,'tiktok',prefix).privacyLevel,'SELF_ONLY');
 for(const videoUrl of ['http://media.example/verified/clip','https://media.example.evil/verified/clip','https://media.example/verified-other/clip','https://media.example/verified/%2Fclip'])assert.throws(()=>validateDraft({...draft,videoUrl},'tiktok',prefix));
 assert.throws(()=>validateDraft({...draft,privacyLevel:''},'tiktok',prefix));
 assert.throws(()=>validateDraft({...draft,brandedContent:true},'tiktok',prefix));
 assert.throws(()=>validateTikTokChoices({...draft,allowDuet:true},{privacy_level_options:['SELF_ONLY'],duet_disabled:true}));
 assert.throws(()=>validateTikTokChoices(draft,{privacy_level_options:['PUBLIC_TO_EVERYONE']}));
});
test('publication ledger isolates workspaces and blocks duplicate submission',t=>{
 const store=new PostStore(':memory:');t.after(()=>store.close());
 const p=store.create('alice','tiktok','account-one',draft);
 assert.equal(store.get('bob',p.id),null);assert.deepEqual(store.list('bob'),[]);
 assert.throws(()=>store.transition('bob',p.id,'draft','submitting'));
 store.transition('alice',p.id,'draft','submitting');
 assert.throws(()=>store.transition('alice',p.id,'draft','submitting'));
 store.transition('alice',p.id,'submitting','submitted','provider-id');
 assert.equal(store.get('alice',p.id).providerId,'provider-id');
 store.transition('alice',p.id,'submitted','published');
 assert.throws(()=>store.transition('alice',p.id,'published','submitting'));
});
test('Instagram publish requires container ready; uncertain operations are not blindly retried',t=>{
 const s=new PostStore(':memory:');t.after(()=>s.close());
 const p=s.create('owner','instagram','id',draft);
 s.transition('owner',p.id,'draft','submitting');s.transition('owner',p.id,'submitting','processing','container');
 assert.throws(()=>s.transition('owner',p.id,'processing','publishing'));
 s.transition('owner',p.id,'processing','ready');s.transition('owner',p.id,'ready','publishing');
 s.transition('owner',p.id,'publishing','uncertain');assert.throws(()=>s.transition('owner',p.id,'uncertain','publishing'));
});
