"""Trace Collector — ingests spans, stores them in PostgreSQL, serves queries."""

from contextlib import asynccontextmanager
from typing import List, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

import db
from models import ServiceEdge, ServiceGraph, ServiceNode, Span, TraceSummary

HEATMAP_BUCKETS = [
    ("0-50ms", 0, 50),
    ("50-100ms", 50, 100),
    ("100-200ms", 100, 200),
    ("200-500ms", 200, 500),
    ("500ms+", 500, None),
]


@asynccontextmanager
async def lifespan(app: FastAPI):
    await db.connect()
    yield
    await db.close()


app = FastAPI(title="Trace Collector", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
async def health():
    return {"status": "ok", "service": "collector"}


# --------------------------------------------------------------------------- #
# Ingest
# --------------------------------------------------------------------------- #
@app.post("/span", status_code=201)
async def ingest_span(span: Span):
    try:
        await db.pool().execute(
            """
            INSERT INTO spans
                (trace_id, span_id, parent_span_id, service_name, operation_name,
                 start_time, end_time, duration_ms, status, tags, logs)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
            ON CONFLICT (span_id) DO NOTHING
            """,
            span.trace_id,
            span.span_id,
            span.parent_span_id,
            span.service_name,
            span.operation_name,
            int(span.start_time),
            int(span.end_time),
            span.duration_ms,
            span.status,
            span.tags,
            span.logs,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"failed to store span: {exc}")
    return {"accepted": True, "span_id": span.span_id}


# --------------------------------------------------------------------------- #
# Queries
# --------------------------------------------------------------------------- #
def _row_to_span(row) -> Span:
    return Span(
        trace_id=row["trace_id"],
        span_id=row["span_id"],
        parent_span_id=row["parent_span_id"],
        service_name=row["service_name"],
        operation_name=row["operation_name"],
        start_time=row["start_time"],
        end_time=row["end_time"],
        duration_ms=row["duration_ms"],
        status=row["status"],
        tags=row["tags"] or {},
        logs=row["logs"] or [],
    )


@app.get("/trace/{trace_id}", response_model=List[Span])
async def get_trace(trace_id: str):
    rows = await db.pool().fetch(
        "SELECT * FROM spans WHERE trace_id = $1 ORDER BY start_time ASC", trace_id
    )
    if not rows:
        raise HTTPException(status_code=404, detail="trace not found")
    return [_row_to_span(r) for r in rows]


@app.get("/traces", response_model=List[TraceSummary])
async def list_traces(
    status: Optional[str] = Query(None, pattern="^(OK|ERROR)$"),
    service: Optional[str] = None,
    search: Optional[str] = None,
    limit: int = Query(50, ge=1, le=200),
):
    """
    Latest traces (default 50), aggregated from spans.
    Filters: ?status=ERROR, ?service=payment-service, ?search={trace_id}.
    """
    conditions, params = [], []

    if search:
        params.append(search)
        conditions.append(f"t.trace_id = ${len(params)}")
    if status:
        params.append(status)
        conditions.append(
            f"(CASE WHEN t.error_spans > 0 THEN 'ERROR' ELSE 'OK' END) = ${len(params)}"
        )
    if service:
        params.append(service)
        conditions.append(f"${len(params)} = ANY(t.services)")

    where = ("WHERE " + " AND ".join(conditions)) if conditions else ""
    params.append(limit)

    query = f"""
        WITH t AS (
            SELECT
                trace_id,
                COUNT(*)                                   AS span_count,
                MIN(start_time)                            AS trace_start,
                MAX(end_time) - MIN(start_time)            AS duration_ms,
                COUNT(*) FILTER (WHERE status = 'ERROR')   AS error_spans,
                ARRAY_AGG(DISTINCT service_name)           AS services
            FROM spans
            GROUP BY trace_id
        ),
        roots AS (
            SELECT DISTINCT ON (trace_id)
                trace_id, service_name AS root_service, operation_name AS root_operation
            FROM spans
            WHERE parent_span_id IS NULL
            ORDER BY trace_id, start_time ASC
        )
        SELECT
            t.trace_id,
            COALESCE(r.root_service, t.services[1])   AS root_service,
            COALESCE(r.root_operation, 'unknown')     AS root_operation,
            t.span_count,
            t.duration_ms,
            CASE WHEN t.error_spans > 0 THEN 'ERROR' ELSE 'OK' END AS status,
            t.trace_start                             AS start_time,
            t.services
        FROM t
        LEFT JOIN roots r USING (trace_id)
        {where}
        ORDER BY t.trace_start DESC
        LIMIT ${len(params)}
    """
    rows = await db.pool().fetch(query, *params)
    return [
        TraceSummary(
            trace_id=r["trace_id"],
            root_service=r["root_service"],
            root_operation=r["root_operation"],
            span_count=r["span_count"],
            duration_ms=float(r["duration_ms"]),
            status=r["status"],
            start_time=float(r["start_time"]),
            services=list(r["services"]),
        )
        for r in rows
    ]


@app.get("/services", response_model=ServiceGraph)
async def get_services():
    """Unique services plus parent→child call relationships with stats."""
    node_rows = await db.pool().fetch(
        """
        SELECT
            service_name,
            COUNT(*)                                  AS span_count,
            AVG(duration_ms)                          AS avg_latency,
            COUNT(*) FILTER (WHERE status = 'ERROR')::float / COUNT(*) AS error_rate
        FROM spans
        GROUP BY service_name
        ORDER BY service_name
        """
    )
    edge_rows = await db.pool().fetch(
        """
        SELECT
            parent.service_name AS source,
            child.service_name  AS target,
            COUNT(*)            AS call_count,
            AVG(child.duration_ms) AS avg_latency,
            COUNT(*) FILTER (WHERE child.status = 'ERROR')::float / COUNT(*) AS error_rate
        FROM spans child
        JOIN spans parent ON child.parent_span_id = parent.span_id
        WHERE parent.service_name <> child.service_name
        GROUP BY parent.service_name, child.service_name
        ORDER BY source, target
        """
    )
    return ServiceGraph(
        nodes=[
            ServiceNode(
                name=r["service_name"],
                span_count=r["span_count"],
                avg_latency_ms=round(float(r["avg_latency"] or 0), 2),
                error_rate=round(float(r["error_rate"] or 0), 4),
            )
            for r in node_rows
        ],
        edges=[
            ServiceEdge(
                source=r["source"],
                target=r["target"],
                call_count=r["call_count"],
                avg_latency_ms=round(float(r["avg_latency"] or 0), 2),
                error_rate=round(float(r["error_rate"] or 0), 4),
            )
            for r in edge_rows
        ],
    )


@app.get("/heatmap")
async def get_heatmap(service: Optional[str] = None):
    """Span duration distribution across fixed latency buckets."""
    where = "WHERE service_name = $1" if service else ""
    params = [service] if service else []
    rows = await db.pool().fetch(
        f"""
        SELECT
            CASE
                WHEN duration_ms < 50  THEN '0-50ms'
                WHEN duration_ms < 100 THEN '50-100ms'
                WHEN duration_ms < 200 THEN '100-200ms'
                WHEN duration_ms < 500 THEN '200-500ms'
                ELSE '500ms+'
            END AS bucket,
            COUNT(*) AS n
        FROM spans
        {where}
        GROUP BY bucket
        """,
        *params,
    )
    counts = {r["bucket"]: r["n"] for r in rows}
    return {label: counts.get(label, 0) for label, _, _ in HEATMAP_BUCKETS}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8003)
