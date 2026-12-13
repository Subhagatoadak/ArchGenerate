"""Maps & neighbourhood data from OpenStreetMap (Nominatim + Overpass). No API key needed."""

from __future__ import annotations

import math
import os
import time
from typing import Any

import httpx

NOMINATIM_URL = os.getenv("NOMINATIM_URL", "https://nominatim.openstreetmap.org")
OVERPASS_URL = os.getenv("OVERPASS_URL", "https://overpass-api.de/api/interpreter")
# Nominatim's usage policy asks for an identifying User-Agent; keep it generic.
USER_AGENT = os.getenv("GEO_USER_AGENT", "ArchGenerate/0.2 (self-hosted architecture app)")


class GeoError(RuntimeError):
    pass


# (key, label, icon, overpass selectors, radius in m)
CATEGORIES: list[tuple[str, str, str, list[str], int]] = [
    ("hospital", "Hospitals & clinics", "🏥", ['["amenity"~"^(hospital|clinic|doctors)$"]'], 6000),
    ("pharmacy", "Pharmacies", "💊", ['["amenity"="pharmacy"]'], 3000),
    ("school", "Schools & colleges", "🏫", ['["amenity"~"^(school|kindergarten|college|university)$"]'], 5000),
    ("fuel", "Petrol pumps", "⛽", ['["amenity"="fuel"]'], 6000),
    ("mall", "Malls & supermarkets", "🛍️", ['["shop"~"^(mall|supermarket|department_store)$"]'], 6000),
    ("transport", "Train / bus / metro", "🚉", ['["railway"~"^(station|halt)$"]', '["amenity"="bus_station"]', '["station"="subway"]'], 6000),
    ("bus_stop", "Bus stops", "🚏", ['["highway"="bus_stop"]'], 1200),
    ("bank", "Banks & ATMs", "🏦", ['["amenity"~"^(bank|atm)$"]'], 2500),
    ("police", "Police & fire", "🚓", ['["amenity"~"^(police|fire_station)$"]'], 6000),
    ("park", "Parks", "🌳", ['["leisure"="park"]'], 3000),
    ("food", "Restaurants & cafés", "🍽️", ['["amenity"~"^(restaurant|cafe|fast_food)$"]'], 1500),
    ("worship", "Places of worship", "🛕", ['["amenity"="place_of_worship"]'], 2000),
    ("hardware", "Building material & hardware", "🧱", ['["shop"~"^(hardware|doityourself|trade|paint|tiles|timber)$"]'], 8000),
    ("furniture", "Furniture & décor shops", "🛋️", ['["shop"~"^(furniture|interior_decoration|houseware|lighting|curtain|carpet)$"]'], 8000),
]
CATEGORY_BY_KEY = {c[0]: c for c in CATEGORIES}
PER_CATEGORY = 6

_cache: dict[str, tuple[float, Any]] = {}
CACHE_TTL = 60 * 60


