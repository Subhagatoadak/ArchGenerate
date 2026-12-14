# ArchGenerate

Design buildings by chatting. Describe what you want in plain words and the AI architect (Google
Gemini) draws a floor plan with landscaping. You can see it in 3D, keep refining it by chat or by
hand, look up the local building laws and permits for your location, and share the result as a 3D
model.

Built for people who aren't architects: you don't need to know any drafting.

## What it does

- **Chat-first design.** "A 3-bedroom house with a big kitchen on a 12 × 20 m plot", "add a pool",
  "move the sofa left", "paint the bedroom blue", "make that door wider". The chat handles both whole
  designs and small edits, and each AI change can be undone in one step.
- **Click, then talk.** Select anything in 2D or 3D and say "make it bigger" or "rotate it". The
  chat knows what you selected.
- **Greenery and landscape.** Trees (deciduous, conifer, palm, fruit, flowering), shrubs, lawns,
  flower and vegetable beds, hedges, pools, paths and driveways, and fences. All of them can be added
  by chat ("plant mango trees along the back fence").
- **Live 3D view** built from the same plan, so every chat edit appears in 3D right away. The chat
  can also change things that only show in 3D: wall height and colours, gable or flat roofs,
  multiple floors, time of day (sunset, night lighting) and camera angle ("show me from the front").
- **Sketch to plan.** Attach a photo of a hand sketch (📎, paste or drag and drop) and the AI turns
  it into a plan. You can also speak instead of typing (🎙️, in Chrome or Edge).
- **Local rules and permits.** Enter a country, state and city, or just tell the chat where you'll
  build. Gemini uses Google Search to find the building codes, zoning rules (setbacks, FAR/FSI,
  height), fire, accessibility and energy codes, and the permits and approvals needed, with links
  to sources. The chat then follows those rules, and **Run compliance check** tests your plan
  against them, with a ✨ Fix it button for each issue.
- **Share and export:** a self-contained **3D viewer `.html`** (anyone can double-click it), a
  `.glb` 3D model (for Blender, SketchUp or AR viewers), 3D and 2D `.png` images, a 2D `.svg`, and
  a `.json` project file you can reopen later.
- Undo/redo, autosave in the browser, multiple floors, snapping, and keyboard shortcuts (arrow keys
  to nudge, Shift for 1 m steps, ⌘D to duplicate, Delete, Esc).

> ⚠️ The regulation summaries are AI-generated research to help you get started. Always confirm
> them with your local authority and a licensed professional before you build.

## Power tools

- **Design options**: turn on *Options* in the chat (or ask for "options") and Gemini researches the web, then draws 2-3 alternatives with pros, cons and rough costs. Hover to preview on the canvas, click *Use this*, switch any time, then keep editing.
- **Structure that stays aligned**: columns, beams and footings follow rooms and walls when you move or resize them. *Instant frame* places a full frame from the walls in one click, and the structure check flags floating columns, missing footings and long spans.
- **Select and edit anything**: box-select, ⌘A, Shift/⌘-click, copy/cut/paste, R to rotate, align and distribute, edit many items at once, hide and lock, a Layers panel listing everything, and a raw JSON editor for any element.
- **Right-click menu** on the plan and a **⌘K command palette** for every action.
- **PDF export** (Share → PDF document, or ⌘P): cover, schedules, every floor plan with dimensions, structural plans and member schedule, six 3D views plus an X-ray view, site, regulations, build guide and interiors.
- **Collapsible, resizable panels**: `[` left panel, `]` chat, `\` focus mode; drag panel edges to resize.

## Measurements, units and validation

- **Always-on measurements**: dimension chains around the building, wall lengths when zoomed in, a live size while drawing, temporary dimensions on the selection (its size, and its clear distance to the nearest walls; doors and windows are measured from both wall ends), and the cursor position.
- **Units**: metres, centimetres, millimetres, feet-inches or inches (the ruler menu on the canvas, or Edit → Units). Every length box accepts any unit: `4.5`, `450cm`, `4500mm`, `14'9"`, `12ft 6in` or `1.2m + 30cm`. Arrow keys nudge the value. Drawings are always stored in metres.
- **Validation**: `backend/app/schema.py` defines one Pydantic model per element type, with ranges, enums and colour formats. Every edit the AI makes (chat, options, structure, interiors, imported plans) is validated before it reaches you: out-of-range values are clamped, invalid optional fields are dropped, and broken elements are skipped. The chat shows what the validator changed. The same rules are exported to `frontend/src/lib/schema.json`, so editor inputs, the JSON editor and the Project panel's problem list check against identical rules. After changing the models, run `uv run python -m app.schema`; a test fails if you forget. `POST /api/validate` checks a drawing, an element or a list of operations.

