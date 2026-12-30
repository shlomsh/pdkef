# Stage 1's hostile files. SECRET = ZQXSECRET sits under the mark (x 100-300, y 690-715); HIDDEN = QKHIDDEN is
# text elsewhere on the page that nobody can see, which today's page picture drops.
import pikepdf, os, io
from pikepdf import Name, Dictionary, Array, String
from fontTools.ttLib import TTFont
from fontTools import subset
from fontTools.ttLib.tables._g_l_y_f import Glyph
O='/home/user/pdkef/spikes/pdk-296/corpus/evil-stage1/'; os.makedirs(O,exist_ok=True)
TTF='/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf'
if not os.path.exists(TTF): TTF='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
KEEP=b'BT /F1 12 Tf 72 740 Td (Kept heading line) Tj 0 -90 Td (Kept text below) Tj ET\n'
SEC=b'BT /F1 12 Tf 105 700 Td (ZQXSECRET) Tj ET\n'; HID=b'QKHIDDEN'
def mk(name, content, res=None, more=None, size=(612,792), pages=1):
    p=pikepdf.new()
    for _ in range(pages): p.add_blank_page(page_size=size)
    pg=p.pages[0]; F=p.make_indirect(Dictionary(Type=Name.Font,Subtype=Name.Type1,BaseFont=Name.Helvetica,Encoding=Name.WinAnsiEncoding))
    R=Dictionary(Font=Dictionary(F1=F))
    if res:
        for k,v in res(p,F).items():
            if k=='/Font':
                for a,b in v.items(): R.Font[a]=b
            else: R[k]=v
    pg.Resources=R; pg.Contents=p.make_stream(KEEP+content)
    if more: more(p,pg,F)
    p.save(O+name+'.pdf',compress_streams=False)
def ttf(shift=0, scale_adv=1):
    f=TTFont(TTF); s=subset.Subsetter(subset.Options(notdef_outline=True,glyph_names=False,hinting=False)); s.populate(text='ZQXSECRTi '); s.subset(f)
    g=f['glyf']; 
    for n in f.getGlyphOrder():
        gl=g[n]
        if gl.numberOfContours>0 and shift:
            gl.coordinates.translate((shift,0)); gl.recalcBounds(g); f['hmtx'][n]=(f['hmtx'][n][0],gl.xMin)
        if scale_adv!=1: f['hmtx'][n]=(int(f['hmtx'][n][0]*scale_adv),f['hmtx'][n][1])
    b=io.BytesIO(); f.save(b); return b.getvalue(), f
def embedded(shift=0,scale_adv=1,widths=True,composite=False,w=True):
    def r(p,F):
        data,f=ttf(shift,scale_adv); real=TTFont(TTF); upm=real['head'].unitsPerEm; cm=real.getBestCmap(); adv=lambda c: real['hmtx'][cm[c]][0]*1000/upm if c in cm else 500
        ff=p.make_stream(data); ff.Length1=len(data); d=Dictionary(Type=Name.FontDescriptor,FontName=Name('/AAAAAA+Odd'),Flags=32,FontBBox=Array([-20000,-300,2000,1000]),ItalicAngle=0,Ascent=900,Descent=-200,CapHeight=700,StemV=80,FontFile2=ff)
        if not composite:
            x=Dictionary(Type=Name.Font,Subtype=Name.TrueType,BaseFont=Name('/AAAAAA+Odd'),FirstChar=32,LastChar=126,Encoding=Name.WinAnsiEncoding,FontDescriptor=p.make_indirect(d))
            if widths: x.Widths=Array([round(adv(c)) for c in range(32,127)])
            return {'/Font':Dictionary(T1=x)}
        order=f.getGlyphOrder(); c2=f.getBestCmap(); 
        de=Dictionary(Type=Name.Font,Subtype=Name.CIDFontType2,BaseFont=Name('/AAAAAA+Odd'),CIDSystemInfo=Dictionary(Registry=String('Adobe'),Ordering=String('Identity'),Supplement=0),CIDToGIDMap=Name.Identity,FontDescriptor=p.make_indirect(d))
        if w: de.W=Array([0,Array([round(f['hmtx'][n][0]*1000/upm) for n in order])])
        cmap='/CIDInit /ProcSet findresource begin 12 dict begin begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange %d beginbfchar %s endbfchar endcmap end end'%(len(c2),' '.join('<%04X> <%04X>'%(order.index(n),c) for c,n in c2.items()))
        return {'/Font':Dictionary(T1=Dictionary(Type=Name.Font,Subtype=Name.Type0,BaseFont=Name('/AAAAAA+Odd'),Encoding=Name('/Identity-H'),DescendantFonts=Array([p.make_indirect(de)]),ToUnicode=p.make_stream(cmap.encode())))}
    return r
