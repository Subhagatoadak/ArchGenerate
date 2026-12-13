"""Thin wrapper around the Google Gemini SDK."""

from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass, field
from typing import Any

from google import genai
from google.genai import types

DEFAULT_MODEL = "gemini-3.5-flash"


class GeminiError(RuntimeError):
    """Raised when Gemini is unavailable or returns unusable output."""


@dataclass
class GeminiResult:
    data: dict[str, Any]
    sources: list[dict[str, str]] = field(default_factory=list)


def extract_json(text: str) -> dict[str, Any]:
    """Parse a JSON object from model output, tolerating fences and chatter."""
    if not text:
        raise GeminiError("Gemini returned an empty response")
    cleaned = text.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", cleaned, re.DOTALL)
    if fence:
        cleaned = fence.group(1).strip()
    try:
        data = json.loads(cleaned)
    except json.JSONDecodeError:
        start, end = cleaned.find("{"), cleaned.rfind("}")
        if start == -1 or end <= start:
            raise GeminiError("Gemini response did not contain JSON") from None
        try:
            data = json.loads(cleaned[start : end + 1])
        except json.JSONDecodeError as exc:
            raise GeminiError(f"Could not parse Gemini JSON: {exc}") from exc
    if not isinstance(data, dict):
        raise GeminiError("Gemini JSON was not an object")
    return data


class GeminiService:
    def __init__(self, api_key: str | None = None, model: str | None = None):
        self.api_key = api_key or os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
        self.model = model or os.getenv("GEMINI_MODEL") or DEFAULT_MODEL
        self._client: genai.Client | None = None

    @property
    def configured(self) -> bool:
        return bool(self.api_key)

    @property
    def client(self) -> genai.Client:
        if not self.api_key:
            raise GeminiError(
                "GEMINI_API_KEY is not set. Add it to backend/.env and restart the server."
            )
        if self._client is None:
            self._client = genai.Client(api_key=self.api_key)
        return self._client

    def generate_json(
        self,
        system: str,
        contents: list[types.Content] | str,
        *,
        use_search: bool = False,
        temperature: float = 0.4,
    ) -> GeminiResult:
        config = types.GenerateContentConfig(
            system_instruction=system,
            temperature=temperature,
        )
        if use_search:
            # Grounding with Google Search; JSON is requested via the prompt and
            # parsed leniently since some models reject JSON mode alongside tools.
            config.tools = [types.Tool(google_search=types.GoogleSearch())]
        else:
            config.response_mime_type = "application/json"

        try:
            response = self.client.models.generate_content(
                model=self.model, contents=contents, config=config
            )
        except GeminiError:
            raise
        except Exception as exc:  # SDK raises various error types
            raise GeminiError(f"Gemini request failed: {exc}") from exc

        return GeminiResult(data=extract_json(response.text or ""), sources=_sources(response))


def _sources(response: Any) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    seen: set[str] = set()
    for cand in getattr(response, "candidates", None) or []:
        meta = getattr(cand, "grounding_metadata", None)
        for chunk in getattr(meta, "grounding_chunks", None) or []:
            web = getattr(chunk, "web", None)
            uri = getattr(web, "uri", None)
            if uri and uri not in seen:
                seen.add(uri)
                out.append({"title": getattr(web, "title", "") or getattr(web, "domain", "") or uri, "uri": uri})
    return out


def to_contents(messages: list[tuple[str, str]]) -> list[types.Content]:
    """Convert (role, text) pairs to Gemini contents; 'assistant' maps to 'model'."""
    return [
        types.Content(role="model" if role == "assistant" else "user", parts=[types.Part(text=text)])
        for role, text in messages
    ]
