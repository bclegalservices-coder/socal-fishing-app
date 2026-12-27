"""Channel Nav Pro (Nov 22): free trial (P.TRIAL_DAYS), Stripe subscription, comp, refund — logic tested with a fake DB + Stripe."""
import asyncio
import hashlib
import hmac
import json
from datetime import datetime, timedelta, timezone

from features import pro as P


def _now():
    return datetime.now(timezone.utc)


# ---- entitlement() is a pure function -------------------------------------

def test_entitlement_trial_active():
    e = P.entitlement({"tier": "pro", "status": "trialing", "comp": False,
                       "trial_ends_at": _now() + timedelta(days=12), "expires_at": _now() + timedelta(days=12)})
    assert e["pro"] and e["status"] == "trialing" and 11 <= e["trial_days_left"] <= 12


def test_entitlement_expired_trial_and_canceled():
    assert not P.entitlement({"tier": "pro", "status": "expired", "expires_at": _now() - timedelta(days=1)})["pro"]
    assert not P.entitlement({"tier": "pro", "status": "canceled", "expires_at": _now() - timedelta(minutes=1)})["pro"]
    assert not P.entitlement(None)["pro"]


def test_entitlement_paid_and_comp():
    paid = P.entitlement({"tier": "pro", "status": "active", "current_period_end": _now() + timedelta(days=20),
                          "expires_at": _now() + timedelta(days=20), "cancel_at_period_end": True})
    assert paid["pro"] and paid["cancel_at_period_end"] and paid["renews_at"]
    comp = P.entitlement({"tier": "pro", "status": "inactive", "comp": True, "expires_at": None})
    assert comp["pro"] and comp["status"] == "comp"


# ---- a tiny fake Postgres + Stripe ----------------------------------------

class _Res:
    def __init__(self, rows):
        self._rows = rows

    async def fetchone(self):
        return self._rows[0] if self._rows else None

    async def fetchall(self):
        return self._rows


class _Conn:
    def __init__(self, store):
        self.s = store

    async def execute(self, sql, params=()):
        q = " ".join(sql.split())
        s = self.s
        if q.startswith("select * from subscriptions where user_id"):
            return _Res([s["subs"].get(params[0])] if s["subs"].get(params[0]) else [])
        if q.startswith("insert into subscriptions (user_id, tier, status, started_at, trial_ends_at"):
            uid, ends, _, email = params
            s["subs"].setdefault(uid, {"user_id": uid, "tier": "pro", "status": "trialing", "comp": False,
                                       "started_at": _now(), "trial_ends_at": ends, "expires_at": ends, "email": email})
            return _Res([])
        if q.startswith("update subscriptions set tier='pro', status='trialing'"):
            ends, _, uid = params
            s["subs"][uid].update({"tier": "pro", "status": "trialing", "trial_ends_at": ends, "expires_at": ends})
            return _Res([])
        if q.startswith("update subscriptions set status='expired'"):
            s["subs"][params[0]]["status"] = "expired"
            return _Res([])
        if q.startswith("insert into subscriptions (user_id, tier, status, email"):
            uid, email = params
            s["subs"].setdefault(uid, {"user_id": uid, "tier": "pro", "status": "inactive", "comp": False, "email": email})
            return _Res([])
        if q.startswith("update subscriptions set stripe_customer_id=%s, updated_at=now() where user_id"):
            s["subs"][params[1]]["stripe_customer_id"] = params[0]
            return _Res([])
        if q.startswith("update subscriptions set tier='pro', status=%s"):
            status, sub_id, cust, pend, cancel, expires, uid = params
            r = s["subs"].setdefault(uid, {"user_id": uid, "comp": False})
            r.update({"tier": "pro", "status": status, "stripe_subscription_id": sub_id, "current_period_end": pend,
                      "cancel_at_period_end": cancel, "expires_at": expires})
            if cust:
                r["stripe_customer_id"] = cust
            return _Res([])
        if q.startswith("select user_id from subscriptions where stripe_subscription_id"):
            hit = [r for r in s["subs"].values() if r.get("stripe_subscription_id") == params[0]]
            return _Res([{"user_id": hit[0]["user_id"]}] if hit else [])
        if q.startswith("update subscriptions set status='past_due'"):
            for r in s["subs"].values():
                if r.get("stripe_subscription_id") == params[0]:
                    r["status"] = "past_due"
            return _Res([])
        if q.startswith("select coalesce(is_admin,false) a from profiles"):
            return _Res([{"a": params[0] in s["admins"]}])
        if q.startswith("insert into subscriptions (user_id, tier, status, comp, comp_note"):
            uid, status, comp, note = params
            r = s["subs"].setdefault(uid, {"user_id": uid, "tier": "pro"})
            r.update({"comp": comp, "comp_note": note, "status": "active" if comp else r.get("status", "inactive"), "tier": "pro"})
            return _Res([])
        if q.startswith("update subscriptions set status='canceled', expires_at=now()"):
            s["subs"][params[0]].update({"status": "canceled", "expires_at": _now()})
            return _Res([])
        if "count(*) filter" in q:
            subs = list(s["subs"].values())
            return _Res([{"comp": sum(1 for r in subs if r.get("comp")),
                          "paid": sum(1 for r in subs if not r.get("comp") and r.get("status") == "active"),
                          "trialing": sum(1 for r in subs if r.get("status") == "trialing"),
                          "past_due": sum(1 for r in subs if r.get("status") == "past_due")}])
        if q.lower().startswith("select s.user_id::text"):
            return _Res([{**r, "account_email": r.get("email")} for r in s["subs"].values()])
        raise AssertionError("unhandled SQL: " + q[:80])

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False