def _cached(key: str, fn):
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < CACHE_TTL:
        return hit[1]
    val = fn()
    _cache[key] = (time.time(), val)
    return val


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def bearing_deg(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dl = math.radians(lon2 - lon1)
    x = math.sin(dl) * math.cos(p2)
    y = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return (math.degrees(math.atan2(x, y)) + 360) % 360


def compass(b: float) -> str:
    return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][int((b + 22.5) // 45) % 8]


class GeoService:
    def __init__(self, client: httpx.Client | None = None):
        self.client = client or httpx.Client(timeout=40, headers={"User-Agent": USER_AGENT})

    # ------------------------------------------------------------------ geocoding
    def search(self, q: str) -> list[dict[str, Any]]:
        def run():
            r = self._get(f"{NOMINATIM_URL}/search", {"q": q, "format": "jsonv2", "addressdetails": 1, "limit": 6})
            return [_place(p) for p in r]

        return _cached(f"s|{q.lower().strip()}", run)

    def reverse(self, lat: float, lon: float) -> dict[str, Any]:
        def run():
            r = self._get(
                f"{NOMINATIM_URL}/reverse",
                {"lat": lat, "lon": lon, "format": "jsonv2", "addressdetails": 1, "zoom": 18},
            )
            if not isinstance(r, dict) or "error" in r:
                return {"lat": lat, "lon": lon, "display_name": f"{lat:.5f}, {lon:.5f}", "country": "", "state": "", "city": "", "postcode": ""}
            return _place(r)

        return _cached(f"r|{lat:.5f}|{lon:.5f}", run)

    # ------------------------------------------------------------------ nearby
    def nearby(self, lat: float, lon: float, categories: list[str] | None = None) -> list[dict[str, Any]]:
        cats = [CATEGORY_BY_KEY[k] for k in (categories or CATEGORY_BY_KEY) if k in CATEGORY_BY_KEY]
        parts = []
        for _key, _label, _icon, selectors, radius in cats:
            for sel in selectors:
                parts.append(f"nwr{sel}(around:{radius},{lat},{lon});")
        query = f"[out:json][timeout:35];({''.join(parts)});out center tags qt 1500;"

        def run():
            try:
                r = self.client.post(OVERPASS_URL, data={"data": query})
                r.raise_for_status()
                return r.json().get("elements", [])
            except (httpx.HTTPError, ValueError) as exc:
                raise GeoError(f"Map data service (Overpass) failed: {exc}") from exc

        elements = _cached(f"n|{lat:.4f}|{lon:.4f}|{','.join(c[0] for c in cats)}", run)
        return group_amenities(elements, lat, lon, cats)

    def _get(self, url: str, params: dict[str, Any]) -> Any:
        try:
            r = self.client.get(url, params=params)
            r.raise_for_status()
            return r.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise GeoError(f"Map search service failed: {exc}") from exc


def _place(p: dict[str, Any]) -> dict[str, Any]:
    a = p.get("address") or {}
    city = a.get("city") or a.get("town") or a.get("village") or a.get("municipality") or a.get("county") or ""
    return {
        "lat": float(p.get("lat", 0)),
        "lon": float(p.get("lon", 0)),
        "display_name": p.get("display_name", ""),
        "country": a.get("country", ""),
        "state": a.get("state") or a.get("region") or a.get("state_district") or "",
        "city": city,
        "postcode": a.get("postcode", ""),
    }


def _matches(tags: dict[str, str], key: str) -> bool:
    am, shop = tags.get("amenity", ""), tags.get("shop", "")
    return {
        "hospital": am in ("hospital", "clinic", "doctors"),
        "pharmacy": am == "pharmacy",
        "school": am in ("school", "kindergarten", "college", "university"),
        "fuel": am == "fuel",
        "mall": shop in ("mall", "supermarket", "department_store"),
        "transport": tags.get("railway") in ("station", "halt") or am == "bus_station" or tags.get("station") == "subway",
        "bus_stop": tags.get("highway") == "bus_stop",
        "bank": am in ("bank", "atm"),
        "police": am in ("police", "fire_station"),
        "park": tags.get("leisure") == "park",
        "food": am in ("restaurant", "cafe", "fast_food"),
        "worship": am == "place_of_worship",
        "hardware": shop in ("hardware", "doityourself", "trade", "paint", "tiles", "timber"),
        "furniture": shop in ("furniture", "interior_decoration", "houseware", "lighting", "curtain", "carpet"),
    }.get(key, False)


def group_amenities(elements: list[dict[str, Any]], lat: float, lon: float, cats) -> list[dict[str, Any]]:
    out = []
    for key, label, icon, _sel, radius in cats:
        items = []
        seen: set[str] = set()
        for el in elements:
            tags = el.get("tags") or {}
            if not _matches(tags, key):
                continue
            elat = el.get("lat") or (el.get("center") or {}).get("lat")
            elon = el.get("lon") or (el.get("center") or {}).get("lon")
            if elat is None or elon is None:
                continue
            name = tags.get("name") or tags.get("brand") or tags.get("operator") or label.rstrip("s")
            d = haversine_m(lat, lon, elat, elon)
            dedupe = f"{name}|{round(d / 50)}"
            if dedupe in seen:
                continue
            seen.add(dedupe)
            b = bearing_deg(lat, lon, elat, elon)
            items.append(
                {
                    "name": name,
                    "lat": elat,
                    "lon": elon,
                    "distance_m": round(d),
                    "direction": compass(b),
                    "kind": tags.get("amenity") or tags.get("shop") or tags.get("railway") or tags.get("leisure") or tags.get("highway") or "",
                    "address": ", ".join(v for v in [tags.get("addr:housenumber"), tags.get("addr:street"), tags.get("addr:city")] if v),
                    "phone": tags.get("phone") or tags.get("contact:phone") or "",
                    "website": tags.get("website") or tags.get("contact:website") or "",
                    "opening_hours": tags.get("opening_hours", ""),
                }
            )
        items.sort(key=lambda i: i["distance_m"])
        out.append({"key": key, "label": label, "icon": icon, "radius_m": radius, "count": len(items), "items": items[:PER_CATEGORY]})
    return out


def nearby_brief(categories: list[dict[str, Any]] | None) -> str:
    """Compact text for prompts: nearest place per category."""
    if not categories:
        return "Not loaded."
    lines = []
    for c in categories:
        if c.get("items"):
            near = c["items"][0]
            km = near["distance_m"] / 1000
            lines.append(
                f"- {c['label']}: nearest {near['name']} {km:.1f} km {near.get('direction', '')}"
                f" ({c['count']} within {c['radius_m'] / 1000:.1f} km)"
            )
        else:
            lines.append(f"- {c['label']}: none within {c['radius_m'] / 1000:.1f} km")
    return "\n".join(lines)
