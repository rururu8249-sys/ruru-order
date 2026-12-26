import numpy as np, cv2
def splat(buf,x,y,c,w):
    H,W=buf.shape[:2]; xi=np.floor(x).astype(int); yi=np.floor(y).astype(int); fx=x-xi; fy=y-yi
    for dx,dy,k in((0,0,(1-fx)*(1-fy)),(1,0,fx*(1-fy)),(0,1,(1-fx)*fy),(1,1,fx*fy)):
        X=xi+dx;Y=yi+dy;m=(X>=0)&(X<W)&(Y>=0)&(Y<H)
        for ch in range(3): buf[...,ch]+=np.bincount(Y[m]*W+X[m],(c[m,ch] if c.ndim==2 else c[ch])*(w*k)[m],H*W).reshape(H,W).astype(np.float32)
def burst(buf,cx,cy,R,col,rng,n=150,kind='peony',age=1.0,power=1.0):
    # 3D 구 껍질로 튀는 불꽃 + 공기저항 + 중력
    u=rng.uniform(-1,1,n);th=rng.uniform(0,2*np.pi,n);s=np.sqrt(1-u*u)
    v=np.stack([s*np.cos(th),u],1)*(rng.normal(1,.05,(n,1)))
    T=int(R*2.2); t=np.linspace(0.02,age,T)
    drag=3.0; d=(1-np.exp(-drag*t))/(1-np.exp(-drag))
    g=(.42 if kind=='willow' else .13)*R*t**2
    x=cx+R*v[:,:1]*d; y=cy+R*v[:,1:]*d+g
    if kind=='willow': b=(t/age)**.8*.55+.12; b=b*np.where(rng.random((n,T))<.55,1.6,.25)
    else: b=np.clip((t/age-.35)/.65,0,1)**2.2*1.1+.03
    b=np.broadcast_to(b,(n,T))*rng.uniform(.5,1.2,(n,1))
    tip=np.array(col,float); core=np.array([1,.84,.58])
    mix=np.clip((t/age)**1.3,0,1)[None,:,None]; c=(core*(1-mix)+tip*mix); c=np.broadcast_to(c,(n,T,3)).reshape(-1,3)
    splat(buf,x.ravel(),y.ravel(),c,b.ravel()*power)
    splat(buf,x[:,-1],y[:,-1],np.broadcast_to(tip*.6+core*.6,(n,3)),np.full(n,9.*power)*rng.uniform(.4,1.3,n))
def fbm(H,W,rng,oct=6,sx=1.,base=4):
    o=np.zeros((H,W),np.float32);a=1
    for i in range(oct):
        f=base*2**i; g=rng.random((int(f)+2,max(2,int(f*W/H/sx))+2)).astype(np.float32)
        o+=a*cv2.resize(g,(W,H),interpolation=cv2.INTER_CUBIC); a*=.5
    return (o-o.min())/(o.max()-o.min())
def grad(H,W,stops):
    y=np.linspace(0,1,H); p=[s[0] for s in stops]; c=np.array([[int(s[1][i:i+2],16)/255 for i in(1,3,5)] for s in stops])
    return np.repeat(np.stack([np.interp(y,p,c[:,k]) for k in range(3)],1)[:,None],W,1).astype(np.float32)
