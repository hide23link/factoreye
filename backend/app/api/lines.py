"""ラインモニターのライン定義の取得と保存。

定義は、ワークスペースごとに 1 つの JSON（直と、ラインの一覧）。まとめて読み、まとめて保存する。

【呼ばれ方】画面が呼ぶ。
- GET /api/lines → {"definition": {"lines": [...], "shifts": []}, "revision": 3}（未保存は 0）
- PUT /api/lines  本文: {"definition": {...}, "revision": 3} → 保存後の内容（revision は 4）
  読んだあとに別の画面が保存していたら 409（読み直してから、直してもらう）。
【引数】session と workspace_id（SaaS はログイン中の利用者のワークスペース。self-hosted は None）は
FastAPI が Depends で自動で渡す。
"""
from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlmodel import col, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.api.deps import get_current_workspace_id
from app.db.models import LineConfig, Sensor
from app.db.session import get_session
from app.schemas import LineConfigRead, LineConfigUpdate, LineDocument

router = APIRouter(prefix="/api/lines", tags=["lines"])

_CONFLICT = HTTPException(
    status_code=status.HTTP_409_CONFLICT, detail="line config was changed by another screen"
)


async def _find(session: AsyncSession, workspace_id: UUID | None) -> LineConfig | None:
    # == None は SQL の IS NULL になる（self-hosted の行）
    query = select(LineConfig).where(col(LineConfig.workspace_id) == workspace_id)
    return (await session.exec(query)).first()


async def _check_sensors(
    session: AsyncSession, document: LineDocument, workspace_id: UUID | None
) -> None:
    """他のワークスペースのセンサーは 404。消したセンサーの ID は、そのまま保存できる。"""
    ids = document.sensor_ids()
    if workspace_id is None or not ids:
        return
    query = select(col(Sensor.id)).where(
        col(Sensor.id).in_(ids), col(Sensor.workspace_id) != workspace_id
    )
    if (await session.exec(query)).first() is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="sensor not found")


async def _insert(session: AsyncSession, row: LineConfig) -> None:
    session.add(row)
    try:
        await session.commit()
    except IntegrityError:
        # 同時に最初の保存をした
        await session.rollback()
        raise _CONFLICT from None


@router.get("", response_model=LineConfigRead)
async def get_line_config(
    session: Annotated[AsyncSession, Depends(get_session)],
    workspace_id: Annotated[UUID | None, Depends(get_current_workspace_id)],
) -> LineConfigRead:
    row = await _find(session, workspace_id)
    if row is None:
        return LineConfigRead(definition=LineDocument(), revision=0)
    return LineConfigRead(
        definition=LineDocument.model_validate(row.definition), revision=row.revision
    )


@router.put("", response_model=LineConfigRead)
async def update_line_config(
    payload: LineConfigUpdate,
    session: Annotated[AsyncSession, Depends(get_session)],
    workspace_id: Annotated[UUID | None, Depends(get_current_workspace_id)],
) -> LineConfigRead:
    await _check_sensors(session, payload.definition, workspace_id)
    definition = payload.definition.model_dump(mode="json", by_alias=True)
    revision = payload.revision + 1
    if payload.revision == 0:
        await _insert(
            session, LineConfig(workspace_id=workspace_id, definition=definition)
        )
    else:
        # 読んだ番号のときだけ書き換える（確かめてから書くまでの間に、割り込まれないように 1 文で）
        result = await session.execute(
            update(LineConfig)
            .where(
                col(LineConfig.workspace_id) == workspace_id,
                col(LineConfig.revision) == payload.revision,
            )
            .values(
                definition=definition,
                revision=revision,
                updated_at=datetime.now(UTC),
            )
        )
        if result.rowcount != 1:  # type: ignore[attr-defined]
            raise _CONFLICT
        await session.commit()
    return LineConfigRead(definition=payload.definition, revision=revision)
