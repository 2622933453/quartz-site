from bs4 import BeautifulSoup
from pathlib import Path
import json,gzip
from urllib.parse import urlsplit,unquote
root=Path("dist")
pages={p.name:BeautifulSoup(p.read_text(),"html.parser") for p in root.glob("*.html")}
n=0
for name,page in pages.items():
 assert page.select_one("meta[name=robots]") and 'noindex' in page.select_one("meta[name=robots]")['content']
 for node in page.select('[src],[href]'):
  url=urlsplit(node.get('href') or node['src'])
  if url.scheme:continue
  n+=1
  file=unquote(url.path or name)
  assert (root/file).is_file(),(name,file)
  if url.fragment:assert pages[file].find(id=unquote(url.fragment)),(name,url)
 assert '电台' not in page.select_one("nav").get_text()
items=json.load(open(root/"search.json"))
assert set(e['url'] for e in items if e['kind']=='日记')==set(a['href'] for a in pages['diary.html'].select('.days a'))
home=str(pages['index.html'])
assert '凉宫春日' not in home and '我对普通的人类没有兴趣' in home
for e in items:
 assert pages[e['url']].select_one('article')
 if e['kind']=='日记' and len(e['text'])>20:assert e['text'][:20] not in home
print(len(pages),'pages',len(items),'texts',n,'valid internal references', sum(len(gzip.compress((root/k).read_bytes())) for k in ['index.html','site.css','site.js']),'bytes gzipped homepage')

assert (root/'robots.txt').read_text().strip()=='User-agent: *\nDisallow: /'
referenced={img['src'] for page in pages.values() for img in page.select('img[src^="img/"]')}
assert referenced=={p.relative_to(root).as_posix() for p in (root/'img').glob('*')}
for name,page in pages.items():
 panel=page.select_one('#comments[data-day]')
 if name.startswith('day-'):
  assert panel and panel['data-day']==name[4:-5] and len(page.select('#comments'))==1
  assert not page.select('article #comments')
 else:
  assert not panel
assert pages['comments.html'].select_one('[data-manage]')

# Homepage cards are derived only from listed essays and the latest translated chapter.
from datetime import date
eligible=sorted([dict(e,date=e.get('updated',e['date'])) for e in items if e['kind']=='随笔' or
                 (e['kind']=='翻译' and e['title'] not in ('封面','目录'))],
                key=lambda e:(-date.fromisoformat(e['date']).toordinal(),e['title']))
expected=[]
for entry in eligible:
 if entry['kind']=='翻译' and any(e['kind']=='翻译' for e in expected):continue
 expected.append(entry)
 if len(expected)==4:break
assert '最近在看' not in home
works=pages['works.html']
assert works.h1.get_text()=='翻译'
assert all(label not in works.main.get_text() for label in ('近期在看','本命','作品收藏'))
assert {a['href'] for a in works.select('.rows a')}=={e['url'] for e in items if e['kind']=='翻译'}
cards=pages['index.html'].select('.recent-notes li > a')
assert len(cards)==len(expected)
for card,entry in zip(cards,expected):
 assert card['href']==entry['url'] and card.h3.get_text()==entry['title']
 assert card.time['datetime']==entry['date'] and card.time.get_text()==entry['date'].replace('-','.')
for entry in items:
 page=pages[entry['url']]
 chapter=entry['kind']=='翻译' and entry['title'] not in ('封面','目录')
 assert bool(page.select_one('article.read.translation'))==chapter
 up=page.select_one('article ~ a.read-up')
 assert up and not page.select('.pagehead a')
 for link in page.select('.readnav a'):
  prev='page-nav-prev' in link['class']
  label=('上一' if prev else '下一')+('章' if entry['kind']=='翻译' else '篇')
  assert link.select_one('.page-nav-label').text==label
  target=pages[link['href']]
  reverse='.page-nav-next' if prev else '.page-nav-prev'
  assert target.select_one('.readnav '+reverse)['href']==entry['url']
  if entry['kind']=='日记':
   assert (target.h1.text<entry['title'])==prev
 if entry['kind']=='日记':
  assert up['href']=='diary.html#m'+entry['title'][:7]
 if entry['kind']=='随笔':
  meta=page.select_one('.essay-head h1 + .muted')
  assert meta.time['datetime']==entry['date']
  category=pages[up['href']]
  assert category.select_one('.tagbar .on').get_text()==up.get_text().removeprefix('← 返回')
  assert entry['url'] in {a['href'] for a in category.select('.rows a')}
 if entry['kind']=='翻译':
  assert up['href']=='works.html' and not page.select('.pagehead time')
assert not pages['index.html'].select('.recent-notes a[href^="day-"]')
