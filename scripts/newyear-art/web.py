import cv2,numpy as np,shutil,os
D='/home/claude/ruru-order/public/newyear/'; os.makedirs(D,exist_ok=True)
for src,dst,w in(('N','year-2027',900),('C','clouds',2000),('O','cloud',400),('S','sheep',640)):
    a=cv2.imread(f'/tmp/b3/{src}.png',-1); ys,xs=np.where(a[...,3]>8); a=a[ys.min():ys.max()+1,xs.min():xs.max()+1]
    if src=='C': a=a[:,20:-20]
    h=round(a.shape[0]*w/a.shape[1]); p=a.astype(np.float32); p[...,:3]*=p[...,3:]/255; p=cv2.resize(p,(w,h),interpolation=cv2.INTER_AREA); p[...,:3]/=np.maximum(p[...,3:],1)/255
    cv2.imwrite(D+dst+'.webp',np.clip(p,0,255).astype(np.uint8),[cv2.IMWRITE_WEBP_QUALITY,84]); print(dst,w,h)
for f in('fw-gold','fw-rose','fw-pearl'): shutil.copy(f'/tmp/art/{f}.webp',D)
