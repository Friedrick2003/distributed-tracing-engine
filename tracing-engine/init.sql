-- PostgreSQL init script: creates the spans table and indexes.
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
