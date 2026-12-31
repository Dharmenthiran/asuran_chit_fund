"""add given_by and given_by_user_id to pre_deposits

Revision ID: e9f0a1b2c345
Revises: d8e9f0a1b234
Create Date: 2026-12-31 19:03:00.000000

"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = 'e9f0a1b2c345'
down_revision = 'd8e9f0a1b234'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('pre_deposits') as batch_op:
        batch_op.add_column(sa.Column('given_by_user_id', sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column('given_by', sa.String(length=120), nullable=True))
        batch_op.create_foreign_key(
            'fk_pre_deposits_given_by_user_id',
            'users',
            ['given_by_user_id'],
            ['id'],
            ondelete='SET NULL',
        )


def downgrade() -> None:
    with op.batch_alter_table('pre_deposits') as batch_op:
        batch_op.drop_constraint('fk_pre_deposits_given_by_user_id', type_='foreignkey')
        batch_op.drop_column('given_by')
        batch_op.drop_column('given_by_user_id')
