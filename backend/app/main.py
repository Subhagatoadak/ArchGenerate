"""ArchGenerate FastAPI application."""

from __future__ import annotations

import base64
import binascii
import json
import logging
import os
from functools import lru_cache
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from google.genai import types
from pydantic import ValidationError

from .gemini_client import GeminiError, GeminiService
from .geo import GeoError, GeoService, nearby_brief
from .gmaps import GoogleMaps, GoogleMapsError
from .schema import sanitize_operations, validate_drawing, validate_element
from .models import (
    RenderRequest,
    RenderResponse,
    CostRatesRequest,
    CostRatesResponse,
    RateItem,
    DesignOption,
    AIResult,
    Attachment,
    ChatRequest,
    ChatResponse,
    ComplianceIssue,
    ComplianceRequest,
    ComplianceResponse,
    ImportPlanRequest,
    InteriorRequest,
    MapLinkRequest,
    ValidateRequest,
    Location,
    NearbyRequest,
    ProjectContext,
    Operation,
    Permit,
    RegulationCategory,
    RegulationItem,
    RegulationsResponse,
    SiteAnalysisRequest,
    Source,
)
from .render import render_prompt
from .prompts import (
    BUILD_GUIDE_SYSTEM,
    COST_RATES_SYSTEM,
    CHAT_SYSTEM,
    COMPLIANCE_SYSTEM,
    IMPORT_PLAN_SYSTEM,
    INTERIOR_SYSTEM,
    REGULATIONS_SYSTEM,
    SITE_ANALYSIS_SYSTEM,
    STRUCTURAL_SYSTEM,
)

load_dotenv(Path(__file__).resolve().parent.parent / ".env")
log = logging.getLogger("archgenerate")

MAX_HISTORY = 24
MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024
ALLOWED_MIME = ("image/", "application/pdf")
CHAT_WEB_SEARCH = os.getenv("CHAT_WEB_SEARCH", "1").lower() not in ("0", "false", "no")

