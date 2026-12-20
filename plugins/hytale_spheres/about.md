# Hytale Spheres

Blockbench plugin for creating true `.blockymodel` spheres in Hytale using alpha-cutout Goldberg polyhedrons.

## Tools (`Tools → Hytale Spheres`)
1. **Spherize Selected Cubes**: turns a painted cube (all 6 faces) into a Goldberg sphere inside your Hytale project.
2. **Add Hytale Goldberg Sphere**: generates a sphere of any diameter from a `2:1` equirectangular PNG, blank paintable surface, or preset (`Earth`, `Lava Orb`, `Studio Grid`).
3. **Export Giant Multiblock Sphere (.zip)**: splits any `N×N×N` sphere into multiple blocks (each ≤253 nodes) with optional `Spin.blockyanim`.
4. **Quick Guide & Node Budget Tips**: built-in reference inside Blockbench.

## Tips
- Keep total nodes **≤ 255** per `.blockymodel`.
- Animate `<Name>_Pivot` to spin or tilt the whole sphere.
- Keep `"Opacity": "Transparent"` in your block JSON.
