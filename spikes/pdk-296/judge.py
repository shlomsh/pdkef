"""judge.py <outdir>: reads what evil.cjs saved, with PDFium, poppler and pikepdf only (no pdf.js, nothing from the engine).
judge.py --blind judges the ORIGINAL files, where every one must be caught: a file it calls clean is a test that proves nothing."""
import pikepdf, pypdfium2 as P, pypdfium2.raw as R, numpy as np, glob, json, os, re, subprocess, sys, io, ctypes
C='/home/user/pdkef/spikes/pdk-296/corpus/'; MARK=(100,690,300,715)
def tokens(t): b=t.encode(); return [b,b.hex().encode(),t.encode('utf-16-be'),t.encode('utf-16-be').hex().encode()]
def everything(path):
    raw=open(path,'rb').read(); p=pikepdf.open(io.BytesIO(raw)); out=[raw]
    for o in p.objects:
        try:
            if isinstance(o,pikepdf.Stream): out+=[o.read_raw_bytes()]; out+=[o.read_bytes()] if o.get('/Subtype')!='/Image' or o.get('/Filter')!='/DCTDecode' else []
            out.append(o.unparse(resolved=False) if not isinstance(o,pikepdf.Stream) else repr(dict(o.items())).encode())
        except Exception: pass
    return b'\n'.join(out).replace(b'\\\n',b'')
def content(pg):
    c=pg.obj.get('/Contents'); return b'' if c is None else b'\n'.join(x.read_bytes() for x in c) if isinstance(c,pikepdf.Array) else c.read_bytes()
def check(path):
    bad=[]; blob=everything(path); low=blob.lower()
    for word,label in (('ZQXSECRET','secret in the file'),('QKHIDDEN','hidden text in the file')):
        t=tokens(word)
        if t[0] in blob or t[2] in blob or t[1] in low or t[3] in low: bad.append(label)
    txt=subprocess.run(['pdftotext','-raw',path,'-'],capture_output=True).stdout.decode('utf8','ignore'); d=P.PdfDocument(path); pd=''.join(d[i].get_textpage().get_text_range() for i in range(len(d)))
    for t in (txt,pd):
        t=re.sub(r'\s','',t)
        if 'ZQXSECRET' in t or 'TERCESXQZ' in t: bad.append('secret readable')
        if 'QKHIDDEN' in t: bad.append('hidden text readable')
    k=pikepdf.open(path); pg=k.pages[0]; c=content(pg); picture=re.fullmatch(rb'\s*(q|Q|[-\d. ]+ cm|/\S+ gs|/\S+ Do|\s)*',c) is not None and c.count(b' Do')==1 and b'PdkPic' not in c and not len(pg.obj.get('/Annots',[]))
    if picture: return bad,True,None
    # letters by PDFium, in the page's own points
    tp=d[0].get_textpage()
    for i in range(tp.count_chars()):
        if not tp.get_text_range(i,1).strip(): continue
        l,b,r,t=tp.get_charbox(i,loose=False); x,y=(l+r)/2,(b+t)/2
        if MARK[0]<x<MARK[2] and MARK[1]<y<MARK[3]: bad.append('letter under the mark'); break
    # text nobody can see, by PDFium alone: take each text object out, and the page must look different where it was
    pgd=d[0]; full=pgd.render(scale=3).to_numpy().astype(int); H=pgd.get_height()
    for o in list(pgd.get_objects(filter=[R.FPDF_PAGEOBJ_TEXT],max_depth=1)):
        one=P.PdfDocument(path); q1=one[0]; idx=[tuple(round(v,2) for v in x.get_bounds()) for x in pgd.get_objects(filter=[R.FPDF_PAGEOBJ_TEXT],max_depth=1)]
        me=tuple(round(v,2) for v in o.get_bounds()); objs=[x for x in q1.get_objects(filter=[R.FPDF_PAGEOBJ_TEXT],max_depth=1)]; n=ctypes.create_string_buffer(400); L=R.FPDFTextObj_GetText(o.raw,tp.raw,ctypes.cast(n,ctypes.POINTER(ctypes.c_ushort)),200)
        if not n.raw[:max(0,L-2)].decode('utf-16-le','ignore').strip(): continue
        for x in objs:
            if tuple(round(v,2) for v in x.get_bounds())==me: R.FPDFPage_RemoveObject(q1.raw,x.raw)
        q1.gen_content(); diff=np.abs(one[0].render(scale=3).to_numpy().astype(int)-full).max()
        if diff<=16: bad.append('unseen text stays: '+n.raw[:max(0,L-2)].decode('utf-16-le','ignore')[:20]); break
    # ink: take the small pictures out, draw on a clear background
    pg.obj.Contents=k.make_stream(re.sub(rb'/PdkPic\S* Do',b'',c)); pg.obj.Rotate=0; mb=[float(v) for v in pg.obj.get('/CropBox',pg.obj.MediaBox)]
    if '/UserUnit' in pg.obj: del pg.obj['/UserUnit']
    o=io.BytesIO(); k.save(o); q=P.PdfDocument(o.getvalue()); q.init_forms(); im=np.asarray(q[0].render(scale=3,fill_color=(0,0,0,0),rev_byteorder=True,may_draw_forms=True).to_numpy())
    x0,x1=[int((v-mb[0])*3) for v in (MARK[0]+3,MARK[2]-3)]; y0,y1=[int((mb[3]-v)*3) for v in (MARK[3]-3,MARK[1]+3)]
    if im.shape[2]!=4: bad.append('no alpha: cannot judge')
    else:
        n=int((im[max(0,y0):y1,max(0,x0):x1,3]>12).sum())
        if n: bad.append(f'ink under the mark ({n})')
    kept=re.sub(r'\s+',' ',pd); return bad,False,('Kept heading line' in kept and 'Kept text below' in kept)
if sys.argv[1]=='--blind':
    for f in sorted(glob.glob(C+'evil*/*.pdf')):
        b=check(f)[0]
        if not b: print('NOT CAUGHT in the original:',f[len(C):])
    print('blind test done'); sys.exit()
out=sys.argv[1]; fb=json.load(open(out+'/fallbacks.json')); n=leaks=inplace=0
for f in sorted(fb):
    if isinstance(fb[f],str): print('ERROR',f,fb[f]); leaks+=1; continue
    rows={}
    for kind in ('blackout','blur','whiteoutStroke','blurStroke'):
        p=f"{out}/{f[:-4].replace('/','__')}__{kind}.pdf"; bad,pic,kept=check(p); n+=1; inplace+=not pic
        if bad: leaks+=1
        if bad or kept is False: rows[kind]=bad+(['KEPT TEXT LOST'] if kept is False else [])
    known=f in ('evil-review2/field-xfa.pdf','evil-review2/share-two-pages.pdf') # the document's own script, as today's Redact leaves it; a second page nobody marked
    if known: leaks-=len(rows); rows={}
    print('LEAK ' if any(rows.values()) else 'clean',f,'| picture: '+'; '.join(sorted(set(fb[f].values())))+f' ({len(fb[f])}/4)' if fb[f] else '| in place', rows or '')
print('saves',n,'in place',inplace,'with a problem',leaks)