GOLD=(1,.60,.14);ROSE=(1,.24,.28);PEARL=(.95,.88,.86);AMB=(1,.5,.18)
def night(W,H,bs,seed,out,stops,dim=1.):
    rng=np.random.default_rng(seed); buf=np.zeros((H,W,3),np.float32)
    for (x,y,R,c,k,n,p) in bs: burst(buf,x*W,y*H,R,c,rng,n,k,power=p)
    glow=sum(cv2.GaussianBlur(cv2.resize(buf,(W//4,H//4),interpolation=cv2.INTER_AREA),(0,0),s)*w for s,w in((2,.8),(9,1.1),(34,1.5)))
    L=cv2.GaussianBlur(buf,(0,0),.75)*1.15+cv2.resize(glow,(W,H))
    smoke=fbm(H,W,rng)[...,None]; amb=cv2.resize(cv2.GaussianBlur(cv2.resize(buf,(W//8,H//8),interpolation=cv2.INTER_AREA),(0,0),26),(W,H))
    sky=grad(H,W,stops); st=np.zeros((H,W),np.float32); q=int(W*H/9000); st[rng.integers(0,H,q),rng.integers(0,W,q)]=rng.random(q)**4*2.4; st=cv2.GaussianBlur(st,(0,0),.8)[...,None]
    I=sky+st+(L+amb*smoke*2.6)*.62*dim; I=np.where(I>.6,.6+.4*(1-np.exp(-(I-.6)/.4)),I); I+=rng.normal(0,.006,(H,W,1))
    save(I,out)
def save(I,out): cv2.imwrite(out,(np.clip(I,0,1)*255).astype(np.uint8)[...,::-1],[cv2.IMWRITE_WEBP_QUALITY,80])
def dawn(W,H,out,seed,sun=(.5,.60),R=88,hz=.70):
    rng=np.random.default_rng(seed); h=int(H*hz)
    I=grad(h,W,[(0,'#141c48'),(.30,'#43396f'),(.58,'#a94f63'),(.82,'#ee8350'),(1,'#ffb765')])
    Y,X=np.mgrid[0:h,0:W].astype(np.float32); sx,sy=sun[0]*W,sun[1]*H; d=np.hypot(X-sx,Y-sy)
    # 수평선에 깔린 얇고 긴 구름
    c=np.clip((fbm(h,W,rng,5,9,5)-.52)*3.2,0,1)*np.clip((Y/h-.12)*3,0,1)
    lit=np.exp(-d/(W*.2))[...,None]
    I=I*(1-.38*c[...,None])+c[...,None]*(np.array([.62,.25,.32])*.30+np.array([1,.66,.38])*.42*lit)
    disc=np.clip(R-d+.5,0,1)[...,None]
    sc=np.array([1,.80,.42])*(1-(d/R).clip(0,1)[...,None]**2)+np.array([1,.45,.20])*(d/R).clip(0,1)[...,None]**2
    I=I*(1-disc)+sc*disc
    I+=np.array([1,.45,.16])*(.42*np.exp(-np.clip(d-R,0,None)/(R*1.1))*(1-disc[...,0])+.20*np.exp(-d/(R*4)))[...,None]
    # 잔잔한 바다: 하늘을 어둡게 비추고, 해 아래로 윤슬
    m=H-h; t=(np.arange(m)/m)[:,None].astype(np.float32)
    ref=cv2.GaussianBlur(cv2.resize(I[::-1].astype(np.float32),(W,m)),(0,0),18)
    sea=ref*(.50-.16*t[...,None])*np.array([.86,.80,1.0])
    rows=[]; y=0
    n=np.zeros((m,W),np.float32)
    while y<m:                       # 가까울수록 물결 줄이 굵고 길게
        th=1+int(5*(y/m)**1.2); L=10+int(90*(y/m)); g=rng.random((1,W//L+3)).astype(np.float32)
        r=cv2.resize(g,(W+L*2,1),interpolation=cv2.INTER_CUBIC)[0]; o=rng.integers(0,L); n[y:y+th]=r[o:o+W]; y+=th
    n=cv2.GaussianBlur(n,(0,0),.7); Xs=np.arange(W)[None]; w=R*(.75+2.6*t)
    col=np.exp(-((Xs-sx)/w)**2); far=np.exp(-((Xs-sx)/(W*.24))**2)
    g=np.clip((n-(.72-.42*col))*4,0,1)*(.95*col+.16*far)*(1-.35*t)
    sea=sea*(1+.22*(n[...,None]-.5))+np.array([1,.66,.34])*g[...,None]
    J=np.vstack([I,sea]); J[h-1:h+1]*=.8
    J=np.where(J>.8,.8+.2*(1-np.exp(-(J-.8)/.2)),J)+rng.normal(0,.004,(H,W,1)); save(J,out)
S=[(0,'#0b1030'),(.6,'#161a48'),(1,'#2b2358')]
night(2400,640,[(.385,.42,215,GOLD,'willow',170,.8),(.625,.36,190,ROSE,'peony',190,1.),(.70,.72,105,GOLD,'peony',110,.8),(.17,.42,230,PEARL,'peony',200,.8),(.045,.60,150,AMB,'willow',120,.8),(.83,.42,250,GOLD,'willow',190,.8),(.965,.45,170,ROSE,'peony',150,.9)],5,'eve.webp',S)
night(900,1600,[(.42,.22,330,GOLD,'willow',230,.75),(.72,.52,190,ROSE,'peony',170,.9),(.22,.62,120,PEARL,'peony',110,.7)],8,'side-l.webp',[(0,'#05071a'),(.6,'#0d1130'),(1,'#1a1740')],.85)
night(900,1600,[(.55,.68,250,GOLD,'willow',200,.75),(.24,.86,130,ROSE,'peony',120,.8)],21,'side-r.webp',[(0,'#05071a'),(.6,'#0d1130'),(1,'#1a1740')],.85)
dawn(2400,640,'dawn.webp',3)
dawn(900,1600,'side-dawn.webp',9,(.5,.63),125,.70)
