"""Verify real MCP tools/call on newly owned MySQL databases and local SDK servers.

The default is MySQL. No live/application DSN is accepted or reused. Existing
catalog/discovery receipts retain their contracts; invocation is a thirteenth
stage executed before the existing environment owner performs normal shutdown.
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
import uuid

import matrix
from closure import closure_inputs
from gate import database_result, go_test_summary

TEST = 'TestAgentMCPInvocationDatabaseMatrix'
MARKER = 'AGENT_MCP_INVOCATION_DATABASE_RESULT '
FLAGS = (
    'production_routes', 'official_sdk', 'egress_guarded', 'success_idempotency',
    'concurrent_once', 'intent_conflict', 'input_schema', 'output_schema',
    'confirmation_required', 'disabled_denied', 'cross_tenant_denied',
    'admin_history', 'tool_is_error', 'transport_unknown', 'no_http_replay',
    'result_bounded', 'secrets_redacted', 'arguments_not_persisted',
    'controlled_clock_recovery', 'revocation_prevents_egress', 'zero_model_billing',
    'schema_migration', 'restart_preservation', 'prior_rows_preserved', 'log_isolation',
    'workspace_active_limit', 'dispatch_revalidation', 'read_projection_only', 'late_success_fenced',
)
CRITICAL_FLAGS = tuple(flag for flag in FLAGS if flag not in (
    'output_schema', 'tool_is_error', 'transport_unknown', 'result_bounded',
    'controlled_clock_recovery', 'revocation_prevents_egress',
    'workspace_active_limit', 'dispatch_revalidation', 'read_projection_only', 'late_success_fenced',
))


def invocation_inputs(repo: Path) -> dict[str, str]:
    result = closure_inputs(repo)
    paths = list((repo / '.agents/agent-platform/contracts/v1').glob('mcp-*.json'))
    paths.extend(repo / name for name in (
        '.agents/agent-platform/database/invocation.py',
        'router/agent_mcp_invocation_test.go',
        '.local-tests/agent-platform/invocation/runner_test.py',
    ))
    for path in paths:
        with path.open('rb') as stream:
            result[path.relative_to(repo).as_posix()] = hashlib.file_digest(stream, 'sha256').hexdigest()
    return result


def invocation_log_result(path: Path, engine: str, run_id: str, version: str, profile: str = 'full') -> dict:
    actual = go_test_summary(path, TEST, MARKER)
    evidence = actual['evidence']
    if (actual['tests']['top_level_passed'] != 1 or evidence.get('engine') != engine
            or evidence.get('run_id') != run_id or evidence.get('version') != version
            or not isinstance(version, str) or not version.strip()
            or evidence.get('local_only') is not True or evidence.get('sdk_version') != 'v1.8.0'
            or profile not in ('critical', 'full') or evidence.get('profile') != profile):
        raise ValueError('Invocation evidence must match this isolated engine, run, version and SDK.')
    raw = path.read_bytes()
    if any(secret in raw for secret in (b'mcp-invocation-secret-', b'mcp-invocation-arguments-', b'PRIVATE KEY-----')):
        raise ValueError('Invocation logs contain secret or raw argument fixture material.')
    scenarios = evidence.get('scenarios')
    if (not isinstance(scenarios, list) or len(scenarios) != 2
            or any(not isinstance(item, dict) for item in scenarios)
            or {item.get('name') for item in scenarios} != {'fresh', 'upgrade'}):
        raise ValueError('Invocation requires fresh and upgrade histories.')
    events = [json.loads(line) for line in raw.decode('utf-8-sig').splitlines() if line.strip()]
    if any(event.get('Package') != 'github.com/QuantumNous/new-api/router' for event in events):
        raise ValueError('Invocation evidence must come from the production router package.')
    passed = {event.get('Test') for event in events if event.get('Action') == 'pass'}
    for scenario in scenarios:
        if (any(scenario.get(flag) is not True for flag in (FLAGS if profile == 'full' else CRITICAL_FLAGS))
                or scenario.get('real_process_kill') is not False
                or any(type(scenario.get(key)) is not int or scenario[key] != value
                       for key, value in (('startup_passes', 3), ('real_provider_requests', 0), ('model_calls', 0), ('duplicate_tool_calls', 0)))
                or any(type(scenario.get(key)) is not int or scenario[key] < minimum
                       for key, minimum in (('http_requests', 1), ('network_requests', 1), ('tool_calls', 8 if profile == 'full' else 2)))):
            raise ValueError('Invocation lacks executed calls, rejection, recovery, redaction or restart assertions.')
        prefix = TEST + '/' + scenario['name']
        if prefix not in passed or prefix + '/invocation' not in passed:
            raise ValueError('Invocation is missing completed scenario events.')
    return actual


def execute_stage(env: dict, output: Path, engine: str, run_id: str, version: str) -> dict:
    argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './router', '-run', '^' + TEST + '$']
    exit_code = matrix.run_logged(argv, env, output, 'mcp-invocation-go-test', 330)
    if exit_code != 0:
        return dict(status='failed', reason='The real MCP invocation stage failed; inspect ignored Go logs.',
                    mcp_invocation_go_argv=argv, mcp_invocation_go_exit_code=exit_code)
    actual = invocation_log_result(output / 'mcp-invocation-go-test.stdout.log', engine, run_id, version, env.get('TEST_AGENT_MCP_INVOCATION_PROFILE', 'full'))
    return dict(mcp_invocation_go_argv=argv, mcp_invocation_go_exit_code=exit_code,
                mcp_invocation_tests=actual['tests'], mcp_invocation_evidence=actual['evidence'])


def invocation_result(path: Path, engine: str, profile: str = 'full') -> dict:
    prerequisites = dict.fromkeys(('access', 'read', 'write', 'members', 'grants', 'governance',
                                  'definitions', 'config_validation', 'credentials', 'mcp_catalog', 'mcp_discovery'), True)
    report = database_result(path, engine, **prerequisites)
    if (report.get('mcp_invocation_requested') is not True
            or type(report.get('mcp_invocation_go_exit_code')) is not int or report['mcp_invocation_go_exit_code'] != 0):
        raise ValueError('The independent invocation stage did not complete.')
    actual = invocation_log_result(path.parent / 'mcp-invocation-go-test.stdout.log', engine, report['run_id'], report['evidence']['version'], profile)
    if report.get('mcp_invocation_tests') != actual['tests'] or report.get('mcp_invocation_evidence') != actual['evidence']:
        raise ValueError('Invocation report differs from raw completed Go events.')
    return report


def output_directory(repo: Path, requested: Path) -> Path:
    requested = requested if requested.is_absolute() else repo / requested
    for component in (requested, *requested.parents):
        if component.is_symlink() or getattr(component, 'is_junction', lambda: False)():
            raise ValueError('Invocation output must not traverse links or junctions.')
        if component == repo:
            break
    allowed = repo / '.local-tests/agent-platform/delivery'
    resolved = requested.resolve()
    if resolved == allowed or not resolved.is_relative_to(allowed) or resolved.exists():
        raise ValueError('Invocation output must be a new directory under ignored delivery storage.')
    if subprocess.run(['git', 'check-ignore', '-q', '--', str(resolved.relative_to(repo) / 'invocation-summary.json')], cwd=repo, check=False).returncode != 0:
        raise ValueError('Invocation output must be ignored by Git.')
    return resolved


def parser() -> argparse.ArgumentParser:
    result = argparse.ArgumentParser(description=__doc__)
    result.add_argument('--engine', choices=('mysql', 'sqlite', 'postgresql', 'all'), default='mysql')
    result.add_argument('--profile', choices=('critical', 'full'), default='full', help='Critical is an explicitly partial first pass, never a full receipt.')
    result.add_argument('--output', type=Path, help='New directory in ignored .local-tests/agent-platform/delivery/.')
    return result


def main(argv: list[str] | None = None) -> int:
    args = parser().parse_args(argv)
    repo, output = matrix.REPO, None
    summary = dict(status='incomplete', component='mcp-invocation', local_only=True, real_provider_acceptance=False,
                   minimum_supported_engine_versions_certified=False, real_process_kill=False, profile=args.profile, full_acceptance=False, engines=[])
    try:
        requested = args.output or repo / '.local-tests/agent-platform/delivery' / ('mcp-invocation-' + datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S-') + uuid.uuid4().hex[:8])
        resolved = output_directory(repo, requested)
        required = ('router/agent_mcp_invocation_test.go', 'router/agent_mcp_discovery_test.go',
                    'router/agent_mcp_database_test.go', 'router/agent_credential_database_test.go',
                    'router/agent_run_database_test.go', 'router/agent_model_broker_database_test.go',
                    '.local-tests/agent-platform/invocation/runner_test.py')
        if any(not (repo / name).is_file() for name in required):
            raise ValueError('Ignored invocation cases, runner tests and shared fixtures must exist locally.')
        frozen = invocation_inputs(repo)
        fingerprint = hashlib.sha256(json.dumps(frozen, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
        resolved.mkdir(parents=True)
        output = resolved
        (output / 'inputs.json').write_text(json.dumps(dict(sha256=fingerprint, files=frozen), indent=2) + '\n', encoding='utf-8')
        temporary = output / 'build-temp'
        temporary.mkdir()
        for key in ('TEMP', 'TMP', 'GOTMPDIR'):
            os.environ[key] = str(temporary)
        os.environ.update(GOWORK='off', GOFLAGS='-p=2 -mod=readonly -buildvcs=false', GOMAXPROCS='2')
        os.environ['TEST_AGENT_MCP_INVOCATION_PROFILE'] = args.profile
        os.environ.setdefault('GOCACHE', str(repo / '.local-tests/agent-platform/go-cache'))
        summary.update(output=str(output), source_fingerprint=fingerprint)
        print(json.dumps(dict(status='running', output=str(output), profile=args.profile, source_fingerprint=fingerprint)), flush=True)
        for engine in (('mysql', 'sqlite', 'postgresql') if args.engine == 'all' else (args.engine,)):
            if invocation_inputs(repo) != frozen:
                raise ValueError('Invocation inputs changed before execution.')
            report = matrix.execute(engine, output / engine, mcp_invocation=True)
            item = {key: report.get(key) for key in ('engine', 'run_id', 'status', 'reason', 'cleanup')}
            summary['engines'].append(item)
            if report['status'] != 'passed':
                summary['status'] = report['status']
                raise ValueError('The owned invocation environment did not pass: ' + engine)
            checked = invocation_result(output / engine / 'result.json', engine, args.profile)
            stages = [value for key, value in checked.items() if key == 'tests' or key.endswith('_tests')]
            if len(stages) != 13 or any(stage['failed'] or stage['skipped'] for stage in stages):
                raise ValueError('Invocation requires twelve prior stages plus its independent call stage.')
            item.update(version=checked['evidence']['version'], stages=len(stages),
                        evidence=checked['mcp_invocation_evidence'], raw_receipts_revalidated=True)
            print(json.dumps(dict(engine=engine, status='passed', stages=len(stages))), flush=True)
        if invocation_inputs(repo) != frozen:
            raise ValueError('Invocation inputs changed during acceptance.')
        summary.update(status='passed', frozen_inputs_unchanged=True, three_engine_matrix=args.engine == 'all', full_acceptance=args.profile == 'full')
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError, KeyboardInterrupt) as error:
        if summary['status'] == 'passed':
            summary['status'] = 'incomplete'
        summary['reason'] = str(error) or type(error).__name__
    finally:
        if output is not None:
            (output / 'invocation-summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({key: summary.get(key) for key in ('status', 'output', 'source_fingerprint', 'reason')}, ensure_ascii=False), flush=True)
    return {'passed': 0, 'failed': 1, 'incomplete': 2}[summary['status']]


if __name__ == '__main__':
    raise SystemExit(main())
