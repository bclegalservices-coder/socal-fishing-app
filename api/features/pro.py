"""Channel Nav Pro — the $4.99/month spotter-plane subscription (Nov 22).

10-day free trial, no card: a new member gets Pro free for 10 days; at day 10 the spotter feature locks until they
subscribe. Subscribing goes through our own branded checkout page (Stripe's Payment Element, opened in the browser),
renews monthly until they cancel, and they cancel in one click on Stripe's "manage subscription" page. You can comp
friends from the admin.

Env vars (Render): STRIPE_SECRET_KEY, PRO_WEBHOOK_SECRET (the signing secret of the /pro/webhook Stripe endpoint),
SUPABASE_URL, SUPABASE_ANON_KEY. Optional: STRIPE_PRO_PRICE_ID (a $4.99/mo recurring Price; if unset we price it
inline), PRO_SUCCESS_URL / PRO_CANCEL_URL (where Stripe sends people after paying; default: the chart helper).
Without STRIPE_SECRET_KEY the app simply shows "subscriptions coming soon" and the trial still works.
"""
from __future__ import annotations

import os
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import httpx

from .billing import user_from_token, verify_signature  # reuse the ad-billing helpers

STRIPE_API = "https://api.stripe.com/v1"
PRICE_CENTS = 499
TRIAL_DAYS = 10
CHART_HELPER = "https://channelnav-chart.bclegalservices.workers.dev"
# Stripe subscription status -> our status
STATUS_MAP = {"active": "active", "trialing": "active", "past_due": "past_due", "unpaid": "past_due",
              "canceled": "canceled", "incomplete": "inactive", "incomplete_expired": "canceled"}


def enabled() -> bool:
    return bool(os.environ.get("STRIPE_SECRET_KEY"))


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: datetime | None) -> str | None:
    return dt.isoformat() if dt else None


def success_url() -> str:
    return os.environ.get("PRO_SUCCESS_URL", f"{CHART_HELPER}/pro/done?ok=1")


def cancel_url() -> str:
    return os.environ.get("PRO_CANCEL_URL", f"{CHART_HELPER}/pro/done?cancel=1")


async def _stripe(method: str, path: str, form: dict | None = None) -> dict:
    key = os.environ["STRIPE_SECRET_KEY"]
    async with httpx.AsyncClient(timeout=25) as http:
        r = await http.request(method, f"{STRIPE_API}{path}",
                               headers={"Authorization": f"Bearer {key}", "Content-Type": "application/x-www-form-urlencoded"},
                               content=urlencode(form) if form else None)
    data = r.json()
    if r.status_code >= 400:
        raise RuntimeError(f"Stripe: {data.get('error', {}).get('message', str(data)[:200])}")
    return data


# ------------------------------------------------------------------ the member's state

def entitlement(row: dict | None) -> dict:
    """What the app needs: is this person Pro, and why. Pure function (no DB), so it's easy to test."""
    if not row:
        return {"pro": False, "status": "none", "comp": False, "trial_days_left": None,
                "renews_at": None, "cancel_at_period_end": False, "stripe": enabled()}
    now = _now()
    exp = row.get("expires_at")
    if isinstance(exp, str):
        exp = datetime.fromisoformat(exp.replace("Z", "+00:00"))
    active = row.get("status") in ("trialing", "active", "past_due") and (exp is None or exp > now)
    pro = bool(row.get("comp")) or (row.get("tier") == "pro" and active)
    tdl = None
    if row.get("status") == "trialing" and row.get("trial_ends_at"):
        te = row["trial_ends_at"]
        if isinstance(te, str):
            te = datetime.fromisoformat(te.replace("Z", "+00:00"))
        tdl = max(0, (te - now).days + (1 if (te - now).seconds > 0 else 0))
    return {"pro": pro, "status": "comp" if row.get("comp") else row.get("status"), "comp": bool(row.get("comp")),
            "trial_days_left": tdl, "renews_at": _iso(row.get("current_period_end")),
            "cancel_at_period_end": bool(row.get("cancel_at_period_end")), "stripe": enabled()}


