import sys; sys.path.insert(0,'/tmp/b3'); from lib import *
W=int(sys.argv[1]); S=int(sys.argv[2]); out=sys.argv[3]; kind=sys.argv[4]
C=(1,.96,.93); 
if kind=='sea':
    reset(W,int(W*.15),S); m=hairmat('c',C); rng=random.Random(4); cs=[]
    for row,(y,z,r) in enumerate([(1.2,.10,.62),(.3,-.35,.60),(-.7,-.85,.62)]):
        x=-10.6+row*.35
        while x<10.6: rr=r*rng.uniform(.62,1.25); cs.append(((x,y+rng.uniform(-.2,.2),z+rng.uniform(-.16,.18)),rr)); x+=rr*1.05
    o=clumps(cs,m,.07,4); fur(o,m,.05,26000,18,.03,.01)
    light((-6,-8,9),8,520,(1,.93,.86),(0,0,0)); light((8,-5,5),7,200,(.9,.92,1),(0,0,0)); light((0,6,6),10,260,(1,.88,.84),(0,0,0))
    cam((0,-14,1.6),(0,0,-.10),19.5)
else:
    reset(W,int(W*.6),S); m=hairmat('c',C)
    o=clumps([((-.95,0,-.1),.42),((-.45,.05,.18),.55),((.2,0,.32),.66),((.85,.02,.02),.48),((.35,-.2,-.12),.45),((-.3,-.2,-.16),.45),((1.25,0,-.16),.28)],m,.05,4); fur(o,m,.05,9000,22,.03,.01)
    light((-3.5,-6,6),4,400,(1,.93,.86),(0,0,0)); light((5,-4,2),5,170,(.9,.92,1),(0,0,0)); light((0,4,4),4,240,(1,.9,.85),(0,0,0))
    cam((0,-14,.8),(.05,0,.1),3.1)
render(out)
