from pathlib import Path
from datetime import date,timedelta,datetime,timezone
import subprocess
from markdown_it import MarkdownIt
from mdit_py_plugins.footnote import footnote_plugin
from html import escape as esc
from bs4 import BeautifulSoup as Soup
from PIL import Image,ImageOps
import json,bleach,re,shutil,hashlib,collections,os
import yaml
os.chdir(Path(__file__).resolve().parent)
root=Path('content') if Path('content').is_dir() else Path('../content')
out=Path("dist")
if out.exists():shutil.rmtree(out)
shutil.copytree('ui',out)
(out/'img').mkdir()
dates=json.load(open('dates.json'))
md=MarkdownIt('commonmark',{'html':True,'breaks':True}).use(footnote_plugin).enable('table').enable('strikethrough')
pics={}
def picture(name):
 if name in pics:return pics[name]
 path=root/'photos'/name
 if name.startswith('.') or path.parent!=root/'photos' or path.parent.is_symlink() or path.is_symlink() or not path.is_file():
  raise ValueError('缺少图片 '+name)
 key=hashlib.sha256(path.read_bytes()).hexdigest()
 dest=out/'img'/(key[:16]+'.webp')
 # This web copy is already resized and stripped of metadata.
 if key=='714ba20b0bc3af23f2546617eb26e7a6418cbfc57e2bd8be5ff71f62276dbc67':
  shutil.copyfile(path,dest)
 else:
  with Image.open(path) as im:
   im=ImageOps.exif_transpose(im)
   im.thumbnail((320,320) if path.stem=='profile-avatar' else (1720,2000))
   im.save(dest,'WEBP',quality=87)
 pics[name]=dest.relative_to(out).as_posix()
 return pics[name]
def image(m):
 name=m[1].split('/')[-1]
 return '<img loading="lazy" alt="配图" src="'+picture(name)+'">'
nav={'home':('首页','index.html'),'diary':('日记','diary.html'),'notes':('随笔','notes.html'),'works':('翻译','works.html'),'guest':('留言板','guest.html'),'about':('关于我','about.html')}
def write(u,title,section,content,cls="index"):
 logo='<a class="logo" href="index.html">Ghia<i>ccio</i>的<span>手账</span></a>'
 links=''.join('<a href="'+url+'"'+(' aria-current="page"' if k==section else '')+'>'+label+'</a>' for k,(label,url) in nav.items())
 html=f'''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><meta name="referrer" content="no-referrer"><title>{esc(title)} · Ghiaccio 的手账</title><script>let mode;try{{mode=localStorage.getItem("paper")}}catch{{}}document.documentElement.dataset.theme=mode||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")</script><link rel="stylesheet" href="site.css"><script defer src="site.js"></script></head>
<body><header id="bar"><button id="menu" aria-label="打开菜单" aria-expanded="false" aria-controls="side">☰</button>{logo}<button id="sun" data-mode aria-label="切换配色">☾</button></header><button id="veil" aria-label="关闭菜单"></button><aside id="side">{logo}<nav>{links}</nav><div class="tools"><a href="search.html"><svg viewBox="0 0 20 20"><circle cx="8" cy="8" r="5.6"/><path d="m12 12 5 5"/></svg>站内搜索</a><button data-mode><svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7"/><path d="M10 3a7 7 0 0 0 0 14Z" fill="currentColor"/></svg><span id="mode">深色模式</span></button></div></aside><main><div class="{cls}">{content}</div></main></body></html>'''
 (out/u).write_text(html)
def heading(title,sub=''):
 return f'<div class="pagehead"><div class="muted">{sub}</div><h1>{esc(title)}</h1></div>'
def body(src):
 # A standalone <img> starts a CommonMark HTML block until the next blank line.
 # Keep following text in Markdown so escapes and footnote references work.
 src=re.sub(r'(?m)^(!\[\[[^\]\n]+\]\][ \t]*)\n(?=[^\n])',r'\1\n\n',src)
 src=re.sub(r'!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]',image,src)
 src=re.sub(r'\[\[([^\]|]+)(?:\|([^\]]*))?\]\]',lambda m:'['+(m[2] or m[1])+']('+wikilinks[m[1]]+')',src)
 src=re.sub(r'<div align="right">\s*[0-9.]+\s*</div>','',src)
 return bleach.clean(md.render(src),tags='p a img h1 h2 h3 h4 h5 h6 div span pre code li ul ol hr del s sup sub em i b strong br table thead th tbody tr td blockquote section'.split(),attributes={'*':['id','class'],'a':['href','rel'],'img':['src','alt','loading']},strip=True)
