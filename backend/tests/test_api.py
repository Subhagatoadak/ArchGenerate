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
    assert client.get("/api/health").json() == {"ok": True, "gemini_configured": True, "model": "fake"}
