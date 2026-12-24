// Experimental tenant storage and independent, revocable API credentials.
// Not connected to the v1 server. A caller must derive a trusted workspace ID
// from authentication, never from a request body supplied by a client.
import { createCipheriv, createDecipheriv, createHash, randomBytes, hkdfSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync, unlinkSync } from 'node:fs';
import { resolve, join } from 'node:path';

const idPattern = /^[a-f0-9]{32}$/;
const tokenPattern = /^sp_([a-f0-9]{32})\.([a-f0-9]{64})$/;
const digest = (token) => createHash('sha256').update(token).digest();
const newId = () => randomBytes(16).toString('hex');
const newToken = (id) => 'sp_' + id + '.' + randomBytes(32).toString('hex');

export class WorkspaceStore {
  #dir;
  #master;
  constructor({ directory, masterKey }) {
    if (typeof directory !== 'string' || !directory) throw new Error('Private data directory required');
    if (typeof masterKey !== 'string' || !/^[a-f0-9]{64}$/i.test(masterKey)) throw new Error('Dedicated 256-bit master key required');
    this.#master = Buffer.from(masterKey, 'hex');
    this.#dir = resolve(directory);
    mkdirSync(this.#dir, {recursive:true,mode:0o700});
  }
  #file(id) {
    if (!idPattern.test(id)) throw new Error('Invalid workspace identifier');
    return join(this.#dir, id + '.enc');
  }
  #key(id) {
    return Buffer.from(hkdfSync('sha256',this.#master,Buffer.from(id),Buffer.from('social-poster-workspace-v2'),32));
  }
  #write(workspace) {
    const id=workspace.id, iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',this.#key(id),iv);
    cipher.setAAD(Buffer.from(id));
    const ciphertext=Buffer.concat([cipher.update(JSON.stringify(workspace),'utf8'),cipher.final()]);
    const target=this.#file(id), tmp=target+'.'+newId()+'.tmp';
    try {
      writeFileSync(tmp,JSON.stringify({v:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:ciphertext.toString('base64')}),{mode:0o600,flag:'wx'});
      renameSync(tmp,target);
    } finally { if(existsSync(tmp)) unlinkSync(tmp); }
  }
  #read(id) {
    const file=this.#file(id);
    if (!existsSync(file)) return null;
    const rec=JSON.parse(readFileSync(file,'utf8'));
    if (rec.v!==1) throw new Error('Unsupported workspace record');
    const decipher=createDecipheriv('aes-256-gcm',this.#key(id),Buffer.from(rec.iv,'base64'));
    decipher.setAAD(Buffer.from(id));
    decipher.setAuthTag(Buffer.from(rec.tag,'base64'));
    const state=JSON.parse(Buffer.concat([decipher.update(Buffer.from(rec.data,'base64')),decipher.final()]).toString('utf8'));
    if(state.id!==id) throw new Error('Workspace identity mismatch');
    return state;
  }
  createWorkspace() {
    const id=newId(), token=newToken(id);
    this.#write({id,tokenHash:digest(token).toString('hex'),accounts:[]});
    return {id,token};
  }
  authenticate(token) {
    const m=typeof token==='string'&&tokenPattern.exec(token);
    if(!m) return null;
    const state=this.#read(m[1]);
    if(!state || !state.tokenHash) return null;
    const stored=Buffer.from(state.tokenHash,'hex');
    return stored.length===32&&timingSafeEqual(stored,digest(token))?state.id:null;
  }
  rotateToken(id) {
    const state=this.#read(id);
    if(!state) throw new Error('Unknown workspace');
    const token=newToken(id);
    state.tokenHash=digest(token).toString('hex');
    this.#write(state);
    return token;
  }
  revokeToken(id) {
    const state=this.#read(id);
    if(!state) throw new Error('Unknown workspace');
    state.tokenHash=null;
    this.#write(state);
  }
  listAccounts(id) {
    const state=this.#read(id);
    if(!state) throw new Error('Unknown workspace');
    return state.accounts.map(({platform,accountId,username})=>({platform,accountId,username}));
  }
  saveAccount(id, account) {
    const state=this.#read(id);
    if(!state) throw new Error('Unknown workspace');
    if(!['tiktok','instagram'].includes(account.platform)||typeof account.accountId!=='string'||!account.accountId||typeof account.username!=='string'||typeof account.token!=='string'||!account.token) throw new Error('Invalid social account');
    state.accounts=state.accounts.filter(a=>a.platform!==account.platform||a.accountId!==account.accountId);
    state.accounts.push({...account});
    this.#write(state);
  }
  getAccount(id, platform, accountId) {
    return this.#read(id)?.accounts.find(a=>a.platform===platform&&a.accountId===accountId)??null;
  }
  removeAccount(id, platform, accountId) {
    const state=this.#read(id);
    if(!state) throw new Error('Unknown workspace');
    state.accounts=state.accounts.filter(a=>a.platform!==platform||a.accountId!==accountId);
    this.#write(state);
  }
}