class _Pool:
    def __init__(self, store):
        self.s = store

    def connection(self):
        return _Conn(self.s)


def _patch(monkeypatch, store, user=("u1", "chris@x.com"), stripe=None):
    async def fake_user(token):
        return {"id": user[0], "email": user[1]} if token else None
    monkeypatch.setattr(P, "user_from_token", fake_user)
    calls = []

    async def fake_stripe(method, path, form=None):
        calls.append((method, path, form))
        if stripe:
            return stripe(method, path, form)
        if path == "/customers":
            return {"id": "cus_1"}
        if path.startswith("/subscriptions/"):
            return {"id": "sub_1", "status": "active", "customer": "cus_1",
                    "current_period_end": int((_now() + timedelta(days=30)).timestamp()), "cancel_at_period_end": False}
        if path == "/checkout/sessions":
            return {"id": "cs_1", "url": "https://checkout.stripe.test/cs_1"}
        if path == "/billing_portal/sessions":
            return {"id": "bps_1", "url": "https://billing.stripe.test/bps_1"}
        if path == "/refunds":
            return {"id": "re_1", "amount": 499}
        return {}
    monkeypatch.setattr(P, "_stripe", fake_stripe)
    return _Pool(store), calls


class _MP:
    def __init__(self): self._u = []
    def setattr(self, obj, name, val): self._u.append((obj, name, getattr(obj, name))); setattr(obj, name, val)
    def undo(self):
        for obj, name, val in reversed(self._u): setattr(obj, name, val)


def test_me_starts_trial_then_expires(monkeypatch=None):
    mp = _MP(); store = {"subs": {}, "admins": set()}
    monkeypatch_env(mp)
    pool, _ = _patch(mp, store)
    try:
        # Dec 27: signing in alone does NOT start the trial — it's offered
        e0 = asyncio.run(P.me(pool, "tok"))
        assert not e0["pro"] and e0["status"] == "none" and e0["trial_available"] and not store["subs"]
        # first tap on spotter planes starts it
        e = asyncio.run(P.start_trial(pool, "tok"))
        assert e["started"] and e["pro"] and e["status"] == "trialing" and e["trial_days_left"] in (P.TRIAL_DAYS - 1, P.TRIAL_DAYS)
        assert not e["trial_available"]
        # tapping again doesn't restart it; next launch sees the same trial, no duplicate row
        again = asyncio.run(P.start_trial(pool, "tok"))
        assert not again["started"] and again["pro"]
        e2 = asyncio.run(P.me(pool, "tok"))
        assert e2["pro"] and len(store["subs"]) == 1
        # jump past the trial end -> locks
        store["subs"]["u1"]["trial_ends_at"] = _now() - timedelta(minutes=1)
        store["subs"]["u1"]["expires_at"] = _now() - timedelta(minutes=1)
        e3 = asyncio.run(P.me(pool, "tok"))
        assert not e3["pro"] and e3["status"] == "expired" and not e3["trial_available"]
        # an expired trial can't be started again
        e4 = asyncio.run(P.start_trial(pool, "tok"))
        assert not e4["started"] and not e4["pro"]
    finally:
        mp.undo()


def monkeypatch_env(mp):
    import os
    mp.setattr(os, "environ", {**os.environ, "STRIPE_SECRET_KEY": "sk_test", "PRO_WEBHOOK_SECRET": "whsec_pro"})


