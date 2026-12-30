# Hand-made PDFs, each hiding SECRET-ish content under one known mark (x 100-300, y 690-715 on a 612x792 page)
import pikepdf, os
from pikepdf import Name, Dictionary, Array, Stream, String
O='/home/user/pdkef/spikes/pdk-296/corpus/evil/'; os.makedirs(O,exist_ok=True)
def mk(name, content, res=None, page=None, more=None):
    p=pikepdf.new(); p.add_blank_page(page_size=(612,792)); pg=p.pages[0]
    F=p.make_indirect(Dictionary(Type=Name.Font,Subtype=Name.Type1,BaseFont=Name.Helvetica,Encoding=Name.WinAnsiEncoding))
    R=Dictionary(Font=Dictionary(F1=F)); 
    if res: 
        for k,v in res(p,F).items(): R[k]=v
    pg.Resources=R; keep=b'BT /F1 12 Tf 72 740 Td (Kept heading line) Tj 0 -90 Td (Kept text below) Tj ET\n'
    pg.Contents=p.make_stream(keep+content)
    if more: more(p,pg,F)
    p.save(O+name+'.pdf',compress_streams=False)
S=b'ZQXSECRET'
xs=[105,113,121,130,138,146,155,163,170]
mk('per-letter-placed', b'BT /F1 12 Tf '+b' '.join(b'1 0 0 1 %d.137 700 Tm (%c) Tj'%(x,c) for x,c in zip(xs,S))+b' ET')
mk('per-letter-cm-clip', b'\n'.join(b'q %d.137 695 9 14 re W n 1 0 0 1 %d.137 700 cm BT /F1 12 Tf (%c) Tj ET Q'%(x,x,c) for x,c in zip(xs,S)))
mk('actualtext', b'/Span <</ActualText (ZQXSECRET) /Alt (ZQXSECRET)>> BDC BT /F1 12 Tf 105 700 Td (ZQXSECRET) Tj ET EMC')
mk('named-props', b'/Span /P1 BDC BT /F1 12 Tf 105 700 Td (ZQXSECRET) Tj ET EMC', lambda p,F:{'/Properties':Dictionary(P1=Dictionary(ActualText=String('ZQXSECRET')))})
mk('invisible-ocr', b'BT 3 Tr /F1 12 Tf 105 700 Td (ZQXSECRET) Tj ET')
mk('drawn-twice', b'BT /F1 12 Tf 105 700 Td (ZQXSECRET) Tj ET BT /F1 12 Tf 105.2 700 Td (ZQXSECRET) Tj ET')
mk('covered-by-old-bar', b'BT /F1 12 Tf 105 700 Td (ZQXSECRET) Tj ET 0 g 100 690 200 25 re f')
def form(p,F): 
    x=p.make_stream(b'BT /F1 12 Tf 5 5 Td (ZQXSECRET) Tj ET'); x.Type=Name.XObject; x.Subtype=Name.Form; x.BBox=Array([0,0,200,20]); x.Resources=Dictionary(Font=Dictionary(F1=F)); x.PieceInfo=Dictionary(App=Dictionary(Private=String('ZQXSECRET')))
    y=p.make_stream(b'q 1 0 0 1 0 0 cm /X Do Q'); y.Type=Name.XObject; y.Subtype=Name.Form; y.BBox=Array([0,0,200,20]); y.Resources=Dictionary(XObject=Dictionary(X=x)); return {'/XObject':Dictionary(Y=y)}
mk('nested-form', b'q 1 0 0 1 100 695 cm /Y Do Q', form)
def pat(p,F):
    s=p.make_stream(b'BT /F1 12 Tf 5 5 Td (ZQXSECRET) Tj ET'); s.Type=Name.Pattern; s.PatternType=1; s.PaintType=1; s.TilingType=1; s.BBox=Array([0,0,200,25]); s.XStep=200; s.YStep=25; s.Matrix=Array([1,0,0,1,100,690]); s.Resources=Dictionary(Font=Dictionary(F1=F)); return {'/Pattern':Dictionary(P1=s)}
