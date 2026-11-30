"""受信の途切れ API（GET /api/sensors/{id}/readings/gaps）のテスト。

受信の帯の「間隔」判定に使う。
"""
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import httpx
import pytest
from sqlmodel.ext.asyncio.session import AsyncSession

from app import readings_query
from app.db.models import Reading, ReadingRollup, Sensor
from app.db.session import engine

T0 = datetime(2026, 11, 29, 12, 0, 0, tzinfo=UTC)
SEC = timedelta(seconds=1)


async def _create_sensor() -> UUID:
    async with AsyncSession(engine) as session:
        sensor = Sensor(name=f"hb-{uuid4().hex[:6]}", ingest_key=uuid4().hex, unit="回")
        session.add(sensor)
        sensor_id = sensor.id
        await session.commit()
        return sensor_id


async def _add_times(sensor_id: UUID, times: list[datetime]) -> None:
    async with AsyncSession(engine) as session:
        session.add_all([Reading(sensor_id=sensor_id, value=1, recorded_at=t) for t in times])
        await session.commit()


def _url(sensor_id: UUID) -> str:
    return f"/api/sensors/{sensor_id}/readings/gaps"


def _params(start: datetime, end: datetime, gap: float = 90) -> dict[str, str]:
    return {"from": start.isoformat(), "to": end.isoformat(), "min_gap_seconds": str(gap)}


async def test_returns_only_gaps_over_the_threshold(client: httpx.AsyncClient) -> None:
    """60 秒おきで、1 回だけ 180 秒あく → 途切れは 1 つ。60 秒の間隔は返さない。"""
    sensor_id = await _create_sensor()
    times = [T0 + 60 * i * SEC for i in range(10)]  # 12:00〜12:09
    times += [times[-1] + 180 * SEC + 60 * i * SEC for i in range(5)]  # 12:12〜12:16
    await _add_times(sensor_id, times)

    resp = await client.get(_url(sensor_id), params=_params(T0 - 30 * SEC, T0 + 20 * 60 * SEC))
    assert resp.status_code == 200
    body = resp.json()
    assert [(g["start"], g["end"]) for g in body["gaps"]] == [
        ("2026-11-29T12:09:00Z", "2026-11-29T12:12:00Z")
    ]
    assert body["lastAt"] == "2026-11-29T12:16:00Z"
    assert body["truncated"] is False


async def test_range_start_counts_as_a_receipt(client: httpx.AsyncClient) -> None:
    """範囲の始めは「受信があった」点として扱う。始めから最初の受信まで長ければ途切れ。"""
    sensor_id = await _create_sensor()
    await _add_times(sensor_id, [T0 + 300 * SEC])

    body = (await client.get(_url(sensor_id), params=_params(T0, T0 + 600 * SEC))).json()
    assert [(g["start"], g["end"]) for g in body["gaps"]] == [
        ("2026-11-29T12:00:00Z", "2026-11-29T12:05:00Z")
    ]


async def test_no_receipts_gives_no_gaps_and_null_last(client: httpx.AsyncClient) -> None:
    """受信が無ければ、途切れも最後の受信も無い（今までの途切れは、画面が「今」との差で判定する）。"""
    sensor_id = await _create_sensor()
    body = (await client.get(_url(sensor_id), params=_params(T0, T0 + 600 * SEC))).json()
    assert body == {"gaps": [], "lastAt": None, "truncated": False}


async def test_seven_days_of_5_second_receipts_is_small(client: httpx.AsyncClient) -> None:
    """5 秒おきの 7 日分（12 万件）でも、件数の上限なしに途切れだけ返す。"""
    sensor_id = await _create_sensor()
    start = T0 - timedelta(days=7)
    times = [start + 5 * i * SEC for i in range(7 * 24 * 720)]
    cut = start + timedelta(days=1)
    times = [t for t in times if not (cut < t < cut + 300 * SEC)]  # 1 日目に 5 分止まる
    await _add_times(sensor_id, times)

    body = (await client.get(_url(sensor_id), params=_params(start, T0))).json()
    assert len(body["gaps"]) == 1
    assert body["gaps"][0]["start"] == cut.strftime("%Y-%m-%dT%H:%M:%SZ")


