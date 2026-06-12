"""Payment Service — simulates payment processing; randomly fails 20% of requests."""

import asyncio
import os
import random
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from tracer import Tracer, propagate

SERVICE_NAME = "payment-service"
COLLECTOR_URL = os.getenv("COLLECTOR_URL", "http://localhost:8003")
FAILURE_RATE = float(os.getenv("FAILURE_RATE", "0.2"))

tracer = Tracer(SERVICE_NAME, COLLECTOR_URL)


@asynccontextmanager
async def lifespan(app: FastAPI):
    yield
    await tracer.shutdown()


app = FastAPI(title="Payment Service", lifespan=lifespan)


@app.get("/health")
async def health():
    return {"status": "ok", "service": SERVICE_NAME}


class PaymentDeclinedError(Exception):
    pass


@app.post("/charge")
async def charge(request: Request):
    body = {}
    try:
        body = await request.json()
    except Exception:
        pass

    # Child span: parent is the Order Service's span.
    parent_ctx = propagate.extract(request.headers)
    span = tracer.start_span(
        "charge_payment",
        context=parent_ctx,
        attributes={
            "http.method": "POST",
            "http.route": "/charge",
            "component": "payment",
            "payment.provider": "mockpay",
        },
    )

    order_id = body.get("order_id", "unknown")
    amount = body.get("amount", 0)
    span.set_attribute("order.id", str(order_id))
    span.set_attribute("payment.amount", str(amount))

    # Simulate payment processing: 100–300 ms
    work_ms = random.uniform(100, 300)
    span.add_log(f"contacting payment provider (simulated {work_ms:.0f}ms)")
    await asyncio.sleep(work_ms / 1000.0)

    try:
        if random.random() < FAILURE_RATE:
            raise PaymentDeclinedError(
                f"card declined for order {order_id} (insufficient funds)"
            )

        txn_id = f"txn-{uuid.uuid4().hex[:12]}"
        span.set_attribute("payment.transaction_id", txn_id)
        span.set_attribute("http.status_code", "200")
        span.add_log(f"payment captured: {txn_id}")
        payload = {"status": "CAPTURED", "transaction_id": txn_id, "amount": amount}
        status_code = 200
    except PaymentDeclinedError as exc:
        span.record_exception(exc)
        span.set_attribute("http.status_code", "500")
        payload = {"status": "DECLINED", "error": str(exc)}
        status_code = 500
    finally:
        span.end()

    return JSONResponse(content=payload, status_code=status_code)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8002)
