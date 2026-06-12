"""Order Service — processes orders, calls Payment Service, propagates trace."""

import asyncio
import os
import random
import uuid
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from tracer import Tracer, propagate

SERVICE_NAME = "order-service"
COLLECTOR_URL = os.getenv("COLLECTOR_URL", "http://localhost:8003")
PAYMENT_SERVICE_URL = os.getenv("PAYMENT_SERVICE_URL", "http://localhost:8002")

tracer = Tracer(SERVICE_NAME, COLLECTOR_URL)


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.http = httpx.AsyncClient(timeout=15.0)
    yield
    await app.state.http.aclose()
    await tracer.shutdown()


app = FastAPI(title="Order Service", lifespan=lifespan)


@app.get("/health")
async def health():
    return {"status": "ok", "service": SERVICE_NAME}


@app.post("/process-order")
async def process_order(request: Request):
    body = {}
    try:
        body = await request.json()
    except Exception:
        pass

    # Child span: parent is the API Gateway's span (extracted from headers).
    parent_ctx = propagate.extract(request.headers)
    span = tracer.start_span(
        "process_order",
        context=parent_ctx,
        attributes={
            "http.method": "POST",
            "http.route": "/process-order",
            "component": "order",
        },
    )

    order_id = body.get("order_id") or f"ord-{uuid.uuid4().hex[:8]}"
    amount = body.get("amount") or round(random.uniform(10, 500), 2)
    span.set_attribute("order.id", order_id)
    span.set_attribute("order.amount", str(amount))

    # Simulate order processing work: 50–150 ms
    work_ms = random.uniform(50, 150)
    span.add_log(f"validating order {order_id} (simulated {work_ms:.0f}ms)")
    await asyncio.sleep(work_ms / 1000.0)
    span.add_log("order validated, charging payment")

    headers: dict = {"Content-Type": "application/json"}
    propagate.inject(headers, span.context)

    try:
        resp = await request.app.state.http.post(
            f"{PAYMENT_SERVICE_URL}/charge",
            json={"order_id": order_id, "amount": amount},
            headers=headers,
        )
        span.set_attribute("http.status_code", str(resp.status_code))
        if resp.status_code >= 500:
            span.set_status("ERROR")
            span.set_attribute("error", "true")
            span.add_log(f"payment failed with status {resp.status_code}")
            payload = {
                "order_id": order_id,
                "amount": amount,
                "status": "FAILED",
                "payment": resp.json(),
            }
            status_code = 500
        else:
            span.add_log("payment succeeded")
            payload = {
                "order_id": order_id,
                "amount": amount,
                "status": "CONFIRMED",
                "payment": resp.json(),
            }
            status_code = 200
    except Exception as exc:
        span.record_exception(exc)
        span.set_attribute("http.status_code", "502")
        payload = {"order_id": order_id, "status": "FAILED", "detail": str(exc)}
        status_code = 502
    finally:
        span.end()

    return JSONResponse(content=payload, status_code=status_code)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8001)
