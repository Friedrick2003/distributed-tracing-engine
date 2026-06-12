"""PostgreSQL access layer (asyncpg) with startup retry logic."""

import asyncio
import json
import os
from typing import Optional

import asyncpg

DATABASE_URL = os.getenv(
    "DATABASE_URL", "postgresql://tracing:tracing@localhost:5432/tracing"
)

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS spans (
    id SERIAL PRIMARY KEY,
    trace_id VARCHAR(36) NOT NULL,
    span_id VARCHAR(36) UNIQUE NOT NULL,
    parent_span_id VARCHAR(36),
    service_name VARCHAR(100),
    operation_name VARCHAR(200),
    start_time BIGINT,
    end_time BIGINT,
    duration_ms FLOAT,
    status VARCHAR(10),
    tags JSONB,
    logs JSONB,
    created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_trace_id ON spans(trace_id);
CREATE INDEX IF NOT EXISTS idx_service ON spans(service_name);
CREATE INDEX IF NOT EXISTS idx_status ON spans(status);
"""

_pool: Optional[asyncpg.Pool] = None


async def _init_connection(conn: asyncpg.Connection) -> None:
    # Transparently encode/decode JSONB columns as Python objects.
    await conn.set_type_codec(
        "jsonb", encoder=json.dumps, decoder=json.loads, schema="pg_catalog"
    )


async def connect(max_retries: int = 30, delay_s: float = 2.0) -> asyncpg.Pool:
    """Create the connection pool, retrying until PostgreSQL is ready."""
    global _pool
    last_err: Optional[Exception] = None
    for attempt in range(1, max_retries + 1):
        try:
            _pool = await asyncpg.create_pool(
                DATABASE_URL, min_size=2, max_size=10, init=_init_connection
            )
            async with _pool.acquire() as conn:
                await conn.execute(SCHEMA_SQL)
            print(f"[collector] connected to PostgreSQL (attempt {attempt})")
            return _pool
        except Exception as exc:
            last_err = exc
            print(
                f"[collector] PostgreSQL not ready (attempt {attempt}/{max_retries}): {exc}"
            )
            await asyncio.sleep(delay_s)
    raise RuntimeError(f"could not connect to PostgreSQL: {last_err}")


def pool() -> asyncpg.Pool:
    if _pool is None:
        raise RuntimeError("database pool not initialised")
    return _pool


async def close() -> None:
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None
