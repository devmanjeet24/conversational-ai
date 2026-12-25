"""Adds what the old startup ALTERs left out: three foreign keys to users, and a unique index on the share links.

A chat whose owner no longer exists would make the foreign key impossible. Such a chat is kept, with its messages; only the id that
points to nobody becomes NULL. (Nobody could open it before either.) Orphans in the other two tables are not expected: there the
migration fails and everything is rolled back, so a person can look first.

Revision: 0002
After: 0001
"""
from alembic import op

revision = '0002'
down_revision = '0001'
branch_labels = None
depends_on = None

KEYS = (('conversations', 'user_id'), ('entities', 'user_id'), ('personas', 'owner_id'))


def _short_wait() -> None:
    if op.get_context().dialect.name == 'postgresql':
        op.execute("SET LOCAL lock_timeout = '5s'")  # give up instead of making a running app wait


def upgrade() -> None:
    _short_wait()
    op.execute('UPDATE conversations SET user_id = NULL WHERE user_id IS NOT NULL AND user_id NOT IN (SELECT id FROM users)')
    for table, column in KEYS:
        with op.batch_alter_table(table) as t:  # an ordinary ALTER on PostgreSQL; SQLite rebuilds the table
            t.create_foreign_key(f'{table}_{column}_fkey', 'users', [column], ['id'], ondelete='CASCADE')
    op.drop_index('ix_conversations_share_token', table_name='conversations')
    op.create_index('ix_conversations_share_token', 'conversations', ['share_token'], unique=True)


def downgrade() -> None:
    _short_wait()
    op.drop_index('ix_conversations_share_token', table_name='conversations')
    op.create_index('ix_conversations_share_token', 'conversations', ['share_token'], unique=False)
    for table, column in reversed(KEYS):
        with op.batch_alter_table(table) as t:
            t.drop_constraint(f'{table}_{column}_fkey', type_='foreignkey')
