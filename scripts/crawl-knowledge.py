#!/usr/bin/env python3
"""Bounded, allowlisted public-web metadata index. No visitor queries or full page copies."""
import calendar, collections, datetime as dt, hashlib, html.parser, json, re, time, unicodedata
from pathlib import Path
from urllib.parse import urlsplit, urljoin, urlunsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError
from urllib.robotparser import RobotFileParser

ROOT=Path(__file__).resolve().parents[1]
CFG=json.loads((ROOT/'knowledge-sources.json').read_text())
OUT=ROOT/'archive/web-index.json'
AGENT='HironoNavigatorBot'
LIMIT=1_500_000
JST=dt.timezone(dt.timedelta(hours=9))
def now(): return dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')
def norm(s): return re.sub(r'\s+',' ',unicodedata.normalize('NFKC',s)).strip()
def canonical(url):
    p=urlsplit(url)
    if p.scheme!='https' or p.username or p.password or p.port not in (None,443) or p.query: return None
    return urlunsplit(('https',p.hostname or '',p.path or '/','',''))
def source_for(url):
    p=urlsplit(url)
    for s in CFG['sources']:
        if p.hostname==s['host'] and any(p.path.startswith(x) for x in s['prefixes']):
            if re.search(r'/(?:wp-admin|wp-json|wp-login|feed|author|tag|category|search|login|contact|inquiry|form)(?:[/.]|$)',p.path,re.I): return None
            if re.search(r'\.(?!html?$)[a-z0-9]{2,6}$',p.path,re.I): return None
            return s
    return None
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
opener=build_opener(NoRedirect())
last={}
def fetch(url,limit=LIMIT):
    host=urlsplit(url).hostname
    time.sleep(max(0,1.8-(time.monotonic()-last.get(host,0))))
    last[host]=time.monotonic()
    req=Request(url,headers={'User-Agent':AGENT+'/1.0 (+https://hironoair.github.io/)','Accept':'text/html,text/plain;q=0.9'})
    with opener.open(req,timeout=9) as r:
        data=r.read(limit+1)
        if len(data)>limit: raise ValueError('too large')
        return data.decode(r.headers.get_content_charset() or 'utf-8',errors='replace'),r.headers.get_content_type(),r.headers.get('X-Robots-Tag','')
robots={}
def allowed(url):
    host=urlsplit(url).hostname
    if host not in robots:
        rp=RobotFileParser()
        try:
            raw,_,_=fetch('https://'+host+'/robots.txt',128000)
            rp.parse(raw.splitlines())
            delay=rp.crawl_delay(AGENT) or rp.crawl_delay('*') or 0
            # If requested crawl delay exceeds our budget, do not crawl.
            robots[host]=(rp,delay) if delay<=10 else None
        except HTTPError as e:
            robots[host]=(False,0) if e.code==404 else None
        except Exception: robots[host]=None
    obj=robots[host]
    if obj is None:return False
    rp,delay=obj
    if rp and not rp.can_fetch(AGENT,url):return False
    time.sleep(max(0,delay-(time.monotonic()-last.get(host,0))))
    return True
class Page(html.parser.HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True);self.title=[];self.headings=[];self.body=[];self.links=[];self.skip=0;self.capture=None;self.buf=[];self.robots=[];self.modified=None
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag in ('script','style','noscript','svg','template'): self.skip+=1
        if self.skip:return
        if tag=='meta':
            if (a.get('name') or '').lower() in ('robots','hirononavigatorbot'):self.robots.append(a.get('content',''))
            if a.get('property')=='article:modified_time':self.modified=a.get('content')
        if tag in ('title','h1','h2','h3') and self.capture is None:self.capture=tag;self.buf=[]
        if tag=='a' and a.get('href') and 'nofollow' not in a.get('rel','').lower():self.links.append(a['href'])
    def handle_endtag(self,tag):
        if tag in ('script','style','noscript','svg','template') and self.skip:self.skip-=1;return
        if self.skip:return
        if tag==self.capture:
            s=norm(''.join(self.buf))
            if tag=='title':self.title.append(s)
            else:self.headings.append(s)
            self.capture=None;self.buf=[]
    def handle_data(self,s):
        if self.skip:return
        if self.capture:self.buf.append(s)
        self.body.append(s)
