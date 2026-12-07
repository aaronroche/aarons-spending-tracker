"""Aaron's Spending Tracker - small Flask server.

Serves the dashboard (static/) plus:
- /api/coach         Claude-written advice from a summary of your month
- /api/savings-plan  Claude's suggested amount to save from each paycheck
- /api/bank/*        read-only bank linking through Plaid (see bank.py)

Your transactions are stored in your browser. Only the summaries the dashboard builds
are sent to Claude, and only when you ask. Account names and numbers are never sent.

Settings come from environment variables or a .env file (see .env.example). Without
Claude credentials the dashboard uses its built-in coach and savings calculator;
without Plaid keys you can still import CSV files.
"""

from __future__ import annotations

import hmac
import json
import mimetypes
import os
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory

try:
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).parent / ".env")
except ImportError:
    pass

try:
    import anthropic
except ImportError:  # the dashboard still works without the SDK
    anthropic = None

import bank

mimetypes.add_type("application/manifest+json", ".webmanifest")

MODEL = os.environ.get("COACH_MODEL", "claude-opus-5-5")
STATIC_DIR = Path(__file__).parent / "static"
MAX_SUMMARY_CHARS = 60_000
LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "[::1]"}

SYSTEM_PROMPT = """You are a friendly, direct personal finance coach inside a spending \
dashboard. You receive a JSON summary of the user's spending this month (by category, \
with budgets), recent trends, likely subscriptions, frequent small purchases, spending \
guards (limits on single places or habits, and any they broke), their pay and their \
savings account history.

Give concrete, numbers-based advice that fits *their* data:
- Name the 2-3 categories where cutting back would save the most, with a realistic \
monthly dollar target for each and a specific tactic.
- Point out subscriptions, repeat places or habits worth reviewing, especially any \
spending guard that is close to or over its limit.
- Comment on savings progress: celebrate wins, show what the next milestone is, and \
show what extra saving would add up to over 1 and 5 years.
- End with one small action they can take this week.

Use short markdown sections with headings and bullet points. Keep it under 350 words. \
Use only the numbers in the summary; don't invent transactions. You are not a licensed \
financial adviser; don't recommend specific investments."""

PLAN_PROMPT = """You set a realistic savings amount for someone's paycheck. You receive \
their take-home pay and pay frequency, optional gross salary, their average monthly \
essential and flexible spending, savings balance and goal, and a baseline plan worked \
out by a simple rule. Recommend how much to move into savings from EACH paycheck.

Make it reasonable, not heroic: it must leave enough to cover essentials and a \
realistic amount of flexible spending, aiming for about 20% of take-home pay when the \
numbers allow, less when money is tight. If they have less than three months of \
essentials saved, say that building that emergency fund comes first. Round \
per_paycheck to the nearest $5. Use only the numbers given. Keep reasoning under \
80 words and give exactly three short, specific tips. You are not a licensed \
financial adviser; don't recommend specific investments."""