async def _get_row(conn, uid: str) -> dict | None:
    return await (await conn.execute("select * from subscriptions where user_id = %s", (uid,))).fetchone()


def _trial_available(row: dict | None) -> bool:
    """Dec 27: has this member never had the free trial (and never paid)? Then their first tap on spotter planes starts it."""
    if not row:
        return True
    return (not row.get("comp") and not row.get("stripe_subscription_id") and not row.get("trial_ends_at")
            and row.get("status") in ("inactive", "none", None))


async def me(pool, token: str) -> dict:
    """The app calls this on launch. Dec 27: it no longer starts the trial (the member's first tap on spotter
    planes does, via /pro/trial); it only reports it, and ends it when it's up."""
    user = await user_from_token(token)
    if not user:
        raise PermissionError("Please sign in again.")
    uid = user["id"]
    async with pool.connection() as conn:
        if await _is_admin(conn, uid):                    # the owner and any admin always have full Pro — never paywalled
            return {**entitlement({"tier": "pro", "status": "active", "comp": True}), "trial_available": False}
        row = await _get_row(conn, uid)
        if (row and row.get("status") == "trialing" and not row.get("comp")
              and not row.get("stripe_subscription_id") and row.get("trial_ends_at")
              and row["trial_ends_at"] <= _now()):        # trial is over and they never subscribed
            await conn.execute("update subscriptions set status='expired', updated_at=now() where user_id=%s", (uid,))
            row = await _get_row(conn, uid)
    return {**entitlement(row), "trial_available": _trial_available(row)}


async def start_trial(pool, token: str) -> dict:
    """Dec 27: the member tapped spotter planes for the first time → start their free 10-day trial (no card).
    Only ever once per account; calling it again just returns where they stand."""
    user = await user_from_token(token)
    if not user:
        raise PermissionError("Please sign in first.")
    uid, email = user["id"], user.get("email")
    async with pool.connection() as conn:
        if await _is_admin(conn, uid):
            return {**entitlement({"tier": "pro", "status": "active", "comp": True}), "trial_available": False, "started": False}
        row = await _get_row(conn, uid)
        started = False
        if _trial_available(row):
            ends = _now() + timedelta(days=TRIAL_DAYS)
            if row is None:
                await conn.execute(
                    """insert into subscriptions (user_id, tier, status, started_at, trial_ends_at, expires_at, email, updated_at)
                       values (%s,'pro','trialing',now(),%s,%s,%s,now())
                       on conflict (user_id) do nothing""", (uid, ends, ends, email))
            else:
                await conn.execute("update subscriptions set tier='pro', status='trialing', started_at=now(), trial_ends_at=%s, expires_at=%s, updated_at=now() where user_id=%s",
                                   (ends, ends, uid))
            row = await _get_row(conn, uid)
            started = True
    return {**entitlement(row), "trial_available": _trial_available(row), "started": started}


# ------------------------------------------------------------------ subscribe / manage (Stripe)

async def _ensure_customer(conn, row: dict | None, uid: str, email: str | None) -> str:
    if row and row.get("stripe_customer_id"):
        return row["stripe_customer_id"]
    cust = await _stripe("POST", "/customers", {"email": email or "", "metadata[user_id]": uid})
    await conn.execute("update subscriptions set stripe_customer_id=%s, updated_at=now() where user_id=%s", (cust["id"], uid))
    return cust["id"]