# The first import commit in each repository is newer than the original posts.
translation_updates=json.load(open('translation-updates.json'))
def post_date(path,rel,group,src,meta):
 def field(names):
  val=re.search(r"(?im)^(?:"+names+r"):\s*['\"]?(\d{4}[-.]\d{2}[-.]\d{2})",meta)
  return val[1].replace('.','-') if val else ''
 stamp=re.search(r'(20\d\d\.\d\d\.\d\d)\s*</div>',src)
 created=field('date|created|published') or (stamp[1].replace('.','-') if stamp else dates.get(rel,''))
 translated=group=='翻译'
 if created and (not translated or path.stem in ('封面','目录')):return created,created
 updated=translation_updates.get(rel,'')
 history=[]
 try:
  result=subprocess.run(['git','log','--format=%aI','--',str(path)],capture_output=True,text=True,check=True)
  history=result.stdout.splitlines() # newest first
 except (FileNotFoundError,subprocess.CalledProcessError):
  pass
 def day_at(stamp):
  return datetime.fromisoformat(stamp).astimezone(timezone(timedelta(hours=8))).date().isoformat()
 if not created and history:created=day_at(history[-1])
 if not created:created=day_at(datetime.fromtimestamp(path.stat().st_mtime,timezone.utc).isoformat())
 if not translated:return created,created
 if history and (not updated or len(history)>1):
  updated=max(updated,day_at(history[0]))
 return created,max(created,updated,field('updated|modified|lastmod'))

def published_source(path,profile=False):
 if path.is_symlink() or path.parent.is_symlink():return None
 src=path.read_text(encoding='utf-8-sig').replace(chr(0),'')
 if not re.match(r'^---[ \t]*\n',src):return '',src
 parts=re.split(r'(?m)^---[ \t]*$',src,maxsplit=2)
 if len(parts)!=3:raise ValueError('Unclosed front matter')
 _,meta,src=parts
 try:
  fields=yaml.safe_load(meta) or {}
 except yaml.YAMLError:
  raise ValueError('Invalid front matter') from None
 if not isinstance(fields,dict):raise ValueError('Expected a mapping')
 for key,val in fields.items():
  key=str(key).strip().casefold()
  if key in ('draft','private','unlisted','publish','published'):
   flag=str(val).strip().casefold()
   if key in ('publish','published'):
    if flag in ('false','no','0','off'):return None
   elif not (profile and key=='unlisted') and flag not in ('false','no','0','off'):return None
 return meta,src.lstrip('\n')

entries=[]
for p in sorted(root.rglob('*.md')):
 rel=p.relative_to(root).as_posix()
 group=rel.split('/')[0]
 if group not in ['Diary','关于爱','关于我','关于世界','翻译']:continue
 if any(a.startswith('.') or a.casefold() in {'templates','private','draft','drafts','关于本站','电台','首页','index','我的档案'} for a in Path(rel).with_suffix('').parts):continue
 if group=='Diary' and not re.fullmatch(r'Diary/(\d{4}-\d{2})/\1-\d{2}\.md',rel):continue
 data=published_source(p)
 if data is None:continue
 meta,src=data
 title=p.stem
 kind='日记' if group=='Diary' else '翻译' if group=='翻译' else '随笔'
 if kind=='日记' and not re.fullmatch(r'\d{4}-\d{2}-\d{2}',title):continue
 day,recent_day=(title,title) if kind=='日记' else post_date(p,rel,group,src,meta)
 url='day-'+title+'.html' if kind=='日记' else 'post-'+hashlib.sha256(rel.encode()).hexdigest()[:12]+'.html'
 entries.append(dict(title=title,date=day,recent_day=recent_day,url=url,src=src,kind=kind,group=group))
wikilinks={e['title']:e['url'] for e in entries}
assert len(set(e['url'] for e in entries))==len(entries)
for e in entries:
 e['html']=body(e.pop('src'))
 e['text']=Soup(e['html'],'html.parser').get_text(' ',strip=True)
 e['size']=len(re.findall('[一-鿿]',e['text']))
diary,notes,trans=[[r for r in entries if r['kind']==k] for k in ['日记','随笔','翻译']]
notes.sort(key=lambda e:e['date'])
trans.sort(key=lambda x:{'封面':0,'目录':1,'「PrologueＩ」':2}.get(x['title'],3))
def rows(arr):
 return '<div class="rows">'+''.join(f'<a href="{x["url"]}"><span>{esc(x["title"])}</span><time>{x["date"].replace("-",".") if x["kind"]=="随笔" else "↗"}</time></a>' for x in arr)+'</div>'