async def test_rolled_minutes_count_their_start_and_last_receipt(client: httpx.AsyncClient) -> None:
    """まとめた行（OSS 版の古い分）は、1 分の始めと最後の受信を受信とみなす。"""
    sensor_id = await _create_sensor()
    async with AsyncSession(engine) as session:
        for minute in (0, 1, 5):  # 12:02〜12:04 は受信なし
            start = T0 + 60 * minute * SEC
            session.add(
                ReadingRollup(
                    sensor_id=sensor_id, bucket_start=start, count=12, sum=12, min=1, max=1,
                    last_value=1, last_at=start + 55 * SEC,
                )
            )
        await session.commit()

    body = (await client.get(_url(sensor_id), params=_params(T0, T0 + 600 * SEC))).json()
    assert [(g["start"], g["end"]) for g in body["gaps"]] == [
        ("2026-11-29T12:01:55Z", "2026-11-29T12:05:00Z")
    ]
    assert body["lastAt"] == "2026-11-29T12:05:55Z"


async def test_too_many_gaps_keeps_the_newest(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """途切れが上限を超えたら、新しい側だけ返し truncated にする。"""
    monkeypatch.setattr(readings_query, "MAX_RECEIPT_GAPS", 2)
    sensor_id = await _create_sensor()
    await _add_times(sensor_id, [T0 + 200 * i * SEC for i in range(1, 6)])

    body = (await client.get(_url(sensor_id), params=_params(T0, T0 + 1200 * SEC))).json()
    assert body["truncated"] is True
    assert [g["end"] for g in body["gaps"]] == ["2026-11-29T12:13:20Z", "2026-11-29T12:16:40Z"]


async def test_bad_requests(client: httpx.AsyncClient) -> None:
    sensor_id = await _create_sensor()
    assert (await client.get(_url(sensor_id), params=_params(T0, T0))).status_code == 400
    assert (await client.get(_url(sensor_id), params=_params(T0, T0 + SEC, 0))).status_code == 422
    assert (await client.get(_url(uuid4()), params=_params(T0, T0 + SEC))).status_code == 404


async def test_exactly_the_threshold_is_not_a_gap(client: httpx.AsyncClient) -> None:
    """ちょうど min_gap_seconds の間隔は途切れにしない（超えたときだけ）。画面の旧判定と同じ。"""
    sensor_id = await _create_sensor()
    await _add_times(sensor_id, [T0 + 90 * SEC, T0 + 180 * SEC, T0 + 271 * SEC])

    body = (await client.get(_url(sensor_id), params=_params(T0, T0 + 300 * SEC))).json()
    assert [(g["start"], g["end"]) for g in body["gaps"]] == [
        ("2026-11-29T12:03:00Z", "2026-11-29T12:04:31Z")
    ]


async def test_raw_and_rolled_rows_together(client: httpx.AsyncClient) -> None:
    """古い分はまとめた行、新しい分は生の行のとき、つなぎ目もまとめて判定する。"""
    sensor_id = await _create_sensor()
    async with AsyncSession(engine) as session:
        session.add(
            ReadingRollup(
                sensor_id=sensor_id, bucket_start=T0, count=12, sum=12, min=1, max=1,
                last_value=1, last_at=T0 + 55 * SEC,
            )
        )
        await session.commit()
    # まとめた分の最後（12:00:55）から 125 秒後に生の行
    await _add_times(sensor_id, [T0 + 180 * SEC, T0 + 240 * SEC])

    body = (await client.get(_url(sensor_id), params=_params(T0, T0 + 300 * SEC))).json()
    assert [(g["start"], g["end"]) for g in body["gaps"]] == [
        ("2026-11-29T12:00:55Z", "2026-11-29T12:03:00Z")
    ]
    assert body["lastAt"] == "2026-11-29T12:04:00Z"
