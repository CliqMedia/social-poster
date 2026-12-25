// Stage-only identity/session storage. Use transactional SQLite and a single
// service instance. Persist in a private volume; backups require protection.
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
const random=()=>randomBytes(32).toString('base64url');
const hash=value=>createHash('sha256').update(value).digest('hex');
const valid=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value);
export class IdentityStore {
  #db;
  constructor(filename){
    this.#db=new DatabaseSync(filename);
    this.#db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS identities(issuer TEXT NOT NULL, subject TEXT NOT NULL, workspace TEXT NOT NULL UNIQUE, PRIMARY KEY(issuer,subject));
      CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES identities(workspace), expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS pending(hash TEXT PRIMARY KEY,purpose TEXT NOT NULL, payload TEXT NOT NULL, expires INTEGER NOT NULL);`);
  }
  close(){this.#db.close()}
  workspace(issuer,subject,provision){
    if(typeof issuer!=='string'||typeof subject!=='string'||!issuer||!subject||issuer.length>2048||subject.length>512)throw new Error('Invalid identity');
    this.#db.exec('BEGIN IMMEDIATE');
    try{
      const existing=this.#db.prepare('SELECT workspace FROM identities WHERE issuer=? AND subject=?').get(issuer,subject);
      const workspace=existing?.workspace??provision();
      if(!/^[a-f0-9]{32}$/.test(workspace))throw new Error('Invalid workspace');
      if(!existing)this.#db.prepare('INSERT INTO identities(issuer,subject,workspace) VALUES(?,?,?)').run(issuer,subject,workspace);
      this.#db.exec('COMMIT');return workspace;
    }catch(e){this.#db.exec('ROLLBACK');throw e}
  }
  session(workspace,ttl=8*60*60*1000){
    if(!Number.isSafeInteger(ttl)||ttl<1)throw new Error('Invalid session TTL');
    const token=random();this.#db.prepare('INSERT INTO sessions(hash,workspace,expires) VALUES(?,?,?)').run(hash(token),workspace,Date.now()+ttl);return token;
  }
  authenticate(token){
    if(!valid(token))return null;
    const row=this.#db.prepare('SELECT workspace FROM sessions WHERE hash=? AND expires>?').get(hash(token),Date.now());return row?.workspace??null;
  }
  revoke(token){if(valid(token))this.#db.prepare('DELETE FROM sessions WHERE hash=?').run(hash(token))}
  pending(purpose,payload,ttl=10*60*1000){
    if(!['oidc','tiktok','instagram'].includes(purpose))throw new Error('Invalid purpose');
    const token=random();this.#db.prepare('INSERT INTO pending(hash,purpose,payload,expires) VALUES(?,?,?,?)').run(hash(token),purpose,JSON.stringify(payload),Date.now()+ttl);return token;
  }
  consume(token,purpose){
    if(!valid(token))return null;
    // DELETE RETURNING ensures single consumption even with simultaneous calls.
    const row=this.#db.prepare('DELETE FROM pending WHERE hash=? AND purpose=? AND expires>? RETURNING payload').get(hash(token),purpose,Date.now());
    return row?JSON.parse(row.payload):null;
  }
  cleanup(){const now=Date.now();this.#db.prepare('DELETE FROM sessions WHERE expires<=?').run(now);this.#db.prepare('DELETE FROM pending WHERE expires<=?').run(now)}
}
