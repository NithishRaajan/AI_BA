# backend/llm.py
# Thin wrapper around the Groq chat API so the rest of the code never touches the SDK directly.
import json
import re
from collections.abc import Callable, Iterator

from groq import Groq

import config
import language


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


def stream(messages: list, model: str | None = None, temperature: float = 0.2) -> Iterator[str]:
    """Like `complete`, but yields the text piece by piece as the model writes it."""
    try:
        chunks = _client().chat.completions.create(
            messages=messages,
            model=model or config.FAST_MODEL,
            temperature=temperature,
            stream=True,
        )
        for chunk in chunks:
            if chunk.choices and chunk.choices[0].delta.content:
                yield chunk.choices[0].delta.content
    except LLMUnavailable:
        raise
    except Exception as e:  # can also happen half-way through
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


def partial_string(text: str, field: str) -> str:
    """The value of a string field in JSON that is still being written, as far as it has arrived."""
    # Only complete escapes match, so a value cut off inside \n or \u00e9 stops just before it
    match = re.search(rf'"{re.escape(field)}"\s*:\s*"((?:[^"\\]|\\["\\/bfnrt]|\\u[0-9a-fA-F]{{4}})*)', text)
    if not match:
        return ""
    value = json.loads(f'"{match.group(1)}"', strict=False)
    # First half of an emoji written as two \u escapes: wait for the second
    return value[:-1] if value and "\ud800" <= value[-1] <= "\udbff" else value


def stream_json(messages: list, field: str, on_text: Callable[[str], None], on_reset: Callable[[], None],
                model: str | None = None, temperature: float = 0.1) -> dict:
    """JSON reply that passes on the text of one string field while it is written.

    Server-side JSON validation is not requested, because it can't be relied on together with streaming. If the reply
    turns out not to be usable JSON, `on_reset` withdraws the text sent so far and `complete_json` answers instead.
    """
    text, sent = "", 0
    for piece in stream(messages, model=model, temperature=temperature):
        text += piece
        value = partial_string(text, field)
        if len(value) > sent:
            on_text(value[sent:])
            sent = len(value)
    data = _parse_object(text)
    if data is not None:
        return data
    if sent:
        on_reset()
    return complete_json(messages, model=model, temperature=temperature)


def ask(prompt: str, model: str | None = None, temperature: float = 0.3, fallback: str | None = None,
        on_text: Callable[[str], None] | None = None, lang: str = "en") -> str | None:
    """Single-prompt helper that returns `fallback` instead of raising. `on_text` gets the text while it is written."""
    prompt += "\n\nWrite plain text for a business reader: no Markdown, no LaTeX, no bullet symbols." + language.instruction(lang)
    messages = [{"role": "user", "content": prompt}]
    try:
        if on_text is None:
            return complete(messages, model=model, temperature=temperature)
        text = ""
        for piece in stream(messages, model=model, temperature=temperature):
            text += piece
            on_text(piece)
        return text.strip()
    except LLMUnavailable:
        return fallback
