"""Verify personal ownership and durable workflows on isolated real databases.

Local acceptance sources are required. This utility never reads application
DSNs, invokes an external provider, or changes deployed feature switches.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import uuid

import matrix
from closure import closure_inputs
from gate import go_test_summary


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--engine', choices=('sqlite', 'mysql', 'postgresql', 'all'), default='mysql')
    args = parser.parse_args()
    repo = matrix.REPO
    output = repo / '.local-tests/agent-platform/delivery' / ('studio-' + datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S-') + uuid.uuid4().hex[:8])
    output.mkdir(parents=True, exist_ok=False)
    temporary = output / 'build-temp'
    temporary.mkdir()
    for name in ('TEMP', 'TMP', 'GOTMPDIR'):
        os.environ[name] = str(temporary)
    os.environ.update(GOWORK='off', GOMAXPROCS='2', GOFLAGS='-p=2 -mod=readonly -buildvcs=false', GOCACHE=str(repo / '.local-tests/agent-platform/worker-lease/go-cache'))
    frozen = closure_inputs(repo)
    frozen['.agents/agent-platform/database/studio.py'] = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
    (output / 'inputs.json').write_text(json.dumps(frozen, indent=2) + '\n', encoding='utf-8')
    summary = {'status': 'incomplete', 'local_provider': True, 'real_provider_acceptance': False, 'minimum_engine_versions_certified': False, 'engines': []}
    print(json.dumps({'status': 'running', 'output': str(output)}), flush=True)
    try:
        for engine in (('sqlite', 'mysql', 'postgresql') if args.engine == 'all' else (args.engine,)):
            current = closure_inputs(repo)
            current['.agents/agent-platform/database/studio.py'] = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
            if current != frozen:
                raise ValueError('Acceptance inputs changed; do not combine different source versions.')
            report = matrix.execute(engine, output / engine, studio=True)
            item = {key: report.get(key) for key in ('engine', 'status', 'run_id', 'cleanup', 'reason')}
            summary['engines'].append(item)
            if report['status'] != 'passed':
                raise ValueError('Studio matrix did not pass: ' + engine)
            actual = go_test_summary(output / engine / 'studio-go-test.stdout.log', 'TestAgentStudioDatabaseMatrix', 'AGENT_STUDIO_DATABASE_RESULT ')
            if actual['evidence'] != report['studio_evidence'] or actual['tests'] != report['studio_tests']:
                raise ValueError('Raw Studio evidence does not match the completed report.')
            item.update(version=actual['evidence']['version'], evidence=actual['evidence'], tests=actual['tests'])
            print(json.dumps({'engine': engine, 'status': 'passed', 'version': item['version']}), flush=True)
        current = closure_inputs(repo)
        current['.agents/agent-platform/database/studio.py'] = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
        if current != frozen:
            raise ValueError('Acceptance inputs changed during verification.')
        summary.update(status='passed', three_engine_matrix=args.engine == 'all', frozen_inputs_unchanged=True)
    except (OSError, ValueError, KeyError, TypeError, KeyboardInterrupt) as error:
        summary.update(status='failed', reason=str(error))
    (output / 'summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'status': summary['status'], 'output': str(output), 'reason': summary.get('reason')}), flush=True)
    return 0 if summary['status'] == 'passed' else 1


if __name__ == '__main__':
    raise SystemExit(main())
