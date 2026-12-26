import sys; sys.path.insert(0,'/tmp/b3'); from lib import *
W=int(sys.argv[1]); S=int(sys.argv[2]); out=sys.argv[3]
reset(W,int(W*.40),S); wool=hairmat('wool',WOOL)
V='VECTOR'
two=[(-.50,0,.52),(-.40,0,.88),(0,0,1.06),(.42,0,.86),(.44,0,.42),(.05,0,-.12),(-.50,0,-.80)]
def clumps_on(base,pk,rng):
    obs=[ell(tuple(p*.985),(rng.uniform(.125,.165),)*3,wool,seg=14) for p in pk]
    bpy.ops.object.select_all(action='DESELECT'); [q.select_set(True) for q in obs+[base]]; bpy.context.view_layer.objects.active=base; bpy.ops.object.join(); return remesh(bpy.context.object,.035,3)
def digit(parts,x,rot):
    objs=[]
    for p,cyc in parts:
        o=tomesh(tube(p,.25,wool,cyc)); objs.append(o)
        if not cyc:
            for e in(p[0],p[-1]): objs.append(ell(e[:3],(.285,)*3,wool,seg=24))
    bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in objs]; bpy.context.view_layer.objects.active=objs[0]; bpy.ops.object.join(); o=bpy.context.object
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True); o.rotation_euler=(0,rot,0); o.location=(x,0,0); o=remesh(o,.06,2)
    rng=random.Random(int(x*10)); vs=[v.co.copy() for v in o.data.vertices]; rng.shuffle(vs); pk=[]
    for v in vs:
        if v.y<.18 and all((v-p).length>.215 for p in pk): pk.append(v)
    o=clumps_on(o,pk,rng)
    t=bpy.data.textures.new('n','CLOUDS'); t.noise_scale=.20; d=o.modifiers.new('d','DISPLACE'); d.texture=t; d.strength=.05; bpy.ops.object.modifier_apply(modifier='d')
    fur(o,wool,.06,9000,26,.04,.014)
T=[(two,False),([(-.50,0,-.80),(0,0,-.80),(.52,0,-.80)],False)]
Z=[([(0,0,1.04),(-.52,0,.62),(-.56,0,-.36),(0,0,-.82),(.56,0,-.36),(.52,0,.62)],True)]
SV=[([(-.52,0,1.0),(0,0,1.0),(.50,0,1.0)],False),([(.50,0,1.0),(.22,0,.30),(-.02,0,-.25),(-.14,0,-.84)],False)]
digit(T,-2.55,-.06); digit(Z,-.83,.03); digit(T,.93,-.03); digit(SV,2.58,.06)
light((-3.5,-6,6),4,520,(1,.93,.84),(0,0,0)); light((5,-4,2),5,170,(.88,.92,1),(0,0,0)); light((0,4,5),4,260,(1,.9,.8),(0,0,0))
cam((0,-14,.6),(0,0,.1),7.1); render(out)
