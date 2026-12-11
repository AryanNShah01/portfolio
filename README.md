# The Wreck: Aryan Shah's portfolio

**Live:** [aryan-portfolio-rouge-theta.vercel.app](https://aryan-portfolio-rouge-theta.vercel.app)

My portfolio as an interactive 3D dive. You scroll down through the ocean to a sunken ship, where each room holds
one of my projects. For a quick look there are also plain **About**, **Projects** and **Contact** pages that
share the same content.

![Opening view: the name over a sunlit water column with a school of fish and the depth gauge on the right](docs/hero.png)

## Features

- **Scroll-driven camera:** the scroll alternates between "holds" at each project, where the camera lingers and the
  cursor can look around, and eased travel along a spline to the next stop. A depth gauge tracks how far down you are.
- **A living scene, all custom shaders:**
  - a fish school that uses boids flocking and flees the cursor;
  - instanced bioluminescent jellyfish that light up when touched;
  - a whale and an anglerfish;
  - light shafts, caustics and marine snow that parts around the cursor;
  - one shared fog model, so distant geometry never shows an edge.
- **Five hidden pearls** to collect on the way down, with a counter in the header.
- **Procedural sound**, off by default: ambient ocean and a generative piano that follows your depth, all made with the
  Web Audio API, so there are no audio files to download.
- **Phone-friendly:** framing is tuned for portrait screens, and Lenis smooth scrolling and GSAP handle the motion.
- **The ship is generated in code:** `blender/ship.py` builds the wreck and seabed in Blender and exports
  Draco-compressed GLB models to `public/models`.

## Tech

Three.js · GLSL · Vite · GSAP · Lenis · Web Audio API · Blender (Python) · Vercel

## Project structure

```
index.html            the 3D dive
about.html, projects.html, contact.html   quick-read pages
src/main.js           scene setup, project rooms and UI
src/director.js       scroll-driven camera path
src/world.js          shared GLSL: water colour, fog, lantern light, god rays, sonar ping, marine snow
src/wreck.js          ship and seabed loading and materials
src/fish.js, jelly.js, creatures.js, pearls.js, shafts.js   scene elements
src/audio.js          procedural ambience and music
src/pages/            styles and script for the quick-read pages
blender/              scripts that generate the ship and seabed models
```

## Run locally

Requires Node.js 20 or newer.

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # production build in dist/
```
