# TextureGen

An interactive, Chinese-language demo of the Voronoi UV remapping used in Blenderesse Untilify. Load your own image and drag the divider between ordinary repeat sampling and the remapped result. The walkthrough pairs each shader stage with its equation and links the angle chart to the workbench's rotation setting.

[Open the demo](https://hellow1orld.github.io/texturegen/)

## Run locally

From the repository root, serve the static files with Python 3.

```sh
python -m http.server 8000 --bind 127.0.0.1 --directory docs
```

Open [localhost:8000](http://127.0.0.1:8000/) in a WebGL2-capable browser. The app has no build step or runtime dependencies. PNG, JPEG, and WebP files up to 32 MiB are decoded locally. The app preserves the decoded orientation, aspect ratio, and alpha. Large images are scaled to fit the renderer's texture budget. The input is sampled with repeat wrapping, so an image with mismatched edges can still show seams. Blender reference frames remain available on devices without WebGL2.

## How the shader works

1. Use normalized RGB fractal noise to perturb the lookup coordinate. The Voronoi search uses this coordinate to identify the nearest seed.
2. Take the seed position as the rotation center and the hashed cell color as the signal for the rotation angle. In the source graph, for rotation control `r` from 0 to 1, the angle is `(2g - 1) * 100 * (p.x + p.y) * r / 3`, where `g` is the grayscale cell color and `p` is the seed position.
3. Rotate the original, unperturbed UV around the seed and apply the texture scale. Use this coordinate for a single texture lookup. The divider compares it with a lookup at the original scaled UV.

The browser uses deterministic portable hash and value-noise functions in place of Blender's internal noise and color conversion. Its cell layout and appearance therefore differ from the Blender result. Piecewise UV rotation breaks the alignment of repeating features. Abrupt changes between cells can still cut across features such as mortar joints or wood grain.

To reuse the implementation, start with [the WebGL2 fragment shader](docs/shaders/untilify.glsl) and [the runtime that binds its inputs](docs/js/renderer.js). Use repeat wrapping, generate mip levels, and supply gradients from the original coordinate transformed by the local rotation. This keeps abrupt cell transitions from inflating the local texture footprint. The color input uses linear-light premultiplied alpha, encoded in an sRGB texture. The optional normal-map comparison expects linear OpenGL tangent-space normal data and applies the inverse rotation to its XY components.

## Blender references

The reference images were rendered in Blender 4.0.2 with the packed Gray Rocks maps and the original `Blenderesse_UnTilify` and `NormalCorrector` groups. The regular variant samples repeated UVs at the same texture scale. The normal comparison bypasses and restores the original correction group, with the same camera, lighting, and material settings. Displacement is disabled for the planar comparison.

If you have the original Blenderesse demo file, you can regenerate the images with:

```sh
blender --background --factory-startup --disable-autoexec Blenderesse_UnTilify.blend --python-exit-code 1 --python tools/render_reference.py
```

Run the unit tests with `node --test`.

## License and credits

Project source is licensed under [Apache-2.0](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for the source material, texture licenses, and reference renders. TextureGen is an independent implementation inspired by Jesse Miettinen's Blenderesse Untilify.
