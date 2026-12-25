"""センサー管理 API（一覧/作成/詳細/更新/削除）と測定値履歴。

SaaS（multi_tenant）では、各 API が「自分のワークスペースのセンサーだけ」を扱うように絞る。
他人のセンサーは 404 で返す（存在そのものを知らせないため）。

【呼ばれ方】画面が呼ぶ（/api/sensors）。
- GET/POST /api/sensors、GET/PUT/DELETE /api/sensors/{sensor_id}
- GET /api/sensors/latest                            → 全センサーの最新の測定値（1 件ずつ）
- GET /api/sensors/{sensor_id}/readings              → 測定値の履歴
- GET /api/sensors/{sensor_id}/readings/aggregate     → 期間の合計と件数
- GET /api/sensors/{sensor_id}/readings/downsampled   → グラフ用に間引いた値（downsample ＝ 間引き）
- GET /api/sensors/{sensor_id}/readings/gaps          → 受信の途切れだけ（受信の帯の間隔の判定）
- POST /api/sensors/readings/downsampled → 上の間引きを複数分まとめて 1 回で（最大 50 件）

【引数】session（DB との会話）と workspace_id（SaaS のとき、ログイン中の利用者のワークスペース。
self-hosted では None）は、呼び出す人が渡すものではない。FastAPI が Depends で自動で渡す。
"""
import hashlib
from collections import OrderedDict
from datetime import datetime
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import AwareDatetime
from sqlalchemy import and_, func, null, or_
from sqlalchemy.exc import IntegrityError
from sqlmodel import col, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app import ingest_cache, readings_query
from app.api.deps import get_current_workspace_id
from app.api.responses import json_array_body, json_response
from app.api.updates import apply_update
from app.bucket_series import BucketSeries, batch_result_json, series_json
from app.db.models import IngestDevice, Sensor
from app.db.session import get_session
from app.schemas import (
    DownsampledBatchItem,
    DownsampledBatchRequest,
    DownsampledBatchResponse,
    DownsampledBatchResult,
    DownsampledReadings,
    LatestReading,
    LatestReadingsResponse,
    ReadingAggregate,
    ReadingListResponse,
    ReceiptGap,
    ReceiptGaps,
    SensorCreate,
    SensorRead,
    SensorUpdate,
)

router = APIRouter(prefix="/api/sensors", tags=["sensors"])

# Free Tier（SaaS の無料枠）: 1ワークスペースあたりのセンサー上限。self-hosted は制限なし
_FREE_TIER_SENSOR_LIMIT = 10


async def _get_active_sensor(
    session: AsyncSession, sensor_id: UUID, workspace_id: UUID | None = None
) -> Sensor:
    """ID でセンサーを1件取り出す。無い・他のワークスペースのものは、どちらも 404。"""
    sensor = await session.get(Sensor, sensor_id)
    if sensor is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="sensor not found")
    # multi-tenant: ワークスペース所有確認（404で応答しリソース列挙を防ぐ）
    if workspace_id is not None and sensor.workspace_id != workspace_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="sensor not found")
    return sensor


# 完成したセンサー一覧の JSON を、版（ETag）ごとに持つ（件数の多い一覧で、変換をやり直さないため）。
# 版（件数と最終更新時刻）が変われば、キーが変わって新しく作る。古いものは件数の上限で捨てる。
_SENSOR_LIST_CACHE_SIZE = 32
_sensor_list_cache: OrderedDict[tuple[UUID | None, str], str] = OrderedDict()

# 一覧で使う列（ORM のオブジェクトを作らないため。SensorRead の項目と同じ）
_SENSOR_LIST_COLUMNS = (
    Sensor.id,
    Sensor.name,
    Sensor.ingest_key,
    Sensor.unit,
    Sensor.threshold_min_warning,
    Sensor.threshold_min_critical,
    Sensor.threshold_max_warning,
    Sensor.threshold_max_critical,
    Sensor.threshold_dead_band,
    Sensor.enabled,
    Sensor.created_at,
    Sensor.updated_at,
)


