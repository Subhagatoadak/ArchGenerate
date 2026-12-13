"""Request/response schemas for the ArchGenerate API."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


# ---------------------------------------------------------------------------
# Drawing
# ---------------------------------------------------------------------------
# Drawing elements are kept as free-form dicts so the frontend and the model
# can evolve the element vocabulary without schema churn. Every element has
# at least an ``id`` and a ``type``; see prompts.DRAWING_SPEC for the shapes.


class Drawing(BaseModel):
    name: str = "Untitled plan"
    units: str = "m"
    settings: dict[str, Any] = Field(default_factory=dict)
    elements: list[dict[str, Any]] = Field(default_factory=list)


OperationKind = Literal[
    "add", "update", "delete", "clear", "move", "duplicate", "settings", "set_location", "view"
]


class Operation(BaseModel):
    """One edit the frontend applies to the drawing (or to the UI)."""

    model_config = ConfigDict(extra="ignore")

    op: OperationKind
    element: dict[str, Any] | None = None  # add
    id: str | None = None  # update / delete / move / duplicate
    changes: dict[str, Any] | None = None  # update
    dx: float | None = None  # move / duplicate offset
    dy: float | None = None
    new_id: str | None = None  # duplicate
    settings: dict[str, Any] | None = None  # settings
    location: dict[str, Any] | None = None  # set_location
    mode: Literal["2d", "3d"] | None = None  # view
    camera: str | None = None  # view (3D camera preset)


# ---------------------------------------------------------------------------
# Location / regulations
# ---------------------------------------------------------------------------


class Location(BaseModel):
    country: str
    state: str = ""
    city: str = ""
    building_type: str = "Residential - single family house"
    plot_area: str = ""
    floors: str = ""
    notes: str = ""


class RegulationItem(BaseModel):
    title: str
    authority: str = ""
    instrument_type: str = ""
    description: str = ""
    key_requirements: list[str] = Field(default_factory=list)
    reference_url: str = ""


class RegulationCategory(BaseModel):
    name: str
    items: list[RegulationItem] = Field(default_factory=list)


class Permit(BaseModel):
    name: str
    authority: str = ""
    when: str = ""
    documents: list[str] = Field(default_factory=list)


class Source(BaseModel):
    title: str = ""
    uri: str


class RegulationsResponse(BaseModel):
    location: Location
    summary: str = ""
    categories: list[RegulationCategory] = Field(default_factory=list)
    permits: list[Permit] = Field(default_factory=list)
    design_constraints: list[str] = Field(default_factory=list)
    disclaimer: str = ""
    sources: list[Source] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Chat
# ---------------------------------------------------------------------------


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class Attachment(BaseModel):
    mime_type: str
    data: str  # base64, no data: prefix


class ChatRequest(BaseModel):
    messages: list[ChatMessage]
    attachments: list[Attachment] = Field(default_factory=list)
    drawing: Drawing
    selected_ids: list[str] = Field(default_factory=list)
    regulations: RegulationsResponse | None = None


class ChatResponse(BaseModel):
    message: str
    operations: list[Operation] = Field(default_factory=list)
    suggestions: list[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Compliance check
# ---------------------------------------------------------------------------


class ComplianceRequest(BaseModel):
    drawing: Drawing
    regulations: RegulationsResponse


class ComplianceIssue(BaseModel):
    severity: Literal["info", "warning", "violation"] = "warning"
    rule: str = ""
    finding: str = ""
    recommendation: str = ""
    element_ids: list[str] = Field(default_factory=list)


class ComplianceResponse(BaseModel):
    overall: str = ""
    score: int | None = None
    issues: list[ComplianceIssue] = Field(default_factory=list)
