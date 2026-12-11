"""SoCal Bite News — the only server bit: hand the app a secure, short-lived R2 upload link.
Everything else (feed read, captain apply, post create) runs straight from the app via Supabase RPCs."""
import uuid

from core.storage import get_store
from features.billing import user_from_token

# Only the file types the composer/setup screens produce.
_EXT = {
    "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp",
    "audio/mp4": "m4a", "audio/m4a": "m4a", "audio/aac": "m4a", "audio/x-m4a": "m4a", "audio/mpeg": "mp3",
}


async def upload_url(token: str, kind: str, content_type: str) -> dict:
    """Return {upload_url, key, public_url} for a logo or post photo/audio.
    kind: 'logo' | 'photo' | 'audio'. Caller must be signed in."""
    user = await user_from_token(token)
    uid = (user or {}).get("id")
    if not uid:
        raise PermissionError("Sign in first")
    ext = _EXT.get((content_type or "").strip().lower())
    if not ext:
        raise ValueError("Unsupported file type")
    if kind == "logo":
        key = f"captain-logos/{uid}/{uuid.uuid4().hex}.{ext}"
    elif kind in ("photo", "audio"):
        key = f"bite-media/{uuid.uuid4().hex}.{ext}"
    else:
        raise ValueError("Bad upload kind")
    store = get_store()
    return {"upload_url": store.presign_put(key, content_type), "key": key, "public_url": store.url(key)}
