"""ラインモニターのライン定義の保存先（line_configs）を足す

self-hosted は 1 行（workspace_id NULL）、SaaS はワークスペースごとに 1 行。定義は JSON で持つ。
既存の表とデータは変えない。【downgrade】表を消す（ラインの定義は失われる）。

Revision ID: q7f8a9b0c1d2
Revises: p6e7f8a9b0c1
Create Date: 2026-12-24 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import sqlmodel
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'q7f8a9b0c1d2'
down_revision: Union[str, None] = 'p6e7f8a9b0c1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'line_configs',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column(
            'workspace_id', sa.Uuid(), sa.ForeignKey('workspaces.id', ondelete='CASCADE')
        ),
        sa.Column('definition', postgresql.JSONB(), nullable=False),
        sa.Column('revision', sa.Integer(), nullable=False),
        sa.Column('updated_at', sqlmodel.sql.sqltypes.UTCDateTime(), nullable=False),
    )
    op.create_index(
        'uq_line_configs_workspace',
        'line_configs',
        ['workspace_id'],
        unique=True,
        postgresql_nulls_not_distinct=True,
    )


def downgrade() -> None:
    op.drop_table('line_configs')
