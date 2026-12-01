# backend/llm.py
# Thin wrapper around the Groq chat API so the rest of the code never touches the SDK directly.
import json

from groq import Groq

import config


class LLMUnavailable(Exception):
    """Raised when no API key is configured or the provider call fails."""


def _client() -> Groq:
    if not config.GROQ_API_KEY:
        raise LLMUnavailable("GROQ_API_KEY is not set. Add it to backend/.env.")
    return Groq(api_key=config.GROQ_API_KEY)


def complete(messages: list, model: str | None = None, temperature: float = 0.2, json_mode: bool = False) -> str:
    """Return the assistant's text for a list of chat messages."""
    try:
        kwargs = {}
        if json_mode:
            kwargs["response_format"] = {"type": "json_object"}
        res = _client().chat.completions.create(
            messages=messages,
            model=model or config.FAST_MODEL,
            temperature=temperature,
            **kwargs,
        )
        return (res.choices[0].message.content or "").strip()
    except LLMUnavailable:
        raise
    except Exception as e:  # network / auth / rate limit
        raise LLMUnavailable(str(e)) from e


class BadModelOutput(LLMUnavailable):
    """The model answered, but not with usable JSON (e.g. it wrote code inside a value)."""


_JSON_REMINDER = {
    "role": "system",
    "content": "Your previous reply was not valid JSON. Reply with ONE JSON object only. "
               "Every value must be a literal string, number, boolean or null: never code, expressions or string concatenation. "
               "You cannot run code or look anything up.",
}


def _parse_object(text: str) -> dict | None:
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find("{"), text.rfind("}")
        if start == -1 or end <= start:
            return None
        try:
            data = json.loads(text[start:end + 1])
        except json.JSONDecodeError:
            return None
    return data if isinstance(data, dict) else None


def complete_json(messages: list, model: str | None = None, temperature: float = 0.1) -> dict:
    """JSON reply with one recovery attempt when the model produces invalid JSON."""
    try:
        data = _parse_object(complete(messages, model=model, temperature=temperature, json_mode=True))
        if data is not None:
            return data
    except LLMUnavailable as e:
        # Groq rejects invalid JSON server-side ("json_validate_failed"); anything else is a real outage
        if "json_validate_failed" not in str(e) and "Failed to generate JSON" not in str(e):
            raise
    # Retry once with a stricter reminder and without server-side validation, then parse ourselves
    text = complete(messages + [_JSON_REMINDER], model=model, temperature=0, json_mode=False)
    data = _parse_object(text)
    if data is None:
        raise BadModelOutput("The model did not return a usable answer.")
    return data


def ask(prompt: str, model: str | None = None, temperature: float = 0.3, fallback: str | None = None) -> str | None:
    """Single-prompt helper that returns `fallback` instead of raising."""
    prompt += "\n\nWrite plain text for a business reader: no Markdown, no LaTeX, no bullet symbols."
    try:
        return complete([{"role": "user", "content": prompt}], model=model, temperature=temperature)
    except LLMUnavailable:
        return fallback