def _list_query(workspace_id: UUID | None) -> Any:
    """一覧の SELECT。self-hosted は所属する機器（id・名前・系統）も付ける。SaaS は機器を出さない。

    機器ごとのキーは self-hosted だけの機能。SaaS の応答に機器の情報を混ぜない（防御）。
    機器に所属しないセンサーも出すため、self-hosted は外部結合にする。
    並びは登録した順に固定する（指定しないと、保存したセンサーが一覧の最後へ移り、次の操作が別のセンサーに当たる）。
    """
    if workspace_id is not None:
        return (
            select(  # type: ignore[call-overload]
                *_SENSOR_LIST_COLUMNS,
                null().label("device_id"),
                null().label("device_name"),
                null().label("device_line"),
            )
            .select_from(Sensor)
            .where(Sensor.workspace_id == workspace_id)
            .order_by(col(Sensor.created_at), col(Sensor.id))
        )
    return (
        select(  # type: ignore[call-overload]
            *_SENSOR_LIST_COLUMNS,
            Sensor.device_id,
            IngestDevice.name.label("device_name"),  # type: ignore[attr-defined]
            IngestDevice.line.label("device_line"),  # type: ignore[union-attr]
        )
        .select_from(Sensor)
        .outerjoin(IngestDevice, col(Sensor.device_id) == col(IngestDevice.id))
        .order_by(col(Sensor.created_at), col(Sensor.id))
    )


async def _sensors_etag(session: AsyncSession, workspace_id: UUID | None) -> str:
    """センサー一覧の版（件数と最終更新時刻から作る）。中身を読まずに、変わったかを判定するため。

    センサーの作成・更新・削除は、件数か最終更新時刻を必ず変える。
    """
    query = select(func.count(), func.max(Sensor.updated_at))
    if workspace_id is not None:
        query = query.where(Sensor.workspace_id == workspace_id)
    count, latest = (await session.exec(query)).one()
    raw = f"{count}:{latest.isoformat() if latest else ''}"
    return '"' + hashlib.sha256(raw.encode()).hexdigest()[:32] + '"'


@router.get("", response_model=list[SensorRead])
async def list_sensors(
    request: Request,
    session: Annotated[AsyncSession, Depends(get_session)],
    workspace_id: Annotated[UUID | None, Depends(get_current_workspace_id)],
) -> Response:
    """センサーの一覧。ETag を付け、変わっていなければ 304（本体を送らない）を返す。

    画面は数秒ごとに一覧を取り直すため、変わらないときの CPU と通信を減らす。
    """
    # 版（ETag）を先に作る。読み出しは後で行うため、キャッシュの中身が版より古くなることはない
    etag = await _sensors_etag(session, workspace_id)
    # Cache-Control: no-cache は、使う前に必ず再確認させる（ETag で 304 を返せるように）
    headers = {"ETag": etag, "Cache-Control": "no-cache"}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)

    key = (workspace_id, etag)
    body = _sensor_list_cache.get(key)
    if body is None:
        query = _list_query(workspace_id)
        result = await session.exec(query)
        sensors = [SensorRead.model_validate(row) for row in result.all()]
        body = json_array_body(sensors)
        _sensor_list_cache[key] = body
        if len(_sensor_list_cache) > _SENSOR_LIST_CACHE_SIZE:
            _sensor_list_cache.popitem(last=False)
    return Response(content=body, media_type="application/json", headers=headers)


