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
# Image models tried in order (the first that exists for this key is remembered).
# Override with GEMINI_IMAGE_MODEL.
IMAGE_MODELS = ["gemini-3-pro-image-preview", "gemini-3.1-flash-image-preview", "gemini-2.5-flash-image"]


class GeminiError(RuntimeError):
    """Raised when Gemini is unavailable or returns unusable output."""


@dataclass
class ImageResult:
    data: bytes
    mime_type: str
    text: str = ""
    model: str = ""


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

    def generate_image(
        self, prompt: str, images: list[tuple[bytes, str]] | None = None, *, aspect_ratio: str = "16:9"
    ) -> ImageResult:
        """Generate one image from a text prompt plus reference images (image-to-image)."""
        pinned = os.getenv("GEMINI_IMAGE_MODEL")
        models = [pinned] if pinned else ([self._image_model] if getattr(self, "_image_model", None) else IMAGE_MODELS)
        parts = [types.Part.from_bytes(data=b, mime_type=m) for b, m in images or []] + [types.Part(text=prompt)]
        config = types.GenerateContentConfig(
            response_modalities=["TEXT", "IMAGE"],
            image_config=types.ImageConfig(aspect_ratio=aspect_ratio),
            temperature=0.6,
        )
        tried: list[str] = []
        for model in models:
            tried.append(model)
            try:
                response = self.client.models.generate_content(
                    model=model, contents=[types.Content(role="user", parts=parts)], config=config
                )
            except GeminiError:
                raise
            except Exception as exc:  # SDK raises various error types
                if _missing_model(exc) and not pinned:
                    continue
                raise GeminiError(f"Image generation failed: {exc}") from exc
            text, image = "", None
            for cand in getattr(response, "candidates", None) or []:
                for part in getattr(getattr(cand, "content", None), "parts", None) or []:
                    if getattr(part, "inline_data", None) and part.inline_data.data and image is None:
                        image = (part.inline_data.data, part.inline_data.mime_type or "image/png")
                    elif getattr(part, "text", None):
                        text += part.text
            if image is None:
                reason = ""
                for cand in getattr(response, "candidates", None) or []:
                    reason = str(getattr(cand, "finish_reason", "") or "")
                raise GeminiError(
                    "The image model returned no picture"
                    + (f" ({reason})" if reason else "")
                    + (f": {text.strip()[:200]}" if text.strip() else ". Try again or change the description.")
                )
            self._image_model = model
            return ImageResult(data=image[0], mime_type=image[1], text=text.strip(), model=model)
        raise GeminiError(
            "No Gemini image model is available for this API key (tried " + ", ".join(tried)
            + "). Set GEMINI_IMAGE_MODEL in backend/.env to an image model your key can use."
        )


def _missing_model(exc: Exception) -> bool:
    text = str(exc).lower()
    return any(k in text for k in ("not found", "404", "is not supported", "not available", "unknown model", "does not exist"))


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
