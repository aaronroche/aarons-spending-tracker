"""Read-only bank linking through Plaid.

How your bank details stay private:
- You sign in to your bank inside Plaid Link, Plaid's own window. This app never
  sees your bank username, password or security answers.
- Only the `transactions` product is requested. Plaid's `auth` product, which
  returns full account and routing numbers, is never requested, so those numbers
  are never available to this app. Accounts are shown by name and last 4 digits.
- Plaid gives this server an access token per bank. It is encrypted with
  BANK_ENCRYPTION_KEY (from your .env file) before it is written to
  data/bank-links.json, which is git-ignored and readable only by your user.
- Your Plaid keys live in .env on your machine, never in the code or the repo.
- Transactions are passed to your browser and stored there; this server keeps
  only the access tokens, account names/last-4 and a sync cursor.
"""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path

from flask import Blueprint, jsonify, request

bp = Blueprint("bank", __name__, url_prefix="/api/bank")

DATA_FILE = Path(os.environ.get("BANK_DATA_FILE", Path(__file__).parent / "data" / "bank-links.json"))
_lock = threading.Lock()



class BankError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


def configured() -> bool:
    return bool(os.environ.get("PLAID_CLIENT_ID") and os.environ.get("PLAID_SECRET")
                and os.environ.get("BANK_ENCRYPTION_KEY"))


def environment_name() -> str:
    return "production" if os.environ.get("PLAID_ENV", "sandbox").lower() == "production" else "sandbox"


def plaid_client():
    from plaid import Plaid, PlaidEnvironment

    env = PlaidEnvironment.PRODUCTION if environment_name() == "production" else PlaidEnvironment.SANDBOX
    return Plaid(environment=env, client_id=os.environ["PLAID_CLIENT_ID"],
                 secret=os.environ["PLAID_SECRET"], timeout=60, max_retries=2)


# ---------- encrypted storage ----------
def _fernet():
    from cryptography.fernet import Fernet

    try:
        return Fernet(os.environ["BANK_ENCRYPTION_KEY"].encode())
    except (KeyError, ValueError) as exc:
        raise BankError("BANK_ENCRYPTION_KEY is missing or invalid. See the README.", 500) from exc


def load_links() -> dict:
    if not DATA_FILE.exists():
        return {"items": {}}
    return json.loads(DATA_FILE.read_text())


def save_links(links: dict) -> None:
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = DATA_FILE.with_suffix(".tmp")
    # Create the file readable and writable by its owner only.
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as fh:
        json.dump(links, fh, indent=2)
    os.replace(tmp, DATA_FILE)


def encrypt(token: str) -> str:
    return _fernet().encrypt(token.encode()).decode()


def decrypt(blob: str) -> str:
    from cryptography.fernet import InvalidToken

    try:
        return _fernet().decrypt(blob.encode()).decode()
    except InvalidToken as exc:
        raise BankError("Saved bank links can't be decrypted. Was BANK_ENCRYPTION_KEY changed?", 500) from exc


# ---------- shaping Plaid data for the browser ----------
def account_view(acct, institution: str) -> dict:
    """Name, last 4 digits and type only: never full numbers."""
    return {
        "id": acct.account_id,
        "name": acct.name,
        "mask": acct.mask,
        "type": acct.type,
        "subtype": acct.subtype,
        "institution": institution,
    }


def balance_view(acct, institution: str) -> dict:
    return {**account_view(acct, institution),
            "current": acct.balances.current, "available": acct.balances.available}


def transaction_view(t) -> dict:
    pfc = t.personal_finance_category
    return {
        "id": t.transaction_id,
        "account_id": t.account_id,
        "date": t.date.isoformat(),
        "name": t.merchant_name or t.name,
        "description": t.name,
        "merchant": t.merchant_name,
        "amount": t.amount,  # Plaid: positive = money out, negative = money in
        "pending": t.pending,
        "category": pfc.primary if pfc else None,
        "detailed": pfc.detailed if pfc else None,
        "currency": t.iso_currency_code,
    }


def _plaid_error(exc) -> BankError:
    body = getattr(exc, "body", None)
    if isinstance(body, dict):
        code = body.get("error_code")
        if code == "ITEM_LOGIN_REQUIRED":
            return BankError("Your bank needs you to sign in again. Unlink and link it again.", 409)
        msg = body.get("display_message") or body.get("error_message") or code
        if msg:
            return BankError(f"Plaid: {msg}", 502)
    return BankError("Plaid request failed. Check your Plaid keys and PLAID_ENV.", 502)


