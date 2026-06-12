"""Pydantic models for the Trace Collector API."""

from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, Field


class Span(BaseModel):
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


class TraceSummary(BaseModel):
    trace_id: str
    root_service: str
    root_operation: str
    span_count: int
    duration_ms: float
    status: Literal["OK", "ERROR"]
    start_time: float
    services: List[str]


class ServiceEdge(BaseModel):
    source: str
    target: str
    call_count: int
    avg_latency_ms: float
    error_rate: float  # 0..1


class ServiceNode(BaseModel):
    name: str
    span_count: int
    avg_latency_ms: float
    error_rate: float  # 0..1


class ServiceGraph(BaseModel):
    nodes: List[ServiceNode]
    edges: List[ServiceEdge]
