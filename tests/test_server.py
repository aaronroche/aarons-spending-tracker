import server


def client():
    return server.create_app().test_client()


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
