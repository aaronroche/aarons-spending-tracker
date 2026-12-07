import server


def client():
    c = server.create_app().test_client()
    c.environ_base["HTTP_X_REQUESTED_WITH"] = "spending-tracker"
    return c


def test_index_served():
    res = client().get("/")
    assert res.status_code == 200
    assert b"Spending Tracker" in res.data


def test_config_reports_ai_status(monkeypatch):
    monkeypatch.setattr(server, "ai_available", lambda: False)
    assert client().get("/api/config").get_json()["ai_enabled"] is False


def test_coach_rejects_bad_payload():
    assert client().post("/api/coach", json={"summary": "nope"}).status_code == 400


def test_coach_without_credentials_falls_back(monkeypatch):
    monkeypatch.setattr(server, "ai_available", lambda: False)
    res = client().post("/api/coach", json={"summary": {"spent_so_far": 10}})
    assert res.get_json() == {"source": "unavailable"}


def test_coach_returns_claude_text(monkeypatch):
    seen = {}
    monkeypatch.setattr(server, "ai_available", lambda: True)

    def fake_ask(text):
        seen["text"] = text
        return "### Tip\n- Spend less on coffee"

    monkeypatch.setattr(server, "ask_claude", fake_ask)
    res = client().post("/api/coach", json={"summary": {"spent_so_far": 10}, "question": "How do I save?"})
    assert res.get_json() == {"source": "claude", "text": "### Tip\n- Spend less on coffee"}
    assert "How do I save?" in seen["text"] and '"spent_so_far": 10' in seen["text"]


def test_coach_reports_errors(monkeypatch):
    monkeypatch.setattr(server, "ai_available", lambda: True)

    def boom(text):
        raise RuntimeError("down")

    monkeypatch.setattr(server, "ask_claude", boom)
    res = client().post("/api/coach", json={"summary": {}})
    assert res.status_code == 502 and res.get_json()["source"] == "error"


def test_pwa_files_served():
    c = client()
    manifest = c.get("/manifest.webmanifest")
    assert manifest.status_code == 200 and manifest.mimetype == "application/manifest+json"
    sw = c.get("/sw.js")
    assert sw.status_code == 200 and sw.headers["Cache-Control"] == "no-cache"
    assert c.get("/icons/apple-touch-icon.png").status_code == 200


# ---------- access protection ----------
def test_post_without_app_header_is_refused():
    c = server.create_app().test_client()
    assert c.post("/api/coach", json={"summary": {}}).status_code == 403


def test_other_hosts_refused_without_access_code():
    res = client().post("/api/coach", json={"summary": {}}, headers={"Host": "evil.example:5000"})
    assert res.status_code == 403


def test_loopback_hosts_allowed(monkeypatch):
    monkeypatch.setattr(server, "ai_available", lambda: False)
    for host in ("localhost:5000", "127.0.0.1:5000", "[::1]:5000"):
        res = client().post("/api/coach", json={"summary": {}}, headers={"Host": host})
        assert res.status_code == 200, host


def test_access_code_required_when_set(monkeypatch):
    monkeypatch.setenv("APP_ACCESS_TOKEN", "s3cret-code")
    monkeypatch.setattr(server, "ai_available", lambda: False)
    c = client()
    lan = {"Host": "192.168.1.20:5000"}
    res = c.post("/api/coach", json={"summary": {}}, headers=lan)
    assert res.status_code == 401 and res.get_json()["needs_code"] is True
    assert c.post("/api/coach", json={"summary": {}}, headers={**lan, "X-App-Token": "wrong"}).status_code == 401
    ok = c.post("/api/coach", json={"summary": {}}, headers={**lan, "X-App-Token": "s3cret-code"})
    assert ok.status_code == 200
    assert c.get("/api/config").get_json()["needs_code"] is True


def test_api_responses_not_cached():
    assert client().get("/api/config").headers["Cache-Control"] == "no-store"


# ---------- savings plan ----------
FACTS = {"pay_per_check": 2000, "frequency": "biweekly", "checks_per_month": 26 / 12,
         "baseline": {"per_paycheck": 300}}


def test_savings_plan_validates_input():
    assert client().post("/api/savings-plan", json={"facts": {"pay_per_check": -5}}).status_code == 400
    assert client().post("/api/savings-plan", json={}).status_code == 400


def test_savings_plan_without_credentials(monkeypatch):
    monkeypatch.setattr(server, "ai_available", lambda: False)
    assert client().post("/api/savings-plan", json={"facts": FACTS}).get_json() == {"source": "unavailable"}


def test_savings_plan_is_checked_and_rounded(monkeypatch):
    monkeypatch.setattr(server, "ai_available", lambda: True)
    monkeypatch.setattr(server, "ask_claude_plan", lambda facts: {
        "per_paycheck": 312.4, "monthly": 1, "savings_rate_percent": 99,
        "reasoning": "Covers rent first.", "tips": ["a", "b", "c", "d"]})
    plan = client().post("/api/savings-plan", json={"facts": FACTS}).get_json()["plan"]
    assert plan["per_paycheck"] == 310
    assert plan["monthly"] == round(310 * 26 / 12, 2)
    assert plan["savings_rate_percent"] == 15.5
    assert plan["tips"] == ["a", "b", "c"]


def test_savings_plan_never_more_than_half_of_pay(monkeypatch):
    monkeypatch.setattr(server, "ai_available", lambda: True)
    monkeypatch.setattr(server, "ask_claude_plan", lambda facts: {
        "per_paycheck": 5000, "monthly": 0, "savings_rate_percent": 0, "reasoning": "", "tips": []})
    plan = client().post("/api/savings-plan", json={"facts": FACTS}).get_json()["plan"]
    assert plan["per_paycheck"] == 1000


def test_savings_plan_reports_unusable_answer(monkeypatch):
    monkeypatch.setattr(server, "ai_available", lambda: True)
    monkeypatch.setattr(server, "ask_claude_plan", lambda facts: None)
    assert client().post("/api/savings-plan", json={"facts": FACTS}).status_code == 502


def test_plan_request_uses_structured_output(monkeypatch):
    calls = {}

    class Resp:
        stop_reason = "end_turn"
        content = [type("B", (), {"type": "text", "text": '{"per_paycheck": 200}'})()]

    def fake_create(system, user_text, **extra):
        calls.update(extra)
        return Resp()

    monkeypatch.setattr(server, "_create", fake_create)
    assert server.ask_claude_plan("{}") == {"per_paycheck": 200}
    assert calls["output_config"]["format"]["type"] == "json_schema"