PLAN_SCHEMA = {
    "type": "object",
    "properties": {
        "per_paycheck": {"type": "number"},
        "monthly": {"type": "number"},
        "savings_rate_percent": {"type": "number"},
        "reasoning": {"type": "string"},
        "tips": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["per_paycheck", "monthly", "savings_rate_percent", "reasoning", "tips"],
    "additionalProperties": False,
}


def create_app() -> Flask:
    app = Flask(__name__, static_folder=None)
    app.register_blueprint(bank.bp)

    @app.before_request
    def protect_api():
        """Keep the API (and your bank data) to this computer unless you set a code."""
        if not request.path.startswith("/api/") or request.path == "/api/config":
            return None
        token = os.environ.get("APP_ACCESS_TOKEN", "")
        if token:
            given = request.headers.get("X-App-Token", "")
            if not hmac.compare_digest(given.encode(), token.encode()):
                return jsonify({"error": "access code required", "needs_code": True}), 401
        elif host_name(request.host) not in LOOPBACK_HOSTS:
            # Also blocks DNS-rebinding attacks that pose as another host name.
            return jsonify({"error": "Set APP_ACCESS_TOKEN to use the app from other devices."}), 403
        # A custom header can't be sent cross-site without CORS approval, which
        # this server never gives, so other websites can't trigger these calls.
        if request.method != "GET" and request.headers.get("X-Requested-With") != "spending-tracker":
            return jsonify({"error": "missing X-Requested-With header"}), 403
        return None

    @app.after_request
    def security_headers(response):
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        if request.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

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
        return jsonify({
            "ai_enabled": ai_available(),
            "model": MODEL,
            "needs_code": bool(os.environ.get("APP_ACCESS_TOKEN")),
            "bank_configured": bank.configured(),
        })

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

    @app.post("/api/savings-plan")
    def savings_plan():
        payload = request.get_json(silent=True) or {}
        facts = payload.get("facts")
        if not isinstance(facts, dict) or not _positive(facts.get("pay_per_check")):
            return jsonify({"error": "facts.pay_per_check must be a positive number"}), 400
        if not ai_available():
            return jsonify({"source": "unavailable"})
        try:
            plan = ask_claude_plan(json.dumps(facts, sort_keys=True)[:MAX_SUMMARY_CHARS])
        except Exception as exc:
            app.logger.warning("Claude savings plan failed: %s", exc)
            return jsonify({"source": "error", "error": describe_error(exc)}), 502
        if plan is None:
            return jsonify({"source": "error", "error": "Claude couldn't make a plan this time."}), 502
        return jsonify({"source": "claude", "plan": check_plan(plan, facts)})

    return app


def host_name(host: str) -> str:
    if host.startswith("["):
        return host.split("]")[0] + "]"
    return host.rsplit(":", 1)[0].lower()


def _positive(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and value > 0


def check_plan(plan: dict, facts: dict) -> dict:
    """Keep Claude's numbers inside sensible bounds before they reach the page."""
    pay = float(facts["pay_per_check"])
    checks_per_month = float(facts.get("checks_per_month") or 26 / 12)
    per_check = min(max(float(plan.get("per_paycheck") or 0), 0.0), pay * 0.5)
    per_check = round(per_check / 5) * 5
    monthly = round(per_check * checks_per_month, 2)
    tips = [str(t)[:300] for t in plan.get("tips") or []][:3]
    return {
        "per_paycheck": per_check,
        "monthly": monthly,
        "savings_rate_percent": round(per_check / pay * 100, 1),
        "reasoning": str(plan.get("reasoning") or "")[:800],
        "tips": tips,
    }


def ai_available() -> bool:
    """True when the SDK is installed and some credential is configured."""
    if anthropic is None:
        return False
    if os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN"):
        return True
    # `ant auth login` stores a profile the SDK picks up automatically.
    return (Path.home() / ".config" / "anthropic").exists()


def _create(system: str, user_text: str, **extra):
    client = anthropic.Anthropic()
    return client.beta.messages.create(
        model=MODEL,
        max_tokens=16000,
        system=system,
        # If a safety classifier declines, the API retries on a fallback model.
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        messages=[{"role": "user", "content": user_text}],
        **extra,
    )


def ask_claude(user_text: str) -> str:
    response = _create(SYSTEM_PROMPT, user_text, output_config={"effort": "medium"})
    if response.stop_reason == "refusal":
        return "The coach couldn't answer that one. Try rephrasing your question."
    text = "".join(b.text for b in response.content if b.type == "text").strip()
    if response.stop_reason == "max_tokens":
        text += "\n\n_(Response was cut short.)_"
    return text or "The coach had nothing to add this time."


def ask_claude_plan(facts_json: str) -> dict | None:
    response = _create(
        PLAN_PROMPT,
        f"My numbers (JSON):\n{facts_json}",
        output_config={"effort": "medium", "format": {"type": "json_schema", "schema": PLAN_SCHEMA}},
    )
    if response.stop_reason in ("refusal", "max_tokens"):
        return None
    text = next((b.text for b in response.content if b.type == "text"), "")
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return None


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
        if not os.environ.get("APP_ACCESS_TOKEN"):
            print("Note: set APP_ACCESS_TOKEN so other devices can use the coach and bank sync.")
    print("AI coach:", "Claude enabled" if ai_available() else
          "built-in tips (set ANTHROPIC_API_KEY or run `ant auth login` for Claude)")
    print("Bank linking:", f"Plaid ({bank.environment_name()})" if bank.configured() else
          "off (add Plaid keys to .env to turn it on)")
    app.run(host=host, port=port, debug=False)
