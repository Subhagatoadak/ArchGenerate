import httpx
import pytest
from fastapi.testclient import TestClient

from app.geo import GeoService, group_amenities, haversine_m, CATEGORY_BY_KEY
from app.main import app, get_gemini, get_geo
from tests.test_api import FakeGemini

DRAWING = {"elements": [{"id": "room-1", "type": "room", "name": "Living", "x": 0, "y": 0, "w": 5, "h": 4}]}
SITE = {"lat": 12.97, "lon": 77.59, "address": "MG Road, Bengaluru", "country": "India", "state": "Karnataka", "city": "Bengaluru"}


@pytest.fixture
def client():
    yield TestClient(app)
    app.dependency_overrides.clear()


def fake_geo():
    def handler(request: httpx.Request):
        if "/search" in request.url.path:
            return httpx.Response(200, json=[{"lat": "12.97", "lon": "77.59", "display_name": "MG Road",
                                               "address": {"country": "India", "state": "Karnataka", "city": "Bengaluru"}}])
        if "/reverse" in request.url.path:
            return httpx.Response(200, json={"lat": "12.97", "lon": "77.59", "display_name": "MG Road",
                                              "address": {"country": "India", "state": "Karnataka", "town": "Bengaluru"}})
        assert request.method == "POST" and b"around" in request.content
        return httpx.Response(200, json={"elements": [
            {"type": "node", "lat": 12.975, "lon": 77.59, "tags": {"amenity": "hospital", "name": "City Hospital"}},
            {"type": "node", "lat": 12.971, "lon": 77.59, "tags": {"amenity": "hospital", "name": "Clinic Near"}},
            {"type": "way", "center": {"lat": 12.98, "lon": 77.60}, "tags": {"shop": "mall", "name": "Big Mall"}},
            {"type": "node", "lat": 12.96, "lon": 77.59, "tags": {"amenity": "fuel", "brand": "HP"}},
            {"type": "node", "lat": 12.96, "lon": 77.59, "tags": {"amenity": "bench"}},
        ]})
    return GeoService(httpx.Client(transport=httpx.MockTransport(handler)))


def test_haversine():
    assert abs(haversine_m(0, 0, 0, 1) - 111195) < 50


def test_geo_endpoints(client):
    geo = fake_geo()
    app.dependency_overrides[get_geo] = lambda: geo
    assert client.get("/api/geo/search", params={"q": "MG Road"}).json()[0]["state"] == "Karnataka"
    assert client.get("/api/geo/reverse", params={"lat": 12.97, "lon": 77.59}).json()["city"] == "Bengaluru"
    body = client.post("/api/geo/nearby", json={"lat": 12.97, "lon": 77.59}).json()
    cats = {c["key"]: c for c in body["categories"]}
    hosp = cats["hospital"]["items"]
    assert [h["name"] for h in hosp] == ["Clinic Near", "City Hospital"]  # nearest first
    assert hosp[1]["direction"] == "N" and 500 < hosp[1]["distance_m"] < 600
    assert cats["mall"]["items"][0]["name"] == "Big Mall"  # way centre used
    assert cats["fuel"]["items"][0]["name"] == "HP"
    assert cats["school"]["count"] == 0


def test_geo_failure_is_502(client):
    geo = GeoService(httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(503))))
    app.dependency_overrides[get_geo] = lambda: geo
    assert client.post("/api/geo/nearby", json={"lat": 1, "lon": 1}).status_code == 502


def test_structural_returns_report_ops_and_uses_context(client):
    fake = FakeGemini(data={
        "summary": "RCC frame", "system": "RCC framed",
        "operations": [{"op": "add", "element": {"id": "col-1", "type": "column", "x": 0, "y": 0, "w": 0.23, "h": 0.3}},
                       {"op": "nope"}],
    }, sources=[{"title": "IS 456", "uri": "https://bis.gov.in"}])
    app.dependency_overrides[get_gemini] = lambda: fake
    res = client.post("/api/structural", json={
        "drawing": DRAWING, "site": SITE,
        "nearby": [{"key": "hospital", "label": "Hospitals", "radius_m": 6000, "count": 1,
                    "items": [{"name": "City Hospital", "distance_m": 1200, "direction": "N"}]}],
        "site_analysis": {"risks": [{"name": "Seismic zone", "level": "medium"}]},
    })
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["report"]["system"] == "RCC framed"
    assert [o["op"] for o in body["operations"]] == ["add"]
    assert body["sources"][0]["uri"] == "https://bis.gov.in"
    prompt = fake.calls[0]["contents"]
    assert "Bengaluru" in prompt and "City Hospital 1.2 km N" in prompt and "Seismic zone" in prompt
    assert fake.calls[0]["use_search"] is True


def test_structural_needs_rooms(client):
    app.dependency_overrides[get_gemini] = lambda: FakeGemini()
    assert client.post("/api/structural", json={"drawing": {"elements": []}}).status_code == 400


def test_build_guide_interior_site_analysis(client):
    fake = FakeGemini(data={"overview": "ok", "concept": "warm", "summary": "hot humid"})
    app.dependency_overrides[get_gemini] = lambda: fake
    assert client.post("/api/build-guide", json={"drawing": DRAWING}).json()["report"]["overview"] == "ok"
    r = client.post("/api/interior", json={"drawing": DRAWING, "style": "Japandi", "room_ids": ["room-1"]})
    assert r.json()["report"]["concept"] == "warm"
    assert "Japandi" in fake.calls[-1]["contents"] and "room-1" in fake.calls[-1]["contents"]
    r = client.post("/api/site-analysis", json={"site": SITE})
    assert r.json()["report"]["summary"] == "hot humid"


def test_import_plan_accepts_pdf_rejects_other(client):
    import base64
    fake = FakeGemini(data={"message": "3 rooms", "operations": [{"op": "clear"}]})
    app.dependency_overrides[get_gemini] = lambda: fake
    pdf = base64.b64encode(b"%PDF-1.4 fake").decode()
    r = client.post("/api/import-plan", json={"attachments": [{"mime_type": "application/pdf", "data": pdf}]})
    assert r.status_code == 200 and r.json()["operations"][0]["op"] == "clear"
    r = client.post("/api/import-plan", json={"attachments": [{"mime_type": "text/html", "data": pdf}]})
    assert r.status_code == 415


def test_chat_sends_site_context_and_action_ops(client):
    fake = FakeGemini(data={"message": "Running structural design", "operations": [
        {"op": "action", "action": "structural_design"}, {"op": "view", "mode": "map"}]})
    app.dependency_overrides[get_gemini] = lambda: fake
    r = client.post("/api/chat", json={"messages": [{"role": "user", "content": "design the structure"}],
                                       "drawing": DRAWING, "site": SITE})
    body = r.json()
    assert body["operations"][0]["action"] == "structural_design"
    assert body["operations"][1]["mode"] == "map"
    assert "MG Road" in fake.calls[0]["contents"][-1].parts[0].text


def test_group_amenities_dedupes():
    els = [{"lat": 1.0, "lon": 1.0, "tags": {"amenity": "fuel", "name": "X"}},
           {"lat": 1.0001, "lon": 1.0, "tags": {"amenity": "fuel", "name": "X"}}]
    out = group_amenities(els, 1.0, 1.0, [CATEGORY_BY_KEY["fuel"]])
    assert out[0]["count"] == 1