app = FastAPI(title="ArchGenerate API", version="0.2.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)


@lru_cache
def _service() -> GeminiService:
    return GeminiService()


def get_gemini() -> GeminiService:
    return _service()


@lru_cache
def _geo() -> GeoService:
    return GeoService()


@lru_cache
def _gmaps() -> GoogleMaps:
    return GoogleMaps(api_key=os.getenv("GOOGLE_MAPS_API_KEY", ""))


def get_gmaps() -> GoogleMaps:
    return _gmaps()


def get_geo() -> GeoService:
    return _geo()


def _geo_call(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except GeoError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


def _call(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except GeminiError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _items(raw: Any, model) -> list:
    """Validate a list of dicts leniently: drop entries the model got wrong."""
    out = []
    for entry in raw if isinstance(raw, list) else []:
        try:
            out.append(model.model_validate(entry))
        except ValidationError:
            log.info("Dropping invalid %s: %r", model.__name__, entry)
    return out


def parse_operations(raw: Any) -> list[Operation]:
    return _items(raw, Operation)


def clean_operations(raw: Any, drawing: Any) -> tuple[list[Operation], list[str]]:
    """Parse leniently, then validate every element against the Pydantic schema."""
    elements = getattr(drawing, "elements", None) or []
    ops, notes = sanitize_operations(parse_operations(raw), elements)
    for n in notes:
        log.info("validation: %s", n)
    return ops, notes


def parse_options(raw: Any, drawing: Any = None) -> list[DesignOption]:
    """Lenient: keep every option that has a title; drop broken operations inside it."""
    if not isinstance(raw, list):
        return []
    out: list[DesignOption] = []
    for o in raw[:4]:
        if not isinstance(o, dict) or not o.get("title"):
            continue
        out.append(
            DesignOption(
                title=str(o["title"]),
                summary=str(o.get("summary") or ""),
                highlights=[str(x) for x in o.get("highlights") or []][:6],
                tradeoffs=[str(x) for x in o.get("tradeoffs") or []][:4],
                est_cost=str(o.get("est_cost") or ""),
                operations=clean_operations(o.get("operations"), drawing)[0],
            )
        )
    return out


def _regulations_brief(reg: RegulationsResponse | None) -> str:
    if reg is None:
        return "No regulations loaded."
    loc = reg.location
    lines = [
        f"Location: {', '.join(p for p in [loc.city, loc.state, loc.country] if p)}; "
        f"building type: {loc.building_type}",
        f"Summary: {reg.summary}",
    ]
    if reg.design_constraints:
        lines.append("Design constraints:")
        lines += [f"- {c}" for c in reg.design_constraints]
    for cat in reg.categories:
        for item in cat.items:
            if item.key_requirements:
                lines.append(f"{cat.name} / {item.title}: " + "; ".join(item.key_requirements[:6]))
    return "\n".join(lines)


def _attachment_parts(attachments: list[Attachment]) -> list[types.Part]:
    parts = []
    for att in attachments:
        if not att.mime_type.startswith(ALLOWED_MIME):
            raise HTTPException(status_code=415, detail=f"Unsupported attachment type {att.mime_type}.")
        try:
            data = base64.b64decode(att.data, validate=True)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Attachment is not valid base64.") from exc
        if len(data) > MAX_ATTACHMENT_BYTES:
            raise HTTPException(status_code=413, detail="Attachment is larger than 15 MB.")
        parts.append(types.Part.from_bytes(data=data, mime_type=att.mime_type))
    return parts


def _site_brief(site: dict[str, Any] | None) -> str:
    if not site:
        return "Not set (ask the user where they will build if it matters)."
    return (
        f"{site.get('address') or ''} (lat {site.get('lat')}, lon {site.get('lon')}); "
        f"city {site.get('city') or '?'}, state {site.get('state') or '?'}, country {site.get('country') or '?'}"
    )


def _json(obj: Any, limit: int = 6000) -> str:
    text = json.dumps(obj, separators=(",", ":"), ensure_ascii=False, default=str)
    return text if len(text) <= limit else text[:limit] + "...(truncated)"


def context_text(
    *,
    drawing,
    site=None,
    nearby=None,
    site_analysis=None,
    regulations=None,
    structural=None,
    preferences: str = "",
) -> str:
    site_d = site.model_dump() if hasattr(site, "model_dump") else site
    blocks = [
        "CURRENT DRAWING (JSON):\n" + json.dumps(drawing.model_dump(), separators=(",", ":")),
        "SITE LOCATION:\n" + _site_brief(site_d),
        "NEARBY AMENITIES:\n" + nearby_brief(nearby),
        "SITE ANALYSIS:\n" + (_json(site_analysis, 3000) if site_analysis else "Not run."),
        "REGULATIONS:\n" + _regulations_brief(regulations),
        "STRUCTURAL DESIGN:\n"
        + (
            _json({k: structural.get(k) for k in ("summary", "system", "foundation", "materials", "members") if k in structural}, 3000)
            if structural
            else "Not designed yet."
        ),
    ]
    if preferences:
        blocks.append("USER PREFERENCES:\n" + preferences)
    return "\n\n".join(blocks)


def _ctx(req: ProjectContext) -> str:
    return context_text(
        drawing=req.drawing,
        site=req.site,
        nearby=req.nearby,
        site_analysis=req.site_analysis,
        regulations=req.regulations,
        structural=req.structural,
        preferences=req.preferences,
    )


def _report(
    gemini: GeminiService, system: str, prompt: str, *, search: bool, temperature: float = 0.3, drawing: Any = None
) -> AIResult:
    result = _call(gemini.generate_json, system, prompt, use_search=search, temperature=temperature)
    data = dict(result.data)
    ops, warnings = clean_operations(data.pop("operations", None), drawing)
    return AIResult(report=data, operations=ops, sources=_items(result.sources, Source), warnings=warnings)


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------


@app.get("/api/health")
def health(gemini: GeminiService = Depends(get_gemini), gmaps: GoogleMaps = Depends(get_gmaps)) -> dict[str, Any]:
    return {
        "ok": True,
        "gemini_configured": gemini.configured,
        "model": gemini.model,
        "google_maps": gmaps.configured,
    }


@app.post("/api/validate")
def validate(req: ValidateRequest) -> dict[str, Any]:
    """Check a drawing, one element, or a list of operations against the shared schema."""
    out: dict[str, Any] = {}
    if req.drawing is not None:
        out.update(validate_drawing(req.drawing))
    if req.element is not None:
        clean, notes = validate_element(req.element)
        out["element"] = clean
        out["notes"] = notes
        out.setdefault("valid", clean is not None and not notes)
    if req.operations is not None:
        elements = (req.drawing or {}).get("elements") or []
        ops, notes = sanitize_operations(parse_operations(req.operations), elements)
        out["operations"] = [o.model_dump(exclude_none=True) for o in ops]
        out["warnings"] = notes
    return out


@app.post("/api/chat", response_model=ChatResponse)
def chat(req: ChatRequest, gemini: GeminiService = Depends(get_gemini)) -> ChatResponse:
    if not req.messages or req.messages[-1].role != "user":
        raise HTTPException(status_code=400, detail="The last message must be from the user.")

    history = req.messages[-MAX_HISTORY:]
    contents: list[types.Content] = [
        types.Content(
            role="model" if m.role == "assistant" else "user",
            parts=[types.Part(text=m.content or "(empty)")],
        )
        for m in history[:-1]
    ]
    # Gemini requires the conversation to start with a user turn.
    while contents and contents[0].role != "user":
        contents.pop(0)

    context = (
        context_text(
            drawing=req.drawing,
            site=req.site,
            nearby=req.nearby,
            site_analysis=req.site_analysis,
            regulations=req.regulations,
            structural=req.structural,
        )
        + f"\n\nSELECTED ELEMENT IDS: {json.dumps(req.selected_ids)}"
        + (
            "\n\nThe user wants OPTIONS: return 2-3 distinct alternatives in \"options\" "
            "(each with its own operations) and leave \"operations\" empty."
            if req.want_options
            else ""
        )
        + f"\n\nUSER REQUEST:\n{history[-1].content}"
    )
    parts = [types.Part(text=context), *_attachment_parts(req.attachments)]
    contents.append(types.Content(role="user", parts=parts))

    result = _call(gemini.generate_json, CHAT_SYSTEM, contents, use_search=CHAT_WEB_SEARCH, temperature=0.5)
    data = result.data
    suggestions = data.get("suggestions")
    options = parse_options(data.get("options"), req.drawing)
    ops, warnings = ([], []) if options else clean_operations(data.get("operations"), req.drawing)
    return ChatResponse(
        message=str(data.get("message") or "Done."),
        operations=ops,
        warnings=warnings,
        options=options,
        suggestions=[str(s) for s in suggestions][:4] if isinstance(suggestions, list) else [],
        sources=_items(result.sources, Source)[:8],
    )


# ----------------------------------------------------------------- maps


@app.post("/api/geo/resolve-url")
def geo_resolve_url(
    req: MapLinkRequest, gmaps: GoogleMaps = Depends(get_gmaps), geo: GeoService = Depends(get_geo)
) -> dict[str, Any]:
    """Turn pasted text into a pin: Google Maps links (short links and share text too), plus codes, coordinates."""

    def nominatim(query: str) -> dict[str, Any] | None:
        try:
            hits = geo.search(query)
        except Exception:  # noqa: BLE001 - a failed lookup just means "not found"
            return None
        return {"lat": hits[0]["lat"], "lng": hits[0]["lon"], "address": hits[0].get("display_name")} if hits else None

    try:
        return gmaps.resolve(req.url, geocode=nominatim)
    except GoogleMapsError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e


@app.get("/api/geo/google-session")
def geo_google_session(
    map_type: str = Query("satellite", pattern="^(roadmap|satellite|terrain)$"), gmaps: GoogleMaps = Depends(get_gmaps)
) -> dict[str, Any]:
    """Session for Google's Map Tiles API. Only available when GOOGLE_MAPS_API_KEY is set."""
    if not gmaps.configured:
        raise HTTPException(status_code=404, detail="Google Maps is not configured (set GOOGLE_MAPS_API_KEY).")
    try:
        return gmaps.tile_session(map_type)
    except GoogleMapsError as e:
        raise HTTPException(status_code=502, detail=str(e)) from e


@app.get("/api/geo/google-tile/{map_type}/{z}/{x}/{y}", include_in_schema=False)
def geo_google_tile(map_type: str, z: int, x: int, y: int, gmaps: GoogleMaps = Depends(get_gmaps)) -> Response:
    if map_type not in ("roadmap", "satellite", "terrain") or not (0 <= z <= 22) or not gmaps.configured:
        raise HTTPException(status_code=404)
    n = 1 << z
    if not (0 <= x < n and 0 <= y < n):
        raise HTTPException(status_code=404)
    try:
        body, ctype = gmaps.tile(map_type, z, x, y)
    except GoogleMapsError as e:
        raise HTTPException(status_code=502, detail=str(e)) from e
    return Response(body, media_type=ctype, headers={"Cache-Control": "private, max-age=86400"})


@app.get("/api/geo/search")
def geo_search(q: str = Query(min_length=2, max_length=200), geo: GeoService = Depends(get_geo)):
    return _geo_call(geo.search, q)


@app.get("/api/geo/reverse")
def geo_reverse(
    lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180), geo: GeoService = Depends(get_geo)
):
    return _geo_call(geo.reverse, lat, lon)


@app.post("/api/geo/nearby")
def geo_nearby(req: NearbyRequest, geo: GeoService = Depends(get_geo)):
    if not (-90 <= req.lat <= 90 and -180 <= req.lon <= 180):
        raise HTTPException(status_code=400, detail="Invalid coordinates.")
    return {"lat": req.lat, "lon": req.lon, "categories": _geo_call(geo.nearby, req.lat, req.lon, req.categories)}


# ----------------------------------------------------------------- AI studios


@app.post("/api/site-analysis", response_model=AIResult)
def site_analysis(req: SiteAnalysisRequest, gemini: GeminiService = Depends(get_gemini)) -> AIResult:
    prompt = (
        "SITE:\n" + _site_brief(req.site.model_dump())
        + f"\nBUILDING TYPE: {req.building_type or 'not specified'}"
        + "\n\nNEARBY AMENITIES:\n" + nearby_brief(req.nearby)
    )
    return _report(gemini, SITE_ANALYSIS_SYSTEM, prompt, search=True)


@app.post("/api/structural", response_model=AIResult)
def structural(req: ProjectContext, gemini: GeminiService = Depends(get_gemini)) -> AIResult:
    if not any(e.get("type") == "room" for e in req.drawing.elements):
        raise HTTPException(status_code=400, detail="Add some rooms to the plan first.")
    return _report(gemini, STRUCTURAL_SYSTEM, _ctx(req), search=True, temperature=0.2, drawing=req.drawing)


@app.post("/api/build-guide", response_model=AIResult)
def build_guide(req: ProjectContext, gemini: GeminiService = Depends(get_gemini)) -> AIResult:
    if not req.drawing.elements:
        raise HTTPException(status_code=400, detail="Design something first.")
    return _report(gemini, BUILD_GUIDE_SYSTEM, _ctx(req), search=True, drawing=req.drawing)


@app.post("/api/interior", response_model=AIResult)
def interior(req: InteriorRequest, gemini: GeminiService = Depends(get_gemini)) -> AIResult:
    if not any(e.get("type") == "room" for e in req.drawing.elements):
        raise HTTPException(status_code=400, detail="Add some rooms to the plan first.")
    prompt = (
        _ctx(req)
        + f"\n\nSTYLE: {req.style}\nBUDGET: {req.budget}"
        + f"\nROOMS TO DESIGN: {json.dumps(req.room_ids) if req.room_ids else 'all rooms'}"
    )
    return _report(gemini, INTERIOR_SYSTEM, prompt, search=True, temperature=0.6, drawing=req.drawing)


@app.post("/api/cost-rates", response_model=CostRatesResponse)
def cost_rates(req: CostRatesRequest, gemini: GeminiService = Depends(get_gemini)) -> CostRatesResponse:
    items = "\n".join(
        f"- {i.key}: {i.label} (per {i.unit})" + (f" [current guess {i.current:g}]" if i.current else "") for i in req.items
    )
    prompt = f"LOCATION: {req.location}\nCURRENCY: {req.currency}\nQUALITY: {req.quality}\n\nITEMS:\n{items}"
    result = _call(gemini.generate_json, COST_RATES_SYSTEM, prompt, use_search=True, temperature=0.2)
    rates, warnings = clean_rates(result.data.get("rates"), req.items)
    return CostRatesResponse(
        currency=req.currency, rates=rates, notes=str(result.data.get("notes") or "")[:1000],
        sources=_items(result.sources, Source), warnings=warnings,
    )


def clean_rates(raw: Any, items: list[RateItem]) -> tuple[dict[str, float], list[str]]:
    """Keep only requested keys with sane positive numbers; flag wild jumps from the current value."""
    out: dict[str, float] = {}
    warnings: list[str] = []
    wanted = {i.key: i for i in items}
    if not isinstance(raw, dict):
        return out, ["The AI did not return any rates."]
    for key, value in raw.items():
        item = wanted.get(key)
        if item is None:
            warnings.append(f"Ignored unknown rate '{key}'.")
            continue
        try:
            number = float(str(value).replace(",", "")) if not isinstance(value, (int, float)) else float(value)
        except ValueError:
            warnings.append(f"Ignored {item.label}: '{value}' is not a number.")
            continue
        if not (0 < number < 1e9) or number != number:
            warnings.append(f"Ignored {item.label}: {number:g} is out of range.")
            continue
        if item.current and not (item.current / 20 <= number <= item.current * 20):
            warnings.append(f"Ignored {item.label}: {number:g} is far from the expected {item.current:g}.")
            continue
        out[key] = round(number, 2)
    return out, warnings


@app.post("/api/render", response_model=RenderResponse)
def render(req: RenderRequest, gemini: GeminiService = Depends(get_gemini)) -> RenderResponse:
    """Photorealistic image of the design from one view, guided by the 3D model / elevation images."""
    if not any(e.get("type") in ("room", "wall") for e in req.drawing.elements):
        raise HTTPException(status_code=400, detail="Design the house first: there are no rooms or walls to render.")
    if req.view == "interior" and not any(e.get("id") == req.room_id and e.get("type") == "room" for e in req.drawing.elements):
        raise HTTPException(status_code=422, detail="Pick a room for the interior view.")
    images: list[tuple[bytes, str]] = []
    for ref in req.references:
        try:
            raw = base64.b64decode(ref.data, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise HTTPException(status_code=422, detail=f"Reference image ({ref.kind}) is not valid base64.") from exc
        if not raw.startswith((b"\x89PNG", b"\xff\xd8", b"RIFF")):
            raise HTTPException(status_code=422, detail=f"Reference image ({ref.kind}) is not a PNG, JPEG or WebP image.")
        images.append((raw, ref.mime_type))
    prompt = render_prompt(
        req.drawing.model_dump(), req.view, time_of_day=req.time_of_day, season=req.season, style=req.style,
        extra=req.extra, location=req.location, room_id=req.room_id, references=[r.kind for r in req.references],
    )
    result = _call(gemini.generate_image, prompt, images, aspect_ratio=req.aspect_ratio)
    return RenderResponse(
        image=base64.b64encode(result.data).decode(), mime_type=result.mime_type, view=req.view,
        model=result.model, prompt=prompt, note=result.text[:500],
    )


@app.post("/api/import-plan", response_model=ChatResponse)
def import_plan(req: ImportPlanRequest, gemini: GeminiService = Depends(get_gemini)) -> ChatResponse:
    if not req.attachments:
        raise HTTPException(status_code=400, detail="Attach an image or PDF of the plan.")
    text = "Recreate this plan as editable elements."
    if req.notes:
        text += f"\nUser notes: {req.notes}"
    contents = [types.Content(role="user", parts=[types.Part(text=text), *_attachment_parts(req.attachments)])]
    result = _call(gemini.generate_json, IMPORT_PLAN_SYSTEM, contents, temperature=0.2)
    data = result.data
    suggestions = data.get("suggestions")
    ops, warnings = clean_operations(data.get("operations"), None)
    return ChatResponse(
        message=str(data.get("message") or "Imported your plan."),
        operations=ops,
        warnings=warnings,
        suggestions=[str(s) for s in suggestions][:4] if isinstance(suggestions, list) else [],
    )


@app.post("/api/regulations", response_model=RegulationsResponse)
def regulations(loc: Location, gemini: GeminiService = Depends(get_gemini)) -> RegulationsResponse:
    if not loc.country.strip():
        raise HTTPException(status_code=400, detail="Country is required.")
    prompt = (
        "Find the legal instruments and requirements for this project:\n"
        + json.dumps(loc.model_dump(), indent=2)
    )
    result = _call(gemini.generate_json, REGULATIONS_SYSTEM, prompt, use_search=True, temperature=0.2)
    data = result.data
    constraints = data.get("design_constraints")
    return RegulationsResponse(
        location=loc,
        summary=str(data.get("summary") or ""),
        categories=[
            RegulationCategory(name=str(c["name"]), items=_items(c.get("items"), RegulationItem))
            for c in (data.get("categories") or [])
            if isinstance(c, dict) and c.get("name")
        ],
        permits=_items(data.get("permits"), Permit),
        design_constraints=[str(c) for c in constraints] if isinstance(constraints, list) else [],
        disclaimer=str(
            data.get("disclaimer")
            or "AI-generated summary. Verify every requirement with the local authority."
        ),
        sources=_items(result.sources, Source),
    )


@app.post("/api/compliance", response_model=ComplianceResponse)
def compliance(req: ComplianceRequest, gemini: GeminiService = Depends(get_gemini)) -> ComplianceResponse:
    prompt = (
        "REGULATIONS:\n"
        + req.regulations.model_dump_json()
        + "\n\nDRAWING:\n"
        + req.drawing.model_dump_json()
    )
    result = _call(gemini.generate_json, COMPLIANCE_SYSTEM, prompt, temperature=0.2)
    data = result.data
    score = data.get("score")
    return ComplianceResponse(
        overall=str(data.get("overall") or ""),
        score=int(score) if isinstance(score, (int, float)) else None,
        issues=_items(data.get("issues"), ComplianceIssue),
    )


# ---------------------------------------------------------------------------
# Serve the built React app (frontend/dist) when present.
# ---------------------------------------------------------------------------

DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if DIST.is_dir():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str) -> FileResponse:
        target = (DIST / path).resolve()
        if path and target.is_file() and DIST in target.parents:
            return FileResponse(target)
        return FileResponse(DIST / "index.html")
