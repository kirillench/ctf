"""Teams with five unique seats and competition scoring settings."""
from alembic import op
import sqlalchemy as sa

revision = "1ae7816bc2da"
down_revision = "291c3567f3b2"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("portal_teams",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("name", sa.String(40), nullable=False),
        sa.Column("name_key", sa.String(128), unique=True, nullable=False),
        sa.Column("invite", sa.String(48), unique=True, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.create_table("team_members",
        sa.Column("participant_id", sa.Integer, sa.ForeignKey("participants.id"), primary_key=True),
        sa.Column("team_id", sa.Integer, sa.ForeignKey("portal_teams.id", ondelete="CASCADE"), nullable=False),
        sa.Column("slot", sa.Integer, nullable=False),
        sa.Column("joined_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("slot BETWEEN 1 AND 5", name="team_slot_range"),
        sa.UniqueConstraint("team_id", "slot", name="team_slot_unique"))
    op.create_table("point_rules",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=False),
        sa.Column("mixed", sa.Boolean, nullable=False, server_default=sa.true()),
        *[sa.Column(key, sa.Integer, nullable=False) for key in ("multiplier", "first", "second", "third")])
    op.execute("INSERT INTO point_rules (id,multiplier,first,second,third) VALUES (1,5,10,5,3)")


def downgrade():
    op.drop_table("team_members")
    op.drop_table("portal_teams")
    op.drop_table("point_rules")
