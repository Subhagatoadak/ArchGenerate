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
    "add", "update", "delete", "clear", "move", "duplicate", "settings", "set_location", "view",
    "action",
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
    mode: Literal["2d", "3d", "map"] | None = None  # view
    camera: str | None = None  # view (3D camera preset)
    action: str | None = None  # action: run an app feature (structural_design, build_guide, ...)
    args: dict[str, Any] | None = None  # action arguments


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
    site: dict[str, Any] | None = None
    nearby: list[dict[str, Any]] | None = None
    site_analysis: dict[str, Any] | None = None
    structural: dict[str, Any] | None = None
    want_options: bool = False  # user asked for several alternatives to choose from


class ValidateRequest(BaseModel):
    drawing: dict[str, Any] | None = None
    element: dict[str, Any] | None = None
    operations: list[dict[str, Any]] | None = None


class MapLinkRequest(BaseModel):
    url: str = Field(min_length=3, max_length=2000)


class DesignOption(BaseModel):
    """One alternative the user can preview and pick in the chat."""

    model_config = ConfigDict(extra="ignore")

    title: str
    summary: str = ""
    highlights: list[str] = Field(default_factory=list)
    tradeoffs: list[str] = Field(default_factory=list)
    est_cost: str = ""
    operations: list[Operation] = Field(default_factory=list)


class ChatResponse(BaseModel):
    message: str
    operations: list[Operation] = Field(default_factory=list)
    options: list[DesignOption] = Field(default_factory=list)
    suggestions: list[str] = Field(default_factory=list)
    sources: list["Source"] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)  # validation fixes/skips applied to the AI's edits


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


# ---------------------------------------------------------------------------
# Site / maps
# ---------------------------------------------------------------------------


class Site(BaseModel):
    lat: float
    lon: float
    address: str = ""
    country: str = ""
    state: str = ""
    city: str = ""


class NearbyRequest(BaseModel):
    lat: float
    lon: float
    categories: list[str] | None = None


class ProjectContext(BaseModel):
    """Everything known about the project, shared by the AI endpoints."""

    drawing: Drawing
    site: Site | None = None
    nearby: list[dict[str, Any]] | None = None
    site_analysis: dict[str, Any] | None = None
    regulations: RegulationsResponse | None = None
    structural: dict[str, Any] | None = None
    preferences: str = ""


class SiteAnalysisRequest(BaseModel):
    site: Site
    nearby: list[dict[str, Any]] | None = None
    building_type: str = ""


class InteriorRequest(ProjectContext):
    style: str = "Modern warm"
    budget: str = "Mid-range"
    room_ids: list[str] = Field(default_factory=list)


class ImportPlanRequest(BaseModel):
    attachments: list[Attachment]
    notes: str = ""
    drawing: Drawing | None = None


class AIResult(BaseModel):
    """Generic AI report: a JSON document, optional drawing edits and web sources."""

    report: dict[str, Any] = Field(default_factory=dict)
    operations: list[Operation] = Field(default_factory=list)
    sources: list[Source] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class RateItem(BaseModel):
    key: str = Field(pattern=r"^[a-z0-9_]{1,40}$")
    label: str = Field(max_length=120)
    unit: str = Field(max_length=20)
    current: float | None = Field(default=None, ge=0, allow_inf_nan=False)


class CostRatesRequest(BaseModel):
    """Ask Gemini (with Google Search) for local construction unit rates."""

    location: str = Field(min_length=2, max_length=200)
    currency: str = Field(pattern=r"^[A-Z]{3}$")
    quality: Literal["basic", "standard", "premium"] = "standard"
    items: list[RateItem] = Field(min_length=1, max_length=60)


class CostRatesResponse(BaseModel):
    currency: str
    rates: dict[str, float] = Field(default_factory=dict)
    notes: str = ""
    sources: list[Source] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class RenderReference(BaseModel):
    kind: Literal["3d", "elevation", "plan", "user"] = "3d"
    mime_type: Literal["image/png", "image/jpeg", "image/webp"]
    data: str = Field(max_length=12_000_000)  # base64, no data: prefix


class RenderRequest(BaseModel):
    """One photorealistic view of the design."""

    drawing: Drawing
    view: Literal["front", "back", "left", "right", "corner", "aerial", "garden", "interior"] = "corner"
    room_id: str | None = Field(default=None, max_length=80)
    references: list[RenderReference] = Field(default_factory=list, max_length=4)
    time_of_day: Literal["morning", "midday", "golden hour", "dusk", "night"] = "golden hour"
    season: Literal["spring", "summer", "autumn", "winter", "monsoon"] = "summer"
    style: str = Field(default="", max_length=300)
    extra: str = Field(default="", max_length=500)
    location: str = Field(default="", max_length=200)
    aspect_ratio: Literal["16:9", "4:3", "3:2", "1:1", "3:4", "9:16"] = "16:9"


class RenderResponse(BaseModel):
    image: str  # base64
    mime_type: str
    view: str
    model: str = ""
    prompt: str = ""
    note: str = ""
