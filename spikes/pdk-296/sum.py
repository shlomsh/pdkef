import json,collections,pypdfium2 as P,os,re
R='/home/user/pdkef'
fb=collections.Counter(); pages=0; leaks=0; kept=chars=0; A=B=O=0; img=0; errs=[]; wl=wt=0; bad=[]
for s in ('r11','r23'):
    for r in json.load(open(f'/tmp/x/{s}.json')):
        if 'error' in r: errs.append((r['job']['url'],r['error'][:100])); continue
        n=os.path.basename(r['job']['url'])[:-4]
        pages+=r['marked']; O+=r['bytes'];A+=r['today']['size'];B+=r['trial']['size']; leaks+=r['audit']['leaks']
        f=r['trial']['fallbacks']
        for v in f.values(): fb[(n,v)]+=1
        for p in r['audit']['pages']:
            if p['picture']: continue
            kept+=p['should']-p['missing']; chars+=p['should']; bad.append((p['badPx'],n,p['page'],p['worst'][:2]))
            if p['missing']: errs.append((n,p['page'],'missing',p['missing']))
        marks=json.load(open(f'/tmp/x/{s}-pdf/{n}.marks.json')); a=P.PdfDocument(R+r['job']['url']); b=P.PdfDocument(f'/tmp/x/{s}-pdf/{n}.trial.pdf')
        for pi in {k['pageIndex'] for k in marks}:
            if str(pi+1) in f: continue
            ta=collections.Counter(a[pi].get_textpage().get_text_bounded().split()); tb=collections.Counter(b[pi].get_textpage().get_text_bounded().split())
            lost=sum((ta-tb).values()); exp=sum(1 for k in marks if k['pageIndex']==pi)
            wt+=sum(ta.values()); wl+=max(0,lost-exp)
            if lost>exp*3+4: errs.append((n,pi+1,'words lost',lost,'of',sum(ta.values()),list((ta-tb))[:6]))
        if r['trial']['last'].get('err'): errs.append((n,r['trial']['last']['err']))
print('pages',pages,'fallback',sum(fb.values()),dict(fb)); print('leaks',leaks,'chars kept',kept,chars,'size orig/today/trial MB',O/1e6,A/1e6,B/1e6,'words extra lost',wl,'of',wt); print(*errs,sep='\n'); print(sorted(bad)[-5:])
