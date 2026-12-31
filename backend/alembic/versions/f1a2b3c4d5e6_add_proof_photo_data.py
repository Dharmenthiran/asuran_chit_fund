"""add proof_photo_data to payments, collection_payments, pre_deposits

Revision ID: f1a2b3c4d5e6
Revises: e9f0a1b2c345
Create Date: 2026-12-31 19:12:00.000000

"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = 'f1a2b3c4d5e6'
down_revision = 'e9f0a1b2c345'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('payments') as batch_op:
        batch_op.add_column(sa.Column('proof_photo_data', sa.Text(), nullable=True))

    with op.batch_alter_table('collection_payments') as batch_op:
        batch_op.add_column(sa.Column('proof_photo_data', sa.Text(), nullable=True))

    with op.batch_alter_table('pre_deposits') as batch_op:
        batch_op.add_column(sa.Column('proof_photo_data', sa.Text(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('pre_deposits') as batch_op:
        batch_op.drop_column('proof_photo_data')

    with op.batch_alter_table('collection_payments') as batch_op:
        batch_op.drop_column('proof_photo_data')

    with op.batch_alter_table('payments') as batch_op:
        batch_op.drop_column('proof_photo_data')
