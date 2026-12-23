# backend/chats.py
# Saved Ask AI conversations: one JSON file per chat in DATA_DIR/chats/<dataset id>/.
# Answers are kept as they were given (text, SQL, rows and chart), so an old chat opens without asking the AI again.
import json
import os
import shutil
import threading
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException

import config
import store
from data_utils import json_safe

router = APIRouter()

MAX_CHATS = 50  # per dataset; the ones used longest ago are removed first
TITLE_LENGTH = 80

_lock = threading.Lock()


def _folder(dataset_id: str) -> str:
    return os.path.join(config.DATA_DIR, "chats", dataset_id)


def _path(dataset_id: str, chat_id: str) -> str:
    # The id becomes a file name, so nothing but our own ids may get through
    if len(chat_id) != 12 or any(c not in "0123456789abcdef" for c in chat_id):
        raise HTTPException(status_code=404, detail="Chat not found.")
    return os.path.join(_folder(dataset_id), f"{chat_id}.json")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="microseconds")


def _write(dataset_id: str, chat: dict) -> None:
    os.makedirs(_folder(dataset_id), exist_ok=True)
    path = _path(dataset_id, chat["id"])
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(json_safe(chat), f)
    os.replace(path + ".tmp", path)  # a crash half-way never leaves a broken chat


def _summary(chat: dict) -> dict:
    return {"id": chat["id"], "title": chat["title"], "created_at": chat["created_at"], "updated_at": chat["updated_at"],
            "questions": sum(m["role"] == "user" for m in chat["messages"])}


def _title(messages: list) -> str:
    """The first question that got a real answer, so a chat that began with "ist" isn't called "ist"."""
    pairs = list(zip(messages[::2], messages[1::2]))
    question = next((q for q, a in pairs if a["response"]["intent"] != "clarify"), pairs[0][0])["content"]
    text = " ".join(question.split())
    return text if len(text) <= TITLE_LENGTH else text[:TITLE_LENGTH - 1].rstrip() + "…"


def load(dataset_id: str, chat_id: str) -> dict:
    try:
        with open(_path(dataset_id, chat_id), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        raise HTTPException(status_code=404, detail="This chat no longer exists. Start a new chat.")


def list_chats(dataset_id: str) -> list:
    """Every saved chat without its messages, most recently used first."""
    folder = _folder(dataset_id)
    out = []
    for name in os.listdir(folder) if os.path.isdir(folder) else []:
        if name.endswith(".json"):
            try:
                out.append(_summary(load(dataset_id, name[:-5])))
            except (HTTPException, KeyError):
                continue  # one unreadable file doesn't hide the others
    return sorted(out, key=lambda c: c["updated_at"], reverse=True)


def append(dataset_id: str, chat_id: str | None, question: str, response: dict) -> str | None:
    """Save a question and its answer, in a new chat when `chat_id` is None. Returns the chat's id, or None if it wasn't saved."""
    turn = [{"role": "user", "content": question}, {"role": "assistant", "content": response["answer"], "response": response}]
    with _lock:
        try:
            store.get(dataset_id)
            now = _now()
            chat = load(dataset_id, chat_id) if chat_id else {"id": uuid.uuid4().hex[:12], "created_at": now, "messages": []}
            chat["messages"] += turn
            chat["title"] = _title(chat["messages"])
            chat["updated_at"] = now
            _write(dataset_id, chat)
            if not chat_id:
                for old in list_chats(dataset_id)[MAX_CHATS:]:
                    os.remove(_path(dataset_id, old["id"]))
        except HTTPException:
            return None  # the chat or its dataset was deleted while the answer was being written
        except OSError as e:
            print(f"Chat not saved: {e}")  # e.g. disk full: the user still gets the answer
            return chat_id
    return chat["id"]


def delete_all(dataset_id: str) -> None:
    with _lock:
        shutil.rmtree(_folder(dataset_id), ignore_errors=True)


def _explore_still_works(ds: store.Dataset, settings: dict) -> bool:
    filters = settings.get("filters") or {}
    used = [settings["x"], settings.get("y"), settings.get("breakdown"), filters.get("date_column"), *(filters.get("categories") or {})]
    return all(c is None or c in ds.df.columns for c in used)


# ---------------------------------------------------------------- endpoints
@router.get("/api/datasets/{dataset_id}/chats")
def get_chats(dataset_id: str):
    store.get(dataset_id)
    return {"chats": list_chats(dataset_id)}


@router.get("/api/datasets/{dataset_id}/chats/{chat_id}")
def get_chat(dataset_id: str, chat_id: str):
    ds = store.get(dataset_id)
    chat = load(dataset_id, chat_id)
    for message in chat["messages"]:
        settings = message.get("response", {}).get("explore")
        if settings and not _explore_still_works(ds, settings):
            message["response"]["explore"] = None  # a column was renamed or removed since
    return {**_summary(chat), "messages": chat["messages"]}


@router.delete("/api/datasets/{dataset_id}/chats/{chat_id}")
def delete_chat(dataset_id: str, chat_id: str):
    store.get(dataset_id)
    with _lock:
        load(dataset_id, chat_id)  # 404 if unknown
        os.remove(_path(dataset_id, chat_id))
    return {"deleted": chat_id}