@router.post("", response_model=SensorRead, status_code=status.HTTP_201_CREATED)
async def create_sensor(
    payload: SensorCreate,
    session: Annotated[AsyncSession, Depends(get_session)],
    workspace_id: Annotated[UUID | None, Depends(get_current_workspace_id)],
) -> Sensor:
    # Free Tier 上限チェック（multi-tenant のみ）。上限に達していたら 402（支払いが必要）
    if workspace_id is not None:
        count_result = await session.exec(
            select(func.count()).where(Sensor.workspace_id == workspace_id)
        )
        if (count_result.one() or 0) >= _FREE_TIER_SENSOR_LIMIT:
            raise HTTPException(
                status_code=status.HTTP_402_PAYMENT_REQUIRED,
                detail=f"free tier limit reached ({_FREE_TIER_SENSOR_LIMIT} sensors)",
            )

    # 重複チェック: 名前はワークスペース内で一意、ingestKey は全体で一意
    # （取り込みAPIがキーだけでセンサーを特定するため）。事前に調べ、同時作成は DB の制約で弾く
    dup_query = select(Sensor.id).where(
        or_(
            _name_in_scope(workspace_id, payload.name),
            col(Sensor.ingest_key) == payload.ingest_key,
        )
    )
    if (await session.exec(dup_query)).first() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="name or ingestKey already in use"
        )

    # 利用者の入力（payload）と、所有者（workspace_id）を合わせて作る
    sensor = Sensor(workspace_id=workspace_id, **payload.model_dump())
    session.add(sensor)
    try:
        await session.commit()
    except IntegrityError as error:
        # 同時に作成された場合は DB の一意制約で弾かれる（500 にせず 409 を返す）
        await session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="name or ingestKey already in use"
        ) from error
    await session.refresh(sensor)
    return sensor


def _name_in_scope(workspace_id: UUID | None, name: str) -> Any:
    """同じワークスペース（self-hosted は NULL）の中で、同名のセンサーを表す条件。"""
    scope = (
        col(Sensor.workspace_id).is_(None)
        if workspace_id is None
        else col(Sensor.workspace_id) == workspace_id
    )
    return and_(scope, col(Sensor.name) == name)


async def _to_read(
    session: AsyncSession, sensor: Sensor, workspace_id: UUID | None
) -> SensorRead:
    """詳細・更新の応答。機器の名前も入れて、一覧と同じ形にする（SaaS は機器なし）。"""
    read = SensorRead.model_validate(sensor)
    if workspace_id is not None:
        read.device_id = None
    elif sensor.device_id is not None:
        device = await session.get(IngestDevice, sensor.device_id)
        read.device_name = device.name if device else None
        read.device_line = device.line if device else None
    return read


@router.get("/latest", response_model=LatestReadingsResponse)
async def list_latest_readings(
    session: Annotated[AsyncSession, Depends(get_session)],
    workspace_id: Annotated[UUID | None, Depends(get_current_workspace_id)],
    before: Annotated[AwareDatetime | None, Query()] = None,
) -> Response:
    """全センサーの最新の測定値を 1 件ずつ返す（まだ受信の無いセンサーは含めない）。

    before を付けると、その時刻以前でいちばん新しい 1 件にする（「1 時間前の値」を、
    全センサーまとめて 1 回で取るため。全体監視の「1 時間の変化」に使う）。
    例: GET /api/sensors/latest?before=2026-11-18T00:42:00Z

    全体監視の画面が、センサーの数だけ取りに行かずに済むようにする（数百あっても 1 回）。
    【呼ばれ方】GET /api/sensors/latest → 返事の例:
      {"readings": [{"sensorId": "...", "value": 22.4, "recordedAt": "2026-11-18T00:42:00Z",
                     "usualIntervalSeconds": 60.0}], "total": 1}
    usualIntervalSeconds は普段の送信間隔（分からないとき・before を付けたときは null）。
    センサーごとに、主キー（sensor_id, recorded_at）の索引を後ろから 1 件だけ読む（LATERAL）ので、
    測定値が何百万件あっても、センサーの数に比例する時間で済む。古い分が 1 分にまとめられていて
    生の行が無いセンサーは、まとめた行の最後の値を返す（app/readings_query.py）。
    """
    readings = await readings_query.latest_values(session, workspace_id, before)
    intervals = (
        await readings_query.recent_usual_intervals(session, workspace_id)
        if before is None
        else {}
    )
    latest = [
        LatestReading(
            **reading.model_dump(), usual_interval_seconds=intervals.get(reading.sensor_id)
        )
        for reading in readings
    ]
    return json_response(LatestReadingsResponse(readings=latest, total=len(latest)))


