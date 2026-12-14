"""Google Maps helpers.

* `parse_maps_url` reads a pin out of any Google Maps link: place links (`!3d..!4d..`),
  viewport links (`@lat,lng,17z`), `?q=` / `?query=` / `?ll=` / `?destination=` links and
  plain place searches.
* `GoogleMaps.resolve` also expands short links (maps.app.goo.gl, goo.gl/maps). Redirects are
  followed by hand and only to Google hosts over https, so the endpoint can't be used to make
  the server fetch arbitrary URLs.
* `GoogleMaps.tile_session` / `tile` use Google's Map Tiles API when GOOGLE_MAPS_API_KEY is set.
  Tiles are proxied so the key never reaches the browser.
"""

from __future__ import annotations

import re
import threading
import time
from typing import Any, Callable
from urllib.parse import parse_qs, unquote, unquote_plus, urlsplit

import httpx

GOOGLE_HOST = re.compile(r"^(?:(?:www|maps|consent)\.)?google\.(?:com|[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})$")
SHORT_HOSTS = {"maps.app.goo.gl", "goo.gl", "g.co"}
MAX_REDIRECTS = 6

_NUM = r"(-?\d{1,3}(?:\.\d+)?)"
_PAIR = re.compile(_NUM + r"\s*,\s*\+?" + _NUM)
_DATA_PIN = re.compile(r"!3d" + _NUM + r"!4d" + _NUM)
_AT = re.compile(r"@" + _NUM + "," + _NUM + r"(?:,(\d+(?:\.\d+)?)z)?")


class GoogleMapsError(Exception):
    pass


def _valid(lat: float, lng: float) -> bool:
    return -90 <= lat <= 90 and -180 <= lng <= 180 and not (lat == 0 and lng == 0)


def _host_ok(host: str) -> bool:
    host = (host or "").lower().rstrip(".")
    return host in SHORT_HOSTS or bool(GOOGLE_HOST.match(host))


def is_short_link(url: str) -> bool:
    parts = urlsplit(url.strip())
    host = (parts.hostname or "").lower()
    return host == "maps.app.goo.gl" or (host == "goo.gl" and parts.path.startswith("/maps")) or host == "g.co"


def parse_maps_url(url: str) -> dict[str, Any] | None:
    """Return {lat, lng, zoom?, name?, query?} or None if the link has no location in it."""
    url = (url or "").strip()
    if not url:
        return None
    # bare coordinates pasted from Google Maps ("12.97, 77.59")
    m = re.fullmatch(r"\s*" + _PAIR.pattern + r"\s*", url)
    if m and _valid(float(m[1]), float(m[2])):
        return {"lat": float(m[1]), "lng": float(m[2])}
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not _host_ok(parts.hostname or ""):
        return None
    qs = parse_qs(parts.query)
    if "continue" in qs and (parts.hostname or "").startswith("consent."):
        return parse_maps_url(qs["continue"][0])
    path = unquote(parts.path)
    out: dict[str, Any] = {}

    name = re.search(r"/place/([^/@]+)", path)
    if name:
        out["name"] = unquote_plus(name[1]).replace("+", " ").strip()

    # 1. the pin itself (most precise)
    m = _DATA_PIN.search(path + "?" + unquote(parts.query))
    if m and _valid(float(m[1]), float(m[2])):
        out.update(lat=float(m[1]), lng=float(m[2]))
    # 2. explicit query parameters
    if "lat" not in out:
        for key in ("q", "query", "ll", "destination", "center", "daddr", "sll"):
            for v in qs.get(key, []):
                m = _PAIR.fullmatch(v.strip()) or (_PAIR.match(v.strip()) if key in ("ll", "center", "sll") else None)
                if m and _valid(float(m[1]), float(m[2])):
                    out.update(lat=float(m[1]), lng=float(m[2]))
                    break
                if key in ("q", "query", "destination", "daddr") and v.strip() and "query" not in out:
                    out["query"] = v.strip()
            if "lat" in out:
                break
    # 3. /search/12.9,+77.5 or /dir//12.9,77.5
    if "lat" not in out:
        m = re.search(r"/(?:search|dir|place)/(?:[^@]*?/)?" + _PAIR.pattern, path)
        if m and _valid(float(m[1]), float(m[2])):
            out.update(lat=float(m[1]), lng=float(m[2]))
    # 4. the viewport centre
    m = _AT.search(path)
    if m:
        if m[3]:
            out["zoom"] = min(21, round(float(m[3])))
        if "lat" not in out and _valid(float(m[1]), float(m[2])):
            out.update(lat=float(m[1]), lng=float(m[2]))
    if "lat" not in out:
        s = re.search(r"/search/([^/@]+)", path)
        if s and "query" not in out:
            out["query"] = unquote_plus(s[1]).strip()
        if "name" in out and "query" not in out:
            out["query"] = out["name"]
    if "query" in out and "name" not in out and "lat" not in out:
        out["name"] = out["query"]
    return out or None


