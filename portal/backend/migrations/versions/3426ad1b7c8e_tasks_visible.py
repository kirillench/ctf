"""Allow organizers to pause task access independently of the clock."""
from alembic import op
import sqlalchemy as sa

revision = "3426ad1b7c8e"
down_revision = "1ae7816bc2da"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("event_schedule", sa.Column("tasks_visible", sa.Boolean(),
                                               nullable=False, server_default=sa.true()))


def downgrade():
    op.drop_column("event_schedule", "tasks_visible")
