"""Bank-linking tests. Plaid is replaced by a fake: no real keys or banks are used."""

import datetime as dt
import json
import stat
from types import SimpleNamespace as NS

import pytest
from cryptography.fernet import Fernet
from plaid.core.api_error import ApiError

import bank
import server

ACCESS_TOKEN = "access-sandbox-not-a-real-token"


def account(id_, name, mask, subtype, current):
    return NS(account_id=id_, name=name, mask=mask, type="depository", subtype=subtype,
              balances=NS(current=current, available=current))


def txn(id_, name, amount, primary, merchant=None, pending=False, detailed=None):
    return NS(transaction_id=id_, account_id="acc-chk", date=dt.date(2026, 12, 3), name=name,
              merchant_name=merchant, amount=amount, pending=pending, iso_currency_code="USD",
              personal_finance_category=NS(primary=primary, detailed=detailed or primary + "_OTHER"))


class FakePlaid:
    def __init__(self):
        self.calls = []
        self.pages = []
        self.sync_errors = []
        self.link = NS(create_token=self._create_token)
        self.item = NS(exchange_public_token=self._exchange, remove=self._remove)
        self.accounts = NS(get=self._accounts)
        self.transactions = NS(sync=self._sync)

    def _create_token(self, **kw):
        self.calls.append(("link", kw))
        return NS(link_token="link-sandbox-123")

    def _exchange(self, public_token):
        self.calls.append(("exchange", public_token))
        return NS(access_token=ACCESS_TOKEN, item_id="item-1")

    def _remove(self, access_token):
        self.calls.append(("remove", access_token))

    def _accounts(self, access_token):
        assert access_token == ACCESS_TOKEN
        return NS(accounts=[account("acc-chk", "Everyday Checking", "0000", "checking", 1200.5),
                            account("acc-sav", "High Yield Savings", "1111", "savings", 8000)])

    def _sync(self, access_token, count, cursor=None):
        self.calls.append(("sync", cursor))
        if self.sync_errors:
            raise self.sync_errors.pop(0)
        return self.pages.pop(0)


@pytest.fixture
def fake(monkeypatch, tmp_path):
    monkeypatch.setenv("PLAID_CLIENT_ID", "test-client")
    monkeypatch.setenv("PLAID_SECRET", "test-secret")
    monkeypatch.setenv("BANK_ENCRYPTION_KEY", Fernet.generate_key().decode())
    monkeypatch.setattr(bank, "DATA_FILE", tmp_path / "data" / "bank-links.json")
    plaid = FakePlaid()
    monkeypatch.setattr(bank, "plaid_client", lambda: plaid)
    return plaid


def client():
    c = server.create_app().test_client()
    c.environ_base["HTTP_X_REQUESTED_WITH"] = "spending-tracker"
    return c


def link(c):
    return c.post("/api/bank/exchange", json={"public_token": "public-sandbox-1", "institution": "Test Bank"})


def test_status_when_not_configured():
    assert client().get("/api/bank/status").get_json() == {"configured": False}
    assert client().post("/api/bank/link-token").status_code == 503


def test_link_token_requests_transactions_only(fake):
    res = client().post("/api/bank/link-token")
    assert res.get_json() == {"link_token": "link-sandbox-123"}
    kw = fake.calls[0][1]
    assert kw["products"] == ["transactions"]  # never "auth": no account/routing numbers


def test_exchange_stores_token_encrypted_and_private(fake):
    res = link(client())
    accounts = res.get_json()["accounts"]
    assert {a["mask"] for a in accounts} == {"0000", "1111"}
    raw = bank.DATA_FILE.read_text()
    assert ACCESS_TOKEN not in raw  # encrypted at rest
    assert stat.S_IMODE(bank.DATA_FILE.stat().st_mode) == 0o600
    item = json.loads(raw)["items"]["item-1"]
    assert bank.decrypt(item["access_token"]) == ACCESS_TOKEN


def test_responses_never_contain_access_token(fake):
    c = client()
    assert ACCESS_TOKEN not in link(c).get_data(as_text=True)
    fake.pages = [NS(added=[], modified=[], removed=[], next_cursor="c1", has_more=False)]
    assert ACCESS_TOKEN not in c.post("/api/bank/sync").get_data(as_text=True)
    assert ACCESS_TOKEN not in c.get("/api/bank/status").get_data(as_text=True)


def test_sync_pages_and_saves_cursor(fake):
    c = client()
    link(c)
    fake.pages = [
        NS(added=[txn("t1", "SQ *BLUE BOTTLE 0123", 6.5, "FOOD_AND_DRINK", merchant="Blue Bottle Coffee")],
           modified=[], removed=[], next_cursor="c1", has_more=True),
        NS(added=[txn("t2", "PAYROLL ACME", -2100, "INCOME")], modified=[],
           removed=[NS(transaction_id="t0")], next_cursor="c2", has_more=False),
    ]
    out = c.post("/api/bank/sync").get_json()
    assert [t["id"] for t in out["added"]] == ["t1", "t2"]
    assert out["added"][0]["name"] == "Blue Bottle Coffee"
    assert out["added"][0]["category"] == "FOOD_AND_DRINK"
    assert out["removed"] == ["t0"]
    savings = next(b for b in out["balances"] if b["subtype"] == "savings")
    assert savings["current"] == 8000 and "account_number" not in savings
    assert json.loads(bank.DATA_FILE.read_text())["items"]["item-1"]["cursor"] == "c2"

    fake.pages = [NS(added=[], modified=[], removed=[], next_cursor="c3", has_more=False)]
    c.post("/api/bank/sync")
    assert fake.calls[-1] == ("sync", "c2")  # picks up where it left off


def test_sync_restarts_after_mutation_error(fake):
    c = client()
    link(c)
    fake.sync_errors = [ApiError(status_code=400, body={"error_code": "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION"})]
    fake.pages = [NS(added=[txn("t1", "Shop", 10, "GENERAL_MERCHANDISE")], modified=[], removed=[],
                     next_cursor="c1", has_more=False)]
    assert len(c.post("/api/bank/sync").get_json()["added"]) == 1


def test_sync_reports_bank_errors_per_item(fake):
    c = client()
    link(c)
    fake.sync_errors = [ApiError(status_code=400, body={"error_code": "ITEM_LOGIN_REQUIRED"})]
    out = c.post("/api/bank/sync").get_json()
    assert out["errors"][0]["institution"] == "Test Bank"
    assert "sign in again" in out["errors"][0]["error"]


def test_unlink_removes_item(fake):
    c = client()
    link(c)
    assert c.post("/api/bank/unlink", json={"item_id": "item-1"}).get_json() == {"ok": True}
    assert ("remove", ACCESS_TOKEN) in fake.calls
    assert c.get("/api/bank/status").get_json()["accounts"] == []
    assert c.post("/api/bank/unlink", json={"item_id": "item-1"}).status_code == 404


def test_wrong_encryption_key_is_reported(fake, monkeypatch):
    c = client()
    link(c)
    monkeypatch.setenv("BANK_ENCRYPTION_KEY", Fernet.generate_key().decode())
    out = c.post("/api/bank/sync").get_json()
    assert "decrypted" in out["errors"][0]["error"]


def test_bank_routes_need_access_code_from_other_devices(fake, monkeypatch):
    res = client().post("/api/bank/sync", headers={"Host": "192.168.1.5:5000"})
    assert res.status_code == 403
