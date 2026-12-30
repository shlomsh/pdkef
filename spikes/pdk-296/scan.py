import pikepdf,json,glob,re
R=json.load(open('/tmp/x/evil.json')); D='/home/user/pdkef/spikes/pdk-296/corpus/evil/'
def dump(path):
    p=pikepdf.open(path); out=b''
    for o in p.objects:
        try:
            if isinstance(o,pikepdf.Stream):
                if o.get('/Subtype')!='/Image': out+=b'\n'+o.read_bytes()
                out+=bytes(repr(o.items() and dict(o.items())),'utf8','ignore')
            else: out+=o.unparse(resolved=False)+b'\n'
        except Exception as e: out+=b'?'
    return p,out
hexs=b'ZQXSECRET'.hex().encode()
for f in sorted(R):
    r=R[f]
    if isinstance(r,str): print(f,'ERROR',r); continue
    res=[]
    for k in ['full','blur']:
        p,b=dump('/tmp/x/evil/'+f.replace('.pdf','.'+k+'.pdf')); leak=b'ZQXSECRET' in b or hexs in b.lower() or b'QXSE' in b
        res.append(leak)
    c=p.pages[0].Contents; c=b'\n'.join(x.read_bytes() for x in c) if isinstance(c,pikepdf.Array) else c.read_bytes()
    resid=[m for m in re.findall(rb'[\d.]*\.137[\d]*',c)]
    print(f, 'LEAK' if any(res) else 'clean', 'fallback:'+str(r[0]) if r[0] else 'in place', 'positions left:' + str(len(resid)) if resid else '', '' if r[0] else c.count(b'Tj'))
