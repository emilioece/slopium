import importlib

from fastapi.testclient import TestClient


def test_browser_origin_can_call_the_api():
    from app.main import app

    client = TestClient(app)
    response = client.options(
        "/login",
        headers={
            "Origin": "http://127.0.0.1:3000",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert response.status_code in (200, 204)
    assert response.headers["access-control-allow-origin"] == "http://127.0.0.1:3000"


def test_cors_origins_env_allows_configured_origin_only(monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", "https://slopium.example.com")
    monkeypatch.delenv("CORS_ORIGIN_REGEX", raising=False)

    import app.main as main

    importlib.reload(main)
    client = TestClient(main.app)

    allowed = client.options(
        "/login",
        headers={
            "Origin": "https://slopium.example.com",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert allowed.status_code in (200, 204)
    assert (
        allowed.headers["access-control-allow-origin"]
        == "https://slopium.example.com"
    )

    blocked = client.options(
        "/login",
        headers={
            "Origin": "http://evil.example",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert "access-control-allow-origin" not in blocked.headers

    # Restore defaults for any later imports in this process.
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    importlib.reload(main)
