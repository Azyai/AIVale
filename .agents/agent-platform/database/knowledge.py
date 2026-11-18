"""Verify document ingestion, segmentation and retrieval on isolated real databases.

Local acceptance sources are required. This utility never reads application
DSNs, invokes an external provider, or changes deployed feature switches.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
import shutil
from pathlib import Path
import uuid

import matrix
from closure import closure_inputs
from gate import database_result, go_test_summary


def knowledge_inputs(repo: Path) -> dict[str, str]:
    result = closure_inputs(repo)
    paths = {Path(__file__)}
    for folder in ('service/agentknowledge', 'repository/agentknowledge', 'service/agentworkflow'):
        paths.update((repo / folder).rglob('*_test.go'))
    for pattern in ('knowledge.*.json', 'workflows.*.json'):
        paths.update((repo / '.agents/agent-platform/contracts/v1').glob(pattern))
    for path in paths:
        result[path.relative_to(repo).as_posix()] = hashlib.sha256(path.read_bytes()).hexdigest()
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--engine', choices=('sqlite', 'mysql', 'postgresql', 'all'), default='mysql')
    args = parser.parse_args()
    repo = matrix.REPO
    output = repo / '.local-tests/agent-platform/delivery' / ('knowledge-' + datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S-') + uuid.uuid4().hex[:8])
    output.mkdir(parents=True, exist_ok=False)
    temporary = output / 'build-temp'
    temporary.mkdir()
    for name in ('TEMP', 'TMP', 'GOTMPDIR'):
        os.environ[name] = str(temporary)
    os.environ.update(GOWORK='off', GOMAXPROCS='2', GOFLAGS='-p=2 -mod=readonly -buildvcs=false')
    os.environ.setdefault('GOCACHE', str(repo / '.local-tests/agent-platform/worker-lease/go-cache'))
    frozen = knowledge_inputs(repo)
    frozen['.agents/agent-platform/database/knowledge.py'] = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
    (output / 'inputs.json').write_text(json.dumps(frozen, indent=2) + '\n', encoding='utf-8')
    summary = {'status': 'incomplete', 'local_only': True, 'real_provider_acceptance': False, 'minimum_engine_versions_certified': False, 'engines': []}
    print(json.dumps({'status': 'running', 'output': str(output)}), flush=True)
    try:
        for engine in (('sqlite', 'mysql', 'postgresql') if args.engine == 'all' else (args.engine,)):
            current = knowledge_inputs(repo)
            current['.agents/agent-platform/database/knowledge.py'] = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
            if current != frozen:
                raise ValueError('Acceptance inputs changed; do not combine different source versions.')
            report = matrix.execute(engine, output / engine, knowledge=True)
            item = {key: report.get(key) for key in ('engine', 'status', 'run_id', 'cleanup', 'reason')}
            summary['engines'].append(item)
            if report['status'] != 'passed':
                raise ValueError('Knowledge matrix did not pass: ' + engine)
            verified = database_result(output / engine / 'result.json', engine, **dict.fromkeys(('access', 'read', 'write', 'members', 'grants', 'governance', 'definitions', 'config_validation'), True))
            stages = [value for key, value in verified.items() if key == 'tests' or key.endswith('_tests')]
            if len(stages) != 10 or any(value['failed'] or value['skipped'] for value in stages):
                raise ValueError('Knowledge acceptance requires nine prerequisites and its own executed stage.')
            actual = knowledge_log_result(output / engine / 'knowledge-go-test.stdout.log', engine, report['run_id'], report['evidence']['version'])
            if actual['evidence'] != report['knowledge_evidence'] or actual['tests'] != report['knowledge_tests']:
                raise ValueError('Raw Knowledge evidence does not match the completed report.')
            item.update(version=actual['evidence']['version'], evidence=actual['evidence'], tests=actual['tests'], stages=len(stages), top_level_passed=sum(value['top_level_passed'] for value in stages), passed_events=sum(value['passed_events'] for value in stages), raw_receipts_revalidated=True)
            print(json.dumps({'engine': engine, 'status': 'passed', 'version': item['version']}), flush=True)
        current = knowledge_inputs(repo)
        current['.agents/agent-platform/database/knowledge.py'] = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
        if current != frozen:
            raise ValueError('Acceptance inputs changed during verification.')
        summary.update(status='passed', three_engine_matrix=args.engine == 'all', frozen_inputs_unchanged=True)
    except (OSError, ValueError, KeyError, TypeError, KeyboardInterrupt) as error:
        summary.update(status='failed', reason=str(error))
    (output / 'summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'status': summary['status'], 'output': str(output), 'reason': summary.get('reason')}), flush=True)
    return 0 if summary['status'] == 'passed' else 1


def knowledge_log_result(path: Path, engine: str, run_id: str, version: str) -> dict:
    actual = go_test_summary(path, 'TestAgentKnowledgeDatabaseMatrix', 'AGENT_KNOWLEDGE_DATABASE_RESULT ')
    evidence = actual['evidence']
    if actual['tests']['top_level_passed'] != 1 or evidence.get('engine') != engine or evidence.get('run_id') != run_id or evidence.get('version') != version or evidence.get('local_only') is not True:
        raise ValueError('Knowledge evidence must identify this exact isolated engine, run and version.')
    scenarios = evidence.get('scenarios')
    if not isinstance(scenarios, list) or [item.get('name') for item in scenarios] != ['fresh', 'upgrade']:
        raise ValueError('Knowledge evidence must cover fresh and upgrade histories.')
    flags = ('schema_migration', 'restart_preservation', 'index_verified', 'owner_isolation', 'split_modes', 'upload_idempotency', 'preview_no_writes', 'reprocess_cas', 'search_scope', 'delete_cascade', 'audit_redaction', 'strict_inputs', 'workflow_retrieval', 'derived_run_provenance')
    for item in scenarios:
        if any(item.get(key) is not True for key in flags) or type(item.get('startup_passes')) is not int or item['startup_passes'] != 3 or type(item.get('http_requests')) is not int or item['http_requests'] < 1:
            raise ValueError('Knowledge evidence is incomplete or contains invalid field types.')
    return actual


def execute_stage(env: dict, output: Path, engine: str, run_id: str, version: str) -> dict:
    argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './router', '-run', '^TestAgentKnowledgeDatabaseMatrix$']
    result = {'knowledge_go_argv': argv, 'knowledge_go_exit_code': matrix.run_logged(argv, env, output, 'knowledge-go-test', 330)}
    if result['knowledge_go_exit_code'] != 0:
        result.update(status='failed', reason='Knowledge migration and behavior acceptance failed; inspect ignored logs.')
        return result
    actual = knowledge_log_result(output / 'knowledge-go-test.stdout.log', engine, run_id, version)
    result.update(knowledge_tests=actual['tests'], knowledge_evidence=actual['evidence'])
    return result


if __name__ == '__main__':
    raise SystemExit(main())