async def checkout(pool, token: str) -> dict:
    if not enabled():
        raise PermissionError("Subscriptions aren't switched on yet.")
    user = await user_from_token(token)
    if not user:
        raise PermissionError("Please sign in again.")
    uid, email = user["id"], user.get("email")
    async with pool.connection() as conn:
        row = await _get_row(conn, uid)
        if row is None:
            await conn.execute("insert into subscriptions (user_id, tier, status, email, updated_at) values (%s,'pro','inactive',%s,now()) on conflict (user_id) do nothing", (uid, email))
            row = await _get_row(conn, uid)
        customer = await _ensure_customer(conn, row, uid, email)
    form = {
        "mode": "subscription",
        "customer": customer,
        "success_url": success_url(),
        "cancel_url": cancel_url(),
        "client_reference_id": uid,
        "metadata[user_id]": uid,
        "subscription_data[metadata][user_id]": uid,
        "line_items[0][quantity]": "1",
        "allow_promotion_codes": "true",
    }
    price_id = os.environ.get("STRIPE_PRO_PRICE_ID")
    if price_id:
        form["line_items[0][price]"] = price_id
    else:
        form.update({
            "line_items[0][price_data][currency]": "usd",
            "line_items[0][price_data][unit_amount]": str(PRICE_CENTS),
            "line_items[0][price_data][recurring][interval]": "month",
            "line_items[0][price_data][product_data][name]": "Channel Nav Pro — Spotter planes",
        })
    sess = await _stripe("POST", "/checkout/sessions", form)
    return {"url": sess["url"]}


async def intent(pool, token: str) -> dict:
    """Custom checkout (our own branded page with Stripe's Payment Element): create the subscription and hand the
    browser a client secret to confirm the first $4.99 payment. The webhook flips the member to Pro.
    Needs STRIPE_PUBLISHABLE_KEY and STRIPE_PRO_PRICE_ID (a $4.99/mo recurring Price) — the Subscriptions API wants a
    real Price, so unlike the hosted page we can't price it inline here."""
    if not enabled():
        raise PermissionError("Subscriptions aren't switched on yet.")
    pub = os.environ.get("STRIPE_PUBLISHABLE_KEY")
    price_id = os.environ.get("STRIPE_PRO_PRICE_ID")
    if not pub or not price_id:
        raise RuntimeError("Set STRIPE_PUBLISHABLE_KEY and STRIPE_PRO_PRICE_ID to use the custom checkout page.")
    user = await user_from_token(token)
    if not user:
        raise PermissionError("Please sign in again.")
    uid, email = user["id"], user.get("email")
    async with pool.connection() as conn:
        row = await _get_row(conn, uid)
        if row is None:
            await conn.execute("insert into subscriptions (user_id, tier, status, email, updated_at) values (%s,'pro','inactive',%s,now()) on conflict (user_id) do nothing", (uid, email))
            row = await _get_row(conn, uid)
        # Don't let an already-paying member start a second subscription (avoids a double charge).
        # Free-trial members (no stripe_subscription_id yet) are fine — they're meant to subscribe.
        if row and row.get("stripe_subscription_id") and row.get("status") in ("active", "trialing", "past_due"):
            raise PermissionError("You're already a Channel Nav Pro member.")
        customer = await _ensure_customer(conn, row, uid, email)
    sub = await _stripe("POST", "/subscriptions", {
        "customer": customer,
        "items[0][price]": price_id,
        "items[0][quantity]": "1",
        "payment_behavior": "default_incomplete",
        "payment_settings[save_default_payment_method]": "on_subscription",
        # Newer Stripe API versions put the client secret on the invoice's confirmation_secret;
        # older ones put it on latest_invoice.payment_intent. Ask for both and use whichever comes back.
        "expand[0]": "latest_invoice.confirmation_secret",
        "expand[1]": "latest_invoice.payment_intent",
        "metadata[user_id]": uid,
    })
    inv = sub.get("latest_invoice")
    inv = inv if isinstance(inv, dict) else {}
    conf = inv.get("confirmation_secret")
    conf = conf if isinstance(conf, dict) else {}
    pi = inv.get("payment_intent")
    pi = pi if isinstance(pi, dict) else {}
    cs = conf.get("client_secret") or pi.get("client_secret")
    if not cs:
        raise RuntimeError("Stripe didn't return a payment to confirm.")
    return {"client_secret": cs, "publishable_key": pub, "price_cents": PRICE_CENTS, "email": email}


