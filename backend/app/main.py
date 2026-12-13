"""ArchGenerate FastAPI application."""

from __future__ import annotations

import base64
import json
import logging
import os
from functools import lru_cache
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from google.genai import types
from pydantic import ValidationError

from .gemini_client import GeminiError, GeminiService
from .models import (
    ChatRequest,
    ChatResponse,
    ComplianceIssue,
    ComplianceRequest,
    ComplianceResponse,
    Location,
    Operation,
    Permit,
    RegulationCategory,
    RegulationItem,
    RegulationsResponse,
    Source,
)
from .prompts import CHAT_SYSTEM, COMPLIANCE_SYSTEM, REGULATIONS_SYSTEM

load_dotenv(Path(__file__).resolve().parent.parent / ".env")
log = logging.getLogger("archgenerate")

MAX_HISTORY = 24
MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024

app = FastAPI(title="ArchGenerate API", version="0.1.0")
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


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------


@app.get("/api/health")
def health(gemini: GeminiService = Depends(get_gemini)) -> dict[str, Any]:
    return {"ok": True, "gemini_configured": gemini.configured, "model": gemini.model}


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
        "CURRENT DRAWING (JSON):\n"
        + json.dumps(req.drawing.model_dump(), separators=(",", ":"))
        + f"\n\nSELECTED ELEMENT IDS: {json.dumps(req.selected_ids)}"
        + f"\n\nREGULATIONS:\n{_regulations_brief(req.regulations)}"
        + f"\n\nUSER REQUEST:\n{history[-1].content}"
    )
    parts = [types.Part(text=context)]
    for att in req.attachments:
        try:
            data = base64.b64decode(att.data, validate=True)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Attachment is not valid base64.") from exc
        if len(data) > MAX_ATTACHMENT_BYTES:
            raise HTTPException(status_code=413, detail="Attachment is larger than 8 MB.")
        parts.append(types.Part.from_bytes(data=data, mime_type=att.mime_type))
    contents.append(types.Content(role="user", parts=parts))

    result = _call(gemini.generate_json, CHAT_SYSTEM, contents, temperature=0.5)
    data = result.data
    suggestions = data.get("suggestions")
    return ChatResponse(
        message=str(data.get("message") or "Done."),
        operations=parse_operations(data.get("operations")),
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
