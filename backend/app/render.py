"""Photorealistic render briefs: turn the drawing's specifications into an image prompt.

The frontend sends reference images (the 3D model from the same camera, and for facades the
elevation drawing). The prompt tells the image model to keep that geometry exactly and only
make it look real: materials, light, landscaping, sky.
"""

from __future__ import annotations

import math
from collections import Counter
from typing import Any

VIEWS: dict[str, str] = {
    "front": "street-level photograph of the FRONT facade (the south side, bottom of the plan), camera about 1.6 m above the ground, "
             "standing in front of the house, slight two-point perspective",
    "back": "photograph of the BACK facade (north side, top of the plan) taken from the back garden at eye level",
    "left": "eye-level photograph of the LEFT side facade (west side of the plan)",
    "right": "eye-level photograph of the RIGHT side facade (east side of the plan)",
    "corner": "three-quarter street-level photograph from the front corner, showing the front and one side facade",
    "aerial": "drone photograph at about 45 degrees from above, three-quarter view of the whole house, plot and garden",
    "garden": "photograph from inside the garden towards the house, landscaping in the foreground",
    "interior": "interior photograph of one room, wide-angle (about 20 mm), camera at 1.4 m in a corner",
}
TIMES = {
    "morning": "soft early-morning sunlight, long gentle shadows, fresh clear air",
    "midday": "bright midday sun, crisp short shadows, clear blue sky",
    "golden hour": "warm golden-hour sunlight from a low sun, long soft shadows, glowing sky",
    "dusk": "blue-hour dusk, warm interior lights glowing through the windows, exterior lights on, deep blue sky",
    "night": "night scene, warm interior and landscape lighting, dark sky with soft ambient light",
}
SEASONS = {
    "spring": "spring, fresh green foliage and some blossoms",
    "summer": "summer, lush green foliage",
    "autumn": "autumn, warm orange and red foliage, some fallen leaves",
    "winter": "winter, bare deciduous trees, light frost",
    "monsoon": "monsoon season, wet reflective surfaces, dramatic clouds, very green vegetation",
}
MATERIALS = {
    "plaster": "smooth rendered plaster", "brick": "exposed brick", "stone": "natural stone cladding", "wood": "timber cladding",
    "concrete": "fair-faced concrete", "glass": "large glass curtain walls", "tiles": "clay roof tiles", "metal": "standing-seam metal",
    "slate": "slate", "shingles": "asphalt shingles", "thatch": "thatch",
}


def _num(v: Any, d: float = 0.0) -> float:
    try:
        f = float(v)
        return f if math.isfinite(f) else d
    except (TypeError, ValueError):
        return d


def _color_name(hex_: str | None) -> str:
    """A rough colour word for a hex value (image models follow words better than hex)."""
    if not hex_ or not isinstance(hex_, str) or not hex_.startswith("#") or len(hex_) != 7:
        return ""
    try:
        r, g, b = (int(hex_[i : i + 2], 16) / 255 for i in (1, 3, 5))
    except ValueError:
        return ""
    mx, mn = max(r, g, b), min(r, g, b)
    light = (mx + mn) / 2
    if mx - mn < 0.08:
        return "white" if light > 0.9 else "off-white" if light > 0.8 else "light grey" if light > 0.6 else "grey" if light > 0.3 else "charcoal"
    if mx == r:
        hue = ((g - b) / (mx - mn)) % 6
    elif mx == g:
        hue = (b - r) / (mx - mn) + 2
    else:
        hue = (r - g) / (mx - mn) + 4
    hue *= 60
    names = [(15, "red"), (40, "terracotta"), (65, "ochre"), (160, "green"), (250, "blue"), (290, "purple"), (345, "pink"), (360, "red")]
    name = next(n for h, n in names if hue <= h)
    if name in ("ochre", "terracotta") and light > 0.75:
        name = "cream" if name == "ochre" else "peach"
    return ("pale " if light > 0.8 else "dark " if light < 0.3 else "") + name