@router.get("/{sensor_id}", response_model=SensorRead)
async def get_sensor(
    sensor_id: UUID,
    session: Annotated[AsyncSession, Depends(get_session)],
    workspace_id: Annotated[UUID | None, Depends(get_current_workspace_id)],
) -> SensorRead:
    return await _to_read(
        session, await _get_active_sensor(session, sensor_id, workspace_id), workspace_id
    )


@router.put("/{sensor_id}", response_model=SensorRead)
async def update_sensor(
    sensor_id: UUID,
    payload: SensorUpdate,
    session: Annotated[AsyncSession, Depends(get_session)],
    workspace_id: Annotated[UUID | None, Depends(get_current_workspace_id)],
) -> SensorRead:
    """センサーの更新。送られた項目だけを変える（exclude_unset）。

    名前と受信キー（ingestKey）の変更は、重複を確かめる。
    """
    sensor = await _get_active_sensor(session, sensor_id, workspace_id)

    if payload.name is not None and payload.name != sensor.name:
        dup_query = select(Sensor.id).where(
            _name_in_scope(workspace_id, payload.name), Sensor.id != sensor_id
        )
        if (await session.exec(dup_query)).first() is not None:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="name already in use")
    if payload.ingest_key is not None and payload.ingest_key != sensor.ingest_key:
        # 受信キーは、ワークスペースをまたいで一意（取り込みがキーだけでセンサーを特定するため）
        key_query = select(Sensor.id).where(col(Sensor.ingest_key) == payload.ingest_key)
        if (await session.exec(key_query)).first() is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT, detail="ingestKey already in use"
            )

    # exclude_unset=True: 利用者が送った項目だけを使う（送っていない項目は、今の値のまま）
    apply_update(
        sensor,
        payload,
        non_nullable=frozenset(
            {"name", "ingest_key", "unit", "threshold_dead_band", "enabled"}
        ),
    )
    session.add(sensor)
    try:
        await session.commit()
    except IntegrityError as error:
        await session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="name or ingestKey already in use"
        ) from error
    await session.refresh(sensor)
    # 無効にした・所属や受信キーを変えたセンサーを、取り込みがすぐ反映できるように
    ingest_cache.clear()
    return await _to_read(session, sensor, workspace_id)


@router.delete("/{sensor_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_sensor(
    sensor_id: UUID,
    session: Annotated[AsyncSession, Depends(get_session)],
    workspace_id: Annotated[UUID | None, Depends(get_current_workspace_id)],
) -> None:
    """物理削除。測定値・アラーム履歴もCASCADEで一緒に消える（2026-10-02、運用者の明示的な
    判断）。ウィジェットは消さず、紐付け（sensor_id）だけがNULLになる。"""
    sensor = await _get_active_sensor(session, sensor_id, workspace_id)
    await session.delete(sensor)
    await session.commit()
    ingest_cache.clear()


@router.get("/{sensor_id}/readings", response_model=ReadingListResponse)
async def get_sensor_readings(
    sensor_id: UUID,
    session: Annotated[AsyncSession, Depends(get_session)],
    workspace_id: Annotated[UUID | None, Depends(get_current_workspace_id)],
    from_: AwareDatetime | None = Query(default=None, alias="from"),
    to: AwareDatetime | None = Query(default=None),
    # 上限 20000: 受信の帯（TargetStrip）が、5 秒間隔のセンサーの 24 時間分（17,280 件）を
    # 1 回で読むため
    limit: int = Query(default=1000, ge=1, le=20000),
) -> Response:
    await _get_active_sensor(session, sensor_id, workspace_id)

    # 新しい順に、limit 件まで返す（グラフ用）。期間は from / to で絞る。
    # 古い分が 1 分にまとめられているときは、生の行に続けて、まとめた行の平均で埋める
    readings = await readings_query.recent_readings(session, sensor_id, from_, to, limit)
    return json_response(ReadingListResponse(readings=readings, total=len(readings)))


