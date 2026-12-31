"""add pre_deposits table

Revision ID: c7d8e9f0a123
Revises: b4c7d8e9f012
Create Date: 2026-12-31 18:52:00.000000

"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = 'c7d8e9f0a123'
down_revision = 'b4c7d8e9f012'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'pre_deposits',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('receipt_number', sa.String(length=60), nullable=False),
        sa.Column('fund_id', sa.Integer(), nullable=False),
        sa.Column('member_id', sa.Integer(), nullable=False),
        sa.Column('deposit_date', sa.Date(), nullable=False),
        sa.Column('amount', sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column('payment_method', sa.String(length=30), nullable=False),
        sa.Column('notes', sa.Text(), nullable=True),
        sa.Column('created_by', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint('amount > 0', name='ck_pre_deposits_amount'),
        sa.CheckConstraint("payment_method IN ('CASH', 'BANK_TRANSFER', 'UPI', 'OTHER')", name='ck_pre_deposits_method'),
        sa.ForeignKeyConstraint(['created_by'], ['users.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['fund_id'], ['chit_funds.id'], ondelete='RESTRICT'),
        sa.ForeignKeyConstraint(['member_id'], ['members.id'], ondelete='RESTRICT'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('receipt_number'),
    )
    op.create_index('ix_pre_deposits_deposit_date', 'pre_deposits', ['deposit_date'])
    op.create_index('ix_pre_deposits_fund_id', 'pre_deposits', ['fund_id'])
    op.create_index('ix_pre_deposits_fund_member', 'pre_deposits', ['fund_id', 'member_id'])
    op.create_index('ix_pre_deposits_member_id', 'pre_deposits', ['member_id'])
    op.create_index('ix_pre_deposits_receipt_number', 'pre_deposits', ['receipt_number'], unique=True)


def downgrade() -> None:
    op.drop_index('ix_pre_deposits_receipt_number', table_name='pre_deposits')
    op.drop_index('ix_pre_deposits_member_id', table_name='pre_deposits')
    op.drop_index('ix_pre_deposits_fund_member', table_name='pre_deposits')
    op.drop_index('ix_pre_deposits_fund_id', table_name='pre_deposits')
    op.drop_index('ix_pre_deposits_deposit_date', table_name='pre_deposits')
    op.drop_table('pre_deposits')
