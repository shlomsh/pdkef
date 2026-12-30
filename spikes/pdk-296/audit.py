import pypdfium2 as P, json,glob,sys,numpy as np,os
R='/home/user/pdkef'
jobs={j['job']['url'].split('/')[-1][:-4]:j for j in json.load(open('/tmp/x/a.json.json' if os.path.exists('/tmp/x/a.json.json') else '/tmp/x/a.json'))} if False else None
import re
src={os.path.basename(x['url'])[:-4]:R+x['url'] for x in json.load(open('/tmp/x/jobs.json'))}
tot=[0,0,0,0]
for m in sorted(glob.glob('/tmp/x/a-pdf/*.marks.json')):
    n=os.path.basename(m)[:-11]; marks=json.load(open(m)); a=P.PdfDocument(src[n]); b=P.PdfDocument(f'/tmp/x/a-pdf/{n}.trial.pdf')
    try: a.init_forms(); b.init_forms()
    except Exception: pass
    row=[]
    for pi in sorted({k['pageIndex'] for k in marks}):
        pa,pb=a[pi],b[pi]; ms=[k for k in marks if k['pageIndex']==pi]
        A=np.asarray(pa.render(scale=2).to_pil().convert('RGB')).astype(int); B=np.asarray(pb.render(scale=2).to_pil().convert('RGB')).astype(int)
        def chars(p):
            t=p.get_textpage(); W,H=p.get_size(); out=[]; rot=p.get_rotation()
            for i in range(t.count_chars()):
                c=t.get_text_range(i,1)
                if not c.strip(): continue
                try: l,bo,r,to=t.get_charbox(i)
                except Exception: continue
                out.append((c,l,bo,r,to))
            return out,W,H,rot
        ca,W,H,rot=chars(pa); cb,_,_,_=chars(pb)
        leak=0
        if rot==0:
            x0,y0=pa.get_cropbox()[:2]
            for k in ms:
                L=k['left']/100*W+x0;Rr=L+k['width']/100*W;T=y0+H-k['top']/100*H;Bo=T-k['height']/100*H
                for c,l,bo,r,to in cb:
                    cx=(l+r)/2;cy=(bo+to)/2
                    if L<cx<Rr and Bo<cy<T: leak+=1
        # pixels: differences outside the marks
        bad=-1
        if A.shape==B.shape:
            d=np.abs(A-B).max(2)>110; h,w=d.shape
            for k in ms:
                x=int(k['left']/100*w);y=int(k['top']/100*h); d[max(0,y-4):y+int(k['height']/100*h)+5,max(0,x-4):x+int(k['width']/100*w)+5]=0
            bad=int(d.sum())
            if bad>150: 
                ys,xs=np.where(d); row.append(('where',pi+1,xs.min()//2,ys.min()//2,xs.max()//2,ys.max()//2))
        row.append((pi+1,'leak',leak,'chars',len(ca),len(cb),'px',bad))
        tot[0]+=leak
    print(n,row)
print(tot)
