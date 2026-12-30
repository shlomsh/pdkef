import pikepdf, os, io, sys
from pikepdf import Name, Dictionary, Array, String
O='/tmp/fable2/in/'
KEEP=b'BT /F1 12 Tf 72 740 Td (Kept heading line) Tj 0 -90 Td (Kept text below) Tj ET\n'
SEC=b'BT /F1 12 Tf 105 700 Td (ZQXSECRET) Tj ET\n'
def mk(name, content, res=None, more=None, pages=1):
    p=pikepdf.new()
    for _ in range(pages): p.add_blank_page(page_size=(612,792))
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
HT=b'BT /F1 12 Tf 72 500 Td (QKHIDDEN 12345) Tj ET\n'
# 1 old black bar hugging the ink (ink of caps/digits is 0..0.72 em)
mk('hid-tight-bar', SEC+HT+b'0 g 70 499.2 100 9.6 re f\n')
# 1b same bar as whiteout
mk('hid-tight-white', SEC+HT+b'1 g 70 499.2 100 9.6 re f\n')
# 2 old bar made by a thick stroked line
mk('hid-stroke-bar', SEC+HT+b'0 G 12 w 68 504.5 m 172 504.5 l S\n')
mk('hid-stroke-bar-wide', SEC+HT+b'0 G 20 w 60 504 m 180 504 l S\n')
# 3 old bar made with a rectangle comment (the common amateur redaction)
def sq(rect, ap=True, extra=None):
    def more(p,pg,F):
        a=Dictionary(Type=Name.Annot,Subtype=Name.Square,Rect=Array(rect),C=Array([0,0,0]),IC=Array([0,0,0]),F=4)
        if ap:
            s=p.make_stream(b'0 g 0 0 %d %d re f'%(rect[2]-rect[0],rect[3]-rect[1])); s.Type=Name.XObject; s.Subtype=Name.Form; s.BBox=Array([0,0,rect[2]-rect[0],rect[3]-rect[1]]); a.AP=Dictionary(N=s)
        if extra: extra(p,a)
        pg.Annots=Array([p.make_indirect(a)])
    return more
mk('hid-annot-bar', SEC+HT, more=sq([60,490,180,516]))
mk('hid-annot-bar-noap', SEC+HT, more=sq([60,490,180,516],ap=False))
# 3c the bar comment touches the mark: it is taken away and a picture put there; the text it hid is elsewhere under it
mk('hid-annot-bar-touch', SEC+b'BT /F1 12 Tf 320 650 Td (QKHIDDEN 12345) Tj ET\n', more=sq([90,600,420,700]))
# 4 white text just above a rule
mk('hid-white-on-rule', SEC+b'0 g 60 498.6 200 0.8 re f\n1 g BT /F1 10 Tf 72 500 Td (QKHIDDEN) Tj ET\n')
# 5 white text first, visible text drawn on the same spot after
mk('hid-white-under-text', SEC+b'1 g BT /F1 12 Tf 72 500 Td (QKHIDDEN) Tj ET\n0 g BT /F1 12 Tf 72 500 Td (WWWWWWWW) Tj ET\n')
# 5b fully clear text (ca 0) over a rule
mk('hid-clear-on-rule', SEC+b'0 g 60 498.6 200 0.8 re f\n/G0 gs BT /F1 10 Tf 72 500 Td (QKHIDDEN) Tj ET\n', res=lambda p,F:{'/ExtGState':Dictionary(G0=Dictionary(ca=0,CA=0))})
# 6 white text in a font whose letters have no width, placed one by one
def zw(p,F): return {'/Font':Dictionary(Z0=Dictionary(Type=Name.Font,Subtype=Name.Type1,BaseFont=Name.Helvetica,Encoding=Name.WinAnsiEncoding,FirstChar=32,LastChar=126,Widths=Array([0]*95)))}
mk('hid-zero-width-white', SEC+b'1 g BT /Z0 12 Tf 72 500 Td '+b' '.join(b'(%c) Tj 8 0 Td'%c for c in b'QKHIDDEN')+b' ET\n', res=zw)
mk('hid-zero-width-black-undermark', b'BT /Z0 12 Tf 105 700 Td '+b' '.join(b'(%c) Tj 8 0 Td'%c for c in b'ZQXSECRET')+b' ET\n', res=zw)
# 7 squeezed to nothing
mk('hid-tz0', SEC+b'BT /F1 12 Tf 0 Tz 72 500 Td (QKHIDDEN) Tj ET\n')
mk('hid-size0', SEC+b'BT /F1 0.0001 Tf 72 500 Td (QKHIDDEN) Tj ET\n')
# 8 odd render modes pdf.js reads as invisible
mk('hid-tr-neg', SEC+b'BT /F1 12 Tf -1 Tr 72 500 Td (QKHIDDEN) Tj ET\n')
mk('hid-tr-35', SEC+b'BT /F1 12 Tf 3.5 Tr 72 500 Td (QKHIDDEN) Tj ET\n')
mk('hid-tr-neg-on-rule', SEC+b'0 g 60 498.6 200 0.8 re f\nBT /F1 10 Tf -1 Tr 72 500 Td (QKHIDDEN) Tj ET\n')
# 9 a short tag that lies; 10 a rider in a kept tag
mk('tag-short-lie', SEC+b'/Span <</ActualText (QKHIDDEN)>> BDC BT /F1 12 Tf 72 500 Td (Total) Tj ET EMC\n')
mk('tag-alt-rider', SEC+b'/Span <</ActualText (Total) /Alt (QKHIDDEN) /E (ZQXSECRET)>> BDC BT /F1 12 Tf 72 500 Td (Total) Tj ET EMC\n')
mk('tag-lie-secret', SEC+b'/Span <</ActualText (ZQXSECRET)>> BDC BT /F1 12 Tf 72 500 Td (Total) Tj ET EMC\n')
# 11 inline picture whose end readers disagree on (poppler stops at the first "EI" bytes, pdf.js wants blanks around)
mk('inline-ei', b'q 1 0 0 1 400 400 cm BI /W 1 /H 1 /BPC 8 /CS /G ID AxEI\nQ BT /F1 12 Tf 105 700 Td (ZQXSECRET) Tj ET q\n\x80\x81\x82\x83\x84\x85\x86\x87\x88\x89\x8a\x8b\x8c\x8d\x8e\x8f\x90\x91\x92\x93 \nEI\nQ\n')
mk('inline-ei-hidden', SEC+b'q 1 0 0 1 400 400 cm BI /W 1 /H 1 /BPC 8 /CS /G ID AxEI\nQ BT /F1 12 Tf 72 500 Td (QKHIDDEN) Tj ET q\n\x80\x81\x82\x83\x84\x85\x86\x87\x88\x89\x8a\x8b\x8c\x8d\x8e\x8f\x90\x91\x92\x93 \nEI\nQ\n')
# 12-15 things in the page's resources that nothing draws
def form(p,body,res=None):
    s=p.make_stream(body); s.Type=Name.XObject; s.Subtype=Name.Form; s.BBox=Array([0,0,612,792])
    if res is not None: s.Resources=res
    return s
