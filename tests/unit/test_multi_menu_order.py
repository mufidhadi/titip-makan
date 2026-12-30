import pytest
from pydantic import ValidationError

from titip_makan.schemas.order import OrderBatchCreate, OrderItemCreate
from titip_makan.schemas.session import SessionCreate
from titip_makan.services.order_service import OrderService
from titip_makan.services.session_service import SessionService


async def _make_session(db_session, cutoff_minutes=60):
    return await SessionService(db_session).create_session(
        SessionCreate(
            title="Sesi Multi Menu",
            coordinator_name="Irzi",
            vendor_options=["Babun", "Mie Ayam", "Padang", "Dapoer Bumbu"],
            cutoff_minutes=cutoff_minutes,
        )
    )


@pytest.mark.asyncio
async def test_create_orders_batch_creates_all_items_in_one_call(db_session):
    session = await _make_session(db_session)
    service = OrderService(db_session)

    orders = await service.create_orders(
        session.id,
        OrderBatchCreate(
            user_name="Amal",
            items=[
                OrderItemCreate(vendor="Babun", item_name="Nasi Ayam Bakar", notes="pedas", price=22000),
                OrderItemCreate(vendor="Babun", item_name="Es Teh Manis", price=5000),
            ],
        ),
    )

    assert len(orders) == 2
    assert all(o.user_name == "Amal" for o in orders)
    assert [o.item_name for o in orders] == ["Nasi Ayam Bakar", "Es Teh Manis"]
    assert sum(o.price for o in orders) == 27000

    stored = await service.get_orders_by_session(session.id)
    assert len(stored) == 2

    summary = await service.get_session_summary(session.id)
    assert summary.total_orders == 2
    assert summary.total_amount == 27000
    assert {i.item_name for i in summary.aggregated_items} == {"Nasi Ayam Bakar", "Es Teh Manis"}
    assert "Amal" in summary.whatsapp_recap_text
    assert "Nasi Ayam Bakar" in summary.whatsapp_recap_text
    assert "Es Teh Manis" in summary.whatsapp_recap_text


@pytest.mark.asyncio
async def test_create_orders_batch_auto_fills_catalog_price_per_item(db_session):
    session = await _make_session(db_session)
    service = OrderService(db_session)

    orders = await service.create_orders(
        session.id,
        OrderBatchCreate(
            user_name="Mufid",
            items=[
                OrderItemCreate(vendor="Kantin Mamas", item_name="Nasi Rendang", price=0),
                OrderItemCreate(vendor="dapur bumbu", item_name="Nasi Capcay", price=0),
            ],
        ),
    )

    assert orders[0].vendor == "Padang"
    assert orders[0].item_name == "Padang Nasi Rendang"
    assert orders[0].price == 23000
    assert orders[1].vendor == "Dapoer Bumbu"
    assert orders[1].item_name == "Dapoer Bumbu Nasi Capcay"
    assert orders[1].price == 18000


@pytest.mark.asyncio
async def test_create_orders_batch_rejects_closed_and_expired_session_atomically(db_session):
    service = OrderService(db_session)

    closed_session = await _make_session(db_session)
    await SessionService(db_session).close_session(closed_session.id)
    with pytest.raises(ValueError, match="closed"):
        await service.create_orders(
            closed_session.id,
            OrderBatchCreate(
                user_name="Amal",
                items=[OrderItemCreate(vendor="Babun", item_name="Nasi Ayam Bakar", price=22000)],
            ),
        )
    assert await service.get_orders_by_session(closed_session.id) == []

    expired_session = await _make_session(db_session, cutoff_minutes=-1)
    with pytest.raises(ValueError, match="deadline"):
        await service.create_orders(
            expired_session.id,
            OrderBatchCreate(
                user_name="Amal",
                items=[
                    OrderItemCreate(vendor="Babun", item_name="Nasi Ayam Bakar", price=22000),
                    OrderItemCreate(vendor="Babun", item_name="Es Teh Manis", price=5000),
                ],
            ),
        )
    assert await service.get_orders_by_session(expired_session.id) == []


@pytest.mark.asyncio
async def test_create_orders_batch_invalid_item_saves_nothing(db_session):
    session = await _make_session(db_session)
    service = OrderService(db_session)

    with pytest.raises(ValueError):
        await service.create_orders(
            session.id,
            OrderBatchCreate(
                user_name="Amal",
                items=[
                    OrderItemCreate(vendor="Babun", item_name="Nasi Ayam Bakar", price=22000),
                    OrderItemCreate(vendor="   ", item_name="Es Teh Manis", price=5000),
                ],
            ),
        )

    assert await service.get_orders_by_session(session.id) == []


def test_order_batch_schema_rejects_empty_or_excessive_items():
    with pytest.raises(ValidationError):
        OrderBatchCreate(user_name="Amal", items=[])

    too_many = [OrderItemCreate(vendor="Babun", item_name=f"Menu {i}") for i in range(21)]
    with pytest.raises(ValidationError):
        OrderBatchCreate(user_name="Amal", items=too_many)

    with pytest.raises(ValidationError):
        OrderItemCreate(vendor="Babun", item_name="Nasi Ayam Bakar", price=-1)