async def portal(pool, token: str) -> dict:
    """Stripe's own 'manage / cancel my subscription' page — one-click cancel, as the law wants."""
    if not enabled():
        raise PermissionError("Subscriptions aren't switched on yet.")
    user = await user_from_token(token)
    if not user:
        raise PermissionError("Please sign in again.")
    async with pool.connection() as conn:
        row = await _get_row(conn, user["id"])
    if not row or not row.get("stripe_customer_id"):
        raise LookupError("No subscription to manage yet.")
    sess = await _stripe("POST", "/billing_portal/sessions",
                         {"customer": row["stripe_customer_id"], "return_url": success_url()})
    return {"url": sess["url"]}


# ------------------------------------------------------------------ Stripe webhook (the source of truth)

def _period_end(sub: dict) -> datetime | None:
    v = sub.get("current_period_end")
    if not v:  # newer Stripe API versions moved this off the subscription onto each subscription item
        items = (sub.get("items") or {}).get("data") or []
        v = items[0].get("current_period_end") if items else None
    return datetime.fromtimestamp(int(v), timezone.utc) if v else None


async def _apply_subscription(conn, sub: dict, uid: str | None = None) -> None:
    uid = uid or (sub.get("metadata") or {}).get("user_id")
    if not uid:
        # find by stripe id if the metadata is missing
        r = await (await conn.execute("select user_id from subscriptions where stripe_subscription_id=%s", (sub.get("id"),))).fetchone()
        uid = r and r["user_id"]
    if not uid:
        return
    status = STATUS_MAP.get(sub.get("status"), "inactive")
    pend = _period_end(sub)
    expires = pend
    if sub.get("status") == "canceled":
        expires = _now()
    await conn.execute(
        """update subscriptions set tier='pro', status=%s, stripe_subscription_id=%s, stripe_customer_id=coalesce(%s, stripe_customer_id),
           current_period_end=%s, cancel_at_period_end=%s, expires_at=%s, comp=comp, updated_at=now() where user_id=%s""",
        (status, sub.get("id"), sub.get("customer"), pend, bool(sub.get("cancel_at_period_end")), expires, str(uid)))


async def webhook(pool, payload: bytes, signature: str | None) -> dict:
    secret = os.environ.get("PRO_WEBHOOK_SECRET") or os.environ.get("STRIPE_WEBHOOK_SECRET", "")
    if not verify_signature(payload, signature, secret):
        raise PermissionError("bad signature")
    import json
    event = json.loads(payload)
    typ = event.get("type")
    obj = event["data"]["object"]
    async with pool.connection() as conn:
        if typ == "checkout.session.completed" and obj.get("mode") == "subscription":
            uid = (obj.get("metadata") or {}).get("user_id") or obj.get("client_reference_id")
            sub = await _stripe("GET", f"/subscriptions/{obj['subscription']}")
            await _apply_subscription(conn, sub, uid)
            return {"ok": "subscribed", "user": uid}
        if typ in ("customer.subscription.updated", "customer.subscription.created", "customer.subscription.deleted"):
            await _apply_subscription(conn, obj)
            return {"ok": typ}
        if typ in ("invoice.paid", "invoice.payment_succeeded") and obj.get("subscription"):
            sub = await _stripe("GET", f"/subscriptions/{obj['subscription']}")
            await _apply_subscription(conn, sub)
            return {"ok": "renewed"}
        if typ == "invoice.payment_failed" and obj.get("subscription"):
            await conn.execute("update subscriptions set status='past_due', updated_at=now() where stripe_subscription_id=%s", (obj["subscription"],))
            return {"ok": "past_due"}
    return {"ignored": typ}


# ------------------------------------------------------------------ admin: list, comp, refund

ADMIN_LIST_SQL = """
select s.user_id::text, s.tier, s.status, s.comp, s.comp_note, s.email,
       s.trial_ends_at, s.current_period_end, s.cancel_at_period_end, s.expires_at, s.updated_at,
       coalesce(u.email::text, s.email) as account_email
from subscriptions s left join auth.users u on u.id = s.user_id
order by (s.status='active') desc, s.updated_at desc
limit 500"""


