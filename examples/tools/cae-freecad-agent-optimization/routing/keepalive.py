# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""Keeps a streamed model call open while the router holds its answer back.

    uv run --with aiohttp python routing/keepalive.py [--host 127.0.0.1] [--port 4001] [--upstream http://127.0.0.1:4000]

Escalation and the advisor gate buffer the efficient model's whole turn until a judge has ruled
on it, so no byte reaches the agent for as long as that turn takes. Harbor's egress proxy closes
a connection that is idle for about 15 s, which cut every such call. This relay sits between the
agent and switchyard-server: it answers a streamed chat completion at once, writes a
server-sent-events comment (which OpenAI clients ignore) every few seconds until the router's
first byte arrives, then passes the stream through unchanged. Everything else is forwarded as is.
On native Linux Docker, containers reach the host at the bridge address, not at loopback: start
the relay with --host 0.0.0.0 (or the bridge address).

The status line is sent before the router answers, so a router error cannot be an HTTP status any
more: it is passed on as an `error` event in the stream, which the OpenAI client raises as an
APIError with no status and the router's status as `code` in its body. The harness
(harness/agent.py, transient) retries it like a gateway blip, except a 4xx that would fail again.
"""
import argparse
import asyncio
import json

import aiohttp
from aiohttp import web

BEAT_S = 5.0
HOP = {'connection', 'keep-alive', 'transfer-encoding', 'content-length', 'host', 'content-encoding'}


async def beating(task: asyncio.Future, out: web.StreamResponse):
    """The task's result, with a comment written to the agent every BEAT_S until it is there."""
    while not task.done():
        await asyncio.wait({task}, timeout=BEAT_S)
        if not task.done():
            await out.write(b': waiting for the router\n\n')
    return task.result()


def forwardable(headers) -> dict:
    return {k: v for k, v in headers.items() if k.lower() not in HOP}


async def relay(request: web.Request) -> web.StreamResponse:
    body = await request.read()
    url = request.app['upstream'] + request.path_qs
    session: aiohttp.ClientSession = request.app['session']
    try:
        streamed = request.method == 'POST' and json.loads(body or b'{}').get('stream') is True
    except ValueError:
        streamed = False
    if not streamed:
        async with session.request(request.method, url, data=body, headers=forwardable(request.headers)) as up:
            return web.Response(status=up.status, body=await up.read(), headers=forwardable(up.headers))

    out = web.StreamResponse(headers={'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache'})
    await out.prepare(request)
    call = asyncio.ensure_future(session.post(url, data=body, headers=forwardable(request.headers)))
    try:
        async with await beating(call, out) as up:
            if up.status != 200:
                text = (await up.text())[:2000]
                event = {'error': {'message': f'router answered {up.status}: {text}', 'type': 'router_error',
                                   'code': up.status}}
                await out.write(f'data: {json.dumps(event)}\n\n'.encode())
            else:
                chunks = up.content.iter_any()  # headers can come long before the first byte of the body
                call = asyncio.ensure_future(anext(chunks, b''))
                first = await beating(call, out)
                if first:
                    await out.write(first)
                async for chunk in chunks:
                    await out.write(chunk)
    except (ConnectionResetError, asyncio.CancelledError):  # first: aiohttp's reset error is a ClientError too
        call.cancel()  # the agent went away: stop the router's work too
        raise
    except (aiohttp.ClientError, asyncio.TimeoutError) as error:
        event = {'error': {'message': f'router unreachable: {error!r}', 'type': 'router_error'}}
        await out.write(f'data: {json.dumps(event)}\n\n'.encode())
    await out.write_eof()
    return out


async def start(app: web.Application) -> None:
    app['session'] = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=None))


async def stop(app: web.Application) -> None:
    await app['session'].close()


if __name__ == '__main__':
    args = argparse.ArgumentParser()
    args.add_argument('--host', default='127.0.0.1')
    args.add_argument('--port', type=int, default=4001)
    args.add_argument('--upstream', default='http://127.0.0.1:4000')
    opts = args.parse_args()
    app = web.Application(client_max_size=256 * 2**20)
    app['upstream'] = opts.upstream.rstrip('/')
    app.on_startup.append(start)
    app.on_cleanup.append(stop)
    app.router.add_route('*', '/{path:.*}', relay)
    web.run_app(app, host=opts.host, port=opts.port, print=None)
