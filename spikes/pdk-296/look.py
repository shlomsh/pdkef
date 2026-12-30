# does the page still look the same? PDFium: today's picture against the trial, outside the marks
import pypdfium2 as P,json,numpy as np
from PIL import Image,ImageFilter
rows=[]
import sys
for run in sys.argv[1:]:
    for r in json.load(open(run+'.json')):
        n=r['job']['url'].split('/')[-1][:-4]; A=P.PdfDocument('/home/user/pdkef'+r['job']['url']); B=P.PdfDocument(f'{run}-pdf/{n}.trial.pdf'); M=json.load(open(f'{run}-pdf/{n}.marks.json')); A.init_forms(); B.init_forms()
        for i in range(r['marked']):
            if str(i+1) in r['trial']['fallbacks']: continue
            a,b=[np.asarray(d[i].render(scale=2,may_draw_forms=True).to_pil().convert('L').filter(ImageFilter.GaussianBlur(1.5))).astype(int) for d in (A,B)]
            if a.shape!=b.shape: continue
            h,w=a.shape; d=np.abs(a-b)>50
            for k in M:
                if k['pageIndex']==i: d[max(0,int(k['top']/100*h)-6):int((k['top']+k['height'])/100*h)+6,max(0,int(k['left']/100*w)-6):int((k['left']+k['width'])/100*w)+6]=0
            ys,xs=np.where(d); rows.append((int(d.sum()),n,i+1,(xs.min()//2,ys.min()//2,xs.max()//2,ys.max()//2) if len(xs) else ''))
rows.sort(reverse=True); print(len(rows),'pages'); print(*rows[:8],sep='\n')
