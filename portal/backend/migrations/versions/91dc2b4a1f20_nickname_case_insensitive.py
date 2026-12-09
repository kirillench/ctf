"""Enforce the existing case-insensitive nickname rule during concurrent saves."""
from alembic import op
import sqlalchemy as sa

revision = "91dc2b4a1f20"
down_revision = "696444a57cc4"
branch_labels = None
depends_on = None


def upgrade():
    op.create_index("ix_participants_nickname_lower", "participants", [sa.text("lower(nickname)")], unique=True)


def downgrade():
    op.drop_index("ix_participants_nickname_lower", table_name="participants")
