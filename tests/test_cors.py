from fastapi.testclient import TestClient

from app.main import app


def test_browser_origin_can_call_the_api():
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
