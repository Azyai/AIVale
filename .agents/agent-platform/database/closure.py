"""Reproduce the single-Agent closure using isolated local providers and databases.

Requires the ignored local acceptance sources. Never calls a real provider,
changes application switches, or reuses a database/report from an earlier run.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import uuid

import matrix
from gate import database_result


def closure_inputs(repo: Path) -> dict[str, str]:
    names = subprocess.check_output(
        ['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '*.go', 'go.mod', 'go.sum'],
        cwd=repo,
    ).decode().rstrip('\0').split('\0')
    paths = {repo / name for name in names if name}
    for folder in ('model', 'router', 'service/agent'):
        paths.update((repo / folder).rglob('*_test.go'))
    paths.update(repo / name for name in (
        '.agents/agent-platform/database/closure.py',
        '.agents/agent-platform/database/matrix.py',
        '.agents/agent-platform/delivery/gate.py',
        '.agents/agent-platform/mysql/environment.ps1',
        '.agents/agent-platform/postgres/environment.ps1',
    ))
    result = {}
    for path in sorted(paths):
        if not path.is_file():
            raise ValueError('A required closure input is missing: ' + str(path.relative_to(repo)))
        with path.open('rb') as stream:
            result[path.relative_to(repo).as_posix()] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--engine', choices=('sqlite', 'mysql', 'postgresql', 'all'), default='sqlite')
    parser.add_argument('--output', type=Path, help='New directory inside ignored .local-tests/agent-platform/delivery/.')
    args = parser.parse_args()
    repo = matrix.REPO
    allowed = repo / '.local-tests/agent-platform/delivery'
    requested = args.output or allowed / ('run-closure-' + datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S-') + uuid.uuid4().hex[:8])
    requested = requested if requested.is_absolute() else repo / requested
    summary = {'task': 'P03-T09', 'status': 'incomplete', 'local_fake_upstream': True, 'real_provider_acceptance': False,
               'minimum_supported_engine_versions_certified': False, 'engines': []}
    output = None
    try:
        for component in (requested, *requested.parents):
            if component.is_symlink() or getattr(component, 'is_junction', lambda: False)():
                raise ValueError('Closure output must not traverse links or junctions.')
            if component == repo:
                break
        resolved = requested.resolve()
        if resolved == allowed or not resolved.is_relative_to(allowed) or resolved.exists():
            raise ValueError('Closure output must be a new directory in ignored delivery storage.')
        if subprocess.run(['git', 'check-ignore', '-q', '--', str(resolved.relative_to(repo) / 'closure-summary.json')], cwd=repo, check=False).returncode != 0:
            raise ValueError('Closure output must be ignored by Git.')
        required = ('router/agent_run_closure_test.go', 'router/agent_run_database_test.go',
                    'router/agent_model_broker_database_test.go', 'router/agent_run_ledger_database_test.go',
                    'router/agent_run_worker_database_test.go')
        if any(not (repo / name).is_file() for name in required):
            raise ValueError('Local closure cases and shared fixtures are required; a fresh clone does not ship them.')
        frozen = closure_inputs(repo)
        fingerprint = hashlib.sha256(json.dumps(frozen, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
        resolved.mkdir(parents=True)
        output = resolved
        (output / 'inputs.json').write_text(json.dumps({'sha256': fingerprint, 'files': frozen}, indent=2) + '\n', encoding='utf-8')
        temporary = output / 'build-temp'
        temporary.mkdir()
        for key in ('TEMP', 'TMP', 'GOTMPDIR'):
            os.environ[key] = str(temporary)
        os.environ['GOWORK'] = 'off'
        os.environ.setdefault('GOCACHE', str(repo / '.local-tests/agent-platform/go-cache'))
        os.environ.setdefault('GOMAXPROCS', '2')
        os.environ.setdefault('GOFLAGS', '-p=2 -mod=readonly -buildvcs=false')
        summary.update(source_fingerprint=fingerprint, output=str(output))
        print(json.dumps(dict(status='running', output=str(output), source_fingerprint=fingerprint)), flush=True)
        engines = ('sqlite', 'mysql', 'postgresql') if args.engine == 'all' else (args.engine,)
        for engine in engines:
            if closure_inputs(repo) != frozen:
                raise ValueError('Closure inputs changed; engines cannot be combined across source versions.')
            report = matrix.execute(engine, output / engine, run_closure=True)
            item = {key: report.get(key) for key in ('engine', 'status', 'run_id', 'reason', 'cleanup')}
            summary['engines'].append(item)
            if report['status'] != 'passed':
                summary['status'] = report['status']
                raise ValueError('The isolated engine did not pass: ' + engine)
            flags = dict.fromkeys(('access', 'read', 'write', 'members', 'grants', 'governance', 'definitions', 'config_validation', 'run_closure'), True)
            actual = database_result(output / engine / 'result.json', engine, **flags)
            stages = [value for key, value in actual.items() if key == 'tests' or key.endswith('_tests')]
            if len(stages) != 10 or any(value['failed'] or value['skipped'] for value in stages):
                raise ValueError('Closure requires exactly ten executed stages without failures or skips.')
            item.update(version=actual['evidence']['version'], stages=len(stages),
                        top_level_passed=sum(value['top_level_passed'] for value in stages),
                        passed_events=sum(value['passed_events'] for value in stages),
                        closure=actual['run_closure_evidence'], raw_receipts_revalidated=True)
            print(json.dumps({key: item[key] for key in ('engine', 'status', 'version', 'stages', 'passed_events')}), flush=True)
        if closure_inputs(repo) != frozen:
            raise ValueError('Closure inputs changed during verification.')
        summary.update(status='passed', frozen_inputs_unchanged=True, three_engine_matrix=args.engine == 'all')
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError, KeyboardInterrupt) as error:
        # Revalidation failures must not inherit a prior engine's green status.
        if summary['status'] == 'passed':
            summary['status'] = 'incomplete'
        summary['reason'] = str(error) or type(error).__name__
    finally:
        if output is not None:
            (output / 'closure-summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({key: summary.get(key) for key in ('status', 'output', 'source_fingerprint', 'three_engine_matrix', 'reason')}, ensure_ascii=False), flush=True)
    return {'passed': 0, 'failed': 1, 'incomplete': 2}[summary['status']]


if __name__ == '__main__':
    raise SystemExit(main())
