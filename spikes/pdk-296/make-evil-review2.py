import pikepdf
from pikepdf import Name, Dictionary, Array
p=pikepdf.new(); p.add_blank_page(page_size=(612,792)); pg=p.pages[0]
F=p.make_indirect(Dictionary(Type=Name.Font,Subtype=Name.Type1,BaseFont=Name.Helvetica,Encoding=Name.WinAnsiEncoding))
# a drawn (Type3) font, e.g. a signature or handwriting font: each glyph's ink sits left of its origin
cp=Dictionary(); 
for i in range(9): cp['/g%d'%i]=p.make_stream(b'600 0 d0 -16000 0 400 %d re f'%(300+50*i))
T3=Dictionary(Type=Name.Font,Subtype=Name.Type3,FontBBox=Array([-20000,0,600,800]),FontMatrix=Array([.001,0,0,.001,0,0]),FirstChar=1,LastChar=9,Widths=Array([600]*9),Encoding=Dictionary(Type=Name.Encoding,Differences=Array([1]+[Name('/g%d'%i) for i in range(9)])),CharProcs=cp)
pg.Resources=Dictionary(Font=Dictionary(F1=F,T3=T3))
pg.Contents=p.make_stream(b'BT /F1 12 Tf 72 740 Td (Kept heading line) Tj ET\nBT /T3 12 Tf 310 700 Td <010203040506070809> Tj ET')
p.save('/tmp/fable/in2/t3-shapes.pdf',compress_streams=False)
