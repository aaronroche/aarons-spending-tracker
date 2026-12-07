import pytest

APP_VARS = ["APP_ACCESS_TOKEN", "PLAID_CLIENT_ID", "PLAID_SECRET", "PLAID_ENV", "BANK_ENCRYPTION_KEY"]


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    """Tests never use real keys, even if you have a .env file."""
    for name in APP_VARS:
        monkeypatch.delenv(name, raising=False)
