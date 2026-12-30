import pypdfium2 as P,json,sys,collections,re
tot=lost=added=0; w=[]
for run in sys.argv[1:]:
    for r in json.load(open(run+'.json')):
        n=r['job']['url'].split('/')[-1][:-4]; A=P.PdfDocument('/home/user/pdkef'+r['job']['url']); B=P.PdfDocument(f'{run}-pdf/{n}.trial.pdf'); M=json.load(open(f'{run}-pdf/{n}.marks.json'))
        for i in range(r['marked']):
            if str(i+1) in r['trial']['fallbacks']: continue
            def chars(p,skip):
                t=p.get_textpage(); W,H=p.get_size(); out=collections.Counter()
                for k in range(t.count_chars()):
                    c=t.get_text_range(k,1)
                    if not c.strip() or c in '\ufffe\ufffd': continue
                    l,b,rr,tt=t.get_charbox(k)
                    if skip and any(m['pageIndex']==i and rr>m['left']/100*W-1 and l<(m['left']+m['width'])/100*W+1 and H-b>m['top']/100*H-1 and H-tt<(m['top']+m['height'])/100*H+1 for m in M): continue
                    out[c]+=1
                return out
            rot=A[i].get_rotation()
            if rot: continue
            a,b=chars(A[i],True),chars(B[i],True); d=a-b; e=b-a; tot+=sum(a.values()); lost+=sum(d.values()); added+=sum(e.values())
            if sum(d.values())>2: w.append((sum(d.values()),n,i+1,r.get('trial',{}).get('unseen'),dict(d.most_common(6))))
print(run,'letters outside marks',tot,'gone',lost,'extra',added); w.sort(key=lambda x:-x[0]); print(*w[:9],sep='\n')
