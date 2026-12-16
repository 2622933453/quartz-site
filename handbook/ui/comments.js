const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',hour12:false
})
function el(tag, cls, text) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text != null) node.textContent = text
  return node
}
function button(text, action, cls='c-action') {
  const b=el('button',cls,text)
  b.type='button'
  b.onclick=action
  return b
}
function link(text, href) {
  const a=el('a','c-action',text)
  a.href=href
  return a
}
async function request(path, post) {
  const config={cache:'no-store',mode:'same-origin',signal:AbortSignal.timeout(15000)}
  if (post) Object.assign(config,{method:'POST',headers:{'Content-Type':'application/json','X-Blog-Request':'1'},body:JSON.stringify(post)})
  const key=sessionStorage.getItem('blog-admin')
  if(key) config.headers={...config.headers,Authorization:'Bearer '+key}
  const response=await fetch('/api/'+path,config)
  const result=await response.json()
  if (!response.ok) throw new Error(result.error || '加载失败。')
  return result
}
function message(error) {
  return error instanceof TypeError || error instanceof SyntaxError || error.name==='TimeoutError' ?
    '网络连接失败，请检查后重试。' : error.message
}
function card(row) {
  const item=el('div','c-item')
  const top=el('div','c-top'), time=el('time','',dateFormat.format(row.created))
  time.dateTime=new Date(row.created).toISOString()
  top.append(el('strong','',row.nickname))
  if (row.owner) top.append(el('span','c-badge','博主'))
  if (row.secret) top.append(el('span','c-badge','仅博主可见'))
  if (row.status==='hidden') top.append(el('span','c-badge','已隐藏'))
  if (row.status==='removed') top.append(el('span','c-badge','已删除'))
  top.append(time)
  item.append(top,el('p','c-text',row.body))
  return item
}

function discussion(panel) {
  const day=panel.dataset.day
  panel.innerHTML=`
    <div class="c-heading"><h2>评论</h2></div>
    <form class="c-form">
      <div class="c-answer" hidden></div>
      <textarea maxlength="1000" rows="3" required aria-label="评论内容" placeholder="想对这一天的我说点什么？"></textarea>
      <input name="website" hidden autocomplete="off" tabindex="-1" aria-hidden="true">
      <div class="c-bottom">
        <input name="nickname" maxlength="20" autocomplete="nickname" placeholder="昵称（可匿名）" aria-label="昵称">
        <label><input type="checkbox" name="secret">仅博主可见</label>
        <button class="c-send" disabled>发表评论</button>
      </div>
    </form>
    <div class="c-note" role="status" aria-live="polite"></div>
    <div class="c-list"></div>`
  const find=s=>panel.querySelector(s)
  const form=find('form'), body=find('textarea'), nickname=find('[name=nickname]')
  const secret=find('[name=secret]'), submit=find('.c-send'), answer=find('.c-answer')
  const note=find('.c-note'), list=find('.c-list')
  let parent=null, owner=false, ready=false, busy=false
  let pageCount=1
  function update() {
    submit.disabled=busy || !ready || !body.value.trim()
    submit.textContent=busy?'发送中…':secret.checked?'发送私密留言':parent?'发表回复':'发表评论'
    secret.disabled=busy || !!parent
    for (const input of [nickname,body]) input.readOnly=busy
    list.querySelectorAll('button').forEach(b=>b.disabled=busy)
  }
  function setReply(row) {
    if (busy) return
    if (row && secret.checked && body.value.trim()) {
      note.textContent='你正在写私密留言。要公开回复，请先取消「仅博主可见」。'
      body.focus()
      return
    }
    parent=row
    answer.hidden=!row
    answer.replaceChildren()
    if (row) {
      answer.append(el('span','','回复 '+row.nickname),button('取消回复',()=>setReply(null)))
      secret.checked=false
      note.textContent='回复会公开显示在这条评论下。'
    } else note.textContent=''
    update()
    body.focus()
  }
  body.oninput=update
  secret.onchange=()=>{
    note.textContent=secret.checked?'只有博主能在管理页看到，发送后这里不会显示。':''
    update()
  }
  function item(row, root) {
    const node=card(row)
    if (root) {
      node.querySelector('.c-top').append(button('回复',()=>setReply(row)))
      if (owner) node.querySelector('.c-top').append(button('隐藏',async e=>{
        if (!confirm('隐藏这条评论及其回复？可在管理页恢复。')) return
        e.target.disabled=true
        try {
          await request('manage',{id:row.id,status:'hidden'})
          node.remove()
          if (parent?.id===row.id) setReply(null)
          if (!list.childElementCount) list.textContent='还没有公开评论。'
        } catch (err) { e.target.disabled=false; note.textContent=message(err) }
      }))
    }
    return node
  }
  async function load(count=1, before='', append=false) {
    const frag=document.createDocumentFragment()
    let data
    for (let i=0;i<count;i++) {
      data=await request('comments?day='+day+(before?'&before='+before:''))
      if (!panel.isConnected) return
      if (!ready) {
        owner=data.owner
        if (owner) {
          nickname.replaceWith(el('strong','c-author','Ghiaccio · 博主'))
          find('.c-heading').append(link('评论管理','comments.html'))
        }
        ready=true
      }
      for (const row of data.roots) {
        const node=item(row,true)
        const children=data.children.filter(c=>c.reply===row.id)
        if (children.length) {
          const replies=el('div','c-replies')
          children.forEach(child=>replies.append(item(child,false)))
          node.append(replies)
        }
        frag.append(node)
      }
      if (!data.more) break
      before=data.roots.at(-1).id
    }
    if (append) { list.querySelector('.c-more')?.remove(); pageCount++ }
    else { list.replaceChildren(); pageCount=count }
    list.append(frag)
    if (!list.childElementCount) list.append(el('p','muted c-empty','还没有公开评论。'))
    if (data.more) list.append(button('查看更多评论',async e=>{
      const more=e.currentTarget
      more.disabled=true
      try { await load(1,before,true) }
      catch (err) { more.disabled=false; more.textContent='加载失败，点击重试' }
    },'c-action c-more'))
    update()
  }
  form.onsubmit=async e=>{
    e.preventDefault()
    if (!ready || busy || !body.value.trim()) return
    busy=true
    update()
    const privateNote=secret.checked
    note.textContent=''
    try {
      await request('comments',{day,body:body.value,nickname:nickname.value,secret:privateNote,
        reply:parent?.id || null,website:form.elements.website.value})
      body.value=''
      parent=null
      answer.hidden=true
      if (privateNote) note.textContent='已送达。只有博主能看见这条留言。'
      else {
        note.textContent='已发表。'
        try { await load(pageCount) }
        catch { note.textContent='已发表，刷新页面即可看到。' }
      }
    } catch (err) { note.textContent=message(err) }
    finally { busy=false; update() }
  }
  list.textContent='正在读取评论…'
  return load().catch(err=>{
    list.replaceChildren(el('span','muted',message(err)+' '),button('重新加载',()=>discussion(panel)))
  })
}

