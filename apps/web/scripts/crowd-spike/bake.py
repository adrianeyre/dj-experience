"""
The baked-animation crowd spike (#155): a throwaway bake, not the production
pipeline (that is #156 and #157, in the assets repo).

Takes one CC0 human body (MakeHuman's base mesh) and one CMU motion capture
dance clip, retargets the clip onto the body, cuts a seamless loop a whole
number of beats long, decimates the body to the near and far triangle counts
and bakes the loop three ways, so the spike can compare them:

- a vertex animation texture of positions as float16 (RGB16F),
- the same positions quantised to the clip's bounds as RGB8,
- normals, octahedral-encoded as RG8 (shared by both position formats),
- a bone animation texture: each bone's matrix per frame, as float16.

Run by `scripts/crowd-spike-bake.ts`:

    blender -b --factory-startup --python bake.py -- <base.obj> <clip.bvh> <out dir> '<json options>'

Retargeting: the CMU skeleton's rest pose is a T-pose and the MakeHuman body
stands in an A-pose. A second armature is built from the CMU one, each bone
turned (by the smallest rotation) to lie along the body's own joints, and the
body is bound to it with automatic weights. Each of its bones then copies the
world rotation of the CMU bone it came from, so a limb points where the
dancer's did, in the body's own proportions.
"""

import gzip
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
BASE_OBJ, CLIP_BVH, OUT = argv[0], argv[1], argv[2]
OPTIONS = json.loads(argv[3]) if len(argv) > 3 else {}
BEATS = int(OPTIONS.get("beats", 4))
FRAMES_PER_BEAT = int(OPTIONS.get("framesPerBeat", 8))
LODS = OPTIONS.get("lods", {"near": 5000, "far": 700})
# Seconds of the clip searched for the loop, and the beat lengths tried, in seconds.
SEARCH = OPTIONS.get("search", [0.5, 30.0])
BEAT_RANGE = OPTIONS.get("beatRange", [0.4, 0.45])
RENDERS = OPTIONS.get("renders", True)
os.makedirs(OUT, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)

# ---------------------------------------------------------------- The body.
# MakeHuman's CC0 base mesh is in decimetres; its joint-* groups mark the joint centres.
bpy.ops.wm.obj_import(filepath=BASE_OBJ, use_split_groups=True)
joints = {}
for obj in bpy.data.objects:
    if obj.name.startswith("joint-"):
        points = [obj.matrix_world @ v.co for v in obj.data.vertices]
        joints[obj.name[len("joint-") :]] = sum(points, Vector()) / len(points)
ground = joints["ground"].z
TO_METRES = Matrix.Translation((0, 0, -ground * 0.1)) @ Matrix.Scale(0.1, 4)
joints = {name: TO_METRES @ point for name, point in joints.items()}

body = bpy.data.objects["body"]
for obj in list(bpy.data.objects):
    if obj is not body:
        bpy.data.objects.remove(obj)
body.data.transform(TO_METRES @ body.matrix_world)
body.matrix_world = Matrix.Identity(4)
for polygon in body.data.polygons:
    polygon.use_smooth = True
print(f"body: {len(body.data.vertices)} vertices, {sum(len(p.vertices) - 2 for p in body.data.polygons)} triangles, {joints['head-2'].z:.2f} m tall")

# ---------------------------------------------------------------- The dance.
bpy.ops.import_anim.bvh(filepath=CLIP_BVH, update_scene_fps=True, update_scene_duration=True, rotate_mode="NATIVE")
source = next(obj for obj in bpy.data.objects if obj.type == "ARMATURE")
fps = bpy.context.scene.render.fps / bpy.context.scene.render.fps_base
bvh_leg = source.data.bones["LeftUpLeg"].length + source.data.bones["LeftLeg"].length
mesh_leg = (joints["l-upper-leg"] - joints["l-knee"]).length + (joints["l-knee"] - joints["l-ankle"]).length
scale = mesh_leg / bvh_leg
source.scale = (scale, scale, scale)
bpy.context.view_layer.update()

