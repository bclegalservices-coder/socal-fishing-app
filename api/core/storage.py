"""Where processed layers live. Local folder for development; Cloudflare R2 (S3-compatible,
no egress fees) in production. Phones download tiles straight from the public URL."""
import os
import time
from pathlib import Path


class LocalStore:
    def __init__(self, root: str):
        self.root = Path(root)
        self.public_base = os.environ.get("PUBLIC_DATA_URL", "/data")

    def put(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> None:
        p = self.root / key
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)

    def get(self, key: str) -> bytes | None:
        p = self.root / key
        return p.read_bytes() if p.exists() else None

    def url(self, key: str) -> str:
        return f"{self.public_base.rstrip('/')}/{key}"

    def presign_put(self, key: str, content_type: str, expires: int = 600) -> str:
        return self.url(key)  # dev stub: local uploads aren't wired

    def delete_keys(self, keys: list[str]) -> int:
        n = 0
        for k in keys:
            p = self.root / k
            if p.exists():
                p.unlink()
                n += 1
        return n

    def delete_prefix(self, prefix: str) -> int:
        import shutil
        p = self.root / prefix
        if p.is_dir():
            n = sum(1 for _ in p.rglob("*") if _.is_file())
            shutil.rmtree(p)
            return n
        return 0


class R2Store:
    def __init__(self):
        import boto3  # only needed in production
        self.bucket = os.environ["R2_BUCKET"]
        self.public_base = os.environ["PUBLIC_DATA_URL"]  # e.g. https://pub-xxxx.r2.dev
        from botocore.config import Config
        self.s3 = boto3.client(
            "s3",
            endpoint_url=os.environ["R2_ENDPOINT"],
            aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
            aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
            region_name="auto",
            # Nov 18: Cloudflare R2 sometimes answers "InternalError, please try again" for a moment. Retry more
            # (with growing waits) instead of the default 2 tries, which failed a whole wind run.
            config=Config(retries={"max_attempts": 8, "mode": "adaptive"}, connect_timeout=20, read_timeout=60),
        )

    def put(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> None:
        cache = "public, max-age=300" if key.startswith("manifests/") else "public, max-age=86400"
        # ...and if R2 is still having a bad minute, wait and try a few more times before giving up.
        for attempt in range(4):
            try:
                self.s3.put_object(Bucket=self.bucket, Key=key, Body=data, ContentType=content_type, CacheControl=cache)
                return
            except Exception as e:
                if attempt == 3:
                    raise
                print(f"storage: saving {key} failed ({type(e).__name__}), trying again in {5 * 2 ** attempt} s", flush=True)
                time.sleep(5 * 2 ** attempt)

    def get(self, key: str) -> bytes | None:
        try:
            return self.s3.get_object(Bucket=self.bucket, Key=key)["Body"].read()
        except self.s3.exceptions.NoSuchKey:
            return None
        except Exception as e:   # permissions / network: treat as missing, but say why in the server log
            print(f"storage: could not read {key}: {type(e).__name__}: {str(e)[:200]}")
            return None

    def delete_prefix(self, prefix: str) -> int:
        """Delete every object under a folder (old wind runs). Returns how many were removed."""
        n, token = 0, None
        while True:
            kw = {"Bucket": self.bucket, "Prefix": prefix, **({"ContinuationToken": token} if token else {})}
            page = self.s3.list_objects_v2(**kw)
            keys = [{"Key": o["Key"]} for o in page.get("Contents", [])]
            for i in range(0, len(keys), 1000):
                self.s3.delete_objects(Bucket=self.bucket, Delete={"Objects": keys[i:i + 1000], "Quiet": True})
            n += len(keys)
            if not page.get("IsTruncated"):
                return n
            token = page.get("NextContinuationToken")

    def url(self, key: str) -> str:
        return f"{self.public_base.rstrip('/')}/{key}"

    def presign_put(self, key: str, content_type: str, expires: int = 600) -> str:
        """A short-lived link the app PUTs a file straight to (keeps R2 keys server-side)."""
        return self.s3.generate_presigned_url(
            "put_object",
            Params={"Bucket": self.bucket, "Key": key, "ContentType": content_type},
            ExpiresIn=expires,
        )

    def delete_keys(self, keys: list[str]) -> int:
        """Delete specific objects by key (used by the Bite News daily cleanup). Returns count."""
        keys = [k for k in keys if k]
        for i in range(0, len(keys), 1000):
            self.s3.delete_objects(Bucket=self.bucket, Delete={"Objects": [{"Key": k} for k in keys[i:i + 1000]], "Quiet": True})
        return len(keys)


_store = None


def get_store():
    global _store
    if _store is None:
        _store = R2Store() if os.environ.get("STORAGE", "local") == "r2" else LocalStore(os.environ.get("LOCAL_DATA_DIR", "data"))
    return _store
