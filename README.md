# Nest
Upload your floor plan and find the best spot for your Wi-Fi router.

## Problem Statement
I wanted to get a new Wi-Fi connection in my new apartment. But since the rooms are quite spaced apart, it was difficult to figure out where the router should be placed to get good/average signal in all rooms. I looked for apps/websites that could help, but couldn't find any that were free (I'm broke). So I decided to build one myself.

## How it works
1. **Floor plan.** Upload, drop or paste (⌘/Ctrl + V) a picture of your floor plan. Nest traces the walls automatically, right in your browser. Nothing is uploaded anywhere. Not happy with the result? Use the *Line darkness* and *Detail* sliders to re-run detection, and pick materials for thick (usually exterior) and thin (interior) walls. No plan handy? Try the sample apartment or draw from scratch.
2. **Walls.** Fix anything detection got wrong. **Draw** (D) adds walls with snapping to corners and straight angles (hold Shift to draw freely), **Select** (V) lets you change a wall's material or delete it, and **Erase** (E) removes walls with a click or a drag. Undo/redo with ⌘Z / ⇧⌘Z.
3. **Wi-Fi coverage.** Drag the router and watch the heatmap update live, hover anywhere to read the signal, or hit **Find best router spot**. Add extenders manually or let Nest suggest where one helps most. Switch between 2.4 GHz and 5 GHz.

Set the scale by marking two points on the plan (say, the two walls of a room you've measured) and typing the distance in meters, feet, inches, or feet + inches. Everything is saved in your browser.

## Under the hood
- **Wall detection** (`lib/wallDetection.ts`): Otsu thresholding → stroke-thickness map (thin text, furniture, door swings and dimension lines are dropped) → horizontal/vertical wall bands (tilted bands rejected) → double-line (CAD-style) walls collapsed → collinear merge → endpoint snapping so corners close → slanted walls fitted at any angle on the leftover ink (RANSAC + least squares, split at doorways, joined to neighbours at exact intersections) → thick/thin split for exterior vs interior. Curved walls come out as a few straight pieces.
- **Signal model** (`lib/signal.ts`): log-distance path loss plus per-wall attenuation by wall type and band (the multi-wall model). Wall types are whole walls as built (e.g. brick or block includes its cement plaster), with losses cross-checked against ITU-R P.2040 material data, NIST IR 6055 measurements and Wi-Fi planning guides; see `utils/constants.ts` for the reasoning. Extenders rebroadcast what they receive, so a weak link to the router weakens their coverage. Interior area is found by flood-filling from outside the walls, so stats and the optimizer ignore empty space around the plan.
- **Optimizer:** coarse grid search over the interior, then local refinement. It scores placements by even coverage, not by peak signal.

It's a planning tool, not a measurement: reflections, furniture, interference and specific router hardware aren't modelled.

## Development
```bash
npm install
npm run dev        # http://localhost:3000
npm run lint
npm run typecheck
npm run build
```
