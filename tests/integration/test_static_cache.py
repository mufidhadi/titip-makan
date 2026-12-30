import pytest
from httpx import ASGITransport, AsyncClient

from titip_makan.core.database import get_db
from titip_makan.main import app


@pytest.mark.asyncio
async def test_html_uses_cache_busted_assets_and_static_is_revalidated(db_session):
    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=app)

    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            html_resp = await client.get("/")
            assert html_resp.status_code == 200
            html = html_resp.text
            assert "/static/js/app.js?v=" in html
            assert "/static/js/nav.js?v=" in html
            assert "/static/css/style.css?v=" in html
            assert "no-cache" in html_resp.headers.get("cache-control", "")

            js_resp = await client.get("/static/js/app.js")
            assert js_resp.status_code == 200
            assert "no-cache" in js_resp.headers.get("cache-control", "")
    finally:
        app.dependency_overrides.clear()
