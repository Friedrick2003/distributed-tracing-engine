"""API Gateway — entry point. Starts the root span for every request."""

import os
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse

from tracer import Tracer, propagate

SERVICE_NAME = "api-gateway"
COLLECTOR_URL = os.getenv("COLLECTOR_URL", "http://localhost:8003")
ORDER_SERVICE_URL = os.getenv("ORDER_SERVICE_URL", "http://localhost:8001")

tracer = Tracer(SERVICE_NAME, COLLECTOR_URL)


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.http = httpx.AsyncClient(timeout=15.0)
    yield
    await app.state.http.aclose()
    await tracer.shutdown()


app = FastAPI(title="API Gateway", lifespan=lifespan)


@app.get("/health")
async def health():
    return {"status": "ok", "service": SERVICE_NAME}


@app.post("/order")
async def create_order(request: Request):
    """Receive an order request, start a root trace, forward to Order Service."""
    body = {}
    try:
        body = await request.json()
    except Exception:
        pass

    # Root span — no incoming context, so a fresh trace_id is generated.
    span = tracer.start_span(
        "POST /order",
        context=None,
        attributes={
            "http.method": "POST",
            "http.route": "/order",
            "component": "gateway",
            "client.addr": request.client.host if request.client else "unknown",
        },
    )
    span.add_log("received order request at gateway")

    headers: dict = {"Content-Type": "application/json"}
    propagate.inject(headers, span.context)

    try:
        span.add_log("forwarding request to order-service")
        resp = await request.app.state.http.post(
            f"{ORDER_SERVICE_URL}/process-order", json=body, headers=headers
        )
        span.set_attribute("http.status_code", str(resp.status_code))
        if resp.status_code >= 500:
            span.set_status("ERROR")
            span.set_attribute("error", "true")
            span.add_log(f"downstream returned {resp.status_code}")
        else:
            span.add_log("order-service responded OK")
        payload = resp.json()
        status_code = resp.status_code
    except Exception as exc:
        span.record_exception(exc)
        span.set_attribute("http.status_code", "502")
        payload = {"error": "order-service unavailable", "detail": str(exc)}
        status_code = 502
    finally:
        span.end()

    payload["trace_id"] = span.context.trace_id
    return JSONResponse(content=payload, status_code=status_code)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8000)