## AutoCAD-style output

- **CAD view** (the *CAD* button on the canvas): a black drafting view with AutoCAD layer colours, wall poché, door swings, glazing lines and a structural grid with bubbles. Selection and editing keep working in this view.
- **DXF export** (Share → AutoCAD drawing, or "dxf" in ⌘K): one DXF R12 file containing every floor, laid out side by side and drawn 1:1, in millimetres for metric units or inches for imperial. It uses the layers A-WALL, A-WALL-PATT, A-DOOR, A-GLAZ, A-FLOR-STRS, A-FURN, A-AREA-IDEN, A-ANNO-DIMS, A-ANNO-TEXT, A-SITE, L-PLNT, L-SITE, S-GRID, S-COLS, S-BEAM and S-FNDN, with CENTER, HIDDEN and PHANTOM linetypes. It opens in AutoCAD, BricsCAD, DraftSight, LibreCAD and QCAD.
- **Construction drawings in the PDF**: A3 vector sheets at a true standard scale (1:50, 1:100, …), one floor plan per level (A-101…) and one structural framing plan per level (S-101…). Each sheet has real lineweights, a scale bar, a north arrow and a title block.

## Elevations, sections, cost and review

- **Elevations and sections**: the *Elevations* view draws the front, back, left and right
  elevations and two sections (A-A and B-B) live from the plan: walls, doors and windows at their
  real sill and head heights, flat or gable roofs, trees, level datums and height dimensions.
  Drag the cut line on the key plan to move a section. Each view downloads as SVG, and all of
  them go into the DXF and onto A3 sheets A-201 (elevations) and A-301 (sections) in the PDF.
- **Cost estimate** (*Cost* tab): a bill of quantities measured from the drawing (foundations,
  concrete, steel, masonry, plaster, paint, flooring by material, doors, windows, roof,
  waterproofing, services, landscape), priced in INR, USD, GBP, EUR, AED, AUD, CAD or SGD.
  Every rate is editable. You can choose basic, standard or premium finishes and set
  contingency, fees and tax. **Local rates** asks Gemini to search the web for current rates near
  your site, and every value is validated before it is used. Exports as CSV and appears in the PDF.
- **Design checks** (*Review* tab): instant offline checks for room sizes, 10% daylight,
  ventilation, door widths, stair risers and treads, overlaps, rooms outside the plot, and upper
  floors without stairs. You get a score, *Show on plan*, and one-click fixes (add a window,
  widen a door, fix the steps).
- **Versions** (*Review → Versions*): save named versions, compare any version with the current
  design (added, removed and changed items, area change, highlighted on the plan) and restore
  safely.
- The chat can open all of these: "show me the front elevation", "cut a section through the
  kitchen", "how much will this cost?", "check my design", "save this as version 2".

## Photorealistic photos

The **Photos** view creates lifelike pictures of the house with Gemini image generation.

- **Views:** choose the street corner, front, back, either side, aerial and garden, plus any rooms
  for interiors.
- **Light and mood:** morning, midday, golden hour, dusk or night; a season including monsoon; and
  an optional style ("modern tropical", "Kerala") and notes.
- **Kept to your design:** each photo is guided by the 3D model shot from the same camera, plus the
  measured elevation drawing for facades and the floor plan for interiors. The written
  specification (storeys, size, wall and roof materials and colours, doors and windows per facade,
  landscaping, location) is sent with it, so the photo keeps your design's shape, windows and doors.