groups=['全部','关于世界','关于我','关于爱']
# Diaries and chapters advance in reading order. Essays keep newest-first by category.
def nav_card(entry, direction, label):
 if not entry:
  return '<span class="page-nav-link page-nav-empty" aria-hidden="true"></span>'
 title=esc(entry['title'])
 return (f'<a class="page-nav-link page-nav-{direction}" href="{entry["url"]}" title="{title}">'
         f'<span class="page-nav-label">{label}</span><span class="page-nav-title">{title}</span></a>')

navigation={}
for series in [diary,trans]+[[e for e in reversed(notes) if e['group']==group] for group in groups[1:]]:
 if len(series)<2:continue
 unit='章' if series is trans else '篇'
 for i,entry in enumerate(series):
  prev=nav_card(series[i-1] if i else None,'prev','上一'+unit)
  following=nav_card(series[i+1] if i+1<len(series) else None,'next','下一'+unit)
  navigation[entry['url']]=f'<nav class="readnav page-navigation" aria-label="文章导航">{prev}{following}</nav>'

for arr,section,index in [(diary,'diary','diary.html'),(notes,'notes','notes.html'),(trans,'works','works.html')]:
 for e in arr:
  title=e['title']
  group='六百六十円的实情' if arr==trans else e['group'] if arr==notes else '日记'
  back=index+('#m'+title[:7] if arr==diary else '')
  if arr is notes:back=f'notes{groups.index(group)}.html'
  chapter=arr is trans and title not in ('封面','目录')
  style='read translation' if chapter else 'read'
  if arr is notes:
   stamp=f'<time datetime="{e["date"]}">{e["date"].replace("-",".")}</time>'
   header=(f'<header class="pagehead essay-head"><h1>{esc(title)}</h1>'
           f'<div class="muted">{stamp}</div></header>')
  elif arr is diary:header=heading(title,'星期'+'一二三四五六日'[date.fromisoformat(title).weekday()])
  else:header=f'<header class="pagehead"><h1>{esc(title)}</h1></header>'
  h=header+f'<article class="{style}">'+e['html']+'</article>'
  h+=navigation.get(e['url'],'')
  destination='《'+group+'》章节列表' if arr is trans else group
  h+=f'<a class="read-up" href="{back}">← 返回{esc(destination)}</a>'
  if arr==diary:
   h+=f'<section class="comments" id="comments" data-day="{title}" aria-label="评论"><h2>评论</h2><p class="muted" role="status">正在读取评论…</p></section>'
  write(e['url'],title,section,h)
byday={x['title']:x for x in diary}
months=sorted(set(k[:7] for k in byday),reverse=True)
h=heading('日记',str(len(diary))+' 篇，按月翻阅')+'<div class="tagbar"><button id="random">随机一天 ↗</button>'+''.join(f'<a href="#m{m}">{m}</a>' for m in months)+'</div>'
for m in months:
 day=date.fromisoformat(m+'-01')
 h+=f'<section class="archive" id="m{m}"><h2>{m}</h2><div class="days">'+''.join(f'<span>{c}</span>' for c in '一二三四五六日')+'<span></span>'*day.weekday()
 while day.isoformat().startswith(m):
  x=byday.get(day.isoformat())
  h+=f'<a href="{x["url"]}" aria-label="{day}">{day.day}</a>' if x else '<span></span>'
  day+=timedelta(days=1)
 h+='</div></section>'
write('diary.html','日记','diary',h)
for i,g in enumerate(groups):
 h=heading('随笔','杂学考究、作品随想和一些自己的思考')+'<div class="tagbar">'+''.join('<a class="'+('on' if i==j else '')+'" href="notes'+(str(j) if j else '')+'.html">'+v+'</a>' for j,v in enumerate(groups))+'</div>'
 write('notes'+(str(i) if i else '')+'.html',g,'notes',h+rows([x for x in notes[::-1] if not i or x['group']==g]))
