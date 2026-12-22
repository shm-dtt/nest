# Nest
Upload your floor plan and find the best spot for your Wi-Fi router.

## Problem Statement
I wanted to get a new Wi-Fi connection in my new apartment. But since the rooms are quite spaced apart, it was difficult to figure out where the router should be placed to get good/average signal in all rooms. I looked for apps/websites that could help, but couldn't find any that were free (I'm broke). So I decided to build one myself.

## How it works
1. **Floor plan.** Upload, drop or paste (⌘/Ctrl + V) a picture of your floor plan. Nest traces the walls automatically, right in your browser. Nothing is uploaded anywhere. Not happy with the result? Use the *Line darkness* and *Detail* sliders to re-run detection, and pick materials for thick (usually exterior) and thin (interior) walls. No plan handy? Try the sample apartment or draw from scratch.
2. **Walls.** Fix anything detection got wrong. **Draw** (D) adds walls with snapping to corners and straight angles (hold Shift to draw freely), **Select** (V) lets you change a wall's material or delete it, and **Erase** (E) removes walls with a click or a drag. Undo/redo with ⌘Z / ⇧⌘Z.
3. **Wi-Fi coverage.** Drag the router and watch the heatmap update live, hover anywhere to read the signal, or hit **Find best router spot**. Add extenders manually or let Nest suggest where one helps most. Switch between 2.4 GHz and 5 GHz.

Set your home's approximate width so distances are realistic. Everything is saved in your browser.

## Under the hood
- **Wall detection** (`lib/wallDetection.ts`): Otsu thresholding → stroke-thickness map (thin text, furniture, door swings and dimension lines are dropped) → horizontal/vertical wall bands → double-line (CAD-style) walls collapsed → collinear merge → endpoint snapping so corners close. Diagonal walls aren't detected and can be drawn by hand.
- **Signal model** (`lib/signal.ts`): log-distance path loss plus per-wall attenuation by material and band (the multi-wall model). Extenders rebroadcast what they receive, so a weak link to the router weakens their coverage. Interior area is found by flood-filling from outside the walls, so stats and the optimizer ignore empty space around the plan.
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
