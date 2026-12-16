'use strict'
const one = selector => document.querySelector(selector)
const root = document.documentElement
const main = one('main')
main.tabIndex = -1

function theme() {
  const dark = root.dataset.theme === 'dark'
  one('#mode').textContent = dark ? '浅色模式' : '深色模式'
  one('#sun').textContent = dark ? '☼' : '☾'
}
theme()
for (const button of document.querySelectorAll('[data-mode]')) {
  button.onclick = () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'
    theme()
    try { localStorage.setItem('paper', root.dataset.theme) } catch {}
  }
}
function menu(open) {
  document.body.classList.toggle('open', open)
  one('#menu').setAttribute('aria-expanded', String(open))
  if (open) one('aside a').focus()
}
one('#menu').onclick = () => menu(true)
one('#veil').onclick = () => menu(false)

// Page data stays in memory for this tab only. Store a clean template, not
// an activated page with listeners, search results or scroll state.
const pages = new Map()
const pending = new Map()
const visits = new Map()
const keyOf = url => new URL(url.pathname.endsWith('/') ? 'index.html' : url.pathname, url).href + url.search
function remember(map, key, value, limit) {
  map.delete(key)
  map.set(key, value)
  if (map.size > limit) map.delete(map.keys().next().value)
}
function snapshot(doc) {
  const content = doc.querySelector('main > div')
  if (!content || !doc.querySelector('aside nav') || !doc.title) throw Error('Not a blog page')
  return {
    title: doc.title, content: content.cloneNode(true), at: Date.now(),
    section: doc.querySelector('aside nav [aria-current]')?.getAttribute('href')
  }
}
function load(url) {
  const key = keyOf(url)
  const cached = pages.get(key)
  if (cached && Date.now() - cached.at < 300000) return Promise.resolve(cached)
  if (pending.has(key)) return pending.get(key)
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 9000)
  const request = fetch(key, { signal: controller.signal, mode: 'same-origin' })
    .then(async response => {
      if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) throw Error('Load failed')
      const doc = new DOMParser().parseFromString(await response.text(), 'text/html')
      const page = snapshot(doc)
      remember(pages, key, page, 20)
      return page
    }).finally(() => {
      clearTimeout(timeout)
      pending.delete(key)
    })
  pending.set(key, request)
  return request
}

let indexRequest
function initSearch(q, saved) {
  const results = one('#results'), status = one('#status')
  const buttons = [...main.querySelectorAll('[data-filter]')]
  q.value = saved?.query || ''
  let filter = saved?.filter || ''
  let data
  function render() {
    for (const button of buttons) button.setAttribute('aria-pressed', String(filter === button.dataset.filter))
    if (!data) return
    const term = q.value.trim().toLowerCase()
    results.replaceChildren()
    if (!term) {
      status.textContent = '输入标题、日期或正文中的关键词'
      return
    }
    const found = data.filter(r => (!filter || r.kind === filter) &&
      (r.title + ' ' + r.date + ' ' + r.text).toLowerCase().includes(term))
    status.textContent = '找到 ' + found.length + ' 篇'
    for (const r of found) {
      const a = document.createElement('a'), b = document.createElement('b')
      const t = document.createElement('small'), j = r.text.toLowerCase().indexOf(term)
      a.href = r.url
      a.className = 'hit'
      b.textContent = r.title
      t.textContent = r.kind + '  ·  ' + (j > 18 ? '…' : '') + r.text.slice(Math.max(0, j - 18), Math.max(j, 0) + 64) + '…'
      a.append(b, t)
      results.append(a)
    }
  }
  q.oninput = render
  for (const button of buttons) button.onclick = () => { filter = button.dataset.filter; render() }
  render()
  if (!indexRequest) indexRequest = fetch('search.json').then(r => {
    if (!r.ok) throw Error('Search unavailable')
    return r.json()
  }).catch(error => { indexRequest = null; throw error })
  return indexRequest.then(rows => {
    if (!q.isConnected) return
    data = rows
    render()
  }).catch(() => { status.textContent = '搜索索引加载失败，请刷新后重试。' })
}
let discussionObserver
function initDiscussion() {
  discussionObserver?.disconnect()
  const panel=one('main .comments')
  if (!panel) return
  const start=async () => {
    discussionObserver?.disconnect()
    try {
      const module=await import('./comments.js')
      if (panel.isConnected) await module.mount(panel)
    } catch {
      if (!panel.isConnected) return
      const retry=document.createElement('button')
      retry.textContent='评论加载失败，点击重试'
      retry.onclick=start
      panel.replaceChildren(retry)
    }
  }
  if (!window.IntersectionObserver || panel.hasAttribute('data-manage') || location.hash==='#comments') start()
  else {
    discussionObserver=new IntersectionObserver(entries=>{
      if (panel.isConnected && entries.some(e=>e.isIntersecting)) start()
    }, {rootMargin:'320px 0px'})
    discussionObserver.observe(panel)
  }
}
function activate(saved) {
  initDiscussion()
  const notes = main.querySelector('.footnotes')
  if (notes) {
    notes.id = 'footnotes'
    notes.tabIndex = -1
    notes.setAttribute('aria-label', '全部注释')
    for (const ref of main.querySelectorAll('.footnote-ref a')) {
      ref.setAttribute('aria-haspopup', 'dialog')
      ref.setAttribute('aria-expanded', 'false')
    }
  }
  const age = one('#age')
  if (age) {
    const today = new Date().toLocaleDateString('sv-SE', {timeZone:'Asia/Shanghai'})
    age.textContent = Math.max(1, Math.floor((Date.parse(today) - Date.parse('2026-06-05')) / 86400000) + 1)
  }
  const random = one('#random')
  if (random) random.onclick = () => {
    const days = main.querySelectorAll('.days a')
    if (days.length) days[Math.floor(Math.random() * days.length)].click()
  }
  if (one('#query')) return initSearch(one('#query'), saved)
}