# Each CMU bone: the body's joint at its head, and at its tail (None keeps the parent's turn).
MAP = {"Hips": ("pelvis", None), "LowerBack": ("pelvis", "spine-2"), "Spine": ("spine-2", "spine-1"), "Spine1": ("spine-1", None), "Neck": ("spine-1", "neck"), "Neck1": ("neck", "head"), "Head": ("head", "head-2")}
for side, s in (("Left", "l"), ("Right", "r")):
    MAP.update(
        {
            f"{s.upper()}HipJoint": ("pelvis", f"{s}-upper-leg"),
            f"{side}UpLeg": (f"{s}-upper-leg", f"{s}-knee"),
            f"{side}Leg": (f"{s}-knee", f"{s}-ankle"),
            f"{side}Foot": (f"{s}-ankle", f"{s}-foot-1"),
            f"{side}ToeBase": (f"{s}-foot-1", f"{s}-foot-2"),
            f"{side}Shoulder": ("spine-1", f"{s}-shoulder"),
            f"{side}Arm": (f"{s}-shoulder", f"{s}-elbow"),
            f"{side}ForeArm": (f"{s}-elbow", f"{s}-hand"),
            f"{side}Hand": (f"{s}-hand", None),
            f"{side}FingerBase": (f"{s}-hand", f"{s}-hand-2"),
        }
    )

rig_data = bpy.data.armatures.new("crowd-rig")
rig = bpy.data.objects.new("crowd-rig", rig_data)
bpy.context.scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
turns, heads, source_heads, order = {}, {}, {}, []


def fit(bone, parent):
    world = source.matrix_world @ bone.matrix_local
    head = source.matrix_world @ bone.head_local
    tail = source.matrix_world @ bone.tail_local
    source_heads[bone.name] = head
    mapped = MAP.get(bone.name)
    if mapped and mapped[1]:
        turn = (tail - head).rotation_difference(joints[mapped[1]] - joints[mapped[0]])
        length = (joints[mapped[1]] - joints[mapped[0]]).length
    else:
        turn = turns[parent.name] if parent else world.to_quaternion().rotation_difference(world.to_quaternion())
        length = (tail - head).length
    if mapped:
        new_head = joints[mapped[0]].copy()
    else:
        new_head = heads[parent.name] + turns[parent.name] @ (head - source_heads[parent.name])
    edit = rig_data.edit_bones.new(bone.name)
    edit.head, edit.tail = (0, 0, 0), (0, 1, 0)
    edit.matrix = Matrix.Translation(new_head) @ (turn.to_matrix() @ world.to_3x3().normalized()).to_4x4()
    edit.length = max(length, 0.01)
    if parent:
        edit.parent = rig_data.edit_bones[parent.name]
    turns[bone.name], heads[bone.name] = turn, new_head
    order.append(bone.name)
    for child in bone.children:
        fit(child, bone)


for bone in source.data.bones:
    if bone.parent is None:
        fit(bone, None)
bpy.ops.object.mode_set(mode="OBJECT")

# Bind the body in the rig's rest pose, which is the body's own.
rig_data.pose_position = "REST"
bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type="ARMATURE_AUTO")
rig_data.pose_position = "POSE"
for pose_bone in rig.pose.bones:
    copy = pose_bone.constraints.new("COPY_ROTATION")
    copy.target, copy.subtarget, copy.target_space, copy.owner_space = source, pose_bone.name, "WORLD", "WORLD"
hips = rig.pose.bones["Hips"].constraints.new("COPY_LOCATION")
hips.target, hips.subtarget, hips.target_space, hips.owner_space = source, "Hips", "WORLD", "WORLD"

# ---------------------------------------------------------------- Tint groups.
# 0 skin, 1 hair, 2 top, 3 bottoms, 4 shoes: the app tints each per person.
SKIN, HAIR, TOP, BOTTOMS, SHOES = range(5)
j = joints


def tint_group(p):
    if p.z < j["l-ankle"].z + 0.035:
        return SHOES
    head_top = p.z > j["head"].z + 0.075
    head_back = p.z > j["head"].z - 0.03 and p.y > j["head"].y + 0.035
    if p.z > j["neck"].z + 0.03 and (head_top or head_back):
        return HAIR
    shoulder_x = abs(j["l-shoulder"].x)
    if abs(p.x) > shoulder_x - 0.02 and p.z > j["l-hand"].z - 0.15 and p.z < j["l-shoulder"].z + 0.08:
        s = "l" if p.x > 0 else "r"
        along = (p - j[f"{s}-shoulder"]).dot((j[f"{s}-elbow"] - j[f"{s}-shoulder"]).normalized()) / (j[f"{s}-elbow"] - j[f"{s}-shoulder"]).length
        return TOP if along < 0.45 else SKIN
    if p.z < j["pelvis"].z + 0.05:
        return BOTTOMS
    if p.z < j["neck"].z - 0.03:
        return TOP
    return SKIN