def _facades(elements: list[dict[str, Any]]) -> dict[str, Counter]:
    """Count doors/windows on each outer facade of the building's bounding box."""
    rooms = [e for e in elements if e.get("type") == "room"]
    if not rooms:
        return {}
    x0 = min(_num(r.get("x")) for r in rooms)
    y0 = min(_num(r.get("y")) for r in rooms)
    x1 = max(_num(r.get("x")) + _num(r.get("w")) for r in rooms)
    y1 = max(_num(r.get("y")) + _num(r.get("h")) for r in rooms)
    out: dict[str, Counter] = {k: Counter() for k in ("front", "back", "left", "right")}
    for o in elements:
        if o.get("type") not in ("door", "window"):
            continue
        a = math.radians(_num(o.get("rotation")))
        w = _num(o.get("width"), 0.9)
        mx, my = _num(o.get("x")) + math.cos(a) * w / 2, _num(o.get("y")) + math.sin(a) * w / 2
        d = {"back": abs(my - y0), "front": abs(my - y1), "left": abs(mx - x0), "right": abs(mx - x1)}
        side = min(d, key=d.get)
        if d[side] < 0.35:
            out[side][o["type"]] += 1
    return out


def specs_text(drawing: dict[str, Any]) -> str:
    """Plain-language specification of the house for the image model."""
    s = drawing.get("settings") or {}
    els = [e for e in drawing.get("elements") or [] if not e.get("hidden")]
    rooms = [e for e in els if e.get("type") == "room"]
    levels = sorted({int(_num(r.get("level"))) for r in rooms}) or [0]
    lines = []
    if rooms:
        x0 = min(_num(r.get("x")) for r in rooms)
        y0 = min(_num(r.get("y")) for r in rooms)
        w = max(_num(r.get("x")) + _num(r.get("w")) for r in rooms) - x0
        d = max(_num(r.get("y")) + _num(r.get("h")) for r in rooms) - y0
        area = sum(_num(r.get("w")) * _num(r.get("h")) for r in rooms)
        storeys = len(levels)
        lines.append(
            f"- A {'single-storey' if storeys == 1 else f'{storeys}-storey'} building, footprint about {w:.1f} m wide x {d:.1f} m deep, "
            f"{area:.0f} m2 of floor, storey height {_num(s.get('wall_height'), 3):.1f} m."
        )
        for lvl in levels:
            names = [r.get("name") or "room" for r in rooms if int(_num(r.get("level"))) == lvl]
            lines.append(f"- {'Ground floor' if lvl == 0 else f'Floor {lvl}'}: {', '.join(names)}.")
    walls = MATERIALS.get(s.get("exterior_material") or "plaster", s.get("exterior_material") or "plaster")
    colour = _color_name(s.get("wall_color"))
    lines.append(f"- Walls: {walls}{f', {colour}' if colour and s.get('exterior_material') in (None, 'plaster', 'concrete') else ''}.")
    if s.get("show_roof"):
        style = s.get("roof_style") or "flat"
        roof = "flat roof with a parapet" if style == "flat" else f"{style} roof"
        lines.append(f"- Roof: {roof}, {MATERIALS.get(s.get('roof_material') or 'tiles', s.get('roof_material') or '')}"
                     f"{', ' + _color_name(s.get('roof_color')) if _color_name(s.get('roof_color')) else ''}.")
    else:
        lines.append("- Roof: flat roof slab with a low parapet.")
    for side, c in _facades(els).items():
        if c:
            parts = [f"{n} {k}{'s' if n > 1 else ''}" for k, n in sorted(c.items())]
            lines.append(f"- {side.capitalize()} facade: {', '.join(parts)}.")
    land = Counter()
    for e in els:
        t = e.get("type")
        if t == "tree":
            land[f"{e.get('kind') or 'deciduous'} tree"] += 1
        elif t in ("shrub", "pool", "lawn", "hedge", "fence", "garden_bed"):
            land[t.replace("_", " ")] += 1
        elif t == "path":
            land[f"{e.get('material') or 'paved'} path/driveway"] += 1
        elif t == "furniture" and e.get("kind") == "car":
            land["parked car"] += 1
    if land:
        lines.append("- Landscape: " + ", ".join(f"{n} {k}{'s' if n > 1 and not k.endswith('s') else ''}" for k, n in land.items()) + ".")
    if s.get("style"):
        lines.append(f"- Architectural style: {s['style']}.")
    return "\n".join(lines)


