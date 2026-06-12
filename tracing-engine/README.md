# 🛰️ Tracing Engine — Full-Stack Distributed Tracing System

A complete, self-contained distributed tracing system (Jaeger-style) built from scratch —
**no OpenTelemetry SDK**, just a hand-rolled OTel-compatible tracer with W3C TraceContext
propagation.

```
                                 ┌──────────────────┐
   POST /order   ┌─────────────┐ │  ┌─────────────┐ │  ┌─────────────────┐
  ──────────────▶│ API Gateway │─┼─▶│Order Service│─┼─▶│ Payment Service │
                 │   :8000     │ │  │   :8001     │ │  │     :8002       │
                 └──────┬──────┘ │  └──────┬──────┘ │  └────────┬────────┘
                        │ spans  │         │ spans  │           │ spans
                        ▼        │         ▼        │           ▼
                 ┌──────────────────────────────────────────────────────┐
                 │              Trace Collector  :8003                  │
                 └───────────────────────────┬──────────────────────────┘
                                             ▼
                 ┌──────────────┐     ┌─────────────────────────────────┐
                 │ PostgreSQL15 │◀───▶│  React Dashboard  :3000 (/api)  │
                 └──────────────┘     └─────────────────────────────────┘
```

## Quick Start

```bash
docker-compose up --build
```

Then:

| URL | What |
| --- | --- |
| http://localhost:3000 | React dashboard (Trace Explorer) |
| http://localhost:3000/graph | Service dependency graph |
| http://localhost:3000/heatmap | Latency heatmap |
| http://localhost:8000/order | API Gateway (POST) |
| http://localhost:8003/docs | Collector OpenAPI docs |

Generate traffic (1 req/s for 60 s):

```bash
pip install httpx
python load_gen.py                 # defaults: --url http://localhost:8000 --duration 60 --rps 1
python load_gen.py --rps 5 --duration 120   # heavier load
```

Each request flows Gateway → Order → Payment; the payment service **randomly fails
20%** of charges with HTTP 500, so you'll see real error traces in the UI.

## How Tracing Works

Each service embeds `tracer.py` — a minimal OpenTelemetry-compatible library:

```python
span = tracer.start_span("process_order", context=propagate.extract(request.headers))
span.set_attribute("order.id", order_id)
span.add_log("validating order")
span.record_exception(exc)     # marks status=ERROR + error tags
span.end()                     # async-exports the span to the collector

headers = {}
propagate.inject(headers, span.context)   # W3C: traceparent: 00-{trace_id}-{span_id}-01
```

- **Root span**: the API Gateway starts a fresh `trace_id` (UUID4 hex) per request.
- **Child spans**: downstream services extract context from `traceparent` /
  `X-Trace-ID`/`X-Span-ID` headers and create child spans (`parent_span_id` = caller's span).
- **Export**: spans are POSTed to the collector fire-and-forget — telemetry never
  blocks or breaks the request path.

## Collector API

| Endpoint | Description |
| --- | --- |
| `POST /span` | Ingest a single span (validated by Pydantic, stored in PostgreSQL) |
| `GET /trace/{trace_id}` | All spans of a trace, ordered by start_time |
| `GET /traces` | Latest 50 traces; filters: `?status=ERROR`, `?service=payment-service`, `?search={trace_id}` |
| `GET /services` | Service nodes + parent→child call edges with avg latency & error rate |
| `GET /heatmap` | Span counts per latency bucket; optional `?service=` filter |

## Frontend

React 18 + TypeScript + Tailwind + React Query (`@tanstack/react-query`):

- **Trace Explorer** (`/`) — live table polling `/traces` every 5 s, trace-ID search,
  service/status filters, loading skeletons.
- **Trace Detail** (`/trace/:traceId`) — pure-SVG waterfall (bars color-coded per
  service, indented by depth, hover tooltips with tags + logs) and a collapsible span tree.
- **Service Graph** (`/graph`) — d3-force directed graph; edge labels show avg latency
  and error %; nodes colored green (<5%), yellow (5–20%), red (>20%) by error rate.
- **Latency Heatmap** (`/heatmap`) — Recharts bar chart over latency buckets with a
  green→red gradient and per-service filter.

The Vite dev server proxies `/api/*` → collector, so the browser only ever talks to
port 3000.

## Running Without Docker

```bash
# 1. PostgreSQL (create db `tracing`, user `tracing`/`tracing`, run init.sql)
psql -U tracing -d tracing -f init.sql

# 2. Backend services (each in its own terminal; pip install -r requirements.txt first)
cd services/collector        && DATABASE_URL=postgresql://tracing:tracing@localhost:5432/tracing uvicorn main:app --port 8003
cd services/payment_service  && COLLECTOR_URL=http://localhost:8003 uvicorn main:app --port 8002
cd services/order_service    && COLLECTOR_URL=http://localhost:8003 PAYMENT_SERVICE_URL=http://localhost:8002 uvicorn main:app --port 8001
cd services/api_gateway      && COLLECTOR_URL=http://localhost:8003 ORDER_SERVICE_URL=http://localhost:8001 uvicorn main:app --port 8000

# 3. Frontend
cd frontend && npm install && npm run dev   # http://localhost:3000

# 4. Traffic
python load_gen.py
```

## Project Structure

```
tracing-engine/
├── services/
│   ├── api_gateway/      main.py, tracer.py, Dockerfile     # root span, /order
│   ├── order_service/    main.py, tracer.py, Dockerfile     # 50–150ms work, calls payment
│   ├── payment_service/  main.py, tracer.py, Dockerfile     # 100–300ms work, 20% failures
│   └── collector/        main.py, db.py, models.py, Dockerfile
├── frontend/
│   └── src/
│       ├── pages/        TraceExplorer, TraceDetail, Graph, Heatmap
│       ├── components/   Waterfall, SpanTree, ServiceGraph, HeatmapChart
│       └── api/          tracing.ts (React Query hooks + types)
├── docker-compose.yml
├── init.sql              # spans table + indexes (also auto-created by collector)
├── load_gen.py
└── README.md
```

## Design Notes

- **Startup resilience** — the collector retries the PostgreSQL connection (30 × 2 s)
  and creates the schema idempotently, so service start order never matters.
- **Idempotent ingest** — `ON CONFLICT (span_id) DO NOTHING` makes span delivery safe
  to retry.
- **Trace status** — a trace is `ERROR` if *any* of its spans errored (aggregated in SQL).
- **No Gantt libraries** — the waterfall is hand-built SVG with a computed time axis;
  the force graph uses raw `d3-force` simulation rendered to SVG with pointer-drag.
