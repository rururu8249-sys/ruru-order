import bpy, math, random, sys
from mathutils import Vector, Euler
def reset(w,h,samples=40,exposure=0):
    bpy.ops.wm.read_factory_settings(use_empty=True); s=bpy.context.scene
    s.render.engine='CYCLES'; s.cycles.device='CPU'; s.cycles.samples=samples; s.cycles.use_denoising=True; s.cycles.use_adaptive_sampling=True
    s.cycles.max_bounces=10; s.cycles.diffuse_bounces=8; s.render.film_transparent=True; s.render.resolution_x=w; s.render.resolution_y=h
    s.render.image_settings.file_format='PNG'; s.render.image_settings.color_mode='RGBA'; s.view_settings.view_transform='Standard'; s.view_settings.exposure=exposure
    wd=bpy.data.worlds.new('w'); s.world=wd; wd.use_nodes=True; b=wd.node_tree.nodes['Background']; b.inputs[0].default_value=(1,.95,.90,1); b.inputs[1].default_value=.82
def light(loc,size,power,col,target=(0,0,1.4)):
    d=bpy.data.lights.new('l','AREA'); d.size=size; d.energy=power; d.color=col; o=bpy.data.objects.new('l',d); o.location=loc
    o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); bpy.context.collection.objects.link(o)
def cam(loc,target,ortho=None,lens=70):
    c=bpy.data.cameras.new('c'); o=bpy.data.objects.new('c',c); o.location=loc; o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler()
    if ortho: c.type='ORTHO'; c.ortho_scale=ortho
    else: c.lens=lens
    bpy.context.collection.objects.link(o); bpy.context.scene.camera=o
def mat(name,col,rough=.8,sheen=.4,sss=0,coat=0,metal=0):
    m=bpy.data.materials.new(name); m.use_nodes=True; p=m.node_tree.nodes['Principled BSDF']; p.inputs['Base Color'].default_value=(*col,1); p.inputs['Roughness'].default_value=rough
    p.inputs['Sheen Weight'].default_value=sheen; p.inputs['Coat Weight'].default_value=coat; p.inputs['Metallic'].default_value=metal
    if sss: p.inputs['Subsurface Weight'].default_value=sss; p.inputs['Subsurface Scale'].default_value=.08
    return m
def hairmat(name,col,rough=.55):
    m=bpy.data.materials.new(name); m.use_nodes=True; n=m.node_tree.nodes; p=n['Principled BSDF']; p.inputs['Base Color'].default_value=(*col,1); p.inputs['Roughness'].default_value=.9; p.inputs['Specular IOR Level'].default_value=.15; p.inputs['Sheen Weight'].default_value=.3
    p.inputs['Subsurface Weight'].default_value=0
    return m
def ell(c,r,m,rot=(0,0,0),seg=48):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg,ring_count=seg//2,location=c,rotation=rot); o=bpy.context.object; o.scale=r; bpy.ops.object.transform_apply(location=False,rotation=False,scale=True); bpy.ops.object.shade_smooth(); o.data.materials.append(m); return o
def clumps(cs,m,vox=.045,smooth=3):
    objs=[ell(c,(r,)*3 if not isinstance(r,tuple) else r,m,seg=16) for c,r in cs]
    bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in objs]; bpy.context.view_layer.objects.active=objs[0]; bpy.ops.object.join(); o=bpy.context.object
    return remesh(o,vox,smooth)
def remesh(o,vox,smooth):
    bpy.context.view_layer.objects.active=o; o.select_set(True); bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    r=o.modifiers.new('r','REMESH'); r.mode='VOXEL'; r.voxel_size=vox; bpy.ops.object.modifier_apply(modifier='r')
    if smooth: s=o.modifiers.new('s','SMOOTH'); s.factor=.6; s.iterations=smooth; bpy.ops.object.modifier_apply(modifier='s')
    bpy.ops.object.shade_smooth(); return o
def fib(c,r,n,rad,seed=0,keep=lambda v:True,jit=.12):
    rng=random.Random(seed); out=[(c,tuple(x*.93 for x in r))]
    for i in range(n):
        z=1-2*(i+.5)/n; a=i*2.399963; q=math.sqrt(1-z*z); v=(q*math.cos(a),q*math.sin(a),z)
        if keep(v): out.append((tuple(c[k]+v[k]*r[k]*(1+rng.uniform(-.03,.05)) for k in range(3)),rad*(1+rng.uniform(-jit,jit))))
    return out
def fur(o,hm,length=.07,count=9000,child=30,rough=.03,curl=0,rad=.006):
    o.data.materials.append(hm); mod=o.modifiers.new('f','PARTICLE_SYSTEM'); ps=mod.particle_system; st=ps.settings; st.type='HAIR'; st.count=count; st.hair_length=length; st.hair_step=3
    st.material=len(o.data.materials); st.use_modifier_stack=True; st.child_type='INTERPOLATED'; st.rendered_child_count=child; st.child_percent=0
    st.roughness_1=rough; st.roughness_1_size=.25; st.roughness_2=rough*.8; st.roughness_endpoint=rough; st.clump_factor=.45; st.length_random=.4; st.child_length=1
    if curl: st.kink='CURL'; st.kink_amplitude=curl; st.kink_frequency=2.5
    st.root_radius=1; st.tip_radius=.25; st.radius_scale=rad; st.render_step=3; ps.seed=3
def tube(pts,rad,m,cyc=False,res=12,handle='AUTO'):
    c=bpy.data.curves.new('t','CURVE'); c.dimensions='3D'; c.bevel_depth=rad; c.bevel_resolution=8; c.resolution_u=res; c.use_fill_caps=True; s=c.splines.new('BEZIER'); s.bezier_points.add(len(pts)-1); s.use_cyclic_u=cyc
    for p,q in zip(s.bezier_points,pts): p.co=q[:3]; p.handle_left_type=p.handle_right_type=(q[3] if len(q)>3 else handle)
    o=bpy.data.objects.new('t',c); bpy.context.collection.objects.link(o); o.data.materials.append(m); return o
def tomesh(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active=o; bpy.ops.object.convert(target='MESH'); return bpy.context.object
def render(p): bpy.context.scene.render.filepath=p; bpy.ops.render.render(write_still=True)
WOOL=(1.0,.93,.83); FACE=(1.0,.83,.72)
