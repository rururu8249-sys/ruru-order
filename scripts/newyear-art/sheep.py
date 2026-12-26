import sys; sys.path.insert(0,'/tmp/b3'); from lib import *
# 쓰는 법: sheep.py 폭 샘플 저장할파일 [손 각도 [blink]] — 각도를 주면 방송 화면용 손 흔드는 장면(왼손은 구름을 짚음)
W=int(sys.argv[1]); S=int(sys.argv[2]); out=sys.argv[3]
WAVE=float(sys.argv[4]) if len(sys.argv)>4 else None; BLINK=len(sys.argv)>5
reset(W,int(W*1.12),S)
wool=hairmat('wool',WOOL); face=hairmat('face',FACE); cocoa=hairmat('cocoa',(.42,.25,.16))
# 몸통
b=clumps(fib((0,0,1.0),(.90,.76,.90),85,.23,1),wool); fur(b,wool,.07,9000,26,.035,.012)
# 머리털(얼굴 자리는 비움)
h=clumps(fib((0,.05,2.60),(1.12,.88,.94),100,.24,2,lambda v:not(v[1]<-.28 and v[2]<.50)),wool); fur(h,wool,.07,8000,26,.035,.012)
f=ell((0,-.32,2.42),(.88,.70,.72),face,seg=64); fur(f,face,.022,14000,14,.008,0,.004)
# 앞머리 곱슬
t=clumps([((x,-.76+abs(x)*.26,3.08-abs(x)*.20),.225) for x in(-.60,-.32,-.05,.24,.52)]+[((0,-.58,3.32),.26),((-.34,-.52,3.28),.22),((.34,-.52,3.27),.22)],wool); fur(t,wool,.07,2600,26,.035,.012)
# 귀
for s in(-1,1):
    e=ell((s*1.27,-.16,2.30),(.42,.15,.22),wool,(0,s*.50,s*-.12)); fur(e,wool,.045,3500,16,.02)
    i=ell((s*1.30,-.275,2.28),(.28,.06,.13),mat('in',(.93,.52,.47)),(0,s*.50,s*-.12))
# 눈·코·입·볼
eye=mat('eye',(.012,.008,.007),.08,0,0,1); wh=mat('w',(1,1,1),.2); wh.node_tree.nodes['Principled BSDF'].inputs['Emission Color'].default_value=(1,1,1,1); wh.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value=1
for s in(-1,1):
    if BLINK: tube([(s*.37-.09,-.975,2.36),(s*.37,-.995,2.415),(s*.37+.09,-.965,2.36)],.018,eye)
    else: ell((s*.37,-.945,2.38),(.082,.055,.100),eye); ell((s*.37+.028,-1.0,2.42),(.026,.014,.029),wh)
    bl=ell((s*.58,-.825,2.19),(.105,.03,.066),hairmat('bl',(1.0,.66,.57)),(0,0,s*.60)); fur(bl,bl.data.materials[0],.02,1500,10,.006,0,.004)
pk=mat('pk',(.80,.36,.33),.45,.2,0,.2); ell((0,-1.03,2.26),(.075,.04,.050),pk)
br=mat('br',(.36,.17,.13),.6)
for s in(-1,1): tube([(0,-1.03,2.21),(s*.045,-1.022,2.145),(s*.115,-1.008,2.150),(s*.145,-.995,2.185)],.012,br)
# 뿔(금빛 소라)
gold=mat('g',(.72,.45,.20),.5,.3,0,.1)
for s in(-1,1):
    pts=[]; 
    for k in range(30):
        a=k/29*4.6; r=.27*(1-k/29*.62); pts.append((s*(.93+math.sin(a)*r*.9+k*.006),-.42-k*.008,3.02+math.cos(a)*r))
    c=tube(pts,.105,gold,handle='AUTO'); sp=c.data.splines[0].bezier_points
    for k,p in enumerate(sp): p.radius=(1.05-k/29*.75)*(1+.10*(k%2))
# 다리·팔
for s in(-1,1):
    l=clumps([((s*.52,-.62,.28),.30),((s*.56,-.86,.27),.28)],wool); fur(l,wool,.06,2200,22,.03,.01)
    k=ell((s*.58,-1.08,.27),(.235,.13,.235),cocoa); fur(k,cocoa,.02,2500,10,.006,0,.004)
def arm(a,b2,s):
    A,B=Vector(a),Vector(b2); l=clumps([(tuple(A.lerp(B,x)),.225-.03*x) for x in(0,.33,.66,1)],wool); fur(l,wool,.06,2600,22,.03,.01)
    d=(B-A).normalized(); k=ell(tuple(B+d*.15),(.175,.165,.175),cocoa); fur(k,cocoa,.02,2000,10,.006,0,.004)
if WAVE is None: arm((-.82,-.40,1.55),(-.42,-.92,1.15),-1); arm((.86,-.35,1.50),(1.42,-.62,1.98),1)
else:
    w=math.radians(WAVE); arm((-.84,-.45,1.50),(-.80,-1.02,1.52),-1); arm((.92,-.35,1.50),(.92+.80*math.cos(w),-.80,1.50+.80*math.sin(w)),1)
# 빨간 니트 목도리: 꼬임 있는 굵은 털실
red=hairmat('red',(.58,.03,.03)); red2=hairmat('red2',(.60,.035,.035))
def knit(center,rx,ry,z,rows,n=46,r=.06):
    for j in range(rows):
        zz=z+(j-(rows-1)/2)*.115
        for ph in(0,1):
            pts=[]
            for i in range(n*2):
                a=i/(n*2)*2*math.pi; bump=.028*math.sin(i*math.pi/1.0+ph*math.pi+.5); pts.append((center[0]+(rx+bump)*math.cos(a),center[1]+(ry+bump)*math.sin(a),zz+.030*(1 if (i+ph)%2 else -1)))
            c=tube(pts,r*.72,red,True,4)
knit((0,-.10),.80,.80,1.70,4,40,.085)
def tail(x,y,z,w,L,rot):
    rows=int(L/.075)
    for c in range(w):
        for ph in(0,1):
            pts=[]
            for i in range(rows):
                u=(c-(w-1)/2)*.115+(.034 if (i+ph)%2 else -.034); v=-i*.075; pts.append((x+u*math.cos(rot)-v*math.sin(rot),y-.02*math.sin(i*math.pi+ph)-.05*math.sin(i/rows*2.6),z+u*math.sin(rot)+v*math.cos(rot)))
            tube(pts,.045,red2,False,4)
        ex=(c-(w-1)/2)*.115; v=-(rows)*.075
        for q in(-.03,.03): tube([(x+(ex+q)*math.cos(rot)-v*math.sin(rot),y-.03,z+v*math.cos(rot)+.02),(x+(ex+q*1.8)*math.cos(rot)-(v-.16)*math.sin(rot),y-.04,z+(v-.16)*math.cos(rot))],.022,red2)
tail(.30,-1.04,1.62,4,.72,-.10)
light((-3.5,-5,6),4,300,(1,.93,.84)); light((4.5,-3,3),5,150,(.85,.92,1)); light((1,4,5),3,330,(1,.9,.8))
cam((0.4,-11,2.5),(0.10,0,1.80),None,92)
if WAVE is not None: r=bpy.context.scene.render; r.use_border=True; r.border_min_y=.42; r.border_max_y=1; r.border_min_x=0; r.border_max_x=1
render(out)
