import json,sys,collections,os
c=collections.Counter(); per={}; leaks=kept=chars=0
for f in sys.argv[1:]:
    for r in json.load(open(f)):
        n=os.path.basename(r['job']['url'])[:-4]
        if 'error' in r: print('ERR',n,r['error'][:150]); continue
        fb=r['trial']['fallbacks']; real='/red-01/corpus/real' in r['job']['url'] or 'forms/' in r['job']['url'] or '__fixtures__' in r['job']['url'] or 'images/' in r['job']['url'] or 'chrome-' in n
        g='real' if real else 'made'
        c[g,'pages']+=r['marked']; c[g,'pic']+=len(fb); leaks+=r['audit']['leaks']
        for v in fb.values(): c[g,'why',v]+=1
        per[n]=per.get(n,'')+f" {r['marked']-len(fb)}/{r['marked']}"+(f"{sorted(set(fb.values()))}" if fb else '')
print('audit leaks',leaks); [print(k,v) for k,v in sorted(c.items(),key=str)]
for n,v in per.items(): print(n,v)
