"""add user full_name, allowed_pages, and payment received_by_user_id

Revision ID: f2a8c1d4e503
Revises: e1f4a9c3b802
Create Date: 2026-12-31 09:35:00.000000

"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = 'f2a8c1d4e503'
down_revision = 'e1f4a9c3b802'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('users') as batch_op:
        batch_op.add_column(sa.Column('full_name', sa.String(length=160), nullable=True))
        batch_op.add_column(sa.Column('allowed_pages', sa.JSON(), nullable=True))

    with op.batch_alter_table('payments') as batch_op:
        batch_op.add_column(sa.Column('received_by_user_id', sa.Integer(), nullable=True))
        batch_op.create_foreign_key(
            'fk_payments_received_by_user_id',
            'users',
            ['received_by_user_id'],
            ['id'],
            ondelete='SET NULL',
        )

    with op.batch_alter_table('collection_payments') as batch_op:
        batch_op.add_column(sa.Column('received_by_user_id', sa.Integer(), nullable=True))
        batch_op.create_foreign_key(
            'fk_col_payments_received_by_user_id',
            'users',
            ['received_by_user_id'],
            ['id'],
            ondelete='SET NULL',
        )


def downgrade() -> None:
    with op.batch_alter_table('collection_payments') as batch_op:
        batch_op.drop_constraint('fk_col_payments_received_by_user_id', type_='foreignkey')
        batch_op.drop_column('received_by_user_id')

    with op.batch_alter_table('payments') as batch_op:
        batch_op.drop_constraint('fk_payments_received_by_user_id', type_='foreignkey')
        batch_op.drop_column('received_by_user_id')

    with op.batch_alter_table('users') as batch_op:
        batch_op.drop_column('allowed_pages')
        batch_op.drop_column('full_name')