@router.get("/{sensor_id}/readings/aggregate", response_model=ReadingAggregate)
async def get_sensor_readings_aggregate(
    sensor_id: UUID,
    session: Annotated[AsyncSession, Depends(get_session)],
    workspace_id: Annotated[UUID | None, Depends(get_current_workspace_id)],
    from_: AwareDatetime = Query(..., alias="from"),
    to: AwareDatetime | None = Query(default=None),
) -> ReadingAggregate:
    """指定区間のReading合計値・件数。生産数センサーの「直近1時間」「本日累計」等、
    時間/日単位の集計をフロントで生データ全件集計せずに済ませるためのエンドポイント。
    """
    await _get_active_sensor(session, sensor_id, workspace_id)

    total, count = await readings_query.sum_and_count(session, sensor_id, from_, to)
    return ReadingAggregate(sum=total, count=count)


@router.get("/{sensor_id}/readings/downsampled", response_model=DownsampledReadings)
async def get_sensor_readings_downsampled(
    sensor_id: UUID,
    session: Annotated[AsyncSession, Depends(get_session)],
    workspace_id: Annotated[UUID | None, Depends(get_current_workspace_id)],
    from_: AwareDatetime = Query(..., alias="from"),
    to: AwareDatetime = Query(...),
    buckets: int = Query(default=500, ge=1, le=1000),
) -> Response:
    """グラフ用。from〜to を buckets 区間に分け、区間ごとの最小・平均・最大・件数を返す。

    生データを返すと、長い期間では点が多すぎて重い。区間は表示の幅（ピクセル数）に合わせて
    取る想定。区間の幅は (to - from) / buckets で、区間の境界は from から等間隔。
    """
    if to <= from_:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="to must be after from"
        )
    await _get_active_sensor(session, sensor_id, workspace_id)

    series = await readings_query.downsample(session, sensor_id, from_, to, buckets)
    # モデルを経由せず JSON を直接作る（理由は app/bucket_series.py）
    return Response(content=series_json(series), media_type="application/json")


@router.get("/{sensor_id}/readings/gaps", response_model=ReceiptGaps)
async def get_sensor_receipt_gaps(
    sensor_id: UUID,
    session: Annotated[AsyncSession, Depends(get_session)],
    workspace_id: Annotated[UUID | None, Depends(get_current_workspace_id)],
    from_: AwareDatetime = Query(..., alias="from"),
    to: AwareDatetime = Query(...),
    min_gap_seconds: float = Query(..., gt=0, le=86400),
) -> Response:
    """受信の帯（間隔の判定）用。from〜to の受信の途切れだけを返す（受信の全件は返さない）。

    前の受信（範囲の始めを含む）から min_gap_seconds を超えて次の受信が無かった所が、途切れ。
    例: GET …/readings/gaps?from=…&to=…&min_gap_seconds=90
        → {"gaps": [{"start": "…T12:03:10Z", "end": "…T12:05:14Z"}],
           "lastAt": "…T21:09:59Z", "truncated": false}
    """
    if to <= from_:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="to must be after from"
        )
    await _get_active_sensor(session, sensor_id, workspace_id)

    gaps, last_at, truncated = await readings_query.receipt_gaps(
        session, sensor_id, from_, to, min_gap_seconds
    )
    return json_response(
        ReceiptGaps(
            gaps=[ReceiptGap(start=start, end=end) for start, end in gaps],
            last_at=last_at,
            truncated=truncated,
        )
    )


