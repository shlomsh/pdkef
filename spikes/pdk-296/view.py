import sys,time,resource,pypdfium2 as p
rss=lambda:resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024
b=rss(); t=time.time(); d=p.PdfDocument(sys.argv[1]); n=len(d); ts=[]
for i in range(n):
    s=time.time(); pg=d[i]; pg.render(scale=1.5); pg.close(); ts.append(time.time()-s)
print(sys.argv[1].split('/')[-1],n,'pages; ms/page',round(sorted(ts)[n//2]*1000,1),'peak MB above start',round(rss()-b))