def unused(p,F):
    pat=p.make_stream(b'BT /F1 8 Tf 0 0 Td (QKHIDDENPAT) Tj ET'); pat.Type=Name.Pattern; pat.PatternType=1; pat.PaintType=1; pat.TilingType=1; pat.BBox=Array([0,0,50,10]); pat.XStep=50; pat.YStep=10; pat.Resources=Dictionary(Font=Dictionary(F1=F))
    t3=Dictionary(Type=Name.Font,Subtype=Name.Type3,FontBBox=Array([0,0,1000,1000]),FontMatrix=Array([0.001,0,0,0.001,0,0]),CharProcs=Dictionary(a=p.make_stream(b'1000 0 d0 % QKHIDDENT3\n0 0 500 500 re f')),Encoding=Dictionary(Type=Name.Encoding,Differences=Array([97,Name.a])),FirstChar=97,LastChar=97,Widths=Array([1000]))
    return {'/XObject':Dictionary(U0=form(p,b'BT /F1 12 Tf 72 500 Td (QKHIDDENFORM) Tj ET',Dictionary(Font=Dictionary(F1=F)))),'/Pattern':Dictionary(P0=pat),'/Font':Dictionary(T3=t3),'/Properties':Dictionary(MC0=Dictionary(ActualText=String('QKHIDDENPROP'))),'/ExtGState':Dictionary(G9=Dictionary(SMask=Dictionary(Type=Name.Mask,S=Name.Luminosity,G=form(p,b'BT /F1 12 Tf 72 500 Td (QKHIDDENMASK) Tj ET',Dictionary(Font=Dictionary(F1=F))))))}
mk('unused-res', SEC, res=unused)
def unused_in_form(p,F):
    inner=form(p,b'BT /F1 12 Tf 72 500 Td (QKHIDDENINNER) Tj ET',Dictionary(Font=Dictionary(F1=F)))
    return {'/XObject':Dictionary(K0=form(p,b'BT /F1 12 Tf 72 400 Td (Seen in a form) Tj ET',Dictionary(Font=Dictionary(F1=F),XObject=Dictionary(U1=inner))))}
