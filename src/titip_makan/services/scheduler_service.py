import asyncio
import logging
from datetime import datetime, timezone, timedelta
from typing import List, Optional, Callable
from titip_makan.core.config import settings
from titip_makan.core.database import async_session_factory
from titip_makan.services.session_service import SessionService
from titip_makan.services.auto_order_service import AutoOrderService
from titip_makan.services.notification_service import NotificationService
from titip_makan.schemas.session import SessionCreate, SessionOut
from titip_makan.schemas.order import OrderOut

logger = logging.getLogger(__name__)

WIB = timezone(timedelta(hours=7))

HARI = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"]
BULAN = ["", "Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"]

class SchedulerService:
    def __init__(
        self,
        db_session_factory: Optional[Callable] = None,
        notifier: Optional[NotificationService] = None
    ):
        self.session_factory = db_session_factory or async_session_factory
        self.notifier = notifier
        self._running = False
        self._task: Optional[asyncio.Task] = None

    async def check_and_create_daily_session(self, now_wib: Optional[datetime] = None) -> Optional[SessionOut]:
        now = now_wib or datetime.now(WIB)
        if now.tzinfo is None:
            now = now.replace(tzinfo=WIB)
        else:
            now = now.astimezone(WIB)

        # 1. Only run on weekdays (Monday=0 ... Friday=4)
        if now.weekday() > 4:
            return None

        # 2. Only run during the early-order window (default 08:00 WIB) until cutoff (10:30 WIB)
        open_dt = now.replace(hour=settings.early_order_open_hour, minute=0, second=0, microsecond=0)
        cutoff_dt = now.replace(hour=settings.daily_cutoff_hour, minute=settings.daily_cutoff_minute, second=0, microsecond=0)
        if not (open_dt <= now < cutoff_dt):
            return None

        # 3. Check if session was already created today
        session_generator = self.session_factory()
        if hasattr(session_generator, "__aenter__"):
            async with session_generator as db:
                return await self._process_creation(db, now)
        else:
            # Bare session provided (e.g. in test fixture)
            return await self._process_creation(session_generator, now)

    async def _process_creation(self, db, now: datetime) -> Optional[SessionOut]:
        service = SessionService(db, notifier=self.notifier)
        latest = await service.get_latest_session()

        title = f"Titip Makan Siang - {HARI[now.weekday()]}, {now.day} {BULAN[now.month]} {now.year}"

        if latest:
            created_wib = (latest.created_at if latest.created_at.tzinfo else latest.created_at.replace(tzinfo=timezone.utc)).astimezone(WIB)
            if latest.title == title or (created_wib.date() == now.date()):
                logger.info("Daily session already created for today. Skipping.")
                return None

        # Calculate cutoff time: 10:30 WIB today (orders before 10:00 are early orders in this session)
        cutoff_dt = now.replace(hour=settings.daily_cutoff_hour, minute=settings.daily_cutoff_minute, second=0, microsecond=0)
        remaining_seconds = max(60, int((cutoff_dt - now).total_seconds()))
        cutoff_minutes = max(1, remaining_seconds // 60)
        
        session_data = SessionCreate(
            title=title,
            coordinator_name="Irzi",
            coordinator_phone="+62 815-1382-5480",
            vendor_options=["Babun", "Mie Ayam", "Buah Potong", "Kantin", "Padang"],
            payment_info="gopay ke +62 815-1382-5480",
            cutoff_minutes=cutoff_minutes,
            cutoff_at=cutoff_dt
        )

        logger.info(f"Creating automated daily session (early order open): {title}")
        new_session = await service.create_session(session_data)
        return new_session

    async def check_and_place_auto_orders(self, now_wib: Optional[datetime] = None) -> List[OrderOut]:
        """Monday-Friday: place each user's random auto order into the open session (once per session)."""
        now = (now_wib or datetime.now(WIB)).astimezone(WIB)
        if now.weekday() > 4:
            return []

        session_generator = self.session_factory()
        if hasattr(session_generator, "__aenter__"):
            async with session_generator as db:
                placed = await AutoOrderService(db).place_orders_for_active_session()
        else:
            placed = await AutoOrderService(session_generator).place_orders_for_active_session()
        if placed:
            logger.info(f"Placed {len(placed)} weekday auto order(s)")
        return placed

    async def run_loop(self):
        self._running = True
        logger.info("Starting automated weekday session scheduler...")
        while self._running:
            try:
                await self.check_and_create_daily_session()
                # ponytail: single-process SQLite app, no distributed lock; add one before running >1 replica
                await self.check_and_place_auto_orders()
            except Exception as e:
                logger.error(f"Error in automated session scheduler loop: {e}")
            await asyncio.sleep(30)

    async def start(self):
        if not self._task or self._task.done():
            self._task = asyncio.create_task(self.run_loop())

    async def stop(self):
        self._running = False
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
