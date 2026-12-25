// Stage-only publication ledger. Provider IDs are never accepted from a browser;
// all provider status operations resolve a workspace-owned local record.
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
export class PostStore{
 #db;
 constructor(filename){
  this.#db=new DatabaseSync(filename);
  this.#db.exec(`PRAGMA journal_mode=WAL;
   CREATE TABLE IF NOT EXISTS posts(id TEXT PRIMARY KEY,workspace TEXT NOT NULL,
   platform TEXT NOT NULL,account_id TEXT NOT NULL,details TEXT NOT NULL,
   status TEXT NOT NULL,provider_id TEXT,created INTEGER NOT NULL,updated INTEGER NOT NULL);
   CREATE INDEX IF NOT EXISTS posts_workspace ON posts(workspace,created);`);
 }
 close(){this.#db.close()}
 #view(row){if(!row)return null;return {id:row.id,workspace:row.workspace,platform:row.platform,accountId:row.account_id,details:JSON.parse(row.details),status:row.status,providerId:row.provider_id,created:row.created,updated:row.updated}}
 create(workspace,platform,accountId,details){
  const id=randomBytes(16).toString('hex'),now=Date.now();
  this.#db.prepare('INSERT INTO posts VALUES(?,?,?,?,?,?,?,?,?)').run(id,workspace,platform,accountId,JSON.stringify(details),'draft',null,now,now);
  return this.get(workspace,id);
 }
 get(workspace,id){return this.#view(this.#db.prepare('SELECT * FROM posts WHERE workspace=? AND id=?').get(workspace,id))}
 list(workspace){return this.#db.prepare('SELECT * FROM posts WHERE workspace=? ORDER BY created DESC LIMIT 100').all(workspace).map(r=>this.#view(r))}
 transition(workspace,id,from,to,providerId=null){
  const permitted={draft:['submitting'],submitting:['submitted','processing','uncertain'],processing:['ready','failed','uncertain'],ready:['publishing'],publishing:['published','uncertain'],submitted:['published','failed','uncertain']};
  if(!permitted[from]?.includes(to))throw new Error('Invalid state transition');
  const result=this.#db.prepare('UPDATE posts SET status=?,provider_id=COALESCE(?,provider_id),updated=? WHERE workspace=? AND id=? AND status=?').run(to,providerId,Date.now(),workspace,id,from);
  if(result.changes!==1)throw new Error('Post is not in the expected state');
  return this.get(workspace,id);
 }
}