TOPICS={'population':['人口','世帯','住基人口'],'area':['面積'],'geography':['地勢','地理','概要'],'events':['イベント','祭り','開催','カレンダー'],'transport':['交通','アクセス','バス','鉄道'],'bus':['町民バス','バス時刻表'],'rail':['鉄道','JR','常磐線'],'commerce':['商工会','商工','事業者'],'living':['生活環境','移住','定住'],'art':['アーティスト','アート','展覧会','作品'],'opencall':['公募','募集'],'park':['二ツ沼','公園'],'news':['お知らせ','新着']}
def extract_facts(body,url,stamp):
    s=norm(body)
    if url=='https://www.town.hirono.fukushima.jp/chousei/introduction/1002277.html':
        d=re.search(r'更新日\s*(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日',s)
        v=re.search(r'面積\s*(\d{1,3}(?:\.\d+)?)\s*平方キロメートル',s)
        if not d or not v:return []
        try:date=dt.date(*map(int,d.groups()))
        except ValueError:return []
        n=float(v[1])
        if date<=dt.datetime.now(JST).date() and 10<=n<=500:return [dict(key='area',value=n,unit='km²',kind='area',asOf=date.isoformat(),checkedAt=stamp,url=url,source='town')]
        return []
    if url!='https://www.town.hirono.fukushima.jp/index.html':return []
    # Require explicit date in the population table, not the crawl date.
    match=re.search(r'戸籍のまど\s*令和\s*(\d+)年\s*(\d+)月末現在(.{0,180})',s)
    if not match:return []
    y,m=2018+int(match[1]),int(match[2])
    if not 2019<=y<=dt.datetime.now(JST).year or not 1<=m<=12:return []
    date=dt.date(y,m,calendar.monthrange(y,m)[1])
    if date>dt.datetime.now(JST).date():return []
    result=[]
    for key,pat,unit,kind in [('population',r'総人口\s*([\d,]+)\s*人','人','registered_population'),('households',r'世帯数\s*([\d,]+)\s*世帯','世帯','registered_households')]:
        v=re.search(pat,match[3])
        if v:
            n=int(v[1].replace(',',''))
            if 100<=n<=100000:result.append(dict(key=key,value=n,unit=unit,kind=kind,asOf=date.isoformat(),checkedAt=stamp,url=url,source='town'))
    actual=re.search(r'実質人口\s*([\d,]+)\s*人\s*[（(]\s*(\d+)月末現在\s*[）)]',s)
    if actual and int(actual[2])==m:
        n=int(actual[1].replace(',',''))
        if 100<=n<=100000:result.append(dict(key='actual_population',value=n,unit='人',kind='actual_population',asOf=date.isoformat(),checkedAt=stamp,url=url,source='town'))
    return result
def main():
    previous={}
    if OUT.exists():
        try:previous=json.loads(OUT.read_text())
        except (OSError,ValueError):pass
    seeded={x['url']:x for x in CFG['seeds']}
    q=collections.deque((u,0) for u in seeded)
    seen=set();docs={};facts={};failed=[];stamp=now()
    started=time.monotonic()
    while q and len(seen)<CFG['maxPages'] and time.monotonic()-started<420:
        raw,depth=q.popleft()
        try:u=canonical(raw)
        except ValueError:continue
        if not u or u in seen:continue
        src=source_for(u)
        if not src:continue
        seen.add(u)
        try:
            if not allowed(u):raise ValueError('robots unavailable or disallowed')
            raw,typ,xrobots=fetch(u)
            if typ not in ('text/html','application/xhtml+xml'):raise ValueError('not HTML')
            p=Page();p.feed(raw)
            robots_text=(xrobots+' '+ ' '.join(p.robots)).lower()
            if re.search(r'\b(noindex|none|noarchive|nosnippet)\b',robots_text):raise ValueError('robots meta restriction')
            title=(next(iter(p.title),'') or next(iter(p.headings),'')).strip()
            if not title or len(title)>240:raise ValueError('missing or long title')
            # Keep titles and controlled subject tags only; no source body or personal details copied.
            title=title[:160]
            head=' '.join([title]+p.headings[:16])
            tags=sorted(set(seeded.get(u,{}).get('tags',[])+[key for key,words in TOPICS.items() if any(w in head for w in words)]))
            if not tags and depth:continue
            doc=dict(url=u,title=title,source=src['id'],tags=tags,checkedAt=stamp,origin='crawled')
            if u in seeded:doc['titleEn']=seeded[u].get('titleEn','')
            docs[u]=doc
            for f in extract_facts(' '.join(p.body),u,stamp):facts[f['key']]=f
            if depth==0 and 'nofollow' not in robots_text:
                # Only links within pre-approved domains. Keep discovery shallow and bounded.
                candidates=[]
                for h in p.links[:300]:
                    try:v=canonical(urljoin(u,h))
                    except ValueError:continue
                    if v and v not in seen and source_for(v) and v not in seeded and v!=u:
                        candidates.append(v)
                for v in list(dict.fromkeys(candidates))[:12]:q.append((v,1))
        except Exception as e:failed.append(dict(url=u,reason=type(e).__name__+': '+str(e)[:100]))
    if not docs:raise SystemExit('No eligible pages fetched; keeping previous index')
    # Retain recently checked documents on temporary failures only, never on robots restrictions.
    blocked={x['url'] for x in failed if 'robots' in x['reason']}
    cutoff=dt.datetime.now(dt.timezone.utc)-dt.timedelta(days=7)
    for d in previous.get('documents',[]):
        try:
            if d['url'] not in docs and d['url'] not in blocked and source_for(d['url']) and dt.datetime.fromisoformat(d['checkedAt'])>=cutoff and len(docs)<80:docs[d['url']]=d
        except (KeyError,ValueError,TypeError):pass
    # Latest successful dated structured observations only; never infer new dates.
    for f in previous.get('facts',[]):
        if f.get('key') not in facts and f.get('asOf') and f.get('url') in docs:facts[f['key']]=f
    result=dict(version=1,generatedAt=stamp,documents=list(docs.values()),facts=list(facts.values()),stats=dict(attempted=len(seen),successful=len(docs),failures=len(failed)))
    payload=json.dumps(result,ensure_ascii=False,separators=(',',':'))
    if len(payload.encode())>180000:raise SystemExit('Index exceeds size budget')
    OUT.parent.mkdir(exist_ok=True);tmp=OUT.with_suffix('.tmp');tmp.write_text(payload+'\n');tmp.replace(OUT)
    print(json.dumps(result['stats'],ensure_ascii=False));print(json.dumps(failed[:30],ensure_ascii=False))
if __name__=='__main__':main()
