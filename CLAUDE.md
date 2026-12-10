# Real estate 3D POC

## Goal
A web demo that real estate developers in Azerbaijan can embed on their site (iframe).
The buyer can:
1. **Complex view** - see the building in 3D, orbit around it (360°), day/night toggle.
2. **Apartment status** - each apartment is a separate part of the facade, coloured by status:
   green = available, red = sold (yellow = reserved, optional). Hover shows number, floor, area, rooms.
3. **Apartment card** - click opens a side panel: 2D plan (SVG), area, balcony area, rooms, floor,
   price, price per m², "Müraciət et" (inquiry) button.
4. **Interior tour** - the camera moves inside the apartment; the buyer jumps between rooms via
   hotspots. From the balcony the buyer sees the real view from that floor height in the same scene.

The POC is a fictional project: 1 building, 5 floors, 4 apartments per floor (20 apartments),
1 apartment type with a furnished interior tour.

## Constraints
- Everything is built in code. No Blender or other 3D editor. Geometry is generated from JSON data.
- Furniture: free glTF/GLB models (CC0) only, stored under `public/models/`.
- Must run well on mobile (most buyers open it on a phone).
- Output is static files (no backend for the POC).
- UI text in Azerbaijani.

## Stack
- Vite + TypeScript (strict)
- Three.js (OrbitControls, Raycaster, GLTFLoader)
- No UI framework for the POC; plain TS + CSS for the side panel.

## Data model (`public/data/project.json`)
All geometry and apartment data come from one JSON file. A new project = a new JSON file.
Units: metres. Plan coordinates: x/z on the floor plane, origin at the building's corner.

```json
{
  "project": { "name": "Demo Residence", "currency": "AZN" },
  "building": {
    "id": "A",
    "floors": 5,
    "floorHeight": 3.0,
    "footprint": [[0,0],[24,0],[24,14],[0,14]]
  },
  "apartmentTypes": [
    {
      "id": "T2",
      "rooms": 2,
      "area": 68.5,
      "balconyArea": 6.2,
      "outline": [[0,0],[12,0],[12,7],[0,7]],
      "roomsLayout": [
        { "name": "Qonaq otağı", "polygon": [[0,0],[6,0],[6,7],[0,7]], "hotspot": [3,3.5] },
        { "name": "Yataq otağı", "polygon": [[6,0],[12,0],[12,4],[6,4]], "hotspot": [9,2] }
      ],
      "balcony": { "polygon": [[2,-1.5],[8,-1.5],[8,0],[2,0]], "hotspot": [5,-0.8] }
    }
  ],
  "apartments": [
    { "id": "A-1-01", "floor": 1, "type": "T2", "offset": [0,0], "rotation": 0,
      "price": 136000, "status": "available" }
  ]
}
```
`status` is one of `available | reserved | sold`.

The data model has since been extended (room `floor`, type `interior` with doors/windows/furniture,
top-level `context` with neighbouring buildings/roads/trees). `src/types.ts` is the source of truth;
README.md documents it together with the architecture and milestone status.

Placement: apartment-type coordinates are local. `world = offset + rotateY(local, rotation)`,
rotation in degrees, counter-clockwise seen from above. In local space the facade edge is z = 0
and the balcony is at z < 0 (outside). In the demo, units 01/02 face z = 0 (rotation 0) and
units 03/04 face z = 14 (rotation 180, offset at their far corner).

## Folder structure
```
src/
  main.ts            app entry, loads project.json, wires modules
  types.ts           TS types for project.json
  scene/
    setup.ts         renderer, camera, lights, sky, ground, day/night
    building.ts      builds floors + apartment facade meshes from data
    status.ts        status colours, hover highlight
    interior.ts      builds walls/floors from roomsLayout, places furniture
    tour.ts          camera transitions between hotspots, balcony view
  ui/
    panel.ts         apartment card side panel
    plan.ts          2D SVG plan from outline + roomsLayout
    filters.ts       (later) area / rooms / floor / price filters
  styles.css
public/
  data/project.json
  models/            CC0 furniture GLB files
```

## Milestones (one Claude Code task each)
1. Vite + TS + Three.js skeleton, `types.ts`, sample `project.json` with 20 apartments.
2. Building generated from JSON: floors, slabs, simple facade, ground and orbit camera.
3. Apartment meshes coloured by status, hover tooltip via raycasting.
4. Click → side panel with apartment data and 2D SVG plan.
5. Interior of one apartment type: walls, floor, windows, door openings, furniture GLBs.
6. Tour: hotspot navigation inside the apartment, smooth camera transitions, back to exterior.
7. Balcony view: camera on the balcony at the apartment's real floor height, looking at the scene.
8. Visual quality: lighting, shadows, materials, day/night; mobile performance pass.
9. Embed: build output works inside an iframe; inquiry button sends apartment id (mailto for POC).

## Working rules
- Keep each milestone small and runnable (`npm run dev`).
- No hard-coded geometry in code; everything comes from `project.json`.
- Keep the bundle small; lazy-load interior assets only when a tour starts.
