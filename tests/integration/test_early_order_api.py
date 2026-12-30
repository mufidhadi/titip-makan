from datetime import datetime, timedelta, timezone

import pytest
from httpx import ASGITransport, AsyncClient

from titip_makan.core.database import get_db
from titip_makan.main import app


@pytest.mark.asyncio
async def test_early_order_submission_into_long_window_session(db_session):
    """Orders submitted well before cutoff (early-order style) are accepted and recapped."""
    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=app)

    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            cutoff_at = datetime.now(timezone.utc) + timedelta(hours=2, minutes=30)
            create_resp = await client.post("/api/v1/sessions", json={
                "title": "Titip Makan Siang - Early Order Test",
                "coordinator_name": "Irzi",
                "vendor_options": ["Babun"],
                "cutoff_at": cutoff_at.isoformat(),
            })
            assert create_resp.status_code == 201
            session = create_resp.json()
            assert session["status"] == "OPEN"

            active_resp = await client.get("/api/v1/sessions/active")
            assert active_resp.status_code == 200
            assert active_resp.json()["id"] == session["id"]

            order_resp = await client.post(f"/api/v1/sessions/{session['id']}/orders", json={
                "user_name": "Rapat Pagi",
                "vendor": "Babun",
                "item_name": "Nasi Ayam Bakar",
                "price": 22000,
            })
            assert order_resp.status_code == 201
            assert order_resp.json()["user_name"] == "Rapat Pagi"

            summary_resp = await client.get(f"/api/v1/sessions/{session['id']}/summary")
            assert summary_resp.status_code == 200
            summary = summary_resp.json()
            assert summary["total_orders"] == 1
            assert summary["total_amount"] == 22000
            assert "Rapat Pagi" in summary["whatsapp_recap_text"]
    finally:
        app.dependency_overrides.clear()