async def _visible_sensor_ids(
    session: AsyncSession, sensor_ids: set[UUID], workspace_id: UUID | None
) -> set[UUID]:
    """sensor_ids のうち、存在して見てよいもの（自分のワークスペースのもの）を 1 回の SQL で調べる。

    ID の列だけ読む（センサーのオブジェクトは作らない）ので、あとで commit しても期限切れの
    属性を読んで失敗することは無い。他人のものと存在しないものは、区別できない（どちらも含まれない）。
    """
    query = select(col(Sensor.id)).where(col(Sensor.id).in_(sensor_ids))
    if workspace_id is not None:
        query = query.where(col(Sensor.workspace_id) == workspace_id)
    return set((await session.exec(query)).all())


@router.post("/readings/downsampled", response_model=DownsampledBatchResponse)
async def get_sensors_readings_downsampled(
    body: DownsampledBatchRequest,
    session: Annotated[AsyncSession, Depends(get_session)],
    workspace_id: Annotated[UUID | None, Depends(get_current_workspace_id)],
) -> Response:
    """グラフ用の間引きを、複数センサー分まとめて返す（単体 API と同じ結果）。

    送るデータの例（最大 50 件。件ごとに範囲を変えてよい）:
      {"items": [{"sensorId": "…", "from": "2026-11-14T00:00:00Z",
                  "to": "2026-11-21T00:00:00Z", "buckets": 500}, …]}
    返事（items と同じ順）:
      {"results": [{"sensorId": "…", "status": 200,
                    "data": {"bucketSeconds": …, "buckets": […]}},
                   {"sensorId": "…", "status": 404, "detail": "sensor not found"}, …]}

    1 件の失敗（他人・存在しないセンサー、to が from 以前）は、その件だけ 404・400 にして、
    他の件は返す。GET の単体 API は互換のために残す。

    【読み方】同じ範囲・区間数の件は 1 組にして、複数センサーを 1 つの SQL で読む
    （readings_query.downsample_many）。範囲が違う組は、組ごとに順に読む。
    【接続】リクエスト 1 本につき DB の接続は 1 本。組は 1 つずつ順に処理する（同時に動かすと、
    接続を持ったまま別の接続を待つ形になり、プールが詰まる。_can_use_fast_path を参照）。
    """
    wanted = {item.sensor_id for item in body.items}
    visible = await _visible_sensor_ids(session, wanted, workspace_id)
    # 同じ範囲・区間数の件を 1 組にして、組ごとに 1 回（複数センサーを 1 つの SQL で）読む
    groups: dict[tuple[datetime, datetime, int], list[UUID]] = {}
    for item in body.items:
        if item.to > item.from_ and item.sensor_id in visible:
            groups.setdefault((item.from_, item.to, item.buckets), []).append(item.sensor_id)
    data: dict[tuple[datetime, datetime, int, UUID], BucketSeries] = {}
    for (from_, to, buckets), sensor_ids in groups.items():
        read = await readings_query.downsample_many(session, sensor_ids, from_, to, buckets)
        data.update({(from_, to, buckets, sid): value for sid, value in read.items()})
    results = [_result_json(item, visible, data) for item in body.items]
    # モデルを経由せず JSON を直接作る（理由は app/bucket_series.py）。OpenAPI は response_model
    body_json = '{"results":[' + ",".join(results) + "]}"
    return Response(content=body_json, media_type="application/json")


def _result_json(
    item: DownsampledBatchItem,
    visible: set[UUID],
    data: dict[tuple[datetime, datetime, int, UUID], BucketSeries],
) -> str:
    """1 件の結果の JSON。単体 API と同じ順（範囲 → センサー）で、失敗の番号を決める。"""
    sensor_id = item.sensor_id
    if item.to <= item.from_:
        failure = DownsampledBatchResult(
            sensor_id=sensor_id, status=status.HTTP_400_BAD_REQUEST, detail="to must be after from"
        )
    elif sensor_id not in visible:
        failure = DownsampledBatchResult(
            sensor_id=sensor_id, status=status.HTTP_404_NOT_FOUND, detail="sensor not found"
        )
    else:
        return batch_result_json(sensor_id, data[(item.from_, item.to, item.buckets, sensor_id)])
    return failure.model_dump_json(by_alias=True)