def _call(fn, **kwargs):
    from plaid.core.api_error import ApiError

    try:
        return fn(**kwargs)
    except ApiError as exc:
        raise _plaid_error(exc) from exc


def sync_item(client, item: dict, full: bool = False) -> dict:
    """Fetch every change since the saved cursor (or everything, if full)."""
    access_token = decrypt(item["access_token"])
    start = "" if full else item.get("cursor", "")
    for _attempt in range(3):
        cursor, added, modified, removed = start, [], [], []
        try:
            while True:
                kwargs = {"access_token": access_token, "count": 500}
                if cursor:
                    kwargs["cursor"] = cursor
                page = client.transactions.sync(**kwargs)
                added += page.added
                modified += page.modified
                removed += page.removed
                cursor = page.next_cursor
                if not page.has_more:
                    break
        except Exception as exc:  # noqa: BLE001 - restart the whole loop per Plaid's guidance
            body = getattr(exc, "body", None)
            if isinstance(body, dict) and body.get("error_code") == "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION":
                continue
            from plaid.core.api_error import ApiError

            if isinstance(exc, ApiError):
                raise _plaid_error(exc) from exc
            raise
        item["cursor"] = cursor
        return {"added": added, "modified": modified, "removed": removed}
    raise BankError("Your bank's data kept changing during the sync. Try again in a minute.", 503)


# ---------- routes ----------
@bp.errorhandler(BankError)
def _bank_error(exc: BankError):
    return jsonify({"error": exc.message}), exc.status


def _require_configured():
    if not configured():
        raise BankError("Bank linking isn't set up on this server. See the README.", 503)


@bp.get("/status")
def status():
    if not configured():
        return jsonify({"configured": False})
    links = load_links()
    accounts = [a for item in links["items"].values() for a in item.get("accounts", [])]
    return jsonify({"configured": True, "environment": environment_name(), "accounts": accounts,
                    "items": [{"id": k, "institution": v.get("institution")} for k, v in links["items"].items()]})


@bp.post("/link-token")
def link_token():
    _require_configured()
    client = plaid_client()
    resp = _call(client.link.create_token,
                 client_name="Spending Tracker",
                 language="en",
                 country_codes=["US"],
                 user={"client_user_id": "spending-tracker-owner"},
                 products=["transactions"],
                 transactions={"days_requested": 180})
    return jsonify({"link_token": resp.link_token})


@bp.post("/exchange")
def exchange():
    _require_configured()
    body = request.get_json(silent=True) or {}
    public_token = body.get("public_token")
    institution = str(body.get("institution") or "Your bank")[:80]
    if not isinstance(public_token, str) or not public_token:
        raise BankError("public_token is required")
    client = plaid_client()
    resp = _call(client.item.exchange_public_token, public_token=public_token)
    accts = _call(client.accounts.get, access_token=resp.access_token)
    item = {
        "access_token": encrypt(resp.access_token),
        "institution": institution,
        "cursor": "",
        "accounts": [account_view(a, institution) for a in accts.accounts],
    }
    with _lock:
        links = load_links()
        links["items"][resp.item_id] = item
        save_links(links)
    return jsonify({"item_id": resp.item_id, "accounts": item["accounts"]})


@bp.post("/sync")
def sync():
    _require_configured()
    full = bool((request.get_json(silent=True) or {}).get("full"))
    client = plaid_client()
    out = {"added": [], "modified": [], "removed": [], "balances": [], "errors": []}
    with _lock:
        links = load_links()
        for item_id, item in links["items"].items():
            try:
                changes = sync_item(client, item, full=full)
                accts = _call(client.accounts.get, access_token=decrypt(item["access_token"]))
            except BankError as exc:
                out["errors"].append({"item_id": item_id, "institution": item.get("institution"), "error": exc.message})
                continue
            out["added"] += [transaction_view(t) for t in changes["added"]]
            out["modified"] += [transaction_view(t) for t in changes["modified"]]
            out["removed"] += [r.transaction_id for r in changes["removed"]]
            item["accounts"] = [account_view(a, item["institution"]) for a in accts.accounts]
            out["balances"] += [balance_view(a, item["institution"]) for a in accts.accounts]
        save_links(links)
    return jsonify(out)


@bp.post("/unlink")
def unlink():
    _require_configured()
    item_id = (request.get_json(silent=True) or {}).get("item_id")
    with _lock:
        links = load_links()
        item = links["items"].get(item_id)
        if not item:
            raise BankError("No linked bank with that id", 404)
        client = plaid_client()
        _call(client.item.remove, access_token=decrypt(item["access_token"]))
        del links["items"][item_id]
        save_links(links)
    return jsonify({"ok": True})
