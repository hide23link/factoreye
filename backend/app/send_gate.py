"""外部への通知（Webhook・Discord）の量の上限。テナント（ワークスペース）ごとの枠と、全体の枠を持つ。

SaaS 版では、1 つのワークスペースが大量の測定値を送ったり、応答の遅い宛先を登録したりしても、
ほかのワークスペースの通知が止まらないようにする。self-hosted（ワークスペースが None）は利用者が
1 人なので、テナントの枠は使わず、全体の枠だけを使う。

通知の種類（測定値の Webhook・アラームの Webhook・Discord）ごとに別の SendGate を使う
（測定値の通知が詰まっても、アラームの通知は捨てられないように）。

【誰が使うか】webhooks.py と notifications.py。
"""

import asyncio
import logging
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from uuid import UUID

logger = logging.getLogger(__name__)

_DROP_LOG_INTERVAL_SECONDS = 60.0


class SendGate:
    """同時に送る数と、送信待ちの数の上限。超えた分は、呼び出し側が捨てる。"""

    def __init__(
        self,
        label: str,
        *,
        max_concurrent: int,
        max_pending: int,
        tenant_concurrent: int,
        tenant_pending: int,
    ) -> None:
        self.label = label
        self.max_concurrent = max_concurrent
        self.max_pending = max_pending
        self.tenant_concurrent = tenant_concurrent
        self.tenant_pending = tenant_pending
        self.pending = 0
        self._slots = asyncio.Semaphore(max_concurrent)
        # 送信待ちがあるテナントの分だけを持つ（無くなったら消す）
        self._tenants: dict[UUID, tuple[asyncio.Semaphore, int]] = {}
        self._dropped_since_log = 0
        self._last_drop_log = 0.0

    def limit_for(self, tenant: UUID | None) -> int:
        """このテナントが、同時に持てる送信待ちの最大数。"""
        return self.max_pending if tenant is None else self.tenant_pending

    def record_drop(self) -> None:
        """捨てた件数を数え、多くても 1 分に 1 回だけログに出す。"""
        self._dropped_since_log += 1
        now = time.monotonic()
        if now - self._last_drop_log >= _DROP_LOG_INTERVAL_SECONDS:
            logger.warning(
                "%s backlog full: dropped %d notifications", self.label, self._dropped_since_log
            )
            self._dropped_since_log = 0
            self._last_drop_log = now

    @asynccontextmanager
    async def slot(self, tenant: UUID | None) -> AsyncIterator[bool]:
        """送る順番を待つ。False なら上限を超えているので、送らない。

        テナントの枠を先に取る。全体の枠を待つ列に、1 つのテナントが並べる数を限るため。
        """
        semaphore, waiting = None, 0
        if tenant is not None:
            semaphore, waiting = self._tenants.get(tenant) or (
                asyncio.Semaphore(self.tenant_concurrent),
                0,
            )
        if self.pending >= self.max_pending or waiting >= self.limit_for(tenant):
            self.record_drop()
            yield False
            return

        self.pending += 1
        if tenant is not None and semaphore is not None:
            self._tenants[tenant] = (semaphore, waiting + 1)
        try:
            if semaphore is None:
                async with self._slots:
                    yield True
            else:
                async with semaphore, self._slots:
                    yield True
        finally:
            self.pending -= 1
            if tenant is not None:
                kept, count = self._tenants[tenant]
                if count <= 1:
                    del self._tenants[tenant]
                else:
                    self._tenants[tenant] = (kept, count - 1)