let current = new URL(location.href)
let sequence = 0
const newId = () => String(Date.now()) + '-' + (++sequence)
let visit = newId()
let revision = 0, animation, busyTimer
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)')
const canRoute = /^https?:$/.test(location.protocol) && !!window.fetch && !!window.AbortController
function internalLink(event) {
  const a = event.target.closest?.('a[href]')
  if (!a || a.hasAttribute('download') || a.target || a.relList.contains('external')) return
  const url = new URL(a.href, location.href)
  if (url.origin !== location.origin || url.pathname.includes('/../')) return
  if (url.pathname === current.pathname || (url.pathname.startsWith(new URL('.', current).pathname) &&
      /^[^/]+\.html$/.test(url.pathname.slice(new URL('.', current).pathname.length)))) return url
}
function savePosition() {
  remember(visits, visit, {
    y: window.scrollY,
    query: one('#query')?.value,
    filter: one('[data-filter][aria-pressed=true]')?.dataset.filter
  }, 80)
}
function position(url, saved) {
  let anchor
  if (url.hash) {
    try { anchor = document.getElementById(decodeURIComponent(url.hash.slice(1))) } catch {}
  }
  if (saved) window.scrollTo(0, saved.y)
  else if (anchor) {
    const note = anchor.matches('.footnotes, .footnote-item, .footnote-ref a')
    if (note) anchor.focus({ preventScroll: true })
    anchor.scrollIntoView({
      behavior: note && !reduceMotion.matches ? 'smooth' : 'auto',
      block: anchor.matches('.footnote-ref a') ? 'center' : 'start'
    })
  }
  else window.scrollTo(0, 0)
}
function clearBusy() {
  clearTimeout(busyTimer)
  main.removeAttribute('aria-busy')
  root.classList.remove('waiting')
}
async function go(url, pop = false, id = newId()) {
  closeNote()
  const token = ++revision
  clearBusy()
  menu(false)
  const changed = keyOf(current) !== keyOf(url)
  const saved = pop ? visits.get(id) : null
  try {
    let page
    if (changed) {
      main.setAttribute('aria-busy', 'true')
      busyTimer = setTimeout(() => root.classList.add('waiting'), 180)
      page = await load(url)
      if (token !== revision) return
    }
    savePosition()
    if (!pop && url.href !== location.href) history.pushState({ blogVisit: id }, '', url)
    else if (pop && !history.state?.blogVisit) history.replaceState({ blogVisit: id }, '', url)
    visit = history.state.blogVisit
    current = url
    animation?.cancel()
    let ready
    if (page) {
      main.replaceChildren(page.content.cloneNode(true))
      document.title = page.title
      for (const link of document.querySelectorAll('aside nav a, .tools a')) {
        if (link.getAttribute('href') === page.section || (url.pathname.endsWith('/search.html') && link.matches('.tools a')))
          link.setAttribute('aria-current', 'page')
        else link.removeAttribute('aria-current')
      }
      ready = activate(saved)
    }
    clearBusy()
    const focus = !pop && one('#query') || main
    focus.focus({preventScroll:true})
    position(url, saved)
    if (page && !reduceMotion.matches && main.animate) {
      animation = main.animate([{opacity:0.55}, {opacity:1}],
        {duration:165, easing:'cubic-bezier(.2,.7,.3,1)'})
    }
    if (ready && saved?.y) ready.then(() => { if (token === revision) position(url, saved) })
    if (page) warmLinks()
  } catch {
    if (token !== revision) return
    clearBusy()
    if (pop || url.href === location.href) location.replace(url.href)
    else location.assign(url.href)
  }
}