mk('unused-in-form', SEC+b'/K0 Do\n', res=unused_in_form)
# secret in a form: is the old form still reachable?
mk('form-old-stays', b'/S0 Do\n', res=lambda p,F:{'/XObject':Dictionary(S0=form(p,SEC+b'BT /F1 12 Tf 72 400 Td (Seen in a form) Tj ET',Dictionary(Font=Dictionary(F1=F))))})
# 16 a link elsewhere whose hover and press looks carry text
def roll(p,pg,F):
    mkf=lambda b: (lambda s:(s.__setitem__('/Type',Name.XObject),s.__setitem__('/Subtype',Name.Form),s.__setitem__('/BBox',Array([0,0,200,20])),s.__setitem__('/Resources',Dictionary(Font=Dictionary(F1=F))),s)[-1])(p.make_stream(b))
    a=Dictionary(Type=Name.Annot,Subtype=Name.Link,Rect=Array([72,400,272,420]),F=4,AP=Dictionary(N=mkf(b''),R=mkf(b'BT /F1 12 Tf 2 5 Td (QKHIDDENROLL) Tj ET'),D=mkf(b'BT /F1 12 Tf 2 5 Td (QKHIDDENDOWN) Tj ET')),A=Dictionary(S=Name.URI,URI=String('https://example.invalid/')))
    b=Dictionary(Type=Name.Annot,Subtype=Name.Text,Rect=Array([0,0,0,0]),Contents=String('QKHIDDENZERO'))
    c=Dictionary(Type=Name.Annot,Subtype=Name.FreeText,Rect=Array([-500,-500,-300,-480]),Contents=String('QKHIDDENOFF'),DA=String('/Helv 10 Tf 0 g'))
    d=Dictionary(Type=Name.Annot,Subtype=Name.Square,Rect=Array([72,300,172,320]),F=4,CA=0,Contents=String('QKHIDDENCLEAR'))
    pg.Annots=Array([p.make_indirect(x) for x in (a,b,c,d)])
mk('annot-unseen', SEC, more=roll)
# 18-20 fields
def widget(p,F,rect,**kw):
    ap=p.make_stream(b'/Tx BMC BT /F1 12 Tf 2 5 Td (ZQXSECRET) Tj ET EMC'); ap.Type=Name.XObject; ap.Subtype=Name.Form; ap.BBox=Array([0,0,rect[2]-rect[0],rect[3]-rect[1]]); ap.Resources=Dictionary(Font=Dictionary(F1=F))
    return Dictionary(Type=Name.Annot,Subtype=Name.Widget,Rect=Array(rect),F=4,AP=Dictionary(N=ap),**kw)
def inherited(p,pg,F):
    par=p.make_indirect(Dictionary(T=String('grp'),FT=Name.Tx,V=String('ZQXSECRET'),DV=String('ZQXSECRET'),DA=String('/F1 12 Tf 0 g')))
    w1=p.make_indirect(widget(p,F,[103,693,250,712],T=String('a'),Parent=par)); w2=p.make_indirect(widget(p,F,[72,300,250,320],T=String('b'),Parent=par)); w2.AP.N.write(b'')
    par.Kids=Array([w1,w2]); pg.Annots=Array([w1,w2]); p.Root.AcroForm=Dictionary(Fields=Array([par]),DR=Dictionary(Font=Dictionary(F1=F)))
mk('field-inherited-v', b'', more=inherited)
def grand(p,pg,F):
    g=p.make_indirect(Dictionary(T=String('top'),FT=Name.Tx,V=String('ZQXSECRET'))); par=p.make_indirect(Dictionary(Parent=g,T=String('mid'))); w=p.make_indirect(widget(p,F,[103,693,250,712],Parent=par))
    par.Kids=Array([w]); g.Kids=Array([par]); pg.Annots=Array([w]); p.Root.AcroForm=Dictionary(Fields=Array([g]))
mk('field-grandparent', b'', more=grand)
def xfa(p,pg,F):
    w=p.make_indirect(widget(p,F,[103,693,250,712],T=String('ssn'),FT=Name.Tx,V=String('ZQXSECRET'),RV=String('<body><p>ZQXSECRET</p></body>')))
    pg.Annots=Array([w]); p.Root.AcroForm=Dictionary(Fields=Array([w]),XFA=Array([String('datasets'),p.make_stream(b'<xfa:datasets xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/"><xfa:data><ssn>ZQXSECRET</ssn></xfa:data></xfa:datasets>')]),CO=Array([w]))
    p.Root.Names=Dictionary(JavaScript=Dictionary(Names=Array([String('init'),Dictionary(S=Name.JavaScript,JS=String('var v="ZQXSECRET";'))])))
