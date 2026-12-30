import pytest
from httpx import ASGITransport, AsyncClient

from titip_makan.core.database import get_db
from titip_makan.main import app


@pytest.mark.asyncio
async def test_batch_order_endpoint_creates_all_items(db_session):
    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=app)

    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            create_resp = await client.post("/api/v1/sessions", json={
                "title": "Sesi Multi Menu API",
                "coordinator_name": "Irzi",
                "vendor_options": ["Babun"],
                "cutoff_minutes": 60,
            })
            assert create_resp.status_code == 201
            session_id = create_resp.json()["id"]

            resp = await client.post(f"/api/v1/sessions/{session_id}/orders/batch", json={
                "user_name": "Rapat",
                "items": [
                    {"vendor": "Babun", "item_name": "Nasi Ayam Bakar", "notes": "tanpa sambal", "price": 22000},
                    {"vendor": "Babun", "item_name": "Es Teh Manis", "price": 5000},
                ],
            })
            assert resp.status_code == 201
            body = resp.json()
            assert body["count"] == 2
            assert body["total_amount"] == 27000
            assert [o["item_name"] for o in body["orders"]] == ["Nasi Ayam Bakar", "Es Teh Manis"]

            orders_resp = await client.get(f"/api/v1/sessions/{session_id}/orders")
            assert orders_resp.status_code == 200
            assert len(orders_resp.json()) == 2

            summary_resp = await client.get(f"/api/v1/sessions/{session_id}/summary")
            assert summary_resp.status_code == 200
            summary = summary_resp.json()
            assert summary["total_orders"] == 2
            assert summary["total_amount"] == 27000
            assert "Es Teh Manis" in summary["whatsapp_recap_text"]
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_batch_order_endpoint_rejects_invalid_payloads(db_session):
    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=app)

    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            create_resp = await client.post("/api/v1/sessions", json={
                "title": "Sesi Multi Menu Error",
                "coordinator_name": "Irzi",
                "cutoff_minutes": 60,
            })
            session_id = create_resp.json()["id"]

            empty_resp = await client.post(f"/api/v1/sessions/{session_id}/orders/batch", json={
                "user_name": "Rapat",
                "items": [],
            })
            assert empty_resp.status_code == 422

            blank_resp = await client.post(f"/api/v1/sessions/{session_id}/orders/batch", json={
                "user_name": "Rapat",
                "items": [
                    {"vendor": "Babun", "item_name": "Nasi Ayam Bakar", "price": 22000},
                    {"vendor": "   ", "item_name": "Es Teh Manis", "price": 5000},
                ],
            })
            assert blank_resp.status_code == 400

            orders_resp = await client.get(f"/api/v1/sessions/{session_id}/orders")
            assert orders_resp.json() == []

            close_resp = await client.post(
                f"/api/v1/sessions/{session_id}/close",
                headers={"X-Coordinator-Pin": "1234"},
            )
            assert close_resp.status_code == 200

            closed_resp = await client.post(f"/api/v1/sessions/{session_id}/orders/batch", json={
                "user_name": "Rapat",
                "items": [{"vendor": "Babun", "item_name": "Nasi Ayam Bakar", "price": 22000}],
            })
            assert closed_resp.status_code == 400
            assert (await client.get(f"/api/v1/sessions/{session_id}/orders")).json() == []
    finally:
        app.dependency_overrides.clear()