def _sign(body, secret):
    import time
    ts = int(time.time())
    return f"t={ts},v1=" + hmac.new(secret.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest()


def test_trial_after_opening_checkout_first():
    """Someone who opened checkout (row 'inactive', never paid, never trialed) still gets the trial on first tap."""
    mp = _MP(); store = {"subs": {"u1": {"user_id": "u1", "tier": "pro", "status": "inactive", "comp": False, "email": "c@x.com"}}, "admins": set()}
    monkeypatch_env(mp)
    pool, _ = _patch(mp, store)
    try:
        assert asyncio.run(P.me(pool, "tok"))["trial_available"]
        e = asyncio.run(P.start_trial(pool, "tok"))
        assert e["started"] and e["pro"] and e["status"] == "trialing"
    finally:
        mp.undo()


def test_webhook_subscribe_renew_fail_cancel():
    mp = _MP(); store = {"subs": {"u1": {"user_id": "u1", "tier": "pro", "status": "trialing", "comp": False}}, "admins": set()}
    monkeypatch_env(mp)
    pool, _ = _patch(mp, store)
    try:
        # subscribed
        body = json.dumps({"type": "checkout.session.completed",
                           "data": {"object": {"mode": "subscription", "subscription": "sub_1", "metadata": {"user_id": "u1"}}}}).encode()
        asyncio.run(P.webhook(pool, body, _sign(body, "whsec_pro")))
        assert store["subs"]["u1"]["status"] == "active" and store["subs"]["u1"]["stripe_subscription_id"] == "sub_1"
        assert P.entitlement(store["subs"]["u1"])["pro"]
        # payment failed -> past due (still has access until expires)
        body = json.dumps({"type": "invoice.payment_failed", "data": {"object": {"subscription": "sub_1"}}}).encode()
        asyncio.run(P.webhook(pool, body, _sign(body, "whsec_pro")))
        assert store["subs"]["u1"]["status"] == "past_due"
        # canceled -> access ends now
        body = json.dumps({"type": "customer.subscription.deleted",
                           "data": {"object": {"id": "sub_1", "status": "canceled", "customer": "cus_1", "metadata": {"user_id": "u1"}}}}).encode()
        asyncio.run(P.webhook(pool, body, _sign(body, "whsec_pro")))
        assert store["subs"]["u1"]["status"] == "canceled" and not P.entitlement(store["subs"]["u1"])["pro"]
        # a forged signature is refused
        try:
            asyncio.run(P.webhook(pool, body, "t=1,v1=bad"))
            assert False
        except PermissionError:
            pass
    finally:
        mp.undo()


def test_checkout_and_portal_urls():
    mp = _MP(); store = {"subs": {}, "admins": set()}
    monkeypatch_env(mp)
    pool, calls = _patch(mp, store)
    try:
        out = asyncio.run(P.checkout(pool, "tok"))
        assert out["url"].startswith("https://checkout.stripe.test/")
        # a customer was made and the $4.99/mo line is set
        cs = [c for c in calls if c[1] == "/checkout/sessions"][0][2]
        assert cs["line_items[0][price_data][unit_amount]"] == "499"
        assert cs["line_items[0][price_data][recurring][interval]"] == "month" and cs["mode"] == "subscription"
        store["subs"]["u1"]["stripe_customer_id"] = "cus_1"
        assert asyncio.run(P.portal(pool, "tok"))["url"].startswith("https://billing.stripe.test/")
    finally:
        mp.undo()


def test_admin_comp_list_and_refund():
    mp = _MP()
    store = {"subs": {"u2": {"user_id": "u2", "tier": "pro", "status": "active", "comp": False,
                             "stripe_subscription_id": "sub_9", "email": "a@x.com"}}, "admins": {"admin1"}}
    monkeypatch_env(mp)

    def stripe(method, path, form=None):
        if path.startswith("/subscriptions/") and method == "GET":
            return {"id": "sub_9", "latest_invoice": {"payment_intent": "pi_9"}}
        if path == "/refunds":
            return {"amount": 499}
        return {}
    pool, calls = _patch(mp, store, user=("admin1", "admin@x.com"), stripe=stripe)
    try:
        # comp a friend
        asyncio.run(P.admin_comp(pool, "tok", "friend1", True, "my buddy"))
        assert store["subs"]["friend1"]["comp"] and P.entitlement(store["subs"]["friend1"])["pro"]
        # list + money
        lst = asyncio.run(P.admin_list(pool, "tok"))
        assert lst["counts"]["paid"] == 1 and lst["mrr_cents"] == 499 and lst["price_cents"] == 499
        # refund + cancel
        out = asyncio.run(P.admin_refund(pool, "tok", "u2"))
        assert out["refunded_cents"] == 499 and out["canceled"] and store["subs"]["u2"]["status"] == "canceled"
        assert any(c[1] == "/refunds" for c in calls)
        # a non-admin is refused
        pool2, _ = _patch(mp, store, user=("nobody", "x@x.com"), stripe=stripe)
        try:
            asyncio.run(P.admin_list(pool2, "tok")); assert False
        except PermissionError:
            pass
    finally:
        mp.undo()
