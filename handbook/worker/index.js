const days = new Set(/*DATES*/[])
const dayExists = day => days.has(day)
const idOK = id => Number.isSafeInteger(id) && id > 0
const replyJSON = (value, status=200) => Response.json(value, {
  status, headers: {'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
})
const fail = (message, status=400) => replyJSON({error:message}, status)
const invalid = () => fail('内容格式有误，请检查后重试。')

async function isOwner(req,env) {
  const key = env.ADMIN_KEY
  if (!key || key.length < 32) return false
  const token = req.headers.get('Authorization')
  if (!token || !token.startsWith('Bearer ')) return false
  const digest = text => crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
  const [a,b] = await Promise.all([digest(key), digest(token.slice(7))])
  let diff = 0
  const x = new Uint8Array(a), y = new Uint8Array(b)
  for(let i=0;i<x.length;i++) diff |= x[i]^y[i]
  return diff===0
}
async function throttle(req, env, now) {
  const ip = req.headers.get('cf-connecting-ip') || 'unknown'
  const source = [env.COMMENT_SALT || 'local', Math.floor(now/86400000), ip].join('|')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))
  const key = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('')
  const db = env.DB
  const [,result] = await db.batch([
    db.prepare('DELETE FROM throttles WHERE last < ?').bind(now-86400000),
    db.prepare(`INSERT INTO throttles(key,last,count) VALUES (?, ?, 1)
      ON CONFLICT(key) DO UPDATE SET last=excluded.last,count=count+1
      WHERE last <= excluded.last - 12000 AND count < 40`).bind(key,now)
  ])
  return result.meta.changes === 1
}
async function notify(env, day, secret) {
  if (!env.RESEND_API_KEY || !env.COMMENT_NOTIFY_TO || !env.COMMENT_NOTIFY_FROM) return
  const r = await fetch('https://api.resend.com/emails', {
    method:'POST',
    headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({from:env.COMMENT_NOTIFY_FROM,to:[env.COMMENT_NOTIFY_TO],
      subject:'Ghiaccio 的手账 · 新留言',
      text:day + (secret ? ' 收到一条仅博主可见的留言。' : ' 收到一条新评论。') + '请登录博客的评论管理页查看。'})
  })
  if (!r.ok) console.warn('Comment notification not delivered',r.status)
}
const columns = 'id,day,reply,nickname,body,owner,created'
async function list(db, day, before, owner) {
  // Always return public content only. Private text never travels to the reader page.
  const roots = (await db.prepare(`SELECT ${columns} FROM comments
    WHERE day=? AND id<? AND reply IS NULL AND status='visible' AND secret=0
    ORDER BY id DESC LIMIT 21`).bind(day,before).all()).results
  const more = roots.length > 20
  if (more) roots.pop()
  const children = roots.length ? (await db.prepare(`SELECT ${columns} FROM comments
    WHERE day=? AND reply IN (${roots.map(()=>'?').join(',')}) AND status='visible' AND secret=0
    ORDER BY id`).bind(day,...roots.map(r=>r.id)).all()).results : []
  return replyJSON({owner, roots, children, more})
}
async function api(req, env, ctx, url) {
  const db = env.DB, owner = await isOwner(req,env), params=url.searchParams
  const manage = url.pathname === '/api/manage'
  if (!manage && url.pathname !== '/api/comments') return fail('页面不存在。',404)
  if (manage && !owner) return fail('仅博主可查看。',403)
  if (req.method === 'GET') {
    const before = Number(params.get('before') || Number.MAX_SAFE_INTEGER)
    if (!idOK(before)) return invalid()
    if (manage) {
      const modes = {all:"status!='removed'",secret:"secret=1 AND status!='removed'",hidden:"status='hidden'",removed:"status='removed'"}
      const mode = params.get('mode') || 'all'
      if (!Object.hasOwn(modes,mode)) return invalid()
      const rows = (await db.prepare(`SELECT ${columns},secret,status FROM comments
        WHERE id<? AND ${modes[mode]} ORDER BY id DESC LIMIT 31`).bind(before).all()).results
      return replyJSON({rows:rows.slice(0,30),more:rows.length>30})
    }
    const day = params.get('day')
    if (!dayExists(day)) return fail('找不到这篇日记。',404)
    return list(db,day,before,owner)
  }
  if (req.method !== 'POST') return fail('请求方式不支持。',405)
  if (req.headers.get('origin') !== url.origin || req.headers.get('x-blog-request') !== '1' ||
      req.headers.get('content-type')?.split(';')[0] !== 'application/json') return fail('请在本站操作。',403)
  if (+req.headers.get('content-length') > 12288) return invalid()
  let input
  try {
    const reader=req.body.getReader(), decoder=new TextDecoder()
    let raw='', total=0
    while (true) {
      const {done,value}=await reader.read()
      if (done) break
      total+=value.byteLength
      if (total>12288) { await reader.cancel(); return invalid() }
      raw+=decoder.decode(value,{stream:true})
    }
    input=JSON.parse(raw+decoder.decode())
  } catch { return invalid() }
  if (!input || typeof input!=='object') return invalid()
  if (manage) {
    if (!idOK(input.id) || !['hidden','removed','visible'].includes(input.status)) return invalid()
    const res=await db.prepare('UPDATE comments SET status=? WHERE id=?').bind(input.status,input.id).run()
    return res.meta.changes ? replyJSON({ok:true}) : fail('找不到这条留言。',404)
  }
  const {day,secret=false,reply=null,website=''}=input
  if (!dayExists(day) || website || typeof secret!=='boolean' || (reply!==null && (!idOK(reply)||secret))) return invalid()
  if (typeof input.body!=='string' || typeof input.nickname!=='string') return invalid()
  const body=input.body.trim(), name=owner?'Ghiaccio':input.nickname.trim() || '匿名'
  if (!body || body.length>1000 || name.length>20 || /[\x00-\x1f\x7f]/.test(name) ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(body)) return invalid()
  if (!owner && /^(ghiaccio|霜精|博主|站长|管理员)$/i.test(name.normalize('NFKC').replace(/\s/g,'')))
    return fail('这个昵称留给博主啦，请换一个。')
  if (!owner && (body.match(/https?:\/\//gi)||[]).length>2) return fail('单条评论最多可以附两个链接。')
  const now=Date.now()
  if (!owner && !await throttle(req,env,now)) return fail('发送太频繁了，请稍后再试。',429)
  const row=await db.prepare(`INSERT INTO comments(day,reply,nickname,body,owner,secret,created)
    SELECT ?,?,?,?,?,?,? WHERE ? IS NULL OR EXISTS (
      SELECT 1 FROM comments WHERE id=? AND day=? AND reply IS NULL AND status='visible' AND secret=0)
    RETURNING id`).bind(day,reply,name,body,+owner,+secret,now,reply,reply,day).first()
  if (!row) return fail('原评论已不可回复，请刷新后重试。',409)
  if (!owner) ctx.waitUntil(notify(env,day,secret).catch(()=>console.warn('Comment notification unavailable')))
  return replyJSON({ok:true,id:row.id},201)
}

export default {
  async fetch(req,env,ctx) {
    const url=new URL(req.url)
    if (url.pathname.startsWith('/api/')) {
      try { return await api(req,env,ctx,url) }
      catch { return fail('评论暂时不可用，请稍后重试。',503) }
    }
    if (!['GET','HEAD'].includes(req.method)) return new Response('Not found',{status:404})
    if (url.pathname==='/') url.pathname='/index.html'
    const raw=await env.ASSETS.fetch(new Request(url,req))
    const result=new Response(raw.body,raw)
    result.headers.set('X-Robots-Tag','noindex, nofollow, noarchive')
    result.headers.set('Referrer-Policy','no-referrer')
    result.headers.set('X-Content-Type-Options','nosniff')
    return result
  }
}
