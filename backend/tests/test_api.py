import base64

import pytest
from fastapi.testclient import TestClient

from app.gemini_client import GeminiError, GeminiResult, extract_json
from app.main import app, get_gemini


class FakeGemini:
    configured = True
    model = "fake"

    def __init__(self, data=None, sources=None, error=None):
        self.data = data or {}
        self.sources = sources or []
        self.error = error
        self.calls = []

    def generate_image(self, prompt, images=None, **kwargs):
        self.calls.append({"prompt": prompt, "images": images or [], **kwargs})
        if self.error:
            raise GeminiError(self.error)
        from app.gemini_client import ImageResult

        return ImageResult(data=b"\x89PNG\r\n\x1a\nfake", mime_type="image/png", text="Here you go", model="fake-image")

    def generate_json(self, system, contents, **kwargs):
        self.calls.append({"system": system, "contents": contents, **kwargs})
        if self.error:
            raise GeminiError(self.error)
        return GeminiResult(data=self.data, sources=self.sources)


@pytest.fixture
def use_fake():
    def install(fake):
        app.dependency_overrides[get_gemini] = lambda: fake
        return TestClient(app)

    yield install
    app.dependency_overrides.clear()


DRAWING = {
    "name": "Test",
    "elements": [{"id": "room-1", "type": "room", "name": "Living", "x": 0, "y": 0, "w": 5, "h": 4}],
}


def test_extract_json_handles_fences_and_chatter():
    assert extract_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert extract_json('Here you go: {"a": {"b": 2}} thanks') == {"a": {"b": 2}}
    with pytest.raises(GeminiError):
        extract_json("no json here")
    with pytest.raises(GeminiError):
        extract_json("[1, 2]")