mk('pattern-text', b'/Pattern cs /P1 scn 100 690 200 25 re f', pat)
mk('pattern-text-wide', b'/Pattern cs /P1 scn 50 600 500 180 re f', pat)
def sm(p,F):
    x=p.make_stream(b'1 g BT /F1 12 Tf 105 700 Td (ZQXSECRET) Tj ET'); x.Type=Name.XObject; x.Subtype=Name.Form; x.BBox=Array([0,0,612,792]); x.Group=Dictionary(S=Name.Transparency,CS=Name.DeviceGray); x.Resources=Dictionary(Font=Dictionary(F1=F))
    return {'/ExtGState':Dictionary(G1=Dictionary(SMask=Dictionary(S=Name.Luminosity,G=p.make_indirect(x))))}
mk('soft-mask-text', b'/G1 gs 0 g 0 0 612 792 re f', sm)
def annots(kind):
    def f(p,pg,F):
        ap=p.make_stream(b'BT /F1 12 Tf 2 4 Td (ZQXSECRET) Tj ET'); ap.Type=Name.XObject; ap.Subtype=Name.Form; ap.BBox=Array([0,0,150,18]); ap.Resources=Dictionary(Font=Dictionary(F1=F))
        a=dict(Type=Name.Annot,Rect=Array([105,694,255,712]),F=4)
        if kind=='widget': a.update(Subtype=Name.Widget,FT=Name.Tx,T=String('f1'),V=String('ZQXSECRET'),DV=String('ZQXSECRET'),DA=String('/F1 12 Tf 0 g'),AP=Dictionary(N=ap))
        if kind=='link': a.update(Subtype=Name.Link,A=Dictionary(S=Name.URI,URI=String('https://example.com/ZQXSECRET')))
        if kind=='note': a.update(Subtype=Name.FreeText,Contents=String('ZQXSECRET'),DA=String('/F1 12 Tf'),AP=Dictionary(N=ap))
        r=p.make_indirect(Dictionary(**a)); l=[r]
        if kind=='note':
            pop=p.make_indirect(Dictionary(Type=Name.Annot,Subtype=Name.Popup,Rect=Array([400,400,500,450]),Parent=r)); r.Popup=pop; rep=p.make_indirect(Dictionary(Type=Name.Annot,Subtype=Name.Text,Rect=Array([400,300,420,320]),IRT=r,Contents=String('a reply elsewhere'))); l+=[pop,rep]
        pg.obj.Annots=Array(l)
        if kind=='widget': p.Root.AcroForm=Dictionary(Fields=Array([r]),DR=Dictionary(Font=Dictionary(F1=F)))
    return f
for k in ['widget','link','note']: mk('annot-'+k, b'', more=annots(k))
def tree(p,pg,F):
    e=p.make_indirect(Dictionary(Type=Name.StructElem,S=Name.Span,Alt=String('ZQXSECRET'),ActualText=String('ZQXSECRET'),K=0,Pg=pg.obj)); p.Root.StructTreeRoot=Dictionary(Type=Name.StructTreeRoot,K=Array([e])); p.Root.MarkInfo=Dictionary(Marked=True)
mk('structure-tree', b'/Span <</MCID 0>> BDC BT /F1 12 Tf 105 700 Td (ZQXSECRET) Tj ET EMC', more=tree)
mk('outlined-letters', b'105 700 m 115 700 l 105 710 l 115 710 l S 120 700 m 125 712 130 712 135 700 c 7 w S 1 w 140 700 5 9.137 re f')
mk('type3', b'BT /T3 12 Tf 105 700 Td (AB) Tj ET', lambda p,F:{'/Font':Dictionary(F1=F,T3=Dictionary(Type=Name.Font,Subtype=Name.Type3,FontBBox=Array([0,0,600,700]),FontMatrix=Array([.001,0,0,.001,0,0]),FirstChar=65,LastChar=66,Widths=Array([600,600]),Encoding=Dictionary(Differences=Array([65,Name.a,Name.b])),CharProcs=Dictionary(a=p.make_stream(b'600 0 d0 50 0 500 650 re f % ZQXSECRET'),b=p.make_stream(b'600 0 d0 50 0 500 650 re f'))))})
mk('inline-image', b'q 100 0 0 14 105 695 cm BI /W 9 /H 1 /BPC 8 /CS /G ID ZQXSECRET EI Q')
mk('comment-in-content', b'% ZQXSECRET\nBT /F1 12 Tf 105 700 Td (ZQXSECRET) Tj ET')
mk('split-tj-quote', b'BT /F1 12 Tf 14 TL 105 714 Td (ZQXSECRET) \' ET')
print(len(os.listdir(O)))
