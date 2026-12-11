"""Daily SoCal Bite News cleanup — delete posts older than 4 days and their R2 media.
Runs from GitHub Actions (.github/workflows/bite-cleanup.yml). Needs DATABASE_URL (server connection,
bypasses RLS) and the same R2 storage env vars the ocean job uses. Run from the api folder:

    python -m bite_cleanup
"""
import os

import psycopg
from psycopg.rows import dict_row

from core.storage import get_store


def main() -> None:
    base = os.environ.get("PUBLIC_DATA_URL", "").rstrip("/") + "/"
    db = psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row, autocommit=True)
    try:
        rows = db.execute("select photo_paths, audio_path from bite_news_purge()").fetchall()
    finally:
        db.close()

    urls: list[str] = []
    for r in rows:
        urls += list(r.get("photo_paths") or [])
        if r.get("audio_path"):
            urls.append(r["audio_path"])
    # Media is stored as full public URLs; strip the public base to get the R2 object key.
    keys = [u[len(base):] if base != "/" and u.startswith(base) else u for u in urls if u]
    n = get_store().delete_keys(keys) if keys else 0
    print(f"bite cleanup: removed {len(rows)} expired posts, {n} media files", flush=True)


if __name__ == "__main__":
    main()
