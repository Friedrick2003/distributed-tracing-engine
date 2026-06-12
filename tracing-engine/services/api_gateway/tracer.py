"""
Minimal OpenTelemetry-compatible tracing library (no OTel SDK).

Exposes:
    Tracer.start_span(name, context=None, attributes=None) -> Span
    Span.set_attribute(key, value)
    Span.record_exception(error)
    Span.add_log(message)
    Span.end()
    propagate.inject(carrier, context)
    propagate.extract(carrier) -> Optional[SpanContext]

Header propagation uses W3C TraceContext:
    traceparent: 00-{trace_id}-{span_id}-01
plus explicit custom headers for readability:
    X-Trace-ID, X-Span-ID, X-Parent-Span-ID
"""

from __future__ import annotations

import asyncio
import time
import uuid
from dataclasses import dataclass, field
from typing import Dict, List, Literal, Optional

import httpx
from pydantic import BaseModel, Field


# --------------------------------------------------------------------------- #
# Span data model (wire format sent to the Trace Collector)
# --------------------------------------------------------------------------- #
class SpanModel(BaseModel):
    trace_id: str
    span_id: str
    parent_span_id: Optional[str] = None
    service_name: str
    operation_name: str
    start_time: float  # Unix ms
    end_time: float  # Unix ms
    duration_ms: float
    status: Literal["OK", "ERROR"]
    tags: Dict[str, str] = Field(default_factory=dict)
    logs: List[str] = Field(default_factory=list)


# --------------------------------------------------------------------------- #
# Span context (immutable identifiers travelling across process boundaries)
# --------------------------------------------------------------------------- #
@dataclass
class SpanContext:
    trace_id: str
    span_id: str
    parent_span_id: Optional[str] = None


def _new_trace_id() -> str:
    """32-hex-char trace id derived from a UUID4 (W3C compatible)."""
    return uuid.uuid4().hex


def _new_span_id() -> str:
    """16-hex-char span id (W3C compatible)."""
    return uuid.uuid4().hex[:16]


def _now_ms() -> float:
    return time.time() * 1000.0


# --------------------------------------------------------------------------- #
# Span
# --------------------------------------------------------------------------- #
class Span:
    """A single timed operation within a trace."""

    def __init__(
        self,
        tracer: "Tracer",
        operation_name: str,
        context: SpanContext,
        attributes: Optional[Dict[str, str]] = None,
    ) -> None:
        self._tracer = tracer
        self.operation_name = operation_name
        self.context = context
        self.start_time: float = _now_ms()
        self.end_time: Optional[float] = None
        self.status: Literal["OK", "ERROR"] = "OK"
        self.tags: Dict[str, str] = dict(attributes or {})
        self.logs: List[str] = []
        self._ended = False
        self.add_log(f"span started: {operation_name}")

    # -- OTel-compatible API ------------------------------------------------ #
    def set_attribute(self, key: str, value) -> "Span":
        self.tags[key] = str(value)
        return self

    def set_status(self, status: Literal["OK", "ERROR"]) -> "Span":
        self.status = status
        return self

    def record_exception(self, error: BaseException) -> "Span":
        self.status = "ERROR"
        self.tags["error"] = "true"
        self.tags["error.type"] = type(error).__name__
        self.tags["error.message"] = str(error)
        self.add_log(f"exception recorded: {type(error).__name__}: {error}")
        return self

    def add_log(self, message: str) -> "Span":
        ts = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime())
        ms = int(_now_ms() % 1000)
        self.logs.append(f"[{ts}.{ms:03d}Z] {message}")
        return self

    # alias matching OTel's add_event
    add_event = add_log

    def end(self) -> None:
        if self._ended:
            return
        self._ended = True
        self.end_time = _now_ms()
        self.add_log(f"span ended: {self.operation_name} ({self.status})")
        self._tracer._export(self.to_model())

    def to_model(self) -> SpanModel:
        end = self.end_time if self.end_time is not None else _now_ms()
        return SpanModel(
            trace_id=self.context.trace_id,
            span_id=self.context.span_id,
            parent_span_id=self.context.parent_span_id,
            service_name=self._tracer.service_name,
            operation_name=self.operation_name,
            start_time=self.start_time,
            end_time=end,
            duration_ms=round(end - self.start_time, 3),
            status=self.status,
            tags=self.tags,
            logs=self.logs,
        )