# ---------------------------------------------------------------------------
# Plus codes (Open Location Code), as shown in Google Maps: "7JVW+HG Bengaluru"
# or the full form "7J4VXJ7V+HG".
# ---------------------------------------------------------------------------
OLC_ALPHABET = "23456789CFGHJMPQRVWX"
_PAIR_RES = [20.0, 1.0, 0.05, 0.0025, 0.000125]
PLUS_CODE = re.compile(r"(?<![0-9A-Z+])([23456789CFGHJMPQRVWX]{2,8}0*\+[23456789CFGHJMPQRVWX]{0,7})(?![0-9A-Z+])", re.I)


def _olc_decode(code: str) -> tuple[float, float]:
    """Centre of a full plus code."""
    code = code.upper().replace("+", "").rstrip("0")
    lat, lng = -90.0, -180.0
    lat_res = lng_res = 0.0
    for i, ch in enumerate(code[:10]):
        v = OLC_ALPHABET.index(ch)
        res = _PAIR_RES[i // 2]
        if i % 2 == 0:
            lat += v * res
            lat_res = res
        else:
            lng += v * res
            lng_res = res
    for ch in code[10:15]:
        v = OLC_ALPHABET.index(ch)
        lat_res /= 5
        lng_res /= 4
        lat += (v // 4) * lat_res
        lng += (v % 4) * lng_res
    return lat + lat_res / 2, lng + lng_res / 2


def _olc_prefix(lat: float, lng: float, n: int) -> str:
    lat = min(max(lat, -90), 89.9999999) + 90
    lng = ((lng + 180) % 360)
    out = ""
    for i in range(5):
        res = _PAIR_RES[i]
        a, b = int(lat // res), int(lng // res)
        out += OLC_ALPHABET[a % 20] + OLC_ALPHABET[b % 20]
        lat -= a * res
        lng -= b * res
    return out[:n]


def decode_plus_code(code: str, ref: tuple[float, float] | None = None) -> tuple[float, float]:
    """Decode a plus code; short codes (e.g. "7JVW+HG") need a nearby reference point."""
    code = code.strip().upper()
    sep = code.index("+")
    if sep == 8:
        return _olc_decode(code)
    if ref is None:
        raise GoogleMapsError("That plus code is short: add the town, e.g. \"7JVW+HG Bengaluru\".")
    pad = 8 - sep
    resolution = 20 ** (2 - pad / 2)
    lat, lng = _olc_decode(_olc_prefix(ref[0], ref[1], pad) + code)
    half = resolution / 2
    if ref[0] + half < lat and lat - resolution >= -90:
        lat -= resolution
    elif ref[0] - half > lat and lat + resolution <= 90:
        lat += resolution
    if ref[1] + half < lng:
        lng -= resolution
    elif ref[1] - half > lng:
        lng += resolution
    return lat, lng


_URL_IN_TEXT = re.compile(r"(?:https?://|(?<![\w.])(?:www\.|maps\.)?(?=(?:google\.|maps\.app\.goo\.gl|goo\.gl/maps)))[^\s<>\"']+", re.I)


def find_location_text(text: str) -> dict[str, str]:
    """Pick what to resolve out of pasted text: a link, a plus code, coordinates or a place name.

    Google Maps' Share button copies "Place name, address" + newline + link, so the link is
    rarely the whole text.
    """
    text = (text or "").strip()
    m = _URL_IN_TEXT.search(text)
    if m:
        url = m[0].rstrip(".,;)]")
        label = text[: m.start()].strip(" \n\t-–—:|")
        return {"kind": "url", "value": url, "label": label}
    pc = PLUS_CODE.search(text)
    if pc:
        rest = (text[: pc.start()] + " " + text[pc.end():]).strip(" ,\n\t")
        return {"kind": "plus_code", "value": pc[1].upper(), "label": rest}
    pair = _PAIR.search(text)
    if pair and _valid(float(pair[1]), float(pair[2])):
        return {"kind": "coords", "value": f"{pair[1]},{pair[2]}", "label": ""}
    return {"kind": "query", "value": text, "label": ""}


def query_variants(query: str) -> list[str]:
    """Simpler versions of a place query to retry with: drop the business name, then the street."""
    parts = [p.strip() for p in re.split(r"[,\n]", query) if p.strip()]
    out = [", ".join(parts)]
    for i in range(1, min(len(parts) - 2, 3) + 1):  # keep at least two parts (street/area + town)
        out.append(", ".join(parts[i:]))
    seen: list[str] = []
    for q in out:
        if q and q not in seen:
            seen.append(q)
    return seen


class GoogleMaps:
    def __init__(self, api_key: str = "", transport: httpx.BaseTransport | None = None):
        self.api_key = api_key.strip()
        self._transport = transport
        self._sessions: dict[str, tuple[str, float]] = {}
        self._lock = threading.Lock()

    @property
    def configured(self) -> bool:
        return bool(self.api_key)

    def _client(self) -> httpx.Client:
        return httpx.Client(
            timeout=10,
            transport=self._transport,
            follow_redirects=False,
            headers={"User-Agent": "Mozilla/5.0 (compatible; ArchGenerate/1.0)"},
        )

    # --------------------------------------------------------------- links
    def expand(self, url: str) -> str:
        """Follow a short link's redirects, staying on Google hosts."""
        current = url.strip()
        with self._client() as client:
            for _ in range(MAX_REDIRECTS):
                parts = urlsplit(current)
                if parts.scheme != "https" or not _host_ok(parts.hostname or ""):
                    raise GoogleMapsError("That link doesn't lead to Google Maps.")
                if parse_maps_url(current) and not is_short_link(current):
                    return current
                try:
                    r = client.get(current)
                except httpx.HTTPError as e:
                    raise GoogleMapsError(f"Couldn't open the link: {e.__class__.__name__}") from e
                if r.is_redirect and r.headers.get("location"):
                    current = str(r.url.join(r.headers["location"]))
                    continue
                # some short links answer 200 with the target in the page
                m = re.search(r'https://(?:www\.)?google\.[a-z.]+/maps/[^"\'\s<>]+', r.text or "")
                if m:
                    return m[0].replace("\\u0026", "&").replace("&amp;", "&")
                return current
        raise GoogleMapsError("Too many redirects.")

    def resolve(self, text: str, geocode: Callable[[str], dict[str, Any] | None] | None = None) -> dict[str, Any]:
        """Pin from pasted text: a Google Maps link (also inside share text), a plus code or coordinates.

        geocode(query) -> {lat, lng, address} is used for links that carry only a place name and
        for short plus codes; Google's Geocoding API is tried first when a key is configured.
        """
        found = find_location_text(text)
        kind, value = found["kind"], found["value"]
        lookup = self._geocoder(geocode)
        if kind == "plus_code":
            ref = None
            if value.index("+") < 8:
                if not found["label"]:
                    raise GoogleMapsError('That plus code is short: add the town, e.g. "7JVW+HG Bengaluru".')
                hit = lookup(found["label"])
                if not hit:
                    raise GoogleMapsError(f"Couldn't find \"{found['label']}\" to place the plus code.")
                ref = (hit["lat"], hit["lng"])
            lat, lng = decode_plus_code(value, ref)
            return {"lat": round(lat, 7), "lng": round(lng, 7), "name": f"{value} {found['label']}".strip(),
                    "zoom": 19, "source": "plus_code", "needs_geocode": False}
        if kind == "coords":
            lat, lng = (float(v) for v in value.split(","))
            return {"lat": lat, "lng": lng, "source": "coordinates", "needs_geocode": False}
        if kind != "url":
            raise GoogleMapsError(
                "Paste a Google Maps link, a plus code (7JVW+HG Bengaluru) or coordinates. "
                "In Google Maps, open the place, press Share and copy the link."
            )
        target = value
        if "://" not in target:
            target = "https://" + target
        if is_short_link(target):
            target = self.expand(target)
        pin = parse_maps_url(target)
        if not pin:
            raise GoogleMapsError(
                "No location found in that link. In Google Maps, open the place, press Share and copy the link."
            )
        if found["label"] and ("name" not in pin or "lat" not in pin):
            pin["name"] = found["label"].split("\n")[0].strip()[:120]
        if "lat" not in pin:
            # name-only links (e.g. ?q=Cafe+Name&ftid=...): look the place up, simplest last
            queries = query_variants(pin.get("query") or found["label"] or "")
            if found["label"]:
                queries = [q for q in query_variants(found["label"]) if q not in queries] + queries
            for q in queries:
                hit = lookup(q)
                if hit:
                    pin.update(lat=hit["lat"], lng=hit["lng"], address=hit.get("address"), approximate=q != queries[0])
                    break
        pin["source"] = "google_maps"
        pin["url"] = target
        pin["needs_geocode"] = "lat" not in pin
        return pin

    def _geocoder(self, fallback: Callable[[str], dict[str, Any] | None] | None) -> Callable[[str], dict[str, Any] | None]:
        def lookup(query: str) -> dict[str, Any] | None:
            if not query.strip():
                return None
            if self.configured:
                try:
                    hit = self.geocode(query)
                    if hit:
                        return hit
                except GoogleMapsError:
                    pass
            return fallback(query) if fallback else None

        return lookup

    def geocode(self, query: str) -> dict[str, Any] | None:
        """Google Geocoding API (needs GOOGLE_MAPS_API_KEY with the Geocoding API enabled)."""
        try:
            with self._client() as client:
                r = client.get("https://maps.googleapis.com/maps/api/geocode/json", params={"address": query, "key": self.api_key})
        except httpx.HTTPError as e:
            raise GoogleMapsError(f"Google geocoding unreachable: {e.__class__.__name__}") from e
        data = r.json() if r.status_code == 200 else {}
        if data.get("status") != "OK" or not data.get("results"):
            return None
        top = data["results"][0]
        loc = top["geometry"]["location"]
        return {"lat": float(loc["lat"]), "lng": float(loc["lng"]), "address": top.get("formatted_address")}

    # --------------------------------------------------------------- tiles
    def tile_session(self, map_type: str = "satellite") -> dict[str, Any]:
        with self._lock:
            cached = self._sessions.get(map_type)
            if cached and cached[1] - time.time() > 600:
                return {"map_type": map_type, "expiry": cached[1]}
        body: dict[str, Any] = {"mapType": map_type, "language": "en-US", "region": "US"}
        if map_type == "satellite":
            body["layerTypes"] = ["layerRoadmap"]
        try:
            with self._client() as client:
                r = client.post("https://tile.googleapis.com/v1/createSession", params={"key": self.api_key}, json=body)
        except httpx.HTTPError as e:
            raise GoogleMapsError(f"Google Map Tiles unreachable: {e.__class__.__name__}") from e
        if r.status_code != 200:
            raise GoogleMapsError(f"Google Map Tiles refused the session ({r.status_code}). Is the Map Tiles API enabled?")
        data = r.json()
        expiry = float(data.get("expiry") or time.time() + 3600)
        with self._lock:
            self._sessions[map_type] = (data["session"], expiry)
        return {"map_type": map_type, "expiry": expiry}

    def tile(self, map_type: str, z: int, x: int, y: int) -> tuple[bytes, str]:
        self.tile_session(map_type)
        session = self._sessions[map_type][0]
        try:
            with self._client() as client:
                r = client.get(
                    f"https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}", params={"session": session, "key": self.api_key}
                )
        except httpx.HTTPError as e:
            raise GoogleMapsError(f"Tile fetch failed: {e.__class__.__name__}") from e
        if r.status_code != 200:
            raise GoogleMapsError(f"Tile fetch failed ({r.status_code}).")
        return r.content, r.headers.get("content-type", "image/png")