async def _is_admin(conn, uid: str) -> bool:
    r = await (await conn.execute("select coalesce(is_admin,false) a from profiles where id=%s", (uid,))).fetchone()
    return bool(r and r["a"])


async def admin_require(pool, token: str) -> str:
    user = await user_from_token(token)
    if not user:
        raise PermissionError("Please sign in.")
    async with pool.connection() as conn:
        if not await _is_admin(conn, user["id"]):
            raise PermissionError("Admins only.")
    return user["id"]


async def admin_list(pool, token: str) -> dict:
    await admin_require(pool, token)
    async with pool.connection() as conn:
        try:
            rows = await (await conn.execute(ADMIN_LIST_SQL)).fetchall()
        except Exception:                                # no access to auth.users → just the saved email
            await conn.rollback() if hasattr(conn, "rollback") else None
            rows = await (await conn.execute(ADMIN_LIST_SQL.replace("coalesce(u.email::text, s.email)", "s.email")
                                             .replace("left join auth.users u on u.id = s.user_id", ""))).fetchall()
        counts = await (await conn.execute(
            """select count(*) filter (where comp) comp,
                      count(*) filter (where not comp and status='active') paid,
                      count(*) filter (where not comp and status='trialing' and (trial_ends_at is null or trial_ends_at>now())) trialing,
                      count(*) filter (where status='past_due') past_due
               from subscriptions""")).fetchone()
    mrr = (counts["paid"] or 0) * PRICE_CENTS
    return {"members": rows, "counts": counts, "mrr_cents": mrr, "price_cents": PRICE_CENTS}


async def admin_comp(pool, token: str, user_id: str, on: bool, note: str | None) -> dict:
    await admin_require(pool, token)
    async with pool.connection() as conn:
        await conn.execute(
            """insert into subscriptions (user_id, tier, status, comp, comp_note, updated_at)
               values (%s,'pro',%s,%s,%s,now())
               on conflict (user_id) do update set comp=excluded.comp, comp_note=excluded.comp_note,
                 status=case when excluded.comp then 'active' else subscriptions.status end, tier='pro', updated_at=now()""",
            (user_id, "active" if on else "inactive", on, note))
    return {"ok": True, "user_id": user_id, "comp": on}


async def admin_refund(pool, token: str, user_id: str, cancel: bool = True) -> dict:
    """Refund the member's most recent payment and (by default) stop the subscription."""
    await admin_require(pool, token)
    async with pool.connection() as conn:
        row = await _get_row(conn, user_id)
    if not row or not row.get("stripe_subscription_id"):
        raise LookupError("This member has no Stripe payment to refund.")
    sub = await _stripe("GET", f"/subscriptions/{row['stripe_subscription_id']}?expand[]=latest_invoice.payments")
    inv = sub.get("latest_invoice") or {}
    inv = inv if isinstance(inv, dict) else {}
    pi = inv.get("payment_intent")  # older Stripe API versions put it here
    if not pi:  # newer versions put the payment on the invoice's payments list
        pays = (inv.get("payments") or {}).get("data") or []
        pay = (pays[0].get("payment") if pays else {}) or {}
        pi = pay.get("payment_intent") or pay.get("charge")
    if isinstance(pi, dict):
        pi = pi.get("id")
    refunded = None
    if pi:
        # refund by charge id (ch_/py_) or by payment_intent, whichever we found
        param = "charge" if (pi.startswith("ch_") or pi.startswith("py_")) else "payment_intent"
        rf = await _stripe("POST", "/refunds", {param: pi})
        refunded = rf.get("amount")
    if cancel:
        await _stripe("DELETE", f"/subscriptions/{row['stripe_subscription_id']}")
        async with pool.connection() as conn:
            await conn.execute("update subscriptions set status='canceled', expires_at=now(), updated_at=now() where user_id=%s", (user_id,))
    return {"ok": True, "refunded_cents": refunded, "canceled": cancel}