function manager(panel) {
  const tabs=el('div','tagbar'), status=el('p','c-note'), list=el('div','c-list')
  status.setAttribute('role','status')
  const key=el('input')
  key.type='password'
  key.placeholder='博主管理密钥'
  key.autocomplete='current-password'
  const signIn=button('登录',async()=>{
    sessionStorage.setItem('blog-admin',key.value)
    key.value=''
    await load()
  })
  const signOut=button('退出',()=>{
    sessionStorage.removeItem('blog-admin')
    location.reload()
  })
  panel.replaceChildren(key,signIn,signOut,tabs,status,list)
  let mode='all',rev=0
  function render(row) {
    const node=card(row),bar=el('div','c-functions')
    const text=row.day+(row.reply?' · 回复':'')
    bar.append(link(text,'day-'+row.day+'.html#comments'))
    function action(label,next) {
      return button(label,async e=>{
        if (next==='removed' && !confirm('移到回收站？这条留言可以恢复。')) return
        const btn=e.currentTarget
        btn.disabled=true
        try {
          await request('manage',{id:row.id,status:next})
          row.status=next
          if (mode==='all'?next!=='removed':mode==='secret' && next!=='removed') node.replaceWith(render(row))
          else node.remove()
          status.textContent=next==='removed'?'已移到回收站。':next==='hidden'?'已隐藏。':'已恢复。'
        } catch(err) { status.textContent=message(err);btn.disabled=false }
      })
    }
    if (row.status!=='visible') bar.append(action('恢复','visible'))
    else if (!row.secret) bar.append(action('隐藏','hidden'))
    if (row.status!=='removed') bar.append(action('删除','removed'))
    node.append(bar)
    return node
  }
  async function load(before='') {
    const ticket=++rev
    if (!before) list.replaceChildren()
    status.textContent='正在读取…'
    try {
      const data=await request('manage?mode='+mode+(before?'&before='+before:''))
      if (ticket!==rev) return
      list.querySelector('.c-more')?.remove()
      data.rows.forEach(row=>list.append(render(row)))
      if (data.more) list.append(button('查看更多留言',()=>load(data.rows.at(-1).id),'c-more c-action'))
      status.textContent=list.childElementCount?'':'这里还没有留言。'
    } catch(err) {
      if (ticket===rev) status.textContent=message(err)
    }
  }
  for (const [key,label] of Object.entries({all:'全部',secret:'仅博主可见',hidden:'已隐藏',removed:'回收站'})) {
    const tab=button(label,()=>{
      mode=key
      for (const x of tabs.children) x.setAttribute('aria-pressed',String(x===tab))
      load()
    },'')
    tab.setAttribute('aria-pressed',String(key===mode))
    tabs.append(tab)
  }
  return load()
}
export function mount(panel) {
  return panel.hasAttribute('data-manage') ? manager(panel) : discussion(panel)
}
