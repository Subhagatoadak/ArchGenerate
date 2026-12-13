"""Pydantic schema for every drawing element: one source of truth for validation.

- The backend validates (and, where safe, repairs) everything the AI produces before it
  reaches the editor: out-of-range numbers are clamped, invalid optional fields are dropped,
  elements that cannot be fixed are rejected with a readable reason.
- `python -m app.schema` exports the same rules as JSON Schema to the frontend
  (frontend/src/lib/schema.json) so manual edits are checked against identical rules.

All lengths are metres. Plan x → right, plan y → down.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Annotated, Any, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError, model_validator

Coord = Annotated[float, Field(ge=-10000, le=10000, allow_inf_nan=False, json_schema_extra={"unit": "length"})]
Size = Annotated[float, Field(gt=0, le=2000, allow_inf_nan=False, json_schema_extra={"unit": "length"})]
Hex = Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$")]
Angle = Annotated[float, Field(ge=-360, le=360, allow_inf_nan=False)]


def Length(lo: float, hi: float, *, gt: bool = False):  # noqa: N802 - reads like a type
    bound = {"gt": lo} if gt else {"ge": lo}
    return Annotated[float, Field(le=hi, allow_inf_nan=False, json_schema_extra={"unit": "length"}, **bound)]


FLOORS = Literal["wood", "tile", "marble", "carpet", "concrete", "stone", "terrazzo", "herringbone"]
WALL_MATERIALS = Literal["", "plaster", "brick", "stone", "wood", "concrete"]
PATH_MATERIALS = Literal["paving", "gravel", "wood", "concrete", "brick"]
TREE_KINDS = Literal["deciduous", "conifer", "palm", "fruit", "flowering"]
FURNITURE_KINDS = Literal[
    "bed", "sofa", "table", "chair", "desk", "wardrobe", "toilet", "sink", "shower", "bathtub", "kitchen_counter",
    "stove", "fridge", "tv", "bookshelf", "plant_pot", "car", "armchair", "coffee_table", "nightstand", "dresser",
    "rug", "floor_lamp", "kitchen_island", "washing_machine",
]
UNITS = Literal["m", "cm", "mm", "ft", "in"]


class _Base(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: str = Field(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9_.:\-]+$")
    level: int = Field(0, ge=0, le=50)
    hidden: bool | None = None
    locked: bool | None = None
    name: str | None = Field(None, max_length=120)
    notes: str | None = Field(None, max_length=4000)
    tag: str | None = Field(None, max_length=24)


class _Rect(_Base):
    x: Coord
    y: Coord
    w: Size
    h: Size
    rotation: Angle | None = None


class _Line(_Base):
    x1: Coord
    y1: Coord
    x2: Coord
    y2: Coord

    @model_validator(mode="after")
    def _has_length(self):
        if abs(self.x2 - self.x1) < 0.01 and abs(self.y2 - self.y1) < 0.01:
            raise ValueError("start and end points must be different (length is zero)")
        return self


class _Point(_Base):
    x: Coord
    y: Coord


class Room(_Rect):
    type: Literal["room"]
    w: Length(0.5, 500)
    h: Length(0.5, 500)
    floor: FLOORS | None = None
    color: Hex | None = None
    wall_color: Hex | None = None
    wall_material: WALL_MATERIALS | None = None
    height: Length(1.8, 30) | None = None
    roof: Literal["", "flat", "gable", "none"] | None = None


class Site(_Rect):
    type: Literal["site"]
    label: str | None = Field(None, max_length=120)


class Stair(_Rect):
    type: Literal["stair"]
    w: Length(0.6, 20)
    h: Length(0.6, 40)
    steps: int | None = Field(None, ge=2, le=80)


class Furniture(_Rect):
    type: Literal["furniture"]
    kind: FURNITURE_KINDS = "table"
    w: Length(0.1, 20)
    h: Length(0.1, 20)
    color: Hex | None = None


class Lawn(_Rect):
    type: Literal["lawn"]


class GardenBed(_Rect):
    type: Literal["garden_bed"]
    plants: str | None = Field(None, max_length=400)


class Pool(_Rect):
    type: Literal["pool"]
    w: Length(0.5, 100)
    h: Length(0.5, 100)


class Path_(_Rect):
    type: Literal["path"]
    material: PATH_MATERIALS | None = None


class Column(_Rect):
    type: Literal["column"]
    w: Length(0.1, 3)
    h: Length(0.1, 3)
    height: Length(1, 60) | None = None


class Footing(_Rect):
    type: Literal["footing"]
    w: Length(0.3, 12)
    h: Length(0.3, 12)
    depth: Length(0.3, 15) | None = None


class Wall(_Line):
    type: Literal["wall"]
    thickness: Length(0.05, 2) | None = None
    height: Length(0.3, 60) | None = None
    color: Hex | None = None


class Hedge(_Line):
    type: Literal["hedge"]
    thickness: Length(0.1, 5) | None = None
    height: Length(0.2, 10) | None = None


class Fence(_Line):
    type: Literal["fence"]
    height: Length(0.3, 6) | None = None
    color: Hex | None = None


class Dimension(_Line):
    type: Literal["dimension"]


class Beam(_Line):
    type: Literal["beam"]
    width: Length(0.1, 2) | None = None
    depth: Length(0.1, 4) | None = None


class Door(_Point):
    type: Literal["door"]
    width: Length(0.5, 6) = 0.9
    rotation: Angle = 0
    swing: Literal["left", "right"] | None = None
    height: Length(1.5, 8) | None = None
    color: Hex | None = None


class Window(_Point):
    type: Literal["window"]
    width: Length(0.3, 12) = 1.5
    rotation: Angle = 0
    sill: Length(0, 6) | None = None
    height: Length(0.2, 10) | None = None


class Tree(_Point):
    type: Literal["tree"]
    radius: Length(0.2, 25) = 1.8
    kind: TREE_KINDS | None = None
    height: Length(0.5, 60) | None = None


class Shrub(_Point):
    type: Literal["shrub"]
    radius: Length(0.1, 6) = 0.6
    color: Hex | None = None


class Text(_Point):
    type: Literal["text"]
    text: str = Field(min_length=1, max_length=300)
    size: Length(0.05, 20) | None = None
    color: Hex | None = None


ELEMENT_MODELS: dict[str, type[_Base]] = {
    m.model_fields["type"].annotation.__args__[0]: m  # type: ignore[attr-defined]
    for m in (Room, Site, Stair, Furniture, Lawn, GardenBed, Pool, Path_, Column, Footing, Wall, Hedge, Fence,
              Dimension, Beam, Door, Window, Tree, Shrub, Text)
}
Element = Annotated[Union[tuple(ELEMENT_MODELS.values())], Field(discriminator="type")]  # type: ignore[valid-type]
_ELEMENT = TypeAdapter(Element)


class Settings(BaseModel):
    """Drawing settings: every field optional; unknown keys are kept."""

    model_config = ConfigDict(extra="allow")

    units: UNITS | None = None
    wall_height: Length(2, 20) | None = None
    wall_thickness: Length(0.05, 1.5) | None = None
    wall_color: Hex | None = None
    ground_color: Hex | None = None
    roof_color: Hex | None = None
    show_roof: bool | None = None
    roof_style: Literal["flat", "gable"] | None = None
    roof_material: Literal["tiles", "metal", "slate", "concrete"] | None = None
    exterior_material: Literal["plaster", "brick", "stone", "wood", "concrete"] | None = None
    time_of_day: float | None = Field(None, ge=0, le=24)
    month: int | None = Field(None, ge=1, le=12)
    weather: Literal["clear", "cloudy", "rain", "snow"] | None = None
    season: Literal["auto", "spring", "summer", "autumn", "winter"] | None = None
    north_angle: Angle | None = None
    active_level: int | None = Field(None, ge=0, le=50)
    show_structure: bool | None = None
    keep_structure_aligned: bool | None = None
    name: str | None = Field(None, max_length=160)


# ---------------------------------------------------------------------------
# Validation + repair
# ---------------------------------------------------------------------------
def _field(err: dict) -> str | None:
    loc = [p for p in err.get("loc", ()) if isinstance(p, str)]
    # discriminated unions prefix the tag: ('room', 'w')
    return loc[-1] if loc and (len(loc) > 1 or loc[0] not in ELEMENT_MODELS) else None


def describe_error(err: dict) -> str:
    f = _field(err)
    msg = err.get("msg", "is invalid").replace("Input should be", "should be").replace("Value error, ", "")
    return f"{f} {msg}" if f else msg


def _normalise(el: dict) -> dict:
    el = dict(el)
    # negative sizes: flip the rectangle instead of rejecting it
    for pos, size in (("x", "w"), ("y", "h")):
        v = el.get(size)
        if isinstance(v, (int, float)) and v < 0 and isinstance(el.get(pos), (int, float)):
            el[pos], el[size] = el[pos] + v, -v
    if isinstance(el.get("id"), str):
        el["id"] = re.sub(r"[^A-Za-z0-9_.:\-]+", "-", el["id"].strip()).strip("-")[:80] or "el"
    return el


def _repair(el: dict, errors: list[dict], model: type[BaseModel] | None) -> tuple[dict | None, list[str]]:
    fixed, notes = dict(el), []
    for err in errors:
        f = _field(err)
        if not f or f in ("type", "id"):
            return None, [describe_error(err)]
        ctx = err.get("ctx") or {}
        required = model is not None and f in model.model_fields and model.model_fields[f].is_required()
        kind = err.get("type", "")
        if kind in ("greater_than_equal", "less_than_equal") and isinstance(fixed.get(f), (int, float)):
            bound = ctx.get("ge", ctx.get("le"))
            notes.append(f"{f} {fixed[f]:g} was out of range; set to {bound:g}")
            fixed[f] = bound
        elif not required:
            notes.append(f"dropped invalid {f} ({describe_error(err)})")
            fixed.pop(f, None)
        else:
            return None, [describe_error(err)]
    return fixed, notes


def validate_element(raw: Any) -> tuple[dict | None, list[str]]:
    """Return (clean element, notes) or (None, reasons). Extra keys are preserved."""
    if not isinstance(raw, dict):
        return None, ["element must be an object"]
    el = _normalise(raw)
    model = ELEMENT_MODELS.get(el.get("type"))
    if model is None:
        return None, [f"unknown element type {el.get('type')!r}"]
    notes: list[str] = []
    for _ in range(3):
        try:
            clean = _ELEMENT.validate_python(el).model_dump(exclude_none=True)
            return clean, notes
        except ValidationError as e:
            el, more = _repair(el, e.errors(), model)
            if el is None:
                return None, more
            notes += more
    return None, notes or ["could not be repaired"]


def validate_settings(raw: Any) -> tuple[dict, list[str]]:
    if not isinstance(raw, dict):
        return {}, ["settings must be an object"]
    data, notes = dict(raw), []
    for _ in range(3):
        try:
            Settings.model_validate(data)
            return data, notes
        except ValidationError as e:
            data, more = _repair(data, e.errors(), Settings)
            if data is None:
                return {}, more
            notes += [f"settings: {n}" for n in more]
    return data, notes


def _shift(el: dict, dx: float, dy: float) -> dict:
    el = dict(el)
    for a, d in (("x", dx), ("y", dy), ("x1", dx), ("y1", dy), ("x2", dx), ("y2", dy)):
        if isinstance(el.get(a), (int, float)):
            el[a] = el[a] + d
    return el


def sanitize_operations(ops: list, elements: list[dict]) -> tuple[list, list[str]]:
    """Validate AI operations against the current drawing. Returns (operations, notes).

    Works on `Operation` objects (attributes) and keeps their type.
    """
    state = {e.get("id"): e for e in elements if isinstance(e, dict)}
    out, notes = [], []
    for op in ops:
        kind = op.op
        if kind == "clear":
            state = {}
        elif kind == "add":
            clean, why = validate_element(op.element)
            label = f"{(op.element or {}).get('type', 'element')} {(op.element or {}).get('id', '')}".strip()
            if clean is None:
                notes.append(f"Skipped {label}: {'; '.join(why)}")
                continue
            if why:
                notes.append(f"Fixed {label}: {'; '.join(why)}")
            op = op.model_copy(update={"element": clean})
            state[clean["id"]] = clean
        elif kind == "update":
            cur = state.get(op.id)
            if cur is None:
                notes.append(f"Skipped update: no element {op.id!r}")
                continue
            changes = {k: v for k, v in (op.changes or {}).items() if k != "id"}
            clean, why = validate_element({**cur, **changes})
            if clean is None:
                notes.append(f"Skipped change to {op.id}: {'; '.join(why)}")
                continue
            base = validate_element(cur)[0] or cur
            kept = {k: v for k, v in clean.items() if k not in ("id", "type") and (k in changes or v != base.get(k))}
            if why:
                notes.append(f"Fixed change to {op.id}: {'; '.join(why)}")
            if not kept:
                continue
            op = op.model_copy(update={"changes": kept})
            state[op.id] = clean
        elif kind == "move":
            if op.id not in state:
                notes.append(f"Skipped move: no element {op.id!r}")
                continue
            state[op.id] = _shift(state[op.id], op.dx or 0, op.dy or 0)
        elif kind == "duplicate":
            if op.id not in state:
                notes.append(f"Skipped duplicate: no element {op.id!r}")
                continue
            copy = _shift(state[op.id], op.dx if op.dx is not None else 1, op.dy if op.dy is not None else 1)
            copy["id"] = op.new_id or f"{op.id}-copy"
            state[copy["id"]] = copy
        elif kind == "delete":
            if state.pop(op.id, None) is None:
                notes.append(f"Skipped delete: no element {op.id!r}")
                continue
        elif kind == "settings":
            clean, why = validate_settings(op.settings or {})
            notes += why
            if not clean:
                continue
            op = op.model_copy(update={"settings": clean})
        out.append(op)
    return out, notes


def validate_drawing(drawing: dict) -> dict:
    """Problems in a whole drawing (for the editor's check panel)."""
    issues = []
    seen: set[str] = set()
    for el in drawing.get("elements", []):
        eid = el.get("id") if isinstance(el, dict) else None
        if eid in seen:
            issues.append({"id": eid, "message": "duplicate id"})
        seen.add(eid)
        try:
            _ELEMENT.validate_python(el)
        except ValidationError as e:
            for err in e.errors():
                issues.append({"id": eid, "type": (el or {}).get("type"), "field": _field(err), "message": describe_error(err)})
    try:
        Settings.model_validate(drawing.get("settings") or {})
    except ValidationError as e:
        issues += [{"id": None, "field": _field(err), "message": f"settings: {describe_error(err)}"} for err in e.errors()]
    return {"valid": not issues, "issues": issues}


# ---------------------------------------------------------------------------
# JSON Schema export for the frontend
# ---------------------------------------------------------------------------
SCHEMA_PATH = Path(__file__).resolve().parents[2] / "frontend" / "src" / "lib" / "schema.json"


def export_schema() -> dict:
    return {
        "$comment": "Generated from backend/app/schema.py by `uv run python -m app.schema`. Do not edit.",
        "elements": {t: m.model_json_schema() for t, m in ELEMENT_MODELS.items()},
        "settings": Settings.model_json_schema(),
    }


def schema_text() -> str:
    return json.dumps(export_schema(), indent=1, sort_keys=True) + "\n"


if __name__ == "__main__":  # pragma: no cover
    SCHEMA_PATH.write_text(schema_text())
    print(f"wrote {SCHEMA_PATH}")
