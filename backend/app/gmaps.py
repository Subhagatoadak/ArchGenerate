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
from typing import Any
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

    def resolve(self, url: str) -> dict[str, Any]:
        target = url.strip()
        if "://" not in target and re.match(r"(?:[a-z0-9-]+\.)+[a-z]{2,}/", target, re.I):
            target = "https://" + target
        if is_short_link(target):
            target = self.expand(target)
        pin = parse_maps_url(target)
        if not pin:
            raise GoogleMapsError(
                "No location found in that link. In Google Maps, open the place, press Share and copy the link."
            )
        pin["source"] = "google_maps"
        pin["url"] = target
        pin["needs_geocode"] = "lat" not in pin
        return pin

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