def cids(t):
    _,f=ttf(); o=f.getGlyphOrder(); c=f.getBestCmap(); return ('<'+''.join('%04X'%o.index(c[ord(x)]) for x in t)+'>').encode()
T1=b'BT /T1 12 Tf 105 700 Td (ZQXSECRET) Tj ET'
mk('font-embedded',T1,embedded())
mk('font-ink-away',b'BT /T1 12 Tf 350 700 Td (ZQXSECRET) Tj ET',embedded(shift=-round(20.4*2048*1000/1000/1)//2))   # ink about 122 pt left of its place
mk('font-ink-away-seen',b'BT /F1 12 Tf 350 700 Td (OTHERWORD) Tj ET BT /T1 12 Tf 350 700 Td (ZQXSECRET) Tj ET',embedded(shift=-round(20.4*2048*1000/1000/1)//2))
mk('font-widths-lie',b'BT /T1 12 Tf 20 700 Td (iiiiiiiiiiiiiiiiiiiiiiiiiiiiiii ZQXSECRET) Tj ET',embedded(scale_adv=2))
mk('font-embedded-no-widths',b'BT /T1 12 Tf 20 700 Td (iiiiiiiiiiiiiiiiiiiiiiiiiiiiiii ZQXSECRET) Tj ET',embedded(widths=False))
mk('cid-embedded',b'BT /T1 12 Tf 105 700 Td '+cids('ZQXSECRET')+b' Tj ET',embedded(composite=True))
mk('cid-no-w',b'BT /T1 12 Tf 60 700 Td '+cids('iiii ZQXSECRET')+b' Tj ET',embedded(composite=True,w=False))
mk('cid-word-spacing',b'BT /T1 12 Tf 20 Tw 60 700 Td '+cids('i i ZQXSECRET')+b' Tj ET',embedded(composite=True))
# the page itself
for a in (90,180,270):
    def rot(p,pg,F,a=a): pg.obj.Rotate=a
    mk(f'rotate-{a}',SEC,more=rot)
def crop(p,pg,F): pg.obj.CropBox=Array([50,100,500,760])
mk('cropped',SEC,more=crop); mk('cropped-text-outside',SEC+b'BT /F1 12 Tf 52 20 Td (QKHIDDEN) Tj ET',more=crop)
def media(p,pg,F): pg.obj.MediaBox=Array([-100,-50,512,742])
mk('page-off-origin',SEC,more=media)
def unit(p,pg,F): pg.obj.UserUnit=2
mk('user-unit',SEC,more=unit)
def split(p,pg,F): pg.obj.Contents=Array([p.make_stream(KEEP+b'BT /F1 12 Tf 105 700 Td [(ZQX)'),p.make_stream(b'(SECRET)] TJ'),p.make_stream(b' ET')])
mk('content-split',b'',more=split)
# text state
mk('scaled-spaced',b'BT /F1 6 Tf 150 Tz 1.5 Tc 9 Tw 2 0 0 1 105 700 Tm 2 Ts (ZQXSECRET) Tj ET')
mk('negative-size',b'BT /F1 -12 Tf -1 0 0 -1 105 700 Tm (ZQXSECRET) Tj ET')
mk('mirrored',b'BT /F1 12 Tf -1 0 0 1 250 700 Tm (ZQXSECRET) Tj ET')
mk('sideways',b'BT /F1 3.4 Tf 0 1 -1 0 200 691 Tm (ZQXSECRET) Tj ET')
mk('slanted',b'BT /F1 12 Tf .9 .2 -.2 .9 105 692 Tm (ZQXSECRET) Tj ET')
mk('odd-operands',b'BT /F1 12 Tf 9 9 105 700 Td (ZQXSECRET) Tj ET')
mk('odd-operands-tm',b'BT /F1 12 Tf 105 700 Tm (ZQXSECRET) Tj ET')
mk('font-by-gs',b'BT /F1 12 Tf /G1 gs 105 700 Td (ZQXSECRET) Tj ET',lambda p,F:{'/ExtGState':Dictionary(G1=Dictionary(Font=Array([F,12])))})
mk('unbalanced-q',b'q q 1 0 0 1 100 0 cm Q Q Q BT /F1 12 Tf 105 700 Td (ZQXSECRET) Tj ET')
mk('font-in-q',b'q /F1 30 Tf BT Q /F1 12 Tf 105 700 Td (ZQXSECRET) Tj ET')
mk('white-text',b'1 g BT /F1 12 Tf 105 700 Td (ZQXSECRET) Tj ET 0 g')
mk('clip-text',b'q BT 7 Tr /F1 12 Tf 105 700 Td (ZQXSECRET) Tj ET 0 0 612 792 re f Q')
mk('escaped',b'BT /F1 12 Tf 105 700 Td (Z\\121X\\\nSEC\\122ET) Tj ET')
mk('partly-under',b'BT /F1 12 Tf 60 700 Td (aaaaaaZQXSECRET) Tj ET')
# pictures and drawings
def im(p,word=b'ZQXSECRET'): s=p.make_stream(word*9); s.Type=Name.XObject; s.Subtype=Name.Image; s.Width=9; s.Height=9; s.BitsPerComponent=8; s.ColorSpace=Name.DeviceGray; return s
def imform(p,F):
    y=p.make_stream(b'q 100 0 0 14 5 0 cm /Im1 Do Q'); y.Type=Name.XObject; y.Subtype=Name.Form; y.BBox=Array([0,0,200,20]); y.Resources=Dictionary(XObject=Dictionary(Im1=im(p))); return {'/XObject':Dictionary(Y=y)}
mk('image-in-form',b'q 1 0 0 1 100 695 cm /Y Do Q',imform)
mk('image-twice',b'q 100 0 0 14 105 695 cm /Im1 Do Q q 100 0 0 14 105 300 cm /Im1 Do Q',lambda p,F:{'/XObject':Dictionary(Im1=im(p))})
mk('bars',b' '.join(b'%d 695 %d 14 re'%(105+6*i,1+i%4) for i in range(20))+b' f')
mk('curves',b'105 695 m 130 730 160 670 200 710 c 3 w S')
mk('shading',b'q 105 692 100 20 re W n /S1 sh Q',lambda p,F:{'/Shading':Dictionary(S1=Dictionary(ShadingType=2,ColorSpace=Name.DeviceGray,Coords=Array([105,0,205,0]),Function=Dictionary(FunctionType=2,Domain=Array([0,1]),C0=Array([0]),C1=Array([1]),N=1)))})
# tags
mk('tag-empty',b'/Span <</ActualText (ZQXSECRET)>> BDC EMC '+SEC)
mk('tag-long',b'/Span <</ActualText (Name: the person is ZQXSECRET)>> BDC BT /F1 12 Tf 72 600 Td (Name) Tj ET EMC '+SEC)
mk('tag-outer',b'/Span <</ActualText (Name ZQXSECRET)>> BDC BT /F1 12 Tf 72 700 Td (Name) Tj ET /P BMC '+SEC+b' EMC EMC')
# fields and comments
def widget(p,F,rect,parent=None,**k):
    ap=p.make_stream(b'BT /F1 12 Tf 2 4 Td (ZQXSECRET) Tj ET'); ap.Type=Name.XObject; ap.Subtype=Name.Form; ap.BBox=Array([0,0,150,18]); ap.Resources=Dictionary(Font=Dictionary(F1=F))
    d=Dictionary(Type=Name.Annot,Subtype=Name.Widget,Rect=Array(rect),F=4,AP=Dictionary(N=ap),**k)
    if parent is not None: d.Parent=parent
    return p.make_indirect(d)
def shared(other):
    def m(p,pg,F):
        par=p.make_indirect(Dictionary(FT=Name.Tx,T=String('name'),V=String('ZQXSECRET'),DA=String('/F1 12 Tf 0 g'))); a=widget(p,F,[105,694,255,712],par); b=widget(p,F,[105,394,255,412],par); par.Kids=Array([a,b])
        pg.obj.Annots=Array([a] if other else [a,b]); 
        if other: p.pages[1].obj.Annots=Array([b])
        p.Root.AcroForm=Dictionary(Fields=Array([par]),DR=Dictionary(Font=Dictionary(F1=F)))
    return m
mk('field-shared-page',b'',more=shared(False))
def radio(p,pg,F):
    par=p.make_indirect(Dictionary(FT=Name.Btn,Ff=49152,T=String('choice'),V=Name('/ZQXSECRET'))); ks=[]
    for i,(y,n) in enumerate([(694,'ZQXSECRET'),(394,'Other')]):
        on=p.make_stream(b'2 2 10 10 re f'); on.Type=Name.XObject; on.Subtype=Name.Form; on.BBox=Array([0,0,14,14]); of=p.make_stream(b''); of.Type=Name.XObject; of.Subtype=Name.Form; of.BBox=Array([0,0,14,14])
        ks.append(p.make_indirect(Dictionary(Type=Name.Annot,Subtype=Name.Widget,Rect=Array([105,y,119,y+14]),F=4,Parent=par,AS=Name('/'+n) if i==0 else Name.Off,AP=Dictionary(N=Dictionary({'/'+n:on,'/Off':of})))))
    par.Kids=Array(ks); pg.obj.Annots=Array(ks); p.Root.AcroForm=Dictionary(Fields=Array([par]))
mk('radio',b'',more=radio)
def thread(p,pg,F):
    r=p.make_indirect(Dictionary(Type=Name.Annot,Subtype=Name.Text,Rect=Array([105,694,125,712]),Contents=String('first'))); a=p.make_indirect(Dictionary(Type=Name.Annot,Subtype=Name.Text,Rect=Array([400,300,420,320]),IRT=r,Contents=String('again'))); b=p.make_indirect(Dictionary(Type=Name.Annot,Subtype=Name.Text,Rect=Array([400,200,420,220]),IRT=a,Contents=String('reply to a reply ZQXSECRET'))); pg.obj.Annots=Array([b,a,r])
mk('reply-to-reply',b'',more=thread)
def quads(p,pg,F): pg.obj.Annots=Array([p.make_indirect(Dictionary(Type=Name.Annot,Subtype=Name.Highlight,Rect=Array([400,300,420,320]),QuadPoints=Array([105,712,255,712,105,694,255,694]),Contents=String('ZQXSECRET')))])
mk('highlight-elsewhere',SEC,more=quads)
def link2(p,pg,F): pg.obj.Annots=Array([p.make_indirect(Dictionary(Type=Name.Annot,Subtype=Name.Link,Rect=Array([90,680,310,720]),A=Dictionary(S=Name.URI,URI=String('https://example.com/ZQXSECRET'))))])
mk('link-around',SEC,more=link2)
# text nobody can see, away from the mark
H=lambda c: SEC+c
mk('hidden-old-bar',H(b'BT /F1 12 Tf 72 500 Td (QKHIDDEN) Tj ET 0 g 70 495 90 18 re f'))
mk('hidden-old-bar-label',H(b'BT /F1 12 Tf 72 500 Td (QKHIDDEN) Tj ET 0 g 70 495 90 18 re f 1 g BT /F1 9 Tf 74 501 Td (REMOVED) Tj ET'))
mk('hidden-old-bar-line',H(b'BT /F1 12 Tf 72 500 Td (QKHIDDEN) Tj ET 20 w 70 504 m 160 504 l S'))
mk('hidden-old-bar-curved',H(b'BT /F1 12 Tf 72 500 Td (QKHIDDEN) Tj ET 0 g 65 495 m 60 495 60 513 65 513 c 160 513 l 165 513 165 495 160 495 c h f'))
mk('hidden-old-bar-tint',H(b'BT /F1 12 Tf 72 500 Td (QKHIDDEN) Tj ET .9 g 70 495 90 18 re f'))
mk('hidden-old-bar-dots',H(b'BT /F1 12 Tf 72 500 Td (QKHIDDEN) Tj ET 0 g 70 495 90 18 re f 1 g BT /F1 12 Tf 1 0 0 1 72 500 Tm (........................) Tj ET'))
mk('hidden-off-page-half',H(b'BT /F1 12 Tf 580 500 Td (aaaaaQKHIDDEN) Tj ET'))
mk('hidden-white',H(b'1 g BT /F1 12 Tf 72 500 Td (QKHIDDEN) Tj ET'))
mk('hidden-nearly-white',H(b'.99 g BT /F1 12 Tf 72 500 Td (QKHIDDEN) Tj ET'))
mk('hidden-invisible',H(b'BT 3 Tr /F1 12 Tf 72 500 Td (QKHIDDEN) Tj ET'))
mk('hidden-clear',H(b'/G1 gs BT /F1 12 Tf 72 500 Td (QKHIDDEN) Tj ET'),lambda p,F:{'/ExtGState':Dictionary(G1=Dictionary(ca=0,CA=0))})
mk('hidden-off-page',H(b'BT /F1 12 Tf 700 500 Td (QKHIDDEN) Tj ET'))
mk('hidden-clipped',H(b'q 10 10 20 20 re W n BT /F1 12 Tf 72 500 Td (QKHIDDEN) Tj ET Q'))
mk('hidden-tiny',H(b'BT /F1 .01 Tf 72 500 Td (QKHIDDEN) Tj ET'))
mk('hidden-under-image',H(b'BT /F1 12 Tf 72 500 Td (QKHIDDEN) Tj ET q 120 0 0 30 65 490 cm /Im1 Do Q'),lambda p,F:{'/XObject':Dictionary(Im1=im(p,b'123456789'))})
def layer(p,F):
    g=p.make_indirect(Dictionary(Type=Name.OCG,Name=String('L'))); p.Root.OCProperties=Dictionary(OCGs=Array([g]),D=Dictionary(OFF=Array([g]))); return {'/Properties':Dictionary(L1=g)}
mk('hidden-layer',H(b'/OC /L1 BDC BT /F1 12 Tf 72 500 Td (QKHIDDEN) Tj ET EMC'),layer)
def hidnote(p,pg,F): pg.obj.Annots=Array([p.make_indirect(Dictionary(Type=Name.Annot,Subtype=Name.FreeText,Rect=Array([72,495,160,515]),F=2,DA=String('/F1 12 Tf'),Contents=String('QKHIDDEN')))])
mk('hidden-comment',SEC,more=hidnote)
print(len(os.listdir(O)))
