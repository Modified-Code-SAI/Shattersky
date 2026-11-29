import bpy, numpy as np, colorsys
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=r"C:/GameDev/projects/shattersky/art/work/clean/kindling.glb", merge_vertices=True)
ob=[o for o in bpy.data.objects if o.type=='MESH'][0]
mat=ob.material_slots[0].material
tex=next(n for n in mat.node_tree.nodes if n.type=='TEX_IMAGE' and n.image)
img=tex.image
w,h=img.size
print("IMG", img.name, w, h, img.colorspace_settings.name, img.is_float, img.channels, "verts", len(ob.data.vertices), "polys", len(ob.data.polygons))
px=np.empty(w*h*4,dtype=np.float32); img.pixels.foreach_get(px); px=px.reshape(h,w,4)
print("PX mean", px[...,:3].mean(axis=(0,1)), "max", px[...,:3].max())
rgb=px[...,:3]
hsv=np.array([colorsys.rgb_to_hsv(*map(float,c)) for c in rgb[::16,::16].reshape(-1,3)])
red=((hsv[:,0]>=0.94)|(hsv[:,0]<=0.075))&(hsv[:,1]>=0.5)&(hsv[:,2]>=0.22)
print("RED texel fraction", red.mean())
uv=ob.data.uv_layers.active.data
cnt=0; tot=0; ex=[]
for poly in ob.data.polygons:
    uvs=[uv[li].uv for li in poly.loop_indices]
    cu=sum(p[0] for p in uvs)/len(uvs); cv=sum(p[1] for p in uvs)/len(uvs)
    x=min(w-1,max(0,int(cu*w))); y=min(h-1,max(0,int(cv*h)))
    c=rgb[y,x]; hh,ss,vv=colorsys.rgb_to_hsv(float(c[0]),float(c[1]),float(c[2]))
    tot+=1
    if (hh>=0.94 or hh<=0.075) and ss>=0.5 and vv>=0.22: cnt+=1
    if len(ex)<5: ex.append((round(cu,3),round(cv,3),[round(float(v),3) for v in c]))
print("CENTROID red faces", cnt, "of", tot, ex)
