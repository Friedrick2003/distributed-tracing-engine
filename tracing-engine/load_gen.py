"""
Load generator: sends 1 request/second to the API Gateway for 60 seconds.

Usage:
    python load_gen.py [--url http://localhost:8000] [--duration 60] [--rps 1]
"""

import argparse
import asyncio
import random
import time

import httpx


async def send_order(client: httpx.AsyncClient, url: str, i: int) -> None:
    payload = {
        "order_id": f"load-{i:04d}",
        "amount": round(random.uniform(10, 500), 2),
        "items": random.randint(1, 5),
    }
    try:
        resp = await client.post(f"{url}/order", json=payload)
        data = resp.json()
        trace_id = data.get("trace_id", "?")
        status = data.get("status", "ERROR" if resp.status_code >= 500 else "OK")
        icon = "✅" if resp.status_code < 500 else "❌"
        print(
            f"{icon} #{i:03d}  trace_id={trace_id}  "
            f"http={resp.status_code}  status={status}"
        )
    except Exception as exc:
        print(f"💥 #{i:03d}  request failed: {exc}")


async def main() -> None:
    parser = argparse.ArgumentParser(description="Tracing-engine load generator")
    parser.add_argument("--url", default="http://localhost:8000")
    parser.add_argument("--duration", type=int, default=60, help="seconds to run")
    parser.add_argument("--rps", type=float, default=1.0, help="requests per second")
    args = parser.parse_args()

    interval = 1.0 / args.rps
    deadline = time.monotonic() + args.duration
    i = 0
    tasks = []

    print(f"→ sending {args.rps} req/s to {args.url}/order for {args.duration}s\n")
    async with httpx.AsyncClient(timeout=15.0) as client:
        while time.monotonic() < deadline:
            i += 1
            tasks.append(asyncio.create_task(send_order(client, args.url, i)))
            await asyncio.sleep(interval)
        await asyncio.gather(*tasks, return_exceptions=True)

    print(f"\ndone — sent {i} requests.")


if __name__ == "__main__":
    asyncio.run(main())
