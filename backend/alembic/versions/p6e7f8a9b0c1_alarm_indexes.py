"""アラームの一覧と評価を速くする索引を足す

アラームは監査の記録として消さずに溜まる。画面は 5 秒ごとに一覧（新しい順）を読み、評価は
1 秒ごとにセンサーごとの直近の解決時刻を読む。索引が sensor_id だけだったため、そのたびに
全件を読んで並べ替えていた（件数が増えるほど遅くなる）。

 - ix_alarms_status_triggered (status, triggered_at DESC, id DESC): 状態で絞った一覧
 - ix_alarms_triggered (triggered_at DESC, id DESC): 絞らない一覧（全体監視の記録）
 - ix_alarms_sensor_resolved (sensor_id, resolved_at): 評価の max(resolved_at)

表のデータは変えない。【downgrade】3 つの索引を消すだけ。

Revision ID: p6e7f8a9b0c1
Revises: o5d6e7f8a9b0
Create Date: 2026-11-30 11:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'p6e7f8a9b0c1'
down_revision: Union[str, None] = 'o5d6e7f8a9b0'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_index(
        'ix_alarms_status_triggered',
        'alarms',
        ['status', sa.text('triggered_at DESC'), sa.text('id DESC')],
    )
    op.create_index(
        'ix_alarms_triggered', 'alarms', [sa.text('triggered_at DESC'), sa.text('id DESC')]
    )
    op.create_index('ix_alarms_sensor_resolved', 'alarms', ['sensor_id', 'resolved_at'])


def downgrade() -> None:
    op.drop_index('ix_alarms_sensor_resolved', table_name='alarms')
    op.drop_index('ix_alarms_triggered', table_name='alarms')
    op.drop_index('ix_alarms_status_triggered', table_name='alarms')
