"""A store.py zajos fénytérképéből (light.npy) kész light.webp: zajszűrés (OpenImageDenoise), skálázás, tömörítés.
Futtatás: python lightmap.py MAPPA – a skálát beírja a store.json-ba („light”)."""
import json, sys
import numpy as np
import bpy
from PIL import Image
D = sys.argv[1]
a = np.load(f'{D}/light.npy').astype(np.float32); n = len(a)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
img = bpy.data.images.new('in', n, n, float_buffer=True, is_data=True)
img.pixels.foreach_set(np.dstack([a, np.ones((n, n), np.float32)]).ravel()); img.update()
# A képet egy fénylő lapra téve rendereljük le: így a Cycles beépített zajszűrője fut le rajta.
bpy.ops.mesh.primitive_plane_add(size=2); p = bpy.context.object
m = bpy.data.materials.new('m'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
t = nt.nodes.new('ShaderNodeTexImage'); t.image = img; t.interpolation = 'Closest'
e = nt.nodes.new('ShaderNodeEmission'); o = nt.nodes.new('ShaderNodeOutputMaterial')
nt.links.new(t.outputs['Color'], e.inputs['Color']); nt.links.new(e.outputs[0], o.inputs['Surface']); p.data.materials.append(m)
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam
cam.location = (0, 0, 2); cam.data.type = 'ORTHO'; cam.data.ortho_scale = 2
sc.render.engine = 'CYCLES'; sc.cycles.samples = 1; sc.cycles.use_denoising = True; sc.cycles.denoiser = 'OPENIMAGEDENOISE'
sc.cycles.denoising_input_passes = 'RGB'; sc.cycles.pixel_filter_type = 'BOX'; sc.cycles.filter_width = 0.01; sc.cycles.use_adaptive_sampling = False
sc.render.resolution_x = sc.render.resolution_y = n
sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '32'
sc.view_settings.view_transform = 'Raw'; sc.render.filepath = f'{D}/light.exr'
bpy.ops.render.render(write_still=True)
r = bpy.data.images.load(f'{D}/light.exr'); r.colorspace_settings.name = 'Non-Color'
px = np.empty(n * n * 4, np.float32); r.pixels.foreach_get(px); b = np.maximum(px.reshape(n, n, 4)[..., :3], 0)
print('átlag be/ki', a.mean((0, 1)), b.mean((0, 1)), 'percentilis', np.percentile(b.max(2)[b.max(2) > 0], [50, 90, 99, 99.9]))
scale = 2.2   # efölött csak a lámpák kerete van, az nyugodtan beéghet
c = np.clip(b / scale, 0, 1); c = np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
# az első képsor a v=0 (alsó) sor: a böngésző flipY nélkül így olvassa helyesen
Image.fromarray((c * 255 + .5).astype(np.uint8)).save(f'{D}/light.webp', quality=90, method=6)
j = json.load(open(f'{D}/store.json')); j['light'] = round(scale, 4); json.dump(j, open(f'{D}/store.json', 'w'), separators=(',', ':'))