// Keep the original fragment links usable without JavaScript and on modified clicks.
let closeNote = () => {}
function showNote(ref, item) {
  const toggleOff = ref.getAttribute('aria-expanded') === 'true'
  closeNote()
  if (toggleOff) return
  const box = document.createElement('div')
  box.className = 'note-popup'
  box.setAttribute('role', 'dialog')
  box.setAttribute('aria-label', '注释 ' + ref.textContent)
  box.innerHTML = '<div class="note-head"><strong></strong><button aria-label="关闭注释">×</button></div>' +
    '<div class="note-copy"></div><a href="#footnotes">全部注释 <span aria-hidden="true">↓</span></a>'
  box.querySelector('strong').textContent = '注释 ' + ref.textContent
  const copy = box.querySelector('.note-copy')
  copy.append(...item.cloneNode(true).childNodes)
  copy.querySelectorAll('.footnote-backref').forEach(el => el.remove())
  copy.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'))
  document.body.append(box)
  ref.setAttribute('aria-expanded', 'true')

  const listeners = new AbortController()
  const options = {signal: listeners.signal}
  closeNote = (restore = false) => {
    listeners.abort()
    box.remove()
    ref.setAttribute('aria-expanded', 'false')
    if (restore) ref.focus({preventScroll:true})
    closeNote = () => {}
  }
  function place() {
    const rect = ref.getBoundingClientRect()
    const view = window.visualViewport
    const left = view?.offsetLeft || 0, top = view?.offsetTop || 0
    const width = view?.width || root.clientWidth, height = view?.height || innerHeight
    const below = top + height - rect.bottom - 22, above = rect.top - top - 22
    if (rect.bottom < top || rect.top > top + height) return closeNote()
    box.style.width = Math.min(338, width - 24) + 'px'
    box.style.maxHeight = Math.max(above, below) + 'px'
    const x = Math.max(left + 12, Math.min(rect.left + rect.width / 2 - box.offsetWidth / 2,
      left + width - box.offsetWidth - 12))
    box.style.left = x + 'px'
    box.style.top = (below >= box.offsetHeight || below >= above
      ? rect.bottom + 10 : rect.top - box.offsetHeight - 10) + 'px'
  }
  place()
  box.querySelector('button').onclick = () => closeNote(true)
  const outside = e => { if (!box.contains(e.target) && !ref.contains(e.target)) closeNote() }
  document.addEventListener('pointerdown', outside, options)
  document.addEventListener('focusin', outside, options)
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeNote(true) }, options)
  for (const target of [window, window.visualViewport]) {
    target?.addEventListener('resize', place, options)
    target?.addEventListener('scroll', place, options)
  }
  box.querySelector('button').focus({preventScroll:true})
}

const connection = navigator.connection
function prefetch(url) {
  if (!url || document.hidden || connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType)) return
  if (keyOf(url) !== keyOf(current) && pending.size < 4) load(url).catch(() => {})
}
function warmLinks() {
  const links = [...main.querySelectorAll('.stats a, .readnav a')]
  const whenIdle = window.requestIdleCallback || (fn => setTimeout(fn, 250))
  whenIdle(() => {
    for (const a of links) if (a.isConnected) prefetch(new URL(a.href))
  })
}
if (canRoute) {
  remember(pages, keyOf(current), snapshot(document), 20)
  history.replaceState({...history.state, blogVisit: visit}, '', current.href)
  history.scrollRestoration = 'manual'
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    const url = internalLink(event)
    if (!url) return
    event.preventDefault()
    const ref = event.target.closest('.footnote-ref a')
    const item = ref && document.getElementById(url.hash.slice(1))
    if (item?.matches('.footnote-item')) return showNote(ref, item)
    go(url)
  })
  window.addEventListener('popstate', event => go(new URL(location.href), true, event.state?.blogVisit))
  document.addEventListener('pointerdown', e => { if (e.button === 0) prefetch(internalLink(e)) }, {passive:true})
  let hoverTimer
  document.addEventListener('pointerover', event => {
    clearTimeout(hoverTimer)
    const url = internalLink(event)
    if (url && event.pointerType === 'mouse') hoverTimer = setTimeout(() => prefetch(url), 75)
  })
  warmLinks()
}
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.body.classList.contains('open')) {
    menu(false)
    one('#menu').focus()
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    one('.tools a').click()
  }
})
activate()
