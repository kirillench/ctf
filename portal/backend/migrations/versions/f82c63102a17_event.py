"""Persist the competition schedule and in-portal announcements."""
from alembic import op
import sqlalchemy as sa

revision = "f82c63102a17"
down_revision = "91dc2b4a1f20"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("event_schedule",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=False),
        sa.Column("start", sa.DateTime(timezone=True)),
        sa.Column("end", sa.DateTime(timezone=True)),
        sa.Column("version", sa.Integer, nullable=False))
    op.create_table("event_bulletins",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("body", sa.Text, nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True)),
        sa.Column("version", sa.Integer, nullable=False))


def downgrade():
    op.drop_table("event_bulletins")
    op.drop_table("event_schedule")
