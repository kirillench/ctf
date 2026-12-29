"""Index the current consent lookup without blocking participant writes."""
from alembic import op

revision = "291c3567f3b2"
down_revision = "f82c63102a17"
branch_labels = None
depends_on = None

INDEX = "ix_consents_account_document_version"


def upgrade():
    with op.get_context().autocommit_block():
        op.create_index(INDEX, "consents", ["account_id", "document", "version"],
                        postgresql_concurrently=True)


def downgrade():
    with op.get_context().autocommit_block():
        op.drop_index(INDEX, table_name="consents", postgresql_concurrently=True)
