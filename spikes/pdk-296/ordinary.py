# PDFium + poppler over the ordinary files: letters under marks, ink under marks without the pictures, words lost, looks
import pikepdf,pypdfium2 as P,json,glob,os,re,io,collections,numpy as np,sys
R='/home/user/pdkef'; src={os.path.basename(x['url'])[:-4]:R+x['url'] for x in json.load(open('/tmp/x/jobs.json'))}
T=collections.Counter(); notes=[]
for run in sys.argv[1:]:
    fbs={os.path.basename(r['job']['url'])[:-4]:r['trial']['fallbacks'] for r in json.load(open(f'/tmp/x/{run}.json')) if 'error' not in r}
    for m in sorted(glob.glob(f'/tmp/x/{run}-pdf/*.marks.json')):
        n=os.path.basename(m)[:-11]; marks=json.load(open(m)); path=f'/tmp/x/{run}-pdf/{n}.trial.pdf'; a=P.PdfDocument(src[n]); b=P.PdfDocument(path)
        k=pikepdf.open(path)
        for pg in k.pages:
            c=pg.obj.get('/Contents'); 
            if c is None: continue
            c=b'\n'.join(x.read_bytes() for x in c) if isinstance(c,pikepdf.Array) else c.read_bytes(); pg.obj.Contents=k.make_stream(re.sub(rb'/PdkPic-\S* Do',b'',c))
        o=io.BytesIO(); k.save(o); bare=P.PdfDocument(o.getvalue())
        for pi in sorted({x['pageIndex'] for x in marks}):
            if str(pi+1) in fbs[n]: T['pictures']+=1; continue
            T['in place']+=1; ms=[x for x in marks if x['pageIndex']==pi]; pb=b[pi]; S=3; W,H=pb.get_size()
            px=[(x['left']/100*W,x['top']/100*H,(x['left']+x['width'])/100*W,(x['top']+x['height'])/100*H) for x in ms]
            im=np.asarray(bare[pi].render(scale=S,fill_color=(0,0,0,0),rev_byteorder=True,draw_annots=False).to_numpy())
            for x0,y0,x1,y1 in px:
                e=min(.2*(y1-y0),2.4); q=im[int((y0+e)*S)+1:int((y1-e)*S),int((x0+e)*S)+1:int((x1-e)*S),3]
                if (q>12).any(): T['INK']+=1; notes.append((run,n,pi+1,'ink',int((q>12).sum())))
            tp=pb.get_textpage()
            for i in range(tp.count_chars()):
                if not tp.get_text_range(i,1).strip(): continue
                l,bo,r,t=tp.get_charbox(i); cx,cy=P.raw.FPDF_PageToDevice and None,None
                import ctypes; dx,dy=ctypes.c_int(),ctypes.c_int(); P.raw.FPDF_PageToDevice(pb,0,0,int(W*10),int(H*10),0,(l+r)/2,(bo+t)/2,dx,dy); X,Y=dx.value/10,dy.value/10
                if any(x0<X<x1 and y0<Y<y1 for x0,y0,x1,y1 in px): T['LETTER']+=1; notes.append((run,n,pi+1,'letter',tp.get_text_range(i,1)))
            wa=collections.Counter(a[pi].get_textpage().get_text_range().split()); wb=collections.Counter(tp.get_text_range().split()); T['words']+=sum(wa.values()); T['words changed']+=max(0,sum((wa-wb).values())-len(ms))
print(dict(T)); print(*notes[:40],sep='\n')
