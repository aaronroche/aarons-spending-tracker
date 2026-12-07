"""Aaron's Spending Tracker - small Flask server.

Serves the dashboard (static/) and one AI endpoint, /api/coach, which sends a
summary of your spending and savings to Claude and returns personalised advice.
Your transactions are stored in your browser; only the summary the dashboard
builds is sent here, and only when you ask the coach for advice.

If no Claude credentials are configured, /api/coach answers with
`{"source": "unavailable"}` and the dashboard uses its built-in rule-based coach.
"""

from __future__ import annotations

import json
import mimetypes
import os
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory

try:
    import anthropic
except ImportError:  # the dashboard still works without the SDK
    anthropic = None

mimetypes.add_type("application/manifest+json", ".webmanifest")

MODEL = os.environ.get("COACH_MODEL", "claude-opus-5-5")
STATIC_DIR = Path(__file__).parent / "static"
MAX_SUMMARY_CHARS = 60_000

SYSTEM_PROMPT = """You are a friendly, direct personal finance coach inside a spending \
dashboard. You receive a JSON summary of the user's spending this month (by category, \
with budgets), recent trends, likely subscriptions, frequent small purchases and their \
savings account history.

Give concrete, numbers-based advice that fits *their* data:
- Name the 2-3 categories where cutting back would save the most, with a realistic \
monthly dollar target for each and a specific tactic.
- Point out subscriptions or habits worth reviewing.
- Comment on savings progress: celebrate wins, show what the next milestone is, and \
show what extra saving would add up to over 1 and 5 years.
- End with one small action they can take this week.

Use short markdown sections with headings and bullet points. Keep it under 350 words. \
Use only the numbers in the summary; don't invent transactions. You are not a licensed \
financial adviser; don't recommend specific investments."""


def create_app() -> Flask:
    app = Flask(__name__, static_folder=None)

    @app.get("/")
    def index():
        return send_from_directory(STATIC_DIR, "index.html")

    @app.get("/<path:filename>")
    def static_files(filename: str):
        response = send_from_directory(STATIC_DIR, filename)
        if filename == "sw.js":
            # Browsers must always fetch the latest service worker.
            response.headers["Cache-Control"] = "no-cache"
        return response

    @app.get("/api/config")
    def config():
        return jsonify({"ai_enabled": ai_available(), "model": MODEL})

    @app.post("/api/coach")
    def coach():
        payload = request.get_json(silent=True) or {}
        summary = payload.get("summary")
        question = (payload.get("question") or "").strip()[:1000]
        if not isinstance(summary, dict):
            return jsonify({"error": "summary must be an object"}), 400

        if not ai_available():
            return jsonify({"source": "unavailable"})

        summary_json = json.dumps(summary, sort_keys=True)[:MAX_SUMMARY_CHARS]
        user_text = f"My finances (JSON):\n{summary_json}\n\n"
        user_text += (
            f"My question: {question}" if question
            else "How can I cut my spending and keep growing my savings?"
        )
        try:
            text = ask_claude(user_text)
        except Exception as exc:  # report, don't crash the dashboard
            app.logger.warning("Claude request failed: %s", exc)
            return jsonify({"source": "error", "error": describe_error(exc)}), 502
        return jsonify({"source": "claude", "text": text})

    return app


def ai_available() -> bool:
    """True when the SDK is installed and some credential is configured."""
    if anthropic is None:
        return False
    if os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN"):
        return True
    # `ant auth login` stores a profile the SDK picks up automatically.
    return (Path.home() / ".config" / "anthropic").exists()


def ask_claude(user_text: str) -> str:
    client = anthropic.Anthropic()
    response = client.beta.messages.create(
        model=MODEL,
        max_tokens=16000,
        system=SYSTEM_PROMPT,
        output_config={"effort": "medium"},
        # If a safety classifier declines, the API retries on a fallback model.
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        messages=[{"role": "user", "content": user_text}],
    )
    if response.stop_reason == "refusal":
        return "The coach couldn't answer that one. Try rephrasing your question."
    text = "".join(b.text for b in response.content if b.type == "text").strip()
    if response.stop_reason == "max_tokens":
        text += "\n\n_(Response was cut short.)_"
    return text or "The coach had nothing to add this time."


def describe_error(exc: Exception) -> str:
    if anthropic is not None:
        if isinstance(exc, anthropic.AuthenticationError):
            return "Claude rejected the credentials. Check ANTHROPIC_API_KEY."
        if isinstance(exc, anthropic.RateLimitError):
            return "Claude is rate limited right now. Try again in a minute."
        if isinstance(exc, anthropic.APIConnectionError):
            return "Couldn't reach Claude. Check your internet connection."
        if isinstance(exc, anthropic.APIStatusError):
            return f"Claude returned an error ({exc.status_code})."
    return "Unexpected error talking to Claude."


app = create_app()

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    # HOST=0.0.0.0 makes it reachable from your phone on the same Wi-Fi.
    host = os.environ.get("HOST", "127.0.0.1")
    print(f"Spending tracker running at http://localhost:{port}")
    if host != "127.0.0.1":
        print(f"On your phone (same Wi-Fi), open http://<this computer's IP address>:{port}")
    print("AI coach:", "Claude enabled" if ai_available() else
          "built-in tips (set ANTHROPIC_API_KEY or run `ant auth login` for Claude)")
    app.run(host=host, port=port, debug=False)
