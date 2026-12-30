import pikepdf, os
from pikepdf import Name, Dictionary, Array, Stream, String
O='/tmp/fable/in/'
def mk(name, content, res=None, more=None, keep=True):
    p=pikepdf.new(); p.add_blank_page(page_size=(612,792)); pg=p.pages[0]
    F=p.make_indirect(Dictionary(Type=Name.Font,Subtype=Name.Type1,BaseFont=Name.Helvetica,Encoding=Name.WinAnsiEncoding))
    R=Dictionary(Font=Dictionary(F1=F))
    if res:
        for k,v in res(p,F).items():
            if k=='/Font':
                for a,b in v.items(): R.Font[a]=b
            else: R[k]=v
    pg.Resources=R; k=b'BT /F1 12 Tf 72 740 Td (Kept heading line) Tj 0 -90 Td (Kept text below) Tj ET\n' if keep else b''
    pg.Contents=p.make_stream(k+content)
    if more: more(p,pg,F)
    p.save(O+name+'.pdf',compress_streams=False)
# 1 non-embedded font without /Widths: engine assumes 500/em, readers use the real font
nw=lambda p,F:{'/Font':Dictionary(F2=Dictionary(Type=Name.Font,Subtype=Name.TrueType,BaseFont=Name.Verdana,Encoding=Name.WinAnsiEncoding))}
mk('nowidths', b'BT /F2 10 Tf 20 700 Td ('+b'i'*60+b' ZQXSECRET) Tj ET', nw)
nw2=lambda p,F:{'/Font':Dictionary(F2=Dictionary(Type=Name.Font,Subtype=Name.TrueType,BaseFont=Name.ArialMT,Encoding=Name.WinAnsiEncoding))}
mk('nowidths-arial', b'BT /F2 10 Tf 20 700 Td ('+b'i'*60+b' ZQXSECRET) Tj ET', nw2)
# 2 Type3 glyphs drawn away from their origin: origin right of the mark, ink under it
def t3(p,F):
    names='Z Q X S E C R T'.split(); cp=Dictionary()
    for i,n in enumerate(names): cp['/'+n]=p.make_stream(b'600 0 d0 -16000 %d 400 %d re f'%(0, 300+50*i))
    return {'/Font':Dictionary(T3=Dictionary(Type=Name.Font,Subtype=Name.Type3,FontBBox=Array([-20000,0,600,800]),FontMatrix=Array([.001,0,0,.001,0,0]),FirstChar=65,LastChar=90,Widths=Array([600]*26),Encoding=Dictionary(Type=Name.Encoding,Differences=Array([65]+[Name('/'+chr(c)) for c in range(65,91)])),CharProcs=cp))}
mk('t3-offset', b'BT /T3 12 Tf 310 700 Td (ZQXSECRET) Tj ET', t3)
# 3 ActualText on a drawn bar (barcode-like) that the mark covers
mk('actualtext-bars', b'/Span <</ActualText (ZQXSECRET)>> BDC 0 g 110 695 3 14 re f 116 695 1 14 re f 120 695 4 14 re f EMC')
mk('actualtext-bars-part', b'/Span <</ActualText (ZQXSECRET)>> BDC 0 g 90 695 30 14 re f EMC')
# 4 field value held by a parent field, widget under the mark; plus XFA
def fld(p,pg,F):
    ap=p.make_stream(b'BT /F1 12 Tf 2 4 Td (ZQXSECRET) Tj ET'); ap.Type=Name.XObject; ap.Subtype=Name.Form; ap.BBox=Array([0,0,150,18]); ap.Resources=Dictionary(Font=Dictionary(F1=F))
    par=p.make_indirect(Dictionary(FT=Name.Tx,T=String('name'),V=String('ZQXSECRET'),DA=String('/F1 12 Tf 0 g')))
    w=p.make_indirect(Dictionary(Type=Name.Annot,Subtype=Name.Widget,Rect=Array([105,694,255,712]),F=4,Parent=par,AP=Dictionary(N=ap),P=pg.obj)); par.Kids=Array([w])
    pg.obj.Annots=Array([w]); x=p.make_stream(b'<xfa:datasets><name>ZQXSECRET</name></xfa:datasets>')
    p.Root.AcroForm=Dictionary(Fields=Array([par]),DR=Dictionary(Font=Dictionary(F1=F)),XFA=x)
mk('field-parent', b'', more=fld)
# 5 image under the mark, raw bytes recognisable
def img(p,F):
    s=p.make_stream(b'ZQXSECRET'*9); s.Type=Name.XObject; s.Subtype=Name.Image; s.Width=9; s.Height=9; s.BitsPerComponent=8; s.ColorSpace=Name.DeviceGray; return {'/XObject':Dictionary(Im1=s)}
mk('image', b'q 100 0 0 14 105 695 cm /Im1 Do Q', img)
# 6 tall letters: only the top of the ink is under the mark
mk('tall', b'BT /F1 100 Tf 105 617 Td (ZQXSECRET) Tj ET')
# 7 utf16 actualtext + popup/reply of a covered note
mk('utf16-named', b'/Span /P1 BDC BT /F1 12 Tf 105 700 Td (ZQXSECRET) Tj ET EMC', lambda p,F:{'/Properties':Dictionary(P1=Dictionary(ActualText=String('ZQXSECRET\u00e9\u05d0')))})
def reply(p,pg,F):
    r=p.make_indirect(Dictionary(Type=Name.Annot,Subtype=Name.Highlight,Rect=Array([105,694,255,712]),QuadPoints=Array([105,712,255,712,105,694,255,694]),Contents=String('x')))
    rep=p.make_indirect(Dictionary(Type=Name.Annot,Subtype=Name.Text,Rect=Array([400,300,420,320]),IRT=r,Contents=String('reply quoting ZQXSECRET'))); pg.obj.Annots=Array([r,rep])
mk('reply', b'BT /F1 12 Tf 105 700 Td (ZQXSECRET) Tj ET', more=reply)
# 8 outline text made of axis lines, plus a diagonal-free vector word inside a form
mk('lines', b'2 w 110 695 m 110 710 l 120 710 l S 130 695 m 130 710 l S 0.5 w 140 695 m 140 716 l 150 716 l S')
print(os.listdir(O))
