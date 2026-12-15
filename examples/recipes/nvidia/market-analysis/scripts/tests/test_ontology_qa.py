#!/usr/bin/env python3
# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""Offline test of ontology_qa.py against a local fake Auto Ontology server. No network, no real token.

  python3 scripts/tests/test_ontology_qa.py

Covers the success path (multi-line SSE data included) and the cases that must be reported as blocked:
a stream cut off before the result event, an error event, and a failed status call.
"""
import csv
import json
import os
import statistics
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

TOOL = Path(__file__).resolve().parents[2] / 'skills' / 'market-analysis' / 'utilities' / 'ontology_qa.py'
DATA = TOOL.parents[1] / 'data'
ANSWER = {'sql_code': "SELECT asset_id FROM assets WHERE sector = 'Manufacturing'",
          'sql_response_from_db': [json.dumps([{'asset_id': 'STIO'}, {'asset_id': 'TISL'}])], 'response': 'ok'}
MODES = {
    'success': ['data: {"type": "progress"}\n\n',
                'data: {"type": "result",\ndata: "answer": ' + json.dumps(json.dumps(ANSWER)) + '}\n\n', 'data: [DONE]\n\n'],
    'sql-no-rows': ['data: {"type": "result",\ndata: "answer": ' + json.dumps(json.dumps({'sql_code': ANSWER['sql_code'], 'response': 'ok'})) + '}\n\n'],
    'sql-empty': ['data: {"type": "result",\ndata: "answer": ' + json.dumps(json.dumps({**ANSWER, 'sql_response_from_db': ['[]']})) + '}\n\n'],
    'sql-bad-rows': ['data: {"type": "result",\ndata: "answer": ' + json.dumps(json.dumps({**ANSWER, 'sql_response_from_db': ['not json']})) + '}\n\n'],
    'cut': ['data: {"type": "progress"}\n\n'],
    'error': ['data: {"type": "error", "message": "model timeout"}\n\n'],
}


def median_rows():
    with (DATA / 'assets.csv').open(newline='') as source:
        sectors = {row['asset_id']: row['sector'] for row in csv.DictReader(source)}
    prices = {}
    with (DATA / 'daily_prices.csv').open(newline='') as source:
        for row in csv.DictReader(source):
            if row['trading_date'] == '2026-08-31':
                prices.setdefault(sectors[row['asset_id']], []).append(float(row['close']))
    return [{'sector': sector, 'median_close_price': statistics.median(values)} for sector, values in prices.items()]


def result_event(sql, rows):
    answer = {'sql_code': sql, 'sql_response_from_db': [json.dumps(rows)], 'response': 'ok'}
    return ['data: ' + json.dumps({'type': 'result', 'answer': json.dumps(answer)}) + '\n\n']


MEDIAN_QUESTION = 'What is the median close price per sector on 2026-08-31?'
MEDIAN_SQL = "SELECT sector, median_close_price FROM results WHERE trading_date = '2026-08-31'"
MEDIAN_ROWS = median_rows()
MODES['median-correct'] = result_event(MEDIAN_SQL, MEDIAN_ROWS)
MODES['median-rounded'] = result_event("SELECT sector, ROUND(AVG(close), 4) AS median_close_price FROM ranked WHERE trading_date = '2026-08-31'", [{**row, 'median_close_price': round(row['median_close_price'], 4)} for row in MEDIAN_ROWS])
MODES['median-wrong'] = result_event(MEDIAN_SQL, [{**MEDIAN_ROWS[0], 'median_close_price': 47.65075}, *MEDIAN_ROWS[1:]])
MODES['median-wrong-date'] = result_event(MEDIAN_SQL.replace('2026-08-31', '2026-08-24'), MEDIAN_ROWS)
MODES['median-no-sql'] = result_event('', [])
MODES['median-nan'] = result_event(MEDIAN_SQL, [{**MEDIAN_ROWS[0], 'median_close_price': float('nan')}, *MEDIAN_ROWS[1:]])


class Handler(BaseHTTPRequestHandler):
    mode = 'success'

    def log_message(self, *args):
        pass

    def reply(self, code, body, kind='application/json'):
        self.send_response(code)
        self.send_header('Content-Type', kind)
        self.end_headers()
        self.wfile.write(body.encode())

    def do_GET(self):
        if self.headers.get('x-api-key') != 'fake-token' or Handler.mode == 'status-fail':
            return self.reply(500, '{}')
        self.reply(200, json.dumps({'calculated': True, 'running': False}))

    def do_POST(self):
        self.rfile.read(int(self.headers.get('Content-Length', 0)))
        if self.path.endswith('question-entity-coverage'):
            return self.reply(200, json.dumps({'data': {'coverage': 1.0}}))
        self.reply(200, ''.join(MODES[Handler.mode]), 'text/event-stream')


def run(url, question='q', output=None):
    env = {**os.environ, 'AUTO_ONTOLOGY_API_URL': url, 'AUTO_ONTOLOGY_API_TOKEN': 'fake-token'}
    args = [sys.executable, '-I', str(TOOL), '--question', question]
    if output:
        args.extend(['--output', str(output)])
    return subprocess.run(args, env=env, capture_output=True, text=True)


def main():
    server = HTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}'
    failures = []

    Handler.mode = 'success'
    result = run(url)
    shown = json.loads(result.stdout) if result.returncode == 0 else {}
    if not (shown.get('row_count') == 2 and shown.get('sql', '').startswith('SELECT') and shown.get('answered_with_sql')):
        failures.append(f'success path wrong: rc={result.returncode} {result.stdout[:200]} {result.stderr[:200]}')
    elif '```sql\n' + shown['sql'].strip() + '\n```' not in shown.get('trace_markdown', ''):
        failures.append('trace_markdown does not hold the SQL: ' + shown.get('trace_markdown', '')[:200])

    # SQL text alone is not an answer: missing or unparseable rows are not answered, a valid empty list is
    for mode, answered in (('sql-no-rows', False), ('sql-bad-rows', False), ('sql-empty', True)):
        Handler.mode = mode
        result = run(url)
        shown = json.loads(result.stdout) if result.returncode == 0 else {}
        if shown.get('answered_with_sql') is not answered or not shown.get('sql'):
            failures.append(f'{mode}: expected answered_with_sql={answered}, got {result.stdout[:200]}')
        if not answered and ('no result rows' not in shown.get('trace_markdown', '') or 'no result rows' not in shown.get('note', '').replace('SQL but ', '')):
            failures.append(f'{mode}: the trace and note must say no rows came back: {shown.get("trace_markdown", "")[:120]} / {shown.get("note")}')
        if answered and shown.get('row_count') != 0:
            failures.append(f'{mode}: an empty result must count as zero rows, got {shown.get("row_count")}')

    for mode in ('cut', 'error', 'status-fail'):
        Handler.mode = mode
        result = run(url)
        if result.returncode != 1 or 'blocked' not in result.stderr or result.stdout.strip():
            failures.append(f'{mode}: expected exit 1 with "blocked", got rc={result.returncode} {result.stdout[:100]} {result.stderr[:100]}')

    for mode in ('median-correct', 'median-rounded'):
        Handler.mode = mode
        result = run(url, MEDIAN_QUESTION)
        shown = json.loads(result.stdout) if result.returncode == 0 else {}
        if shown.get('median_close_validation', {}).get('status') != 'passed' or not shown.get('answered_with_sql'):
            failures.append(f'{mode}: expected verified answer, got {result.stdout[:200]} {result.stderr[:200]}')

    with tempfile.TemporaryDirectory() as directory:
        for mode in ('median-wrong', 'median-wrong-date', 'median-no-sql', 'median-nan'):
            Handler.mode = mode
            receipt_path = Path(directory) / f'{mode}.json'
            result = run(url, MEDIAN_QUESTION, receipt_path)
            receipt = json.loads(receipt_path.read_text()) if receipt_path.exists() else {}
            if (result.returncode != 1 or 'blocked' not in result.stderr or result.stdout.strip() or
                    receipt.get('median_close_validation', {}).get('status') != 'failed' or not receipt.get('events')):
                failures.append(f'{mode}: expected blocked answer with full receipt, got {result.stdout[:100]} {result.stderr[:200]}')

    server.shutdown()
    if failures:
        sys.exit('FAIL: ' + '; '.join(failures))
    print('ok')


if __name__ == '__main__':
    main()
