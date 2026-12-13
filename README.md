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
cd frontend && npm test             # drawing model, operations, undo history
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