# ---------------------------------------------------------------- Levels of detail.
full_triangles = sum(len(p.vertices) - 2 for p in body.data.polygons)
lods = {}
for name, target in LODS.items():
    copy = body.copy()
    copy.data = body.data.copy()
    copy.name = f"body-{name}"
    bpy.context.scene.collection.objects.link(copy)
    ratio = target / full_triangles
    for _ in range(3):
        mesh = copy.data.copy()
        probe = bpy.data.objects.new("probe", mesh)
        bpy.context.scene.collection.objects.link(probe)
        decimate = probe.modifiers.new("decimate", "DECIMATE")
        decimate.ratio, decimate.use_symmetry, decimate.symmetry_axis = ratio, True, "X"
        triangles = len(probe.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh().polygons)
        bpy.data.objects.remove(probe)
        ratio *= target / max(triangles, 1)
    decimate = copy.modifiers.new("decimate", "DECIMATE")
    decimate.ratio, decimate.use_symmetry, decimate.symmetry_axis = ratio, True, "X"
    while copy.modifiers[0].name != "decimate":
        with bpy.context.temp_override(object=copy, active_object=copy):
            bpy.ops.object.modifier_move_up(modifier="decimate")
    with bpy.context.temp_override(object=copy, active_object=copy):
        bpy.ops.object.modifier_apply(modifier="decimate")
    mesh = copy.data
    mesh.calc_loop_triangles()
    indices = np.array([t.vertices[:] for t in mesh.loop_triangles], dtype=np.uint16).reshape(-1)
    groups = np.array([tint_group(v.co) for v in mesh.vertices], dtype=np.uint8)
    # Four bone influences a vertex, for the bone texture.
    bone_index = {name: i for i, name in enumerate(order)}
    group_bone = {g.index: bone_index.get(g.name) for g in copy.vertex_groups}
    skin_index = np.zeros((len(mesh.vertices), 4), dtype=np.uint8)
    skin_weight = np.zeros((len(mesh.vertices), 4), dtype=np.float32)
    for v in mesh.vertices:
        influences = sorted(((g.weight, group_bone.get(g.group)) for g in v.groups if group_bone.get(g.group) is not None), reverse=True)[:4]
        total = sum(w for w, _ in influences) or 1
        for k, (w, b) in enumerate(influences):
            skin_index[v.index, k], skin_weight[v.index, k] = b, w / total
    rest = np.zeros(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertices.foreach_get("co", rest)
    rest_normals = np.zeros(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertex_normals.foreach_get("vector", rest_normals)
    lods[name] = {
        "object": copy,
        "vertices": len(mesh.vertices),
        "triangles": len(indices) // 3,
        "indices": indices,
        "groups": groups,
        "skinIndex": skin_index,
        "skinWeight": np.round(skin_weight * 255).astype(np.uint8),
        "rest": rest.reshape(-1, 3),
        "restNormals": rest_normals.reshape(-1, 3),
    }
    print(f"{name}: {lods[name]['vertices']} vertices, {lods[name]['triangles']} triangles")
bpy.data.objects.remove(body)

# ---------------------------------------------------------------- The loop.
# The clip's channels, straight from the BVH, to find a stretch that loops.
text = open(CLIP_BVH).read().split("MOTION")[1].strip().split("\n")
channels = np.array([[float(x) for x in line.split()] for line in text[2 : 2 + int(text[0].split()[1])]])
pose = np.concatenate([channels[:, 1:2], channels[:, 3:]], axis=1)
best = None
for start in range(int(SEARCH[0] * fps), int(SEARCH[1] * fps)):
    for length in range(int(BEATS * BEAT_RANGE[0] * fps), int(BEATS * BEAT_RANGE[1] * fps) + 1):
        end = start + length
        if end + 1 >= len(pose):
            continue
        cost = np.abs(pose[start] - pose[end]).mean() + np.abs((pose[start + 1] - pose[start]) - (pose[end + 1] - pose[end])).mean() * 4
        if best is None or cost < best[0]:
            best = (cost, start, length)
_, loop_start, loop_length = best
bpm = 60 * BEATS * fps / loop_length
FRAMES = BEATS * FRAMES_PER_BEAT
print(f"loop: from {loop_start / fps:.2f} s, {loop_length} source frames, {BEATS} beats at {bpm:.1f} BPM, seam cost {best[0]:.3f}")

positions = {name: np.zeros((FRAMES + 1, lod["vertices"], 3), dtype=np.float32) for name, lod in lods.items()}
normals = {name: np.zeros((FRAMES + 1, lod["vertices"], 3), dtype=np.float32) for name, lod in lods.items()}
bone_count = len(order)
bones = np.zeros((FRAMES + 1, bone_count, 3, 4), dtype=np.float32)
hip_track = np.zeros((FRAMES + 1, 3), dtype=np.float32)
# Left hip minus right hip: which way the dancer faces.
hip_sides = np.zeros((FRAMES + 1, 3), dtype=np.float32)
rest_inverse = [(rig.matrix_world @ rig.data.bones[name].matrix_local).inverted() for name in order]
scene = bpy.context.scene
for i in range(FRAMES + 1):
    frame = 1 + loop_start + i * loop_length / FRAMES
    scene.frame_set(int(frame), subframe=frame - int(frame))
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for name, lod in lods.items():
        evaluated = lod["object"].evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        co = np.zeros(lod["vertices"] * 3, dtype=np.float32)
        mesh.vertices.foreach_get("co", co)
        nrm = np.zeros(lod["vertices"] * 3, dtype=np.float32)
        mesh.vertex_normals.foreach_get("vector", nrm)
        positions[name][i], normals[name][i] = co.reshape(-1, 3), nrm.reshape(-1, 3)
        evaluated.to_mesh_clear()
    for b, name in enumerate(order):
        bones[i, b] = np.array(rig.matrix_world @ rig.pose.bones[name].matrix @ rest_inverse[b])[:3]
    hip_track[i] = np.array(rig.matrix_world @ rig.pose.bones["Hips"].head)
    hip_sides[i] = np.array(rig.matrix_world @ rig.pose.bones["LeftUpLeg"].head) - np.array(rig.matrix_world @ rig.pose.bones["RightUpLeg"].head)

# Face the Booth: turn the loop about the hips so that, on average, the dancer faces -Y (left hip towards +X).
side = hip_sides.mean(axis=0)
facing = math.atan2(float(side[1]), float(side[0]))
turn = np.array(Matrix.Rotation(-facing, 3, "Z"), dtype=np.float32)
pivot = hip_track[0] * np.array([1, 1, 0], dtype=np.float32)
for name in lods:
    positions[name] = (positions[name] - pivot) @ turn.T + pivot
    normals[name] = normals[name] @ turn.T
turned = np.einsum("ij,fbjk->fbik", turn, bones[:, :, :, :3])
moved = np.einsum("ij,fbj->fbi", turn, bones[:, :, :, 3] - pivot) + pivot
bones[:, :, :, :3], bones[:, :, :, 3] = turned, moved
hip_track = (hip_track - pivot) @ turn.T + pivot
print(f"turned the loop {math.degrees(-facing):.0f} degrees to face the Booth")

# Dance on the spot: take out the dancer's travel across the loop, centre them, and put their lowest foot on the floor.
travel = (hip_track[FRAMES] - hip_track[0]) * np.array([1, 1, 0])
offsets = np.zeros((FRAMES + 1, 3), dtype=np.float32)
for i in range(FRAMES + 1):
    offsets[i] = -(hip_track[0] * np.array([1, 1, 0]) + travel * i / FRAMES)
lowest = min((positions[name] + offsets[:, None, :])[..., 2].min() for name in lods)
offsets[:, 2] = -lowest
for name in lods:
    positions[name] += offsets[:, None, :]
bones[:, :, :, 3] += offsets[:, None, :]

# Close the seam: ease the last beat towards the first frame, so the loop is seamless.
ease = np.zeros(FRAMES + 1, dtype=np.float32)
for i in range(FRAMES + 1):
    t = max(0.0, (i - (FRAMES - FRAMES_PER_BEAT)) / FRAMES_PER_BEAT)
    ease[i] = t * t * (3 - 2 * t)
for name in lods:
    seam = positions[name][FRAMES] - positions[name][0]
    seam_error = float(np.abs(seam).max())
    positions[name] -= ease[:, None, None] * seam[None]
    normals[name] -= ease[:, None, None] * (normals[name][FRAMES] - normals[name][0])[None]
    normals[name] /= np.linalg.norm(normals[name], axis=2, keepdims=True)
    lods[name]["seamError"] = seam_error
bones -= ease[:, None, None, None] * (bones[FRAMES] - bones[0])[None]

# ---------------------------------------------------------------- Check the bone texture against the vertex bake.
for name, lod in lods.items():
    weights = lod["skinWeight"].astype(np.float32) / 255
    weights /= weights.sum(axis=1, keepdims=True)
    rest4 = np.concatenate([lod["rest"], np.ones((lod["vertices"], 1), dtype=np.float32)], axis=1)
    worst = 0.0
    for i in (0, FRAMES // 3, FRAMES // 2):
        skinned = np.zeros((lod["vertices"], 3), dtype=np.float32)
        for k in range(4):
            matrices = bones[i, lod["skinIndex"][:, k]]
            skinned += weights[:, k : k + 1] * np.einsum("vij,vj->vi", matrices, rest4)
        worst = max(worst, float(np.abs(skinned - positions[name][i]).max()))
    lod["skinningError"] = worst
    print(f"{name}: bone texture reproduces the vertex bake to within {worst * 1000:.1f} mm")


# ---------------------------------------------------------------- Write the bakes.
def octahedral(n):
    n = n / np.abs(n).sum(axis=-1, keepdims=True)
    xy = n[..., :2].copy()
    below = n[..., 2] < 0
    xy[below] = (1 - np.abs(n[below][:, [1, 0]])) * np.where(n[below][:, :2] >= 0, 1, -1)
    return np.round((xy * 0.5 + 0.5) * 255).astype(np.uint8)


def write(file, array):
    data = np.ascontiguousarray(array).tobytes()
    with open(os.path.join(OUT, file), "wb") as out:
        out.write(data)
    return {"file": file, "bytes": len(data), "gzipped": len(gzip.compress(data, 9))}


index = {
    "spike": "#155",
    "body": {"source": "MakeHuman base mesh (hm08), CC0", "height": round(float(joints["head-2"].z), 3)},
    "clip": {
        "source": os.path.basename(CLIP_BVH),
        "turnedDegrees": round(math.degrees(-facing), 1),
        "startSeconds": round(loop_start / fps, 3),
        "beats": BEATS,
        "bpm": round(bpm, 2),
        "frames": FRAMES,
        "framesPerBeat": FRAMES_PER_BEAT,
    },
    "bones": {"count": bone_count, "names": order, "matrices": write("bones.f16.bin", bones[:FRAMES].astype(np.float16))},
    "lods": {},
}
for name, lod in lods.items():
    frames = positions[name][:FRAMES]
    low, high = frames.reshape(-1, 3).min(axis=0), frames.reshape(-1, 3).max(axis=0)
    quantised = np.round((frames - low) / (high - low) * 255).astype(np.uint8)
    index["lods"][name] = {
        "vertices": lod["vertices"],
        "triangles": lod["triangles"],
        "seamErrorMetres": round(lod["seamError"], 4),
        "skinningErrorMetres": round(lod["skinningError"], 5),
        "bounds": {"min": [round(float(x), 4) for x in low], "max": [round(float(x), 4) for x in high]},
        "indices": write(f"{name}.indices.u16.bin", lod["indices"]),
        "groups": write(f"{name}.groups.u8.bin", lod["groups"]),
        "positionsF16": write(f"{name}.positions.f16.bin", frames.astype(np.float16)),
        "positionsU8": write(f"{name}.positions.u8.bin", quantised),
        "normalsOct8": write(f"{name}.normals.oct8.bin", octahedral(normals[name][:FRAMES])),
        "rest": write(f"{name}.rest.f16.bin", np.concatenate([lod["rest"], lod["restNormals"]], axis=1).astype(np.float16)),
        "skin": write(f"{name}.skin.u8.bin", np.concatenate([lod["skinIndex"], lod["skinWeight"]], axis=1)),
    }
with open(os.path.join(OUT, "index.json"), "w") as out:
    json.dump(index, out, indent=2)
print(json.dumps({name: {k: v for k, v in lod.items() if k in ("vertices", "triangles", "seamErrorMetres", "skinningErrorMetres")} for name, lod in index["lods"].items()}))

# ---------------------------------------------------------------- Renders, to check the retarget by eye.
if RENDERS:
    near = lods["near"]["object"]
    for name, lod in lods.items():
        lod["object"].hide_render = name != "near"
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    scene.collection.objects.link(camera)
    scene.camera = camera
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x, scene.render.resolution_y = 480, 640
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "SINGLE"
    for i in range(4):
        frame = 1 + loop_start + i * loop_length / 4
        scene.frame_set(int(frame), subframe=frame - int(frame))
        hips_at = rig.matrix_world @ rig.pose.bones["Hips"].head
        camera.location = (hips_at.x + 1.2, hips_at.y - 3.6, 1.0)
        camera.rotation_euler = (math.radians(90), 0, math.radians(18))
        scene.render.filepath = os.path.join(OUT, f"render-{i}.png")
        bpy.ops.render.render(write_still=True)