def test_chat_returns_valid_operations_and_drops_invalid(use_fake):
    fake = FakeGemini(
        data={
            "message": "Made the living room bigger and added a tree.",
            "operations": [
                {"op": "update", "id": "room-1", "changes": {"w": 6}},
                {"op": "add", "element": {"id": "tree-1", "type": "tree", "x": 8, "y": 2, "radius": 1.5}},
                {"op": "move", "id": "room-1", "dx": 0.5, "dy": 0},
                {"op": "view", "mode": "3d", "camera": "front"},
                {"op": "teleport", "id": "room-1"},  # unknown -> dropped
                "garbage",  # not an object -> dropped
            ],
            "suggestions": ["Add a pool", "Show it in 3D"],
        }
    )
    client = use_fake(fake)
    res = client.post(
        "/api/chat",
        json={
            "messages": [
                {"role": "assistant", "content": "Hi! Describe your home."},
                {"role": "user", "content": "make the living room bigger and add a tree"},
            ],
            "drawing": DRAWING,
            "selected_ids": ["room-1"],
        },
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert [op["op"] for op in body["operations"]] == ["update", "add", "move", "view"]
    assert body["operations"][3]["camera"] == "front"
    assert body["suggestions"] == ["Add a pool", "Show it in 3D"]

    contents = fake.calls[0]["contents"]
    # Leading assistant greeting is dropped so the conversation starts with the user.
    assert len(contents) == 1 and contents[0].role == "user"
    text = contents[0].parts[0].text
    assert '"room-1"' in text and "make the living room bigger" in text


def test_chat_passes_image_attachments(use_fake):
    fake = FakeGemini(data={"message": "Converted your sketch.", "operations": []})
    client = use_fake(fake)
    png = base64.b64encode(b"\x89PNG fake").decode()
    res = client.post(
        "/api/chat",
        json={
            "messages": [{"role": "user", "content": "turn this sketch into a plan"}],
            "attachments": [{"mime_type": "image/png", "data": png}],
            "drawing": DRAWING,
        },
    )
    assert res.status_code == 200, res.text
    parts = fake.calls[0]["contents"][-1].parts
    assert len(parts) == 2 and parts[1].inline_data.mime_type == "image/png"


def test_chat_requires_user_last(use_fake):
    client = use_fake(FakeGemini())
    res = client.post(
        "/api/chat",
        json={"messages": [{"role": "assistant", "content": "hi"}], "drawing": DRAWING},
    )
    assert res.status_code == 400


def test_regulations_uses_search_and_returns_sources(use_fake):
    fake = FakeGemini(
        data={
            "summary": "Kerala Municipality Building Rules apply.",
            "categories": [
                {
                    "name": "Building code",
                    "items": [
                        {
                            "title": "Kerala Municipality Building Rules, 2019",
                            "authority": "LSGD Kerala",
                            "key_requirements": ["Front setback 3 m"],
                        },
                        {"no_title": True},  # invalid -> dropped
                    ],
                }
            ],
            "permits": [{"name": "Building permit", "authority": "Municipality"}],
            "design_constraints": ["Front setback >= 3 m"],
        },
        sources=[{"title": "lsgkerala.gov.in", "uri": "https://lsgkerala.gov.in"}],
    )
    client = use_fake(fake)
    res = client.post("/api/regulations", json={"country": "India", "state": "Kerala", "city": "Kochi"})
    assert res.status_code == 200, res.text
    body = res.json()
    assert fake.calls[0]["use_search"] is True
    assert body["location"]["state"] == "Kerala"
    assert len(body["categories"][0]["items"]) == 1
    assert body["sources"][0]["uri"] == "https://lsgkerala.gov.in"
    assert body["disclaimer"]


def test_regulations_requires_country(use_fake):
    client = use_fake(FakeGemini())
    assert client.post("/api/regulations", json={"country": "  "}).status_code == 400


def test_compliance(use_fake):
    fake = FakeGemini(
        data={
            "overall": "Mostly compliant.",
            "score": 82,
            "issues": [
                {"severity": "violation", "rule": "Setback", "finding": "1 m", "element_ids": ["room-1"]},
                {"severity": "catastrophic"},  # invalid severity -> dropped
            ],
        }
    )
    client = use_fake(fake)
    res = client.post(
        "/api/compliance",
        json={"drawing": DRAWING, "regulations": {"location": {"country": "India"}}},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["score"] == 82 and len(body["issues"]) == 1


def test_gemini_errors_become_502(use_fake):
    client = use_fake(FakeGemini(error="GEMINI_API_KEY is not set"))
    res = client.post(
        "/api/chat",
        json={"messages": [{"role": "user", "content": "hi"}], "drawing": DRAWING},
    )
    assert res.status_code == 502
    assert "GEMINI_API_KEY" in res.json()["detail"]


def test_health_reports_configuration(use_fake):
    client = use_fake(FakeGemini())
    body = client.get("/api/health").json()
    assert {k: body[k] for k in ("ok", "gemini_configured", "model")} == {"ok": True, "gemini_configured": True, "model": "fake"}
    assert isinstance(body["google_maps"], bool)


def test_chat_returns_design_options_and_flags_request(use_fake):
    fake = FakeGemini(
        data={
            "message": "Here are three layouts.",
            "operations": [{"op": "clear"}],  # ignored when options are present
            "options": [
                {
                    "title": "Compact",
                    "summary": "Budget friendly",
                    "highlights": ["cheap"],
                    "est_cost": "₹20 L",
                    "operations": [
                        {"op": "add", "element": {"id": "room-a", "type": "room", "x": 0, "y": 0, "w": 4, "h": 4}},
                        {"op": "explode"},
                    ],
                },
                {"title": "Spacious", "operations": []},
                {"summary": "no title, dropped"},
                "garbage",
            ],
        }
    )
    client = use_fake(fake)
    res = client.post(
        "/api/chat",
        json={"messages": [{"role": "user", "content": "Give me options"}], "drawing": DRAWING, "want_options": True},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["operations"] == []
    assert [o["title"] for o in body["options"]] == ["Compact", "Spacious"]
    assert len(body["options"][0]["operations"]) == 1  # invalid op dropped
    assert body["options"][0]["est_cost"] == "₹20 L"
    sent = fake.calls[0]["contents"][-1].parts[0].text
    assert "OPTIONS" in sent


def test_ai_operations_are_validated_and_repaired(use_fake):
    fake = FakeGemini(
        data={
            "message": "ok",
            "operations": [
                {"op": "add", "element": {"id": "r2", "type": "room", "x": 6, "y": 0, "w": 4, "h": 3, "color": "teal"}},
                {"op": "add", "element": {"id": "w9", "type": "wall", "x1": 1, "y1": 1, "x2": 1, "y2": 1}},
                {"op": "add", "element": {"id": "ufo", "type": "spaceship", "x": 0, "y": 0}},
                {"op": "update", "id": "room-1", "changes": {"w": -3}},
                {"op": "update", "id": "room-1", "changes": {"height": 99}},
                {"op": "update", "id": "nope", "changes": {"w": 3}},
                {"op": "settings", "settings": {"units": "furlongs", "wall_height": 3}},
            ],
        }
    )
    body = use_fake(fake).post(
        "/api/chat", json={"messages": [{"role": "user", "content": "x"}], "drawing": DRAWING}
    ).json()
    ops = body["operations"]
    assert ops[0]["element"]["id"] == "r2" and "color" not in ops[0]["element"]
    assert [o["op"] for o in ops] == ["add", "update", "update", "settings"]
    assert ops[1]["changes"] == {"w": 3.0, "x": -3.0}  # negative width flipped
    assert ops[2]["changes"] == {"height": 30.0}  # clamped
    assert ops[3]["settings"] == {"wall_height": 3}
    text = " | ".join(body["warnings"])
    for frag in ("w9", "spaceship", "nope", "units", "height 99"):
        assert frag in text, frag


def test_validate_endpoint_reports_problems(use_fake):
    client = use_fake(FakeGemini())
    bad = {"elements": [{"id": "a", "type": "room", "x": 0, "y": 0, "w": 0, "h": 3}, {"id": "a", "type": "tree", "x": 1, "y": 1}],
           "settings": {"units": "ft"}}
    out = client.post("/api/validate", json={"drawing": bad}).json()
    assert out["valid"] is False
    msgs = [i["message"] for i in out["issues"]]
    assert any("duplicate id" in m for m in msgs) and any(m.startswith("w ") for m in msgs)
    ok = client.post("/api/validate", json={"element": {"id": "t", "type": "tree", "x": 1, "y": 2}}).json()
    assert ok["valid"] is True and ok["element"]["radius"] == 1.8


def test_schema_json_is_in_sync():
    from app.schema import SCHEMA_PATH, schema_text

    assert SCHEMA_PATH.read_text() == schema_text(), "run: uv run python -m app.schema"


def test_google_maps_links():
    import httpx

    from app.gmaps import GoogleMaps, GoogleMapsError, parse_maps_url

    assert parse_maps_url("https://www.google.com/maps/place/Park/@1,2,15z/data=!3d12.5!4d77.25") == {
        "name": "Park", "lat": 12.5, "lng": 77.25, "zoom": 15}
    assert parse_maps_url("https://maps.google.com/?q=12.97,77.59")["lat"] == 12.97
    assert parse_maps_url("https://www.google.com/maps/search/?api=1&query=Eiffel+Tower")["query"] == "Eiffel Tower"
    assert parse_maps_url("https://evil.example/maps/@1,2,3z") is None

    hops = []

    def handler(request):
        hops.append(str(request.url))
        if request.url.host == "maps.app.goo.gl":
            return httpx.Response(302, headers={"location": "https://www.google.com/maps/place/Home/@10.5,20.25,18z"})
        return httpx.Response(200)

    pin = GoogleMaps(transport=httpx.MockTransport(handler)).resolve("https://maps.app.goo.gl/abc")
    assert (pin["lat"], pin["lng"], pin["name"]) == (10.5, 20.25, "Home") and hops == ["https://maps.app.goo.gl/abc"]

    def evil(request):
        return httpx.Response(302, headers={"location": "http://169.254.169.254/latest"})

    with pytest.raises(GoogleMapsError):
        GoogleMaps(transport=httpx.MockTransport(evil)).resolve("https://maps.app.goo.gl/x")


def test_resolve_url_endpoint_and_google_session_off(use_fake):
    client = use_fake(FakeGemini())
    r = client.post("/api/geo/resolve-url", json={"url": "https://www.google.com/maps/@40.7,-74.0,16z"})
    assert r.status_code == 200 and r.json()["lat"] == 40.7
    assert client.post("/api/geo/resolve-url", json={"url": "https://example.com/nothing"}).status_code == 422
    assert client.get("/api/geo/google-session").status_code in (404, 200)


def test_cost_rates_are_validated(use_fake):
    fake = FakeGemini(
        data={"rates": {"rcc": "9,800", "paint": 150, "bogus": 3, "steel": -2, "door": 99999999, "plaster": "cheap"}, "notes": "CPWD DSR 2026"},
        sources=[{"title": "CPWD", "uri": "https://cpwd.gov.in"}],
    )
    client = use_fake(fake)
    items = [
        {"key": "rcc", "label": "Reinforced concrete", "unit": "m3", "current": 9500},
        {"key": "paint", "label": "Painting", "unit": "m2"},
        {"key": "steel", "label": "Steel", "unit": "kg"},
        {"key": "door", "label": "Doors", "unit": "item", "current": 18000},
        {"key": "plaster", "label": "Plaster", "unit": "m2"},
    ]
    r = client.post("/api/cost-rates", json={"location": "Pune, India", "currency": "INR", "items": items})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["rates"] == {"rcc": 9800.0, "paint": 150.0}
    assert body["notes"] == "CPWD DSR 2026"
    assert len(body["warnings"]) == 4
    assert fake.calls[0]["use_search"] is True
    assert "per m3" in fake.calls[0]["contents"]
    bad = client.post("/api/cost-rates", json={"location": "Pune", "currency": "rupees", "items": items})
    assert bad.status_code == 422


def test_google_share_text_plus_codes_and_name_only_links():
    import httpx

    from app.gmaps import GoogleMaps, GoogleMapsError, decode_plus_code

    def handler(request):
        if request.url.host == "maps.app.goo.gl":
            # phone share links often expand to a name-only link
            return httpx.Response(302, headers={"location": "https://maps.google.com/?q=Blue+Tokai+Coffee,+12th+Main+Rd,+Indiranagar,+Bengaluru&ftid=0x1:0x2"})
        return httpx.Response(200)

    looked_up = []

    def geocode(q):
        looked_up.append(q)
        return {"lat": 12.97, "lng": 77.64, "address": "Indiranagar"} if q.startswith("12th Main") else None

    gm = GoogleMaps(transport=httpx.MockTransport(handler))
    share = "Blue Tokai Coffee Roasters\nBlue Tokai Coffee, 12th Main Rd, Indiranagar, Bengaluru\nhttps://maps.app.goo.gl/AbC123?g_st=ic"
    pin = gm.resolve(share, geocode=geocode)
    assert (pin["lat"], pin["lng"], pin["approximate"]) == (12.97, 77.64, True)
    assert pin["name"] == "Blue Tokai Coffee Roasters"
    assert "Bengaluru" not in looked_up  # never falls back to just the city

    # plus codes: full, and short + town (Google HQ-style check against known decode)
    lat, lng = decode_plus_code("8FVC9G8F+6X")
    assert abs(lat - 47.3655625) < 1e-7 and abs(lng - 8.5249375) < 1e-7
    pin = gm.resolve("9G8F+6X Zurich, Switzerland", geocode=lambda q: {"lat": 47.37, "lng": 8.54})
    assert abs(pin["lat"] - 47.365562) < 1e-5 and pin["source"] == "plus_code"
    with pytest.raises(GoogleMapsError):
        gm.resolve("9G8F+6X")  # short code without a town
    pin = gm.resolve("Dropped pin\n12.9716, 77.5946")
    assert (pin["lat"], pin["lng"]) == (12.9716, 77.5946)
    with pytest.raises(GoogleMapsError):
        gm.resolve("just some words")


PNG = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 32).decode()
HOUSE = {
    "name": "House",
    "settings": {"wall_height": 3, "exterior_material": "brick", "show_roof": True, "roof_style": "gable", "roof_material": "tiles",
                 "roof_color": "#9a5b3f", "wall_color": "#f4f1ea"},
    "elements": [
        {"id": "liv", "type": "room", "name": "Living", "x": 0, "y": 0, "w": 6, "h": 5},
        {"id": "bed", "type": "room", "name": "Bedroom", "x": 6, "y": 0, "w": 4, "h": 5},
        {"id": "up", "type": "room", "name": "Study", "x": 0, "y": 0, "w": 6, "h": 5, "level": 1},
        {"id": "d1", "type": "door", "x": 2, "y": 5, "width": 0.9},
        {"id": "w1", "type": "window", "x": 7, "y": 5, "width": 1.5},
        {"id": "w2", "type": "window", "x": 1, "y": 0, "width": 1.5},
        {"id": "sofa", "type": "furniture", "kind": "sofa", "x": 1, "y": 1, "w": 2.2, "h": 0.9},
        {"id": "t", "type": "tree", "kind": "palm", "x": 3, "y": 9},
        {"id": "p", "type": "pool", "x": 0, "y": 7, "w": 4, "h": 2},
    ],
}


def test_render_builds_a_faithful_brief_and_returns_the_image(use_fake):
    fake = FakeGemini()
    client = use_fake(fake)
    r = client.post("/api/render", json={
        "drawing": HOUSE, "view": "front", "time_of_day": "dusk", "season": "monsoon", "location": "Pune, India",
        "references": [{"kind": "3d", "mime_type": "image/png", "data": PNG}, {"kind": "elevation", "mime_type": "image/png", "data": PNG}],
    })
    assert r.status_code == 200, r.text
    body = r.json()
    assert base64.b64decode(body["image"]).startswith(b"\x89PNG") and body["model"] == "fake-image"
    prompt = fake.calls[0]["prompt"]
    for expected in ("2-storey", "exposed brick", "gable roof", "clay roof tiles", "Front facade: 1 door, 1 window",
                     "Back facade: 1 window", "palm tree", "pool", "blue-hour dusk", "monsoon", "Pune, India",
                     "Image 1 is a simple 3D model", "Image 2 is the measured elevation", "FRONT facade"):
        assert expected in prompt, expected
    assert len(fake.calls[0]["images"]) == 2 and fake.calls[0]["aspect_ratio"] == "16:9"

    # interior of a room lists its furniture
    r = client.post("/api/render", json={"drawing": HOUSE, "view": "interior", "room_id": "liv"})
    assert r.status_code == 200 and "ROOM: Living, 6.0 x 5.0 m" in fake.calls[-1]["prompt"] and "1 sofa" in fake.calls[-1]["prompt"]
    assert client.post("/api/render", json={"drawing": HOUSE, "view": "interior"}).status_code == 422
    # validation
    bad = {"kind": "3d", "mime_type": "image/png", "data": base64.b64encode(b"GIF89a....").decode()}
    assert client.post("/api/render", json={"drawing": HOUSE, "references": [bad]}).status_code == 422
    assert client.post("/api/render", json={"drawing": HOUSE, "view": "spaceship"}).status_code == 422
    assert client.post("/api/render", json={"drawing": {"elements": []}}).status_code == 400
    assert use_fake(FakeGemini(error="quota")).post("/api/render", json={"drawing": HOUSE}).status_code == 502


def test_image_model_fallback(monkeypatch):
    from types import SimpleNamespace as NS

    from app.gemini_client import GeminiService

    monkeypatch.delenv("GEMINI_IMAGE_MODEL", raising=False)
    tried = []

    def generate_content(model, contents, config):
        tried.append(model)
        if model != "gemini-2.5-flash-image":
            raise RuntimeError("404 NOT_FOUND: model is not found")
        part = NS(inline_data=NS(data=b"\x89PNG...", mime_type="image/png"), text=None)
        return NS(candidates=[NS(content=NS(parts=[NS(inline_data=None, text="ok"), part]), finish_reason="STOP")])

    svc = GeminiService(api_key="k")
    svc._client = NS(models=NS(generate_content=generate_content))
    out = svc.generate_image("a house", [(b"\x89PNG", "image/png")])
    assert out.model == "gemini-2.5-flash-image" and out.data.startswith(b"\x89PNG") and out.text == "ok"
    assert len(tried) == 3
    svc.generate_image("again")
    assert tried[-1] == "gemini-2.5-flash-image" and len(tried) == 4  # the working model is remembered

    def blocked(model, contents, config):
        return NS(candidates=[NS(content=NS(parts=[NS(inline_data=None, text="I can't make that")]), finish_reason="SAFETY")])

    svc._client = NS(models=NS(generate_content=blocked))
    with pytest.raises(GeminiError, match="SAFETY"):
        svc.generate_image("x")
