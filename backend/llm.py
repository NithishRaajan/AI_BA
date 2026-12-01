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


def complete_json(messages: list, model: str | None = None, temperature: float = 0.1) -> dict:
    text = complete(messages, model=model, temperature=temperature, json_mode=True)
    try:
        data = json.loads(text)
    except json.JSONDecodeError as e:
        raise LLMUnavailable(f"Model returned invalid JSON: {e}") from e
    return data if isinstance(data, dict) else {}


def ask(prompt: str, model: str | None = None, temperature: float = 0.3, fallback: str | None = None) -> str | None:
    """Single-prompt helper that returns `fallback` instead of raising."""
    prompt += "\n\nWrite plain text for a business reader: no Markdown, no LaTeX, no bullet symbols."
    try:
        return complete([{"role": "user", "content": prompt}], model=model, temperature=temperature)
    except LLMUnavailable:
        return fallback
