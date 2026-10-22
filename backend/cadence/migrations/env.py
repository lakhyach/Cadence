"""Alembic environment for Cadence.

Reads DATABASE_URL from the process environment (exactly like the app's
config), and binds the migration context to the SQLAlchemy metadata declared
in backend/cadence/models.py so --autogenerate produces real diffs.
"""
from __future__ import annotations

import os
import sys

from alembic import context
from sqlalchemy import engine_from_config, pool

# Make the repository root importable when alembic is invoked from there.
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..")))

from backend.cadence.database import Base  # noqa: E402
from backend.cadence import models  # noqa: F401,E402  (registers tables on Base)

config = context.config

url = os.getenv("DATABASE_URL")
if not url:
    raise SystemExit(
        "DATABASE_URL is not set. Local dev/test use create_all(); "
        "point DATABASE_URL at the database you intend to migrate."
    )
# Percent-escapes in a SQLAlchemy URL would collide with configparser interpolation.
config.set_main_option("sqlalchemy.url", url.replace("%", "%%"))

target_metadata = Base.metadata


def run_migrations_offline() -> None:
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        compare_type=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
            # SQLite cannot ALTER most things in place; render CREATE TABLE
            # batches so autogenerate remains usable in local dev too.
            render_as_batch=connection.dialect.name == "sqlite",
        )
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
