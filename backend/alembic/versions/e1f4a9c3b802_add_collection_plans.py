"""add_collection_plans

Revision ID: e1f4a9c3b802
Revises: 9c4d2f8a1e77
Create Date: 2026-12-31 09:28:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'e1f4a9c3b802'
down_revision: Union[str, None] = '9c4d2f8a1e77'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'collection_plans',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('collection_member_id', sa.Integer(), nullable=False),
        sa.Column('total_cash_given', sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column('collection_plan', sa.String(length=20), nullable=False),
        sa.Column('installment_amount', sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column('start_date', sa.Date(), nullable=False),
        sa.Column('notes', sa.Text(), nullable=True),
        sa.Column('status', sa.String(length=20), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint('total_cash_given > 0', name='ck_col_plans_total_cash'),
        sa.CheckConstraint('installment_amount > 0', name='ck_col_plans_installment'),
        sa.CheckConstraint("collection_plan IN ('DAILY', 'WEEKLY', 'MONTHLY')", name='ck_col_plans_type'),
        sa.CheckConstraint("status IN ('ACTIVE', 'COMPLETED')", name='ck_col_plans_status'),
        sa.ForeignKeyConstraint(['collection_member_id'], ['collection_members.id'], ondelete='RESTRICT'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_collection_plans_collection_member_id', 'collection_plans', ['collection_member_id'])
    with op.batch_alter_table('collection_payments') as batch_op:
        batch_op.add_column(sa.Column('collection_plan_id', sa.Integer(), nullable=True))
    op.create_index('ix_collection_payments_collection_plan_id', 'collection_payments', ['collection_plan_id'])


def downgrade() -> None:
    op.drop_index('ix_collection_payments_collection_plan_id', table_name='collection_payments')
    with op.batch_alter_table('collection_payments') as batch_op:
        batch_op.drop_column('collection_plan_id')
    op.drop_index('ix_collection_plans_collection_member_id', table_name='collection_plans')
    op.drop_table('collection_plans')