def room_text(drawing: dict[str, Any], room_id: str) -> str:
    els = drawing.get("elements") or []
    room = next((e for e in els if e.get("id") == room_id and e.get("type") == "room"), None)
    if not room:
        return ""
    x, y, w, h = (_num(room.get(k)) for k in ("x", "y", "w", "h"))
    lvl = _num(room.get("level"))
    inside = [
        e for e in els
        if e.get("type") == "furniture" and _num(e.get("level")) == lvl
        and x <= _num(e.get("x")) + _num(e.get("w")) / 2 <= x + w and y <= _num(e.get("y")) + _num(e.get("h")) / 2 <= y + h
    ]
    furn = Counter((e.get("kind") or "furniture").replace("_", " ") for e in inside)
    openings = Counter(
        e["type"] for e in els
        if e.get("type") in ("door", "window") and _num(e.get("level")) == lvl
        and x - 0.3 <= _num(e.get("x")) <= x + w + 0.3 and y - 0.3 <= _num(e.get("y")) <= y + h + 0.3
    )
    return (
        f"ROOM: {room.get('name') or 'Room'}, {w:.1f} x {h:.1f} m, ceiling {_num(room.get('height'), _num((drawing.get('settings') or {}).get('wall_height'), 3)):.1f} m, "
        f"{room.get('floor') or 'tile'} floor"
        + (f", {_color_name(room.get('wall_color'))} walls" if room.get("wall_color") else "")
        + (f". Furniture: {', '.join(f'{n} {k}' for k, n in furn.items())}" if furn else "")
        + (f". Openings: {', '.join(f'{n} {k}' for k, n in openings.items())}" if openings else "")
        + "."
    )


def render_prompt(
    drawing: dict[str, Any], view: str, *, time_of_day: str = "golden hour", season: str = "summer", style: str = "",
    extra: str = "", location: str = "", room_id: str | None = None, references: list[str] | None = None,
) -> str:
    refs = references or []
    ref_lines = []
    for i, kind in enumerate(refs, 1):
        if kind == "3d" and view == "corner":
            ref_lines.append(f"Image {i} is a simple 3D model of THIS house from the viewing direction to use. Keep that three-quarter "
                             "direction but lower the camera to eye level on the street. It is the ground truth for geometry: keep the "
                             "building shape, proportions, number of storeys, roof form, and the number, sizes and positions of every "
                             "window and door. Do not add or remove floors, wings, windows or doors.")
        elif kind == "3d":
            ref_lines.append(f"Image {i} is a simple 3D model of THIS house seen from EXACTLY the camera to use. It is the ground truth for "
                             "geometry: keep the camera angle, framing, building shape, proportions, number of storeys, roof form, and the "
                             "number, sizes and positions of every window and door. Do not add or remove floors, wings, windows or doors.")
        elif kind == "elevation":
            ref_lines.append(f"Image {i} is the measured elevation drawing of the same facade: match window and door positions and heights to it.")
        elif kind == "plan":
            ref_lines.append(f"Image {i} is the floor plan: use it for the room layout and where the furniture is.")
        else:
            ref_lines.append(f"Image {i} is an extra reference from the user.")
    interior = view == "interior"
    subject = room_text(drawing, room_id) if interior and room_id else ""
    return "\n".join(filter(None, [
        "Create a photorealistic architectural photograph of a real, built, lived-in "
        + ("room interior." if interior else "house.") + " It must look like a real photo taken with a full-frame camera, not a 3D render "
        "or illustration: real materials with texture and weathering, accurate daylight and shadows, natural vegetation, "
        "realistic glass reflections, correct perspective with vertical lines kept vertical.",
        "",
        "REFERENCES:" if ref_lines else "",
        *ref_lines,
        "",
        f"VIEW: {VIEWS.get(view, VIEWS['corner'])}.",
        subject,
        "HOUSE SPECIFICATION (follow it):",
        specs_text(drawing),
        f"SETTING: {location}." if location else "",
        f"LIGHT: {TIMES.get(time_of_day, TIMES['golden hour'])}.",
        "" if interior else f"SEASON: {SEASONS.get(season, SEASONS['summer'])}.",
        f"STYLE NOTES: {style}." if style else "",
        f"ALSO: {extra}." if extra else "",
        "",
        "Rules: replace the flat colours of the 3D model with real materials in the specified colours; keep the plot and garden "
        "layout as shown; the orange dashed line in the 3D model is only the plot boundary marker, do not draw it; no text, labels, dimensions, watermarks, borders or split screens; no people in the foreground.",
    ]))
