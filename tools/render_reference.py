"""Render the Blender comparisons from the supplied GrayRocks material.

Run from the project directory with Blender 4.0.2:
    blender --background --factory-startup --disable-autoexec Blenderesse_UnTilify.blend --python-exit-code 1 --python tools/render_reference.py

The shader groups are from Blenderesse's .blend. The packed textures are
Gray Rocks by Dimitrios Savva, published by Poly Haven under CC0:
https://polyhaven.com/a/gray_rocks
"""

import argparse
from pathlib import Path
import shutil
import sys

import bpy


WIDTH = 1200
HEIGHT = 750
MATERIAL_NAME = "GrayRocks"
UV_NAME = "UVMap"


def material_variant(source, *, regular=False, correct_normals=True):
    material = source.copy()
    tree = material.node_tree
    nodes = tree.nodes
    tiling = nodes["Group"]
    shader = nodes["Principled BSDF"]
    normal = nodes["Normal Map"]

    # A planar test isolates texture lookup and normal direction in every frame.
    displacement = nodes["Material Output"].inputs["Displacement"]
    tree.links.remove(displacement.links[0])

    if regular:
        scale = nodes.new("ShaderNodeVectorMath")
        scale.operation = "SCALE"
        scale.inputs["Scale"].default_value = tiling.inputs["Texture Scale"].default_value
        tree.links.new(nodes["Texture Coordinate.001"].outputs["UV"], scale.inputs[0])
        for texture in (node for node in nodes if node.type == "TEX_IMAGE"):
            tree.links.new(scale.outputs["Vector"], texture.inputs["Vector"])
    else:
        tiling.node_tree = tiling.node_tree.copy()
        correction = nodes["Group.001"]
        correction.node_tree = correction.node_tree.copy()

    if regular or not correct_normals:
        tree.links.new(normal.outputs["Normal"], shader.inputs["Normal"])

    return material


def create_scene():
    scene = bpy.data.scenes.new("UnTilify planar references")
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 32
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = False
    scene.cycles.seed = 0
    scene.view_settings.view_transform = "AgX"
    scene.render.resolution_x = WIDTH
    scene.render.resolution_y = HEIGHT
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.quality = 88

    world = bpy.data.worlds.new("Reference ambient")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.30, 0.30, 0.30, 1.0)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.7
    scene.world = world

    area = bpy.data.lights.new("Angled key", "AREA")
    area.shape = "DISK"
    area.size = 0.75
    area.energy = 42
    light = bpy.data.objects.new(area.name, area)
    scene.collection.objects.link(light)
    light.location = (0.20, -0.78, 1.05)
    light.rotation_euler = (-light.location).to_track_quat("-Z", "Y").to_euler()

    camera_data = bpy.data.cameras.new("Orthographic top view")
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = 1.0
    scene.camera = bpy.data.objects.new(camera_data.name, camera_data)
    scene.collection.objects.link(scene.camera)
    scene.camera.location = (0, 0, 2)

    # Overscan beyond the camera's edges. One world unit maps to one UV unit,
    # and the square source image has the same pixel density along both axes.
    vertices = [(-1, -1, 0), (1, -1, 0), (1, 1, 0), (-1, 1, 0)]
    mesh = bpy.data.meshes.new("Reference plane")
    mesh.from_pydata(vertices, [], [(0, 1, 2, 3)])
    mesh.update()
    uv_layer = mesh.uv_layers.new(name=UV_NAME)
    for loop in mesh.loops:
        x, y, _ = vertices[loop.vertex_index]
        uv_layer.data[loop.index].uv = (x + 0.5, y + 0.5)

    plane = bpy.data.objects.new(mesh.name, mesh)
    scene.collection.objects.link(plane)
    return scene, plane


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "docs" / "assets" / "reference",
    )
    parser.add_argument("--resolution-percent", type=int, choices=range(1, 101), default=100, metavar="1–100")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    output = args.output_dir.resolve()
    output.mkdir(parents=True, exist_ok=True)

    source = bpy.data.materials[MATERIAL_NAME]
    scene, plane = create_scene()
    scene.render.resolution_percentage = args.resolution_percent
    variants = (
        ("regular", material_variant(source, regular=True)),
        ("untilify", material_variant(source)),
        ("normal-off", material_variant(source, correct_normals=False)),
    )
    for name, material in variants:
        plane.data.materials.clear()
        plane.data.materials.append(material)
        scene.render.filepath = str(output / f"{name}.webp")
        bpy.ops.render.render(scene=scene.name, write_still=True)

    # The UnTilify comparison already uses the original NormalCorrector.
    shutil.copyfile(output / "untilify.webp", output / "normal-on.webp")


if __name__ == "__main__":
    main()