mk('field-xfa', b'', more=xfa)
# 21 structure tree with the words in it
def struct(p,pg,F):
    root=p.make_indirect(Dictionary(Type=Name.StructTreeRoot)); el=p.make_indirect(Dictionary(Type=Name.StructElem,S=Name.P,P=root,Pg=pg.obj,K=0,Alt=String('ZQXSECRET'),ActualText=String('ZQXSECRET'),T=String('ZQXSECRET')))
    root.K=Array([el]); root.ParentTree=Dictionary(Nums=Array([0,Array([el])])); pg.StructParents=0; p.Root.StructTreeRoot=root; p.Root.MarkInfo=Dictionary(Marked=True)
mk('struct-alt', b'/P <</MCID 0>> BDC BT /F1 12 Tf 105 700 Td (ZQXSECRET) Tj ET EMC\n', more=struct)
# 22 the document's own records naming the words
def doclevel(p,pg,F):
    o=p.make_indirect(Dictionary(Title=String('ZQXSECRET bookmark'),Dest=Array([pg.obj,Name.XYZ,105,715,0]))); ol=p.make_indirect(Dictionary(Type=Name.Outlines,First=o,Last=o,Count=1)); o.Parent=ol; p.Root.Outlines=ol
    p.Root.Names=Dictionary(Dests=Dictionary(Names=Array([String('ZQXSECRET-dest'),Array([pg.obj,Name.Fit])])))
    pg.AA=Dictionary(O=Dictionary(S=Name.JavaScript,JS=String('app.alert("ZQXSECRET")'))); pg.obj['/PZ']=1
    pg.obj['/LastWords']=String('ZQXSECRET'); p.Root.PageLabels=Dictionary(Nums=Array([0,Dictionary(P=String('ZQXSECRET-'))]))
mk('doc-level', SEC, more=doclevel)
# 23 two pages share one form and one content stream; both marked (custom marks)
def share(p,pg,F):
    f=form(p,SEC+b'BT /F1 12 Tf 72 400 Td (Seen in a form) Tj ET',Dictionary(Font=Dictionary(F1=F))); pg.Resources.XObject=Dictionary(S0=f); c=p.make_stream(KEEP+b'/S0 Do\n'); pg.Contents=c
    p.pages[1].Resources=pg.Resources; p.pages[1].Contents=c
mk('share-two-pages', b'', more=share, pages=2)
# 24 covered text where the same letters are drawn again in the bar's colour (the "same letter again" rule)
mk('hid-bar-same-again', SEC+HT+b'0 g 60 490 130 26 re f\n0 g BT /F1 12 Tf 72 500 Td (QKHIDDEN 12345) Tj ET\n0.5 g 60 489.6 200 0.8 re f\n')
# 25 font used only for the secret: does it stay
print(len(os.listdir(O)),'files')
import random
def shuf(word,x,y,font=b'/F1 12 Tf'):
    ws=[556,667,722,278,722,722,667,722] # not exact: letters placed by Tm anyway
    pos=[]; cx=x
    for c in word: pos.append((c,cx)); cx+=8.9
    r=random.Random(3); r.shuffle(pos)
    return b'BT '+font+b' '+b' '.join(b'1 0 0 1 %.1f %d Tm (%c) Tj'%(px,y,c) for c,px in pos)+b' ET\n'
mk('judge-shuffled-tight-bar', SEC+shuf(b'QKHIDDEN',72,500)+b'0 g 70 499.2 100 9.6 re f\n')
mk('hid-tight-bar', SEC+HT+b'0 g 70 499.2 106 9.6 re f\n')
mk('hid-stroke-bar', SEC+HT+b'0 G 12 w 68 504.5 m 177 504.5 l S\n')
mk('hid-white-on-rule', SEC+b'0 g 60 497.6 200 0.8 re f\n1 g BT /F1 10 Tf 72 500 Td (QKHIDDEN) Tj ET\n')
def remap(p,F):
    cm=b'/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X def 1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfrange <61> <67> <0078> endbfrange endcmap end end'
    return {'/Font':Dictionary(F9=Dictionary(Type=Name.Font,Subtype=Name.Type1,BaseFont=Name.Helvetica,Encoding=Dictionary(Type=Name.Encoding,BaseEncoding=Name.WinAnsiEncoding,Differences=Array([97,Name.Q,Name.K,Name.H,Name.I,Name.D,Name.E,Name.N])),ToUnicode=p.make_stream(cm)))}
mk('judge-remap-tight-bar', SEC+b'BT /F9 12 Tf 72 500 Td (abcdeefg) Tj ET\n0 g 70 499.2 70 9.6 re f\n', res=remap)
