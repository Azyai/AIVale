"""Run the isolated MCP egress boundary acceptance, with frozen local inputs.

One unauthenticated HTTPS HEAD to example.com is included. Other destinations
are controlled local fixtures; no model provider or customer service is called.
Test sources and generated evidence remain ignored and are required locally.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import uuid

REPO = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(REPO / '.agents/agent-platform/delivery'))
from gate import mcp_egress_log_result, stop_process


def source_inputs() -> dict:
    names = subprocess.check_output(['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '*.go', 'go.mod', 'go.sum'], cwd=REPO).decode().rstrip('\0').split('\0')
    paths = {REPO / name for name in names if name}
    paths.update(REPO / name for name in (
        'service/agentmcp/outbound/transport_test.go',
        '.agents/agent-platform/network/egress.py',
        '.agents/agent-platform/delivery/gate.py',
        '.agents/agent-platform/contracts/v1/mcp-egress-policy.schema.json',
        '.agents/agent-platform/contracts/v1/mcp-egress-policy.examples.json',
    ))
    result = {}
    for path in sorted(paths):
        if not path.is_file():
            raise ValueError('A required local egress source or contract is missing.')
        with path.open('rb') as stream:
            result[path.relative_to(REPO).as_posix()] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, help='New directory inside ignored .local-tests/agent-platform/delivery/.')
    args = parser.parse_args()
    summary = dict(task='P04-T03', status='incomplete', real_provider_requests=0)
    owned = None
    try:
        if not shutil.which('go'):
            raise ValueError('Go is required.')
        required = REPO / 'service/agentmcp/outbound/transport_test.go'
        if not required.is_file() or subprocess.run(['git', 'check-ignore', '-q', '--', str(required.relative_to(REPO))], cwd=REPO, check=False).returncode != 0:
            raise ValueError('The ignored local MCP egress tests are required; a fresh clone does not ship them.')
        allowed = REPO / '.local-tests/agent-platform/delivery'
        requested = args.output or allowed / ('mcp-egress-' + datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S-') + uuid.uuid4().hex[:6])
        requested = requested if requested.is_absolute() else REPO / requested
        for component in (requested, *requested.parents):
            if component.is_symlink() or getattr(component, 'is_junction', lambda: False)():
                raise ValueError('Output must not traverse links or junctions.')
            if component == REPO:
                break
        output = requested.resolve()
        if output == allowed or not output.is_relative_to(allowed) or output.exists():
            raise ValueError('Output must be new and inside the ignored delivery directory.')
        if subprocess.run(['git', 'check-ignore', '-q', '--', str(output.relative_to(REPO) / 'egress-result.json')], cwd=REPO, check=False).returncode != 0:
            raise ValueError('Output must be ignored by Git.')
        inputs = source_inputs()
        fingerprint = hashlib.sha256(json.dumps(inputs, sort_keys=True).encode()).hexdigest()
        output.mkdir(parents=True)
        owned = output
        temporary = output / 'build-temp'
        temporary.mkdir()
        environment = os.environ.copy()
        environment.update(GOWORK='off', GOMAXPROCS='2', GOFLAGS='-p=2 -mod=readonly -buildvcs=false')
        environment.setdefault('GOCACHE', str(REPO / '.local-tests/agent-platform/worker-lease/go-cache'))
        for name in ('TEMP', 'TMP', 'GOTMPDIR'):
            environment[name] = str(temporary)
        argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=120s', './service/agentmcp/outbound', '-run', '^TestMCPEgressBoundary$']
        summary.update(output=str(output), source_fingerprint=fingerprint, command=argv)
        (output / 'inputs.json').write_text(json.dumps(dict(sha256=fingerprint, files=inputs), indent=2) + '\n', encoding='utf-8')
        print(json.dumps(dict(status='running', output=str(output))), flush=True)
        with (output / 'go-test.stdout.log').open('wb') as stdout, (output / 'go-test.stderr.log').open('wb') as stderr:
            process = subprocess.Popen(argv, cwd=REPO, env=environment, stdout=stdout, stderr=stderr,
                                       start_new_session=os.name != 'nt', creationflags=subprocess.CREATE_NEW_PROCESS_GROUP if os.name == 'nt' else 0)
            try:
                summary['exit_code'] = process.wait(timeout=150)
            except (subprocess.TimeoutExpired, KeyboardInterrupt):
                summary['owned_process_stopped'] = stop_process(process)
                raise
        if summary['exit_code'] != 0:
            summary['status'] = 'failed'
            raise ValueError('The real egress boundary tests did not pass; inspect ignored logs.')
        actual = mcp_egress_log_result(output / 'go-test.stdout.log')
        if source_inputs() != inputs:
            raise ValueError('Production, contract or test sources changed during acceptance.')
        summary.update(status='passed', frozen_inputs_unchanged=True, tests=actual['tests'], evidence=actual['evidence'], owned_process_stopped=True)
    except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError, KeyboardInterrupt) as error:
        summary['reason'] = str(error) or type(error).__name__
    finally:
        if owned is not None:
            (owned / 'egress-result.json').write_text(json.dumps(summary, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({key: summary.get(key) for key in ('status', 'output', 'reason', 'tests')}, ensure_ascii=False), flush=True)
    return {'passed': 0, 'failed': 1, 'incomplete': 2}[summary['status']]


if __name__ == '__main__':
    raise SystemExit(main())