# --------------------------------------------------------------------------- #
# Tracer
# --------------------------------------------------------------------------- #
class Tracer:
    """Creates spans and exports them asynchronously to the Trace Collector."""

    def __init__(self, service_name: str, collector_url: str) -> None:
        self.service_name = service_name
        self.collector_url = collector_url.rstrip("/")
        self._client: Optional[httpx.AsyncClient] = None
        self._pending: set = set()

    def start_span(
        self,
        name: str,
        context: Optional[SpanContext] = None,
        attributes: Optional[Dict[str, str]] = None,
    ) -> Span:
        """
        Start a span.

        - If `context` is None, a brand new trace is started (root span).
        - If `context` is provided (extracted from incoming headers), a child
          span is created: same trace_id, new span_id, parent = remote span_id.
        """
        if context is None:
            span_ctx = SpanContext(
                trace_id=_new_trace_id(),
                span_id=_new_span_id(),
                parent_span_id=None,
            )
        else:
            span_ctx = SpanContext(
                trace_id=context.trace_id,
                span_id=_new_span_id(),
                parent_span_id=context.span_id,
            )
        return Span(self, name, span_ctx, attributes)

    # -- export -------------------------------------------------------------- #
    async def _post(self, payload: dict) -> None:
        try:
            if self._client is None:
                self._client = httpx.AsyncClient(timeout=5.0)
            await self._client.post(f"{self.collector_url}/span", json=payload)
        except Exception as exc:  # never let telemetry break the app
            print(f"[tracer:{self.service_name}] failed to export span: {exc}")

    def _export(self, model: SpanModel) -> None:
        payload = model.model_dump()
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            asyncio.run(self._post(payload))
            return
        task = loop.create_task(self._post(payload))
        # keep a strong reference until done
        self._pending.add(task)
        task.add_done_callback(self._pending.discard)

    async def shutdown(self) -> None:
        if self._pending:
            await asyncio.gather(*list(self._pending), return_exceptions=True)
        if self._client is not None:
            await self._client.aclose()


# --------------------------------------------------------------------------- #
# Propagation (W3C TraceContext + explicit X- headers)
# --------------------------------------------------------------------------- #
class _Propagator:
    TRACEPARENT = "traceparent"
    H_TRACE = "X-Trace-ID"
    H_SPAN = "X-Span-ID"
    H_PARENT = "X-Parent-Span-ID"

    def inject(self, carrier: Dict[str, str], context: SpanContext) -> Dict[str, str]:
        """Write trace context into an outgoing header dict (carrier)."""
        carrier[self.TRACEPARENT] = f"00-{context.trace_id}-{context.span_id}-01"
        carrier[self.H_TRACE] = context.trace_id
        carrier[self.H_SPAN] = context.span_id
        if context.parent_span_id:
            carrier[self.H_PARENT] = context.parent_span_id
        return carrier

    def extract(self, carrier) -> Optional[SpanContext]:
        """Read trace context from incoming headers (case-insensitive)."""
        get = self._getter(carrier)

        traceparent = get(self.TRACEPARENT)
        if traceparent:
            parts = traceparent.strip().split("-")
            if len(parts) == 4 and parts[0] == "00":
                return SpanContext(
                    trace_id=parts[1],
                    span_id=parts[2],
                    parent_span_id=get(self.H_PARENT) or None,
                )

        trace_id = get(self.H_TRACE)
        span_id = get(self.H_SPAN)
        if trace_id and span_id:
            return SpanContext(
                trace_id=trace_id,
                span_id=span_id,
                parent_span_id=get(self.H_PARENT) or None,
            )
        return None

    @staticmethod
    def _getter(carrier):
        # Works for plain dicts and Starlette/HTTPX header objects.
        def get(key: str) -> Optional[str]:
            if hasattr(carrier, "get"):
                return carrier.get(key) or carrier.get(key.lower())
            return None

        return get


propagate = _Propagator()