- **Working with photos:** open any photo full screen and drag a slider to compare it with the 3D
  model. You can download, regenerate or delete photos. They are saved in the browser and added to
  the PDF.
- **From the chat:** "show me what it will look like at dusk", "make an aerial photo".

The app tries the newest Gemini image models first and uses the first one your key supports. To
choose one yourself, set `GEMINI_IMAGE_MODEL` in `backend/.env`.

## Google Maps

- The **Map** view opens on the real **Google Maps** (embedded, with search, satellite view and
  Google's own place results). No API key is needed. **Plot editor** switches to the editable map,
  where you click to place your plot and see your building outline, nearby places and pins.
- **Pasting** works with anything Google Maps gives you:
  - the phone app's **Share** text ("Place name, address" followed by a `maps.app.goo.gl` link);
  - full links (`/place/…`, `@lat,lng`, `?q=`);
  - **plus codes** (`7JVW+HG Bengaluru` or `8FVC9G8F+6X`);
  - plain coordinates.

  If you haven't placed a plot yet, the pasted place becomes your plot. Links that carry only a
  place name are looked up by name. If that only works for the street or area, the plot is
  placed approximately and you're told so.
- **Saved places**: import Google My Maps **KML**, Google Takeout **Saved Places.json** or
  Takeout saved-list **CSV** files with the upload button. Each pin offers *Use as my plot*,
  *Open in Google Maps* and *Directions*.
- **Optional `GOOGLE_MAPS_API_KEY`** in `backend/.env` (it stays on the server):
  - with the **Map Tiles API** enabled, the Plot editor uses Google map and satellite imagery
    by default;
  - with the **Geocoding API** enabled, name-only links and plus codes are matched by Google
    instead of OpenStreetMap.

## Setup

Requirements: [uv](https://docs.astral.sh/uv/), Node 20+, and a Gemini API key from
<https://aistudio.google.com/apikey>.

```bash
cp backend/.env.example backend/.env    # then put your key in GEMINI_API_KEY
./dev.sh                                # backend on :8000, app on http://localhost:5173
```

Or start each part separately:

```bash
cd backend  && uv sync && uv run uvicorn app.main:app --reload --port 8000
cd frontend && npm install && npm run dev
```

To pick a model, set `GEMINI_MODEL` in `backend/.env` (default: `gemini-3.5-flash`).

**Single-server mode:** run `npm run build` in `frontend/`. FastAPI then serves the built app from
`frontend/dist` at http://localhost:8000.

## Docker

```bash
cp backend/.env.example backend/.env    # then put your key in GEMINI_API_KEY
docker compose up --build               # open http://localhost:8080
```

There are two containers:

- `backend`: FastAPI and uvicorn. It reads `GEMINI_API_KEY` and `GEMINI_MODEL` from `backend/.env`.
- `frontend`: the built React app, served by nginx. nginx also forwards `/api` to the backend.

Set `PORT=9000 docker compose up` to use a different port.

## Tests

```bash
cd backend  && uv run pytest -q     # API tests, with Gemini mocked
cd frontend && npm test             # drawing model, units, validation, CAD/DXF, pins, PDF
```

## How it works

```
frontend/ (React + Vite)                         backend/ (FastAPI)
  Plan2D.jsx   SVG plan editor                     POST /api/chat         Gemini → JSON edit operations
  Scene3D.jsx  three.js / react-three-fiber        POST /api/regulations  Gemini + Google Search grounding
  ChatPanel    chat, images, voice                 POST /api/compliance   Gemini plan check
  lib/drawing.js  element model + applyOperations  GET  /api/health
```

The drawing is a JSON list of elements in meters (rooms, walls, doors, windows, furniture, trees,
lawns, pools and so on). For each chat message the backend sends Gemini the conversation, the
current drawing, the selected element ids, the loaded regulations and any images. Gemini replies
with a message plus a list of operations: `add`, `update`, `move`, `duplicate`, `delete`, `clear`,
`settings`, `set_location` and `view`. The frontend applies them as one undoable step. The element
vocabulary is defined in [backend/app/prompts.py](backend/app/prompts.py).
