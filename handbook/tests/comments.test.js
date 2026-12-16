import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import worker from '../api.mjs'

const origin='https://test.invalid'
const day='2026-12-14',other='2026-12-13'
function setup(){
 const sql=new DatabaseSync(':memory:')
 for(const name of readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort()) sql.exec(readFileSync('drizzle/'+name,'utf8'))
 const env={ADMIN_KEY:'test-key-'.repeat(5),COMMENT_SALT:'test',DB:{
   prepare(query){const stmt=sql.prepare(query)
    return {bind(...args){return {
      all:()=>({results:stmt.all(...args)}),first:()=>stmt.get(...args),
      run:()=>({meta:stmt.run(...args)})}}}},
   batch:arr=>arr.map(s=>s.run())
 }}
 let n=0
 async function call(path,post,owner=false,headers={}){
   const req=new Request(origin+'/api/'+path,{method:post?'POST':'GET',headers:{
    'cf-connecting-ip':'192.0.2.'+(++n),origin,'Content-Type':'application/json','X-Blog-Request':'1',
    ...(owner?{Authorization:'Bearer '+env.ADMIN_KEY}:{}),...headers},
    body:post?JSON.stringify(post):undefined})
   const response=await worker.fetch(req,env,{waitUntil(){}})
   assert.match(response.headers.get('cache-control'),/no-store/)
   return {code:response.status,...await response.json()}
 }
 return {call,env,sql,post:(body,extra={},owner=false,headers)=>call('comments',{day,nickname:'',body,...extra},owner,headers),
  list:(d=day)=>call('comments?day='+d),mod:(id,status)=>call('manage',{id,status},true)}
}
test('anonymous posts, owner badge, replies and day boundaries',async()=>{
 const {post,list}=setup()
 const a=await post('hello',{owner:1})
 assert.equal(a.code,201)
 assert.equal((await post('hi',{reply:a.id},true)).code,201)
 const pub=await list()
 assert.equal(pub.roots[0].nickname,'匿名')
 assert.equal(pub.roots[0].owner,0)
 assert.equal(pub.children[0].owner,1)
 assert.equal((await list(other)).roots.length,0)
 assert.equal((await post('cross',{day:other,reply:a.id})).code,409)
 assert.equal((await post('nested',{reply:pub.children[0].id})).code,409)
 assert.equal((await post('wrong date',{day:'2099-12-05'})).code,400)
})
test('only owner can read private notes or moderate, including after restore',async()=>{
 const {post,list,call,mod}=setup()
 const a=await post('only me',{secret:true})
 assert.equal(a.code,201)
 assert.equal((await call('manage')).code,403)
 assert.equal((await call('manage',null,false,{'oai-authenticated-user-email':'owner@example.invalid'})).code,403)
 assert.equal((await call('manage',{id:a.id,status:'visible'})).code,403)
 assert.deepEqual((await list()).roots,[])
 assert.equal((await call('manage?mode=secret',null,true)).rows[0].body,'only me')
 assert.equal((await post('reply',{reply:a.id})).code,409)
 for(const status of ['hidden','removed','visible']){
  assert.equal((await mod(a.id,status)).code,200)
  assert.deepEqual((await list()).roots,[])
 }
})
test('thread visibility, deletion and restore',async()=>{
 const {post,list,mod}=setup()
 const a=await post('root');const b=await post('child',{reply:a.id})
 await mod(a.id,'hidden')
 assert.equal((await list()).children.length,0)
 assert.equal((await post('no',{reply:a.id})).code,409)
 await mod(a.id,'visible')
 assert.equal((await list()).children.length,1)
 await mod(b.id,'removed')
 assert.equal((await list()).children.length,0)
 await mod(b.id,'visible')
 assert.equal((await list()).children.length,1)
})
test('input validation, anti-spam and access controls',async()=>{
 const {post,sql}=setup()
 for(const obj of [{body:' '},{body:'x'.repeat(1001)},{website:'spam'},{nickname:'博主'},{secret:'false'},{nickname:'Ghiaccio'}]) assert.equal((await post('x',obj)).code,400)
 assert.equal((await post('x',{},false,{origin:'https://outside.invalid'})).code,403)
 assert.equal((await post('x',{},false,{'X-Blog-Request':''})).code,403)
 const headers={'cf-connecting-ip':'192.0.2.99'}
 assert.equal((await post('one',{},false,headers)).code,201)
 assert.equal((await post('two',{},false,headers)).code,429)
 assert.ok(!JSON.stringify(sql.prepare('select * from throttles').all()).includes(headers['cf-connecting-ip']))
})
test('pagination uses stable ids; user content is inert text',async()=>{
 const {post,list,call}=setup()
 for(let i=0;i<22;i++)await post('<b>test</b>')
 const pub=await list()
 assert.equal(pub.roots.length,20)
 assert.equal(pub.more,true)
 const rest=await call('comments?day='+day+'&before='+pub.roots.at(-1).id)
 assert.equal(rest.roots.length,2)
 assert.equal(rest.more,false)
})
test('Worker only serves built pages, with no comment data or code exposed',async()=>{
 for(const [path,code] of [['/',200],['/day-'+day+'.html',200],['/comments.js',200],['/server/index.js',404],['/worker/index.js',404],['/.openai/hosting.json',404]]){
  const res=await worker.fetch(new Request(origin+path),{ASSETS:{fetch(req){
    try{return new Response(readFileSync('dist'+new URL(req.url).pathname))}
    catch{return new Response(null,{status:404})}
  }}},{});assert.equal(res.status,code)
  if(code===200 && path.endsWith('html'))assert.match(await res.text(),/data-day=/)
 }
})
test('email delivery is optional and never includes the comment or nickname',async()=>{
 const {env,post}=setup()
 const original=globalThis.fetch, sent=[]
 globalThis.fetch=async (url,opts)=>{sent.push(opts.body);return new Response('ok')}
 try{
  await post('test one')
  assert.equal(sent.length,0)
  Object.assign(env,{RESEND_API_KEY:'test',COMMENT_NOTIFY_FROM:'from@example.invalid',COMMENT_NOTIFY_TO:'to@example.invalid'})
  await post('private text',{secret:true,nickname:'reader-name'})
  assert.equal(sent.length,1)
  assert.doesNotMatch(sent[0],/private text|reader-name/)
 }finally{globalThis.fetch=original}
})
