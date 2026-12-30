"""add_payment_signatures

Revision ID: 9c4d2f8a1e77
Revises: 2511da857c88
Create Date: 2026-12-30 17:02:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '9c4d2f8a1e77'
down_revision: Union[str, None] = '2511da857c88'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('payments', sa.Column('received_by', sa.String(length=120), nullable=True))
    op.add_column('payments', sa.Column('signature_data', sa.Text(), nullable=True))
    op.add_column('collection_payments', sa.Column('received_by', sa.String(length=120), nullable=True))
    op.add_column('collection_payments', sa.Column('signature_data', sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column('collection_payments', 'signature_data')
    op.drop_column('collection_payments', 'received_by')
    op.drop_column('payments', 'signature_data')
    op.drop_column('payments', 'received_by')

