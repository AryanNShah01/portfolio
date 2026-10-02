import bpy, math
from mathutils import Vector, Euler
for area in bpy.context.screen.areas:
    if area.type == 'VIEW_3D':
        sp = area.spaces.active
        sp.shading.type = 'SOLID'
        sp.shading.color_type = 'VERTEX'
        r3 = sp.region_3d
        r3.view_location = Vector((0, 0, -1))
        r3.view_distance = 30
        r3.view_rotation = Euler((math.radians(62), 0, math.radians(125)), 'XYZ').to_quaternion()
        r3.view_perspective = 'PERSP'
bpy.data.objects['seabed'].hide_viewport = True
