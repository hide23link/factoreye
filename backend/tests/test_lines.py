"""ラインの定義の取得と保存（/api/lines）のテスト。"""

from collections.abc import Iterator
from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest
from sqlmodel.ext.asyncio.session import AsyncSession

from app.api.deps import get_current_workspace_id
from app.db.models import Sensor, User, Workspace
from app.db.session import engine
from app.main import app


def _line(**station: Any) -> dict[str, Any]:
    return {
        "id": "line-1",
        "name": "組立ライン",
        "baseSeconds": 12,
        "stages": [
            {"id": "g1", "name": "加工", "stations": [{"id": "s1", "name": "1号機", **station}]}
        ],
    }


def _body(revision: int, *lines: dict[str, Any]) -> dict[str, Any]:
    return {"revision": revision, "definition": {"lines": list(lines)}}


@pytest.fixture
def as_workspace() -> Iterator[Any]:
    def _set(workspace_id: UUID | None) -> None:
        app.dependency_overrides[get_current_workspace_id] = lambda: workspace_id

    yield _set
    app.dependency_overrides.pop(get_current_workspace_id, None)


async def _make_workspace_with_sensor() -> tuple[UUID, str]:
    async with AsyncSession(engine, expire_on_commit=False) as session:
        user = User(email=f"{uuid4()}@example.com", password_hash="x")
        session.add(user)
        await session.flush()
        workspace = Workspace(name="テスト用", owner_id=user.id)
        session.add(workspace)
        await session.flush()
        sensor = Sensor(workspace_id=workspace.id, name="a", ingest_key=str(uuid4()), unit="個")
        session.add(sensor)
        await session.commit()
        return workspace.id, str(sensor.id)


@pytest.mark.asyncio
async def test_empty_then_save_and_update(client: httpx.AsyncClient) -> None:
    empty = (await client.get("/api/lines")).json()
    assert empty == {"revision": 0, "definition": {"lines": [], "shifts": []}}

    saved = await client.put("/api/lines", json=_body(0, _line(perSignal=4)))
    assert saved.status_code == 200
    assert saved.json()["revision"] == 1
    line = (await client.get("/api/lines")).json()["definition"]["lines"][0]
    # 省いた項目は初期値
    assert (line["tolerancePercent"], line["stopSeconds"], line["offlineSeconds"]) == (10, 30, 30)
    assert line["stages"][0]["stations"][0]["perSignal"] == 4

    updated = await client.put("/api/lines", json=_body(1))
    assert updated.json()["revision"] == 2
    assert (await client.get("/api/lines")).json()["definition"]["lines"] == []


@pytest.mark.asyncio
@pytest.mark.parametrize("stale", [0, 5])
async def test_stale_revision_is_rejected(client: httpx.AsyncClient, stale: int) -> None:
    await client.put("/api/lines", json=_body(0, _line()))
    response = await client.put("/api/lines", json=_body(stale))
    assert response.status_code == 409
    assert len((await client.get("/api/lines")).json()["definition"]["lines"]) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "lines",
    [
        [{**_line(), "id": f"l{i}"} for i in range(21)],
        [_line(), _line()],
        [{**_line(), "stages": []}],
        [{**_line(), "stages": [_line()["stages"][0]] * 21}],
        [{**_line(), "baseSeconds": 0}],
        [{**_line(), "name": ""}],
        [_line(perSignal=0)],
        [{**_line(), "name": "a\u0000b"}],
    ],
)
async def test_limits(client: httpx.AsyncClient, lines: list[dict[str, Any]]) -> None:
    assert (await client.put("/api/lines", json=_body(0, *lines))).status_code == 422


@pytest.mark.asyncio
async def test_huge_revision_is_rejected(client: httpx.AsyncClient) -> None:
    assert (await client.put("/api/lines", json=_body(2**40))).status_code == 422


@pytest.mark.asyncio
async def test_nine_stations_are_rejected(client: httpx.AsyncClient) -> None:
    line = _line()
    line["stages"][0]["stations"] *= 9
    assert (await client.put("/api/lines", json=_body(0, line))).status_code == 422


@pytest.mark.asyncio
async def test_deleted_sensor_id_can_stay(client: httpx.AsyncClient) -> None:
    response = await client.put("/api/lines", json=_body(0, _line(countSensorId=str(uuid4()))))
    assert response.status_code == 200


@pytest.mark.asyncio
async def test_workspaces_are_separated(client: httpx.AsyncClient, as_workspace: Any) -> None:
    ws_a, sensor_a = await _make_workspace_with_sensor()
    ws_b, _ = await _make_workspace_with_sensor()

    as_workspace(ws_a)
    assert (await client.put("/api/lines", json=_body(0, _line(countSensorId=sensor_a)))).is_success

    as_workspace(ws_b)
    assert (await client.get("/api/lines")).json()["revision"] == 0
    # 他のワークスペースのセンサーは指せない
    response = await client.put("/api/lines", json=_body(0, _line(countSensorId=sensor_a)))
    assert response.status_code == 404
    assert (await client.put("/api/lines", json=_body(0, _line()))).is_success

    as_workspace(ws_a)
    lines = (await client.get("/api/lines")).json()["definition"]["lines"]
    assert lines[0]["stages"][0]["stations"][0]["countSensorId"] == sensor_a


def _shift(start: str, end: str, breaks: list[dict[str, str]] | None = None) -> dict[str, object]:
    return {"name": "直", "start": start, "end": end, "breaks": breaks or []}


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("shifts", "status_code"),
    [
        # 日をまたぐ直と休憩。前の直の終了と次の開始が同じなのは、重なりではない
        (
            [
                _shift("06:00", "22:00"),
                _shift("22:00", "06:00", [{"start": "23:50", "end": "00:20"}]),
            ],
            200,
        ),
        ([_shift("22:00", "06:00"), _shift("05:00", "09:00")], 422),
        # 開始と終了が同じ直は 24 時間
        ([_shift("00:00", "00:00"), _shift("12:00", "13:00")], 422),
        ([_shift("08:00", "17:00", [{"start": "12:00", "end": "12:00"}])], 422),
    ],
)
async def test_shifts(
    client: httpx.AsyncClient, shifts: list[dict[str, object]], status_code: int
) -> None:
    body = {"revision": 0, "definition": {"lines": [], "shifts": shifts}}
    assert (await client.put("/api/lines", json=body)).status_code == status_code