profile_path=root/'关于我/我的档案.md'
profile_source=published_source(profile_path,profile=True) if profile_path.is_file() else None
profile=Soup(profile_source[1] if profile_source else '','html.parser')
intro=''.join('<p>'+esc(p.get_text())+'</p>' for p in profile.select('.profile-dex__self-intro p'))
write('about.html','关于我','about',heading('关于我')+f'<div class="pro"><img class="avatar" src="{picture("profile-avatar.png")}" alt="霜精"><div><b>Ghiaccio</b><br><span class="muted">ENFP　/　05 后　/　二次元</span></div></div><div class="read">{intro}</div>')
write('works.html','翻译','works',heading('翻译')+'<h2>六百六十円的实情</h2><p class="muted">译稿 · 连载中</p>'+rows(trans))
write('guest.html','留言板','guest',heading('留言板')+'<p>留言板暂未开放。</p><a class="textlink" href="about.html">认识一下霜精 →</a>')
write('comments.html','评论管理','manage',heading('评论管理','Ghiaccio 的手账')+'<section class="comments manager" data-manage><p role="status">正在核验博主身份…</p></section>')
write('search.html','搜索','search',heading('站内搜索')+'<div class="tagbar">'+''.join(f'<button data-filter="{v}" aria-pressed="{str(not v).lower()}">{v or "全部"}</button>' for v in ['','日记','随笔','翻译'])+'</div><input autofocus id="query" type="search" placeholder="输入关键词…" aria-label="关键词"><p id="status" role="status" class="muted">正在读取索引…</p><div id="results"></div>')
(out/'search.json').write_text(json.dumps([{k:x[k] for k in ['kind','title','url','date','text']} | ({'updated':x['recent_day']} if x['date']!=x['recent_day'] else {}) for x in entries],ensure_ascii=False))
last=date.fromisoformat(max(byday));first=date.fromisoformat(min(byday))
stop=last+timedelta(days=6-last.weekday());cols=min(29,1+(stop-first).days//7);start=stop-timedelta(days=cols*7-1)
cells=ticks='';current=''
for n in range(cols*7):
 day=start+timedelta(days=n)
 if n%7==0 and day.strftime('%Y-%m')!=current and n//7<cols-1:
  current=day.strftime('%Y-%m');ticks+=f'<span style="grid-column:{n//7+1}/span 2">{day.month} 月</span>'
 x=byday.get(str(day))
 if x:
  color=20+20*sum(x['size']>=i for i in (120,220,340,500))
  txt=f'{day} · {x["size"]} 字'
  cells+=f'<a href="{x["url"]}" aria-label="{txt}" title="{txt}" style="--shade:{color}%"></a>'
 else:cells+='<span class="'+('off' if first<=day<=last else '')+'"></span>'
scale=''.join(f'<i style="--shade:{i}%"></i>' for i in range(20,101,20))
def recent_articles():
 # Keep one slot at most for the newest translation, never its index or cover.
 chapters=[dict(e,date=e['recent_day']) for e in trans if e['title'] not in ('封面','目录')]
 order=lambda e:(-date.fromisoformat(e['date']).toordinal(),e['title'])
 recent=sorted(notes+sorted(chapters,key=order)[:1],key=order)[:4]
 if not recent:return ''
 def card(e):
  stamp=f'<time datetime="{e["date"]}">{e["date"].replace("-",".")}</time>'
  return f'<li><a class="recent-card" href="{e["url"]}"><h3>{esc(e["title"])}</h3>{stamp}</a></li>'
 cards=''.join(map(card,recent))
 return ('<section class="recent-notes" aria-labelledby="recent-title">'
         '<h2 id="recent-title"><span aria-hidden="true">✦</span>近期文章更新</h2>'
         '<ul>'+cards+'</ul></section>')

h=f'''<header class="hello">
<div><h1><span>Hiho~</span> 我是 Ghiaccio。</h1>
<p>这里是我的个人博客，<span>主要记录我的日常生活和随想。</span></p></div>
</header>
{recent_articles()}
<div class="columns"><div>
<div class="activity"><h2><span aria-hidden="true">✦</span>写作足迹</h2>
<div class="stats"><a href="diary.html">{len(diary)} 篇日记</a><a href="notes.html">{len(notes)} 篇随笔</a></div></div>
<div class="months" style="grid-template-columns:repeat({cols},1fr)">{ticks}</div><div class="heat" style="grid-template-columns:repeat({cols},1fr)">{cells}</div><div class="scale"><span>{last.year}　日记字数</span>少　{scale}　多</div></div>
<blockquote class="corner-quote"><p>「我对普通的人类没有兴趣。」</p>如果你们当中有外星人、未来人、<br>异世界人、超能力者，就尽管来找我吧。</blockquote></div>'''
write('index.html','首页','home',h,'page')
(out/'robots.txt').write_text('User-agent: *\nDisallow: /\n')
print(len(diary),len(notes),len(trans),len(pics),sum(x['size'] for x in diary+notes))
