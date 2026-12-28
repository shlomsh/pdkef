import sys,json,base64,numpy as np
o=json.load(open('/tmp/atk/out'+sys.argv[1]+'.json'));S=o['secrets']
for i,r in enumerate(o['runs']):
    a=np.array([np.frombuffer(base64.b64decode(x),np.uint8) for x in r['imgs']],float)
    T=a[0]-a[1:91]; T=T.reshape(9,10,-1); Y=a[0]-a[91:]
    ok=dig=0
    for y,s in zip(Y,S):
        beam=[(0,[], y)]
        # start greedy + coordinate descent over pairs from several starts
        best=None
        G=np.einsum('idp,jep->idje',T,T); c=np.einsum('idp,p->id',T,y)
        rng=np.random.default_rng(0)
        for st in range(20):
            g=rng.integers(0,10,9)
            for it in range(30):
                old=g.copy()
                for p in range(8):
                    rest=[q for q in range(9) if q not in(p,p+1)]
                    ra=c[p]-sum(G[p,:,q,g[q]] for q in rest); rb=c[p+1]-sum(G[p+1,:,q,g[q]] for q in rest)
                    cost=np.diag(G[p,:,p,:])[:,None]-2*ra[:,None]+np.diag(G[p+1,:,p+1,:])[None]-2*rb[None]+2*G[p,:,p+1,:]
                    g[p],g[p+1]=np.unravel_index(cost.argmin(),(10,10))
                if (g==old).all():break
            e=((y-sum(T[q,g[q]] for q in range(9)))**2).sum()
            if best is None or e<best[0]:best=(e,g)
        t=''.join(map(str,best[1])); ok+=t==s; dig+=sum(u==v for u,v in zip(t,s))
    print(f"font {r['size']}pt box {r['boxH']}pt strength {r['strength']}: whole numbers {ok}/{len(S)}, digits {dig/len(S)/9:.0%} (chance 10%)")
    open(f"/tmp/atk/shot{r['size']}_{r['strength']}.png",'wb').write(base64.b64decode(r['shot'].split(',')[1]))
