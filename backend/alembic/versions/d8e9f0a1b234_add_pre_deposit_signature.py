"""add signature_data to pre_deposits

Revision ID: d8e9f0a1b234
Revises: c7d8e9f0a123
Create Date: 2026-12-31 19:00:00.000000

"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = 'd8e9f0a1b234'
down_revision = 'c7d8e9f0a123'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('pre_deposits') as batch_op:
        batch_op.add_column(sa.Column('signature_data', sa.Text(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('pre_deposits') as batch_op:
        batch_op.drop_column('signature_data')
