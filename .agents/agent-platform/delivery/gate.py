"""Run versioned build or scoped platform delivery checks.

Results belong to ignored local storage. This tool never commits, deploys,
changes feature switches, starts database services, or certifies a release.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import signal
import subprocess
import sys
import time
import uuid


CONFIG_PATH = Path(__file__).with_name('checks.json')


def git(repo: Path, *args: str) -> bytes:
    return subprocess.check_output(
        ['git', '-C', str(repo), *args], stderr=subprocess.PIPE, timeout=30
    )


def source_path(repo: Path, value: str) -> Path:
    path = Path(value)
    if path.is_absolute() or '..' in path.parts:
        raise ValueError('Source paths must be relative to the repository.')
    resolved = (repo / path).resolve()
    if not resolved.is_relative_to(repo):
        raise ValueError('Source paths must stay inside the repository.')
    return resolved


def snapshot(repo: Path, base: str, checks: list[dict], config: dict) -> dict:
    changed = set(git(repo, 'diff', '--no-renames', '--name-only', '-z', base, '--').decode().split('\0'))
    changed.update(git(repo, 'diff', '--no-renames', '--name-only', '-z', base, 'HEAD', '--').decode().split('\0'))
    changed.update(git(repo, 'diff', '--cached', '--no-renames', '--name-only', '-z', '--').decode().split('\0'))
    untracked = set(git(repo, 'ls-files', '--others', '--exclude-standard', '-z').decode().split('\0'))
    changed.discard('')
    untracked.discard('')
    required = {item for check in checks for item in check['required_files']}
    digest = hashlib.sha256()
    digest.update(git(repo, 'rev-parse', 'HEAD'))
    digest.update(git(repo, 'diff', '--binary', '--no-ext-diff', '--no-textconv', base, '--'))
    digest.update(git(repo, 'diff', '--cached', '--binary', '--no-ext-diff', '--no-textconv', '--'))
    digest.update(json.dumps(config, sort_keys=True).encode())
    for name in sorted(required | untracked):
        path = source_path(repo, name)
        digest.update(name.encode())
        if not path.is_file():
            digest.update(b'missing')
            continue
        with path.open('rb') as source:
            for block in iter(lambda: source.read(1024 * 1024), b''):
                digest.update(block)
    return {
        'head': git(repo, 'rev-parse', 'HEAD').decode().strip(),
        'input_digest': digest.hexdigest(),
        'changed_paths': sorted(changed | untracked),
        'required_local_inputs': sorted(required),
    }


WORKSPACE_PROFILES = ('workspace', 'workspace-access', 'workspace-read', 'workspace-write', 'workspace-members', 'workspace-grants', 'workspace-grant-governance', 'agent-definition', 'run-worker', 'model-broker', 'text-runner', 'run-api')
PROFILES = ('build', 'foundation', *WORKSPACE_PROFILES)


def validate_checks(repo: Path, config: dict, profile: str, task: str = '') -> list[dict]:
    if not isinstance(config, dict) or config.get('schema_version') != 1 or profile not in PROFILES:
        raise ValueError('Unsupported configuration or profile.')
    checks = config['checks']
    ids = [check['id'] for check in checks]
    if len(ids) != len(set(ids)):
        raise ValueError('Check IDs must be unique.')
    registry = dict(zip(ids, checks))
    selection = config['profiles'][profile]
    if profile == 'agent-definition' and task == 'P02-T02':
        first_database = next((index for index, name in enumerate(selection) if registry[name]['kind'] == 'database'), len(selection))
        selection = [*selection[:first_database], 'agent-config-tests', *selection[first_database:]]
    if not selection or len(selection) != len(set(selection)):
        raise ValueError('A profile must contain unique checks.')
    selected = [registry[name] for name in selection]
    for check in selected:
        if not re.fullmatch(r'[a-z][a-z0-9-]{0,79}', check['id']):
            raise ValueError('Invalid check ID.')
        if check['kind'] not in ('command', 'go_tests', 'vitest', 'database'):
            raise ValueError('Unsupported check kind.')
        if not isinstance(check['argv'], list) or not check['argv'] or not all(isinstance(arg, str) and arg for arg in check['argv']):
            raise ValueError('Commands must be nonempty argument arrays.')
        if not 0 < check['timeout_seconds'] <= 3600:
            raise ValueError('A bounded command timeout is required.')
        if check.get('env', {}) not in ({}, {'GOWORK': 'off'}):
            raise ValueError('Only the independent-module GOWORK override is supported.')
        if not source_path(repo, check['cwd']).is_dir():
            raise ValueError('A check working directory is missing.')
        if not isinstance(check['required_files'], list):
            raise ValueError('Checks must declare their required inputs.')
        missing = [name for name in check['required_files'] if not source_path(repo, name).is_file()]
        if missing:
            raise ValueError('Missing required local inputs: ' + ', '.join(missing))
        if not shutil.which(check['argv'][0]):
            raise ValueError('Required executable unavailable: ' + check['argv'][0])
        if check['kind'] == 'go_tests' and not check.get('expected_tests'):
            raise ValueError('Go checks require explicit expected test names.')
        if check['kind'] == 'vitest' and not check.get('expected_files'):
            raise ValueError('Vitest checks require explicit expected files.')
    if profile == 'build' and any(check['kind'] != 'command' for check in selected):
        raise ValueError('Build-only profiles cannot claim local test execution.')
    if profile == 'foundation' and not any(check['kind'] in ('go_tests', 'vitest') for check in selected):
        raise ValueError('Foundation acceptance requires actual test checks.')
    if profile in WORKSPACE_PROFILES:
        engines = [check.get('engine') for check in selected if check['kind'] == 'database']
        if sorted(engines) != ['mysql', 'postgresql', 'sqlite']:
            raise ValueError('Workspace acceptance requires exactly one live check per database engine.')
        if profile in WORKSPACE_PROFILES[1:] and any(check.get('access') is not True for check in selected if check['kind'] == 'database'):
            raise ValueError('Workspace access requires the live access stage on every database engine.')
        if profile in WORKSPACE_PROFILES[2:] and any(check.get('read') is not True for check in selected if check['kind'] == 'database'):
            raise ValueError('Workspace read requires the live HTTP read stage on every database engine.')
        if profile in WORKSPACE_PROFILES[3:] and any(check.get('write') is not True for check in selected if check['kind'] == 'database'):
            raise ValueError('Workspace write requires the live lifecycle stage on every database engine.')
        if profile in WORKSPACE_PROFILES[4:] and any(check.get('members') is not True for check in selected if check['kind'] == 'database'):
            raise ValueError('Workspace members requires the live member management stage on every database engine.')
        if profile in WORKSPACE_PROFILES[5:] and any(check.get('grants') is not True for check in selected if check['kind'] == 'database'):
            raise ValueError('Workspace grants requires the live token grant stage on every database engine.')
        if profile in WORKSPACE_PROFILES[6:] and any(check.get('governance') is not True for check in selected if check['kind'] == 'database'):
            raise ValueError('Workspace grant governance requires the live renewal stage on every database engine.')
        if profile in ('agent-definition', 'run-worker', 'model-broker', 'text-runner', 'run-api') and any(check.get('definitions') is not True for check in selected if check['kind'] == 'database'):
            raise ValueError('Agent definition acceptance requires its live repository stage on every database engine.')
    if profile in ('run-worker', 'model-broker', 'text-runner', 'run-api'):
        for stage in ('config_validation', 'runs', 'run_journal', 'run_ledger', 'run_worker'):
            if any(check.get(stage) is not True for check in selected if check['kind'] == 'database'):
                raise ValueError('Run worker acceptance requires every prerequisite and worker stage on all engines.')
    if profile in ('model-broker', 'text-runner', 'run-api') and any(check.get('model_broker') is not True for check in selected if check['kind'] == 'database'):
        raise ValueError('Model broker acceptance requires its live authentication, relay and billing stage on every engine.')
    if profile in ('text-runner', 'run-api') and any(check.get('text_runner') is not True for check in selected if check['kind'] == 'database'):
        raise ValueError('Text runner acceptance requires actual worker execution and terminal persistence on every engine.')
    if profile == 'run-api' and any(check.get('run_api') is not True for check in selected if check['kind'] == 'database'):
        raise ValueError('Run API acceptance requires real admission, queries and resumable authorized streams on every engine.')
    return selected


def stop_process(process: subprocess.Popen) -> bool:
    if process.poll() is not None:
        return False
    tree_stopped = True
    if os.name == 'nt':
        cleanup = subprocess.run(
            ['taskkill', '/PID', str(process.pid), '/T', '/F'],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=15,
            check=False,
        )
        tree_stopped = cleanup.returncode == 0
    else:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    if process.poll() is None:
        process.kill()
    process.wait(timeout=15)
    return tree_stopped


def go_test_result(path: Path, expected: list[str]) -> dict:
    events = [json.loads(line) for line in path.read_text(encoding='utf-8-sig').splitlines() if line.strip()]
    if any(event.get('Action') in ('skip', 'fail') for event in events):
        raise ValueError('Go tests failed or skipped required coverage.')
    run_events = [(event.get('Package'), event['Test']) for event in events if event.get('Action') == 'run' and event.get('Test')]
    pass_events = [(event.get('Package'), event['Test']) for event in events if event.get('Action') == 'pass' and event.get('Test')]
    ran, passed = set(run_events), set(pass_events)
    packages = {event.get('Package') for event in events if event.get('Action') == 'pass' and not event.get('Test')}
    if len(ran) != len(run_events) or len(passed) != len(pass_events):
        raise ValueError('Go output contains duplicate test events.')
    if any(not package or package not in packages for package, _ in ran):
        raise ValueError('Go test packages did not finish successfully.')
    names = {name for _, name in passed if '/' not in name}
    if not ran or ran != passed or not set(expected).issubset(names):
        raise ValueError('Go output lacks the required executed and passed tests.')
    return {'top_level_passed': len(names), 'passed_events': len(passed), 'failed': 0, 'skipped': 0}


def vitest_result(path: Path, cwd: Path, expected: list[str]) -> dict:
    report = json.loads(path.read_text(encoding='utf-8-sig'))
    if report.get('success') is not True:
        raise ValueError('Vitest did not report success.')
    if any(report.get(field, 0) != 0 for field in ('numFailedTests', 'numPendingTests', 'numTodoTests')):
        raise ValueError('Vitest contains failed, skipped, or todo tests.')
    executed = set()
    assertions = 0
    for suite in report['testResults']:
        name = Path(suite['name'])
        name = name if name.is_absolute() else cwd / name
        normalized = name.resolve()
        if normalized in executed:
            raise ValueError('Vitest output contains a duplicate file result.')
        executed.add(normalized)
        cases = suite['assertionResults']
        if suite['status'] != 'passed' or not cases or any(case['status'] != 'passed' for case in cases):
            raise ValueError('A Vitest file is empty or contains non-passing assertions.')
        assertions += len(cases)
    wanted = {(cwd / name).resolve() for name in expected}
    if executed != wanted or assertions == 0 or assertions != report.get('numTotalTests') or assertions != report.get('numPassedTests'):
        raise ValueError('Vitest output does not match the declared files and test counts.')
    return {'files_passed': len(executed), 'tests_passed': assertions, 'failed': 0, 'skipped': 0}


def validate_database_evidence(evidence: dict, engine: str, run_id: str) -> None:
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not evidence.get('version'):
        raise ValueError('Database evidence does not match this engine and isolated run.')
    if evidence.get('legacy_source') != 'v1.0.0-rc.42@6370b29424168039e94d40d610191e7d2e65dbf4:minimal_projection':
        raise ValueError('Database evidence lacks the frozen released-schema projection source.')
    if evidence.get('team_fixture_source') != 'a65d1f7de:pre_batch_team_projection':
        raise ValueError('Database evidence lacks the pre-batch Team projection source.')
    scenarios = evidence.get('scenarios', [])
    if len(scenarios) != 2 or {scenario.get('name') for scenario in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Fresh and upgrade database scenarios are both required.')
    fields = (
        'main_schema_stable', 'log_schema_stable', 'main_data_stable', 'log_data_stable',
        'agent_tables_main_only', 'index_definitions_verified', 'slug_duplicate_rejected',
        'member_duplicate_rejected', 'same_name_allowed', 'cross_team_slug_allowed',
        'unknown_team_rejected', 'cross_team_read_denied', 'cross_team_member_rejected',
        'removed_team_member_rejected', 'transaction_rollback', 'pagination_scoped',
    )
    for scenario in scenarios:
        if scenario.get('startup_passes') != 3 or any(scenario.get(field) is not True for field in fields):
            raise ValueError('A database scenario lacks required executed behavior or three startup passes.')
        if scenario.get('name') == 'upgrade' and any(scenario.get(field) is not True for field in ('legacy_data_preserved', 'old_team_data_preserved')):
            raise ValueError('Upgrade did not preserve released projection and existing Team data.')
        if str(scenario.get('duplicate_error_code')) != {'mysql': '1062', 'postgresql': '23505', 'sqlite': '2067'}[engine]:
            raise ValueError('Unique-constraint rejection lacks the actual engine error code.')


def validate_workspace_access_evidence(evidence: dict, engine: str, run_id: str) -> None:
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not evidence.get('version'):
        raise ValueError('Workspace access evidence does not match this engine and isolated run.')
    scenarios = evidence.get('scenarios', [])
    if len(scenarios) != 2 or {scenario.get('name') for scenario in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Workspace access must execute on fresh and upgraded databases.')
    fields = (
        'roles_verified', 'role_scopes_verified', 'conditional_actions_denied', 'owner_inheritance',
        'cross_tenant_denied', 'workspace_isolation', 'default_role_denied', 'root_no_bypass',
        'member_blocked_denied', 'member_removed_denied', 'team_exit_denied', 'user_disabled_denied',
        'user_deleted_denied', 'role_downgrade_effective', 'session_revoked_denied',
        'session_expired_denied', 'session_version_denied', 'user_auth_version_denied',
        'archived_denied', 'suspended_restricted', 'unknown_inputs_denied', 'context_failure_denied',
        'database_failure_denied', 'safe_errors', 'fixtures_only',
        'transaction_snapshot_denied', 'prepared_base_allowed',
    )
    for scenario in scenarios:
        if scenario.get('role_action_cases') != 96 or any(scenario.get(field) is not True for field in fields):
            raise ValueError('Workspace access lacks the full role/action matrix or required revocation and isolation evidence.')


def validate_workspace_read_evidence(evidence: dict, engine: str, run_id: str) -> None:
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not evidence.get('version'):
        raise ValueError('Workspace read evidence does not match this engine and isolated run.')
    scenarios = evidence.get('scenarios', [])
    if len(scenarios) != 2 or {scenario.get('name') for scenario in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Workspace read must execute on fresh and upgraded databases.')
    fields = (
        'route_registration', 'feature_gate', 'management_session_only', 'visible_scope',
        'owner_scope', 'explicit_membership', 'scoped_count_pagination', 'literal_name_search',
        'stable_order_empty_page', 'detail_scope', 'invalid_inputs', 'live_revocation',
        'dto_boundary', 'effective_permissions', 'no_store', 'safe_errors', 'fixtures_only',
        'context_database_errors',
        'contracts_validated',
    )
    for scenario in scenarios:
        requests = scenario.get('http_requests')
        if type(requests) is not int or requests < 1 or any(scenario.get(field) is not True for field in fields):
            raise ValueError('Workspace read lacks executed HTTP requests or required behavior evidence.')


def validate_workspace_write_evidence(evidence: dict, engine: str, run_id: str) -> None:
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not evidence.get('version'):
        raise ValueError('Workspace write evidence does not match this engine and isolated run.')
    scenarios = evidence.get('scenarios', [])
    if len(scenarios) != 2 or {scenario.get('name') for scenario in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Workspace write must execute on fresh and upgraded databases.')
    fields = (
        'tables_main_only', 'indexes_verified', 'startup_schema_stable', 'startup_data_stable',
        'route_registration', 'feature_gate', 'management_session_only', 'input_validation',
        'create_owner_scope', 'creator_admin_atomic', 'slug_uniqueness', 'idempotency_scope',
        'idempotency_replay_revocation', 'idempotency_expiry_retained', 'revision_cas',
        'concurrent_writes', 'archive_guards', 'archive_preservation', 'future_dependencies_blocked',
        'audit_sanitized', 'audit_projection_recovery', 'transaction_rollback',
        'contracts_validated', 'fixtures_only', 'no_store', 'safe_errors',
        'live_revocation', 'context_database_errors', 'rejection_audit',
    )
    for scenario in scenarios:
        requests = scenario.get('http_requests')
        starts = scenario.get('startup_passes')
        if type(starts) is not int or starts != 3 or type(requests) is not int or requests < 1 or any(scenario.get(field) is not True for field in fields):
            raise ValueError('Workspace write lacks executed HTTP requests or required lifecycle evidence.')


def validate_workspace_members_evidence(evidence: dict, engine: str, run_id: str) -> None:
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not evidence.get('version'):
        raise ValueError('Workspace members evidence does not match this engine and isolated run.')
    scenarios = evidence.get('scenarios', [])
    if len(scenarios) != 2 or {scenario.get('name') for scenario in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Workspace members must execute on fresh and upgraded databases.')
    fields = (
        'isolated_schema', 'prior_rows_preserved', 'default_closed', 'session_only',
        'workspace_visibility', 'role_hierarchy', 'target_isolation', 'strict_inputs',
        'pagination', 'schema_contract', 'revision_cas', 'tombstone',
        'immediate_revocation', 'implicit_owner', 'last_admin', 'concurrent_last_admin',
        'transaction_rollback', 'audit_recovery', 'denied_audit',
    )
    for scenario in scenarios:
        requests = scenario.get('http_requests')
        starts = scenario.get('startup_passes')
        if type(starts) is not int or starts != 3 or type(requests) is not int or requests < 1 or any(scenario.get(field) is not True for field in fields):
            raise ValueError('Workspace members lacks executed HTTP requests or required membership evidence.')


def validate_workspace_grants_evidence(evidence: dict, engine: str, run_id: str) -> None:
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not evidence.get('version'):
        raise ValueError('Workspace grants evidence does not match this engine and isolated run.')
    scenarios = evidence.get('scenarios', [])
    if len(scenarios) != 2 or {scenario.get('name') for scenario in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Workspace grants must execute on fresh and upgraded databases.')
    fields = (
        'isolated_schema', 'indexes_verified', 'prior_rows_preserved', 'default_closed', 'session_only',
        'workspace_visibility', 'token_control', 'target_isolation', 'strict_inputs', 'pagination', 'schema_contract',
        'idempotency_replay', 'idempotency_conflict', 'natural_duplicate', 'revoke_idempotent', 'legacy_models',
        'runtime_scope', 'immediate_revocation', 'transaction_rollback', 'audit_recovery', 'denied_audit',
    )
    for scenario in scenarios:
        starts, requests = scenario.get('startup_passes'), scenario.get('http_requests')
        if type(starts) is not int or starts != 3 or type(requests) is not int or requests < 1 or any(scenario.get(field) is not True for field in fields):
            raise ValueError('Workspace grants lacks executed HTTP requests or required authorization evidence.')


def validate_workspace_governance_evidence(evidence: dict, engine: str, run_id: str) -> None:
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not evidence.get('version'):
        raise ValueError('Workspace governance evidence does not match this engine and isolated run.')
    scenarios = evidence.get('scenarios', [])
    if len(scenarios) != 2 or {scenario.get('name') for scenario in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Workspace governance must execute on fresh and upgraded databases.')
    fields = (
        'isolated_schema', 'prior_rows_preserved', 'default_closed', 'session_only', 'target_isolation', 'token_control',
        'strict_inputs', 'schema_contract', 'revoked_renewal', 'expired_renewal', 'revision_cas', 'idempotency_replay',
        'idempotency_conflict', 'stale_receipts', 'revocation_fence', 'permission_summary', 'runtime_fence',
        'transaction_rollback', 'audit_history',
    )
    for scenario in scenarios:
        starts, requests = scenario.get('startup_passes'), scenario.get('http_requests')
        if type(starts) is not int or starts != 3 or type(requests) is not int or requests < 1 or any(scenario.get(field) is not True for field in fields):
            raise ValueError('Workspace governance lacks executed HTTP requests or required renewal evidence.')


def validate_workspace_create_evidence(evidence: dict) -> None:
    for scenario in evidence['scenarios']:
        requests = scenario.get('create_eligibility_http_requests')
        if scenario.get('create_eligibility') is not True or type(requests) is not int or not 0 < requests <= scenario['http_requests']:
            raise ValueError('Workspace create eligibility and Team precondition need executed HTTP evidence in both scenarios.')


def validate_workspace_regression_evidence(evidence: dict) -> None:
    fields = ('four_roles_per_tenant', 'tenant_isolation', 'key_control', 'grant_revocation',
              'renewed_generation_fence', 'stale_session_rejected', 'url_substitution_rejected')
    legacy_fields = ('verified', 'local_fake_upstream', 'legacy_token_crud', 'legacy_token_cross_tenant',
                     'team_wallet_visibility', 'team_wallet_funding', 'personal_wallet_funding',
                     'insufficient_team_no_personal_fallback', 'insufficient_personal_no_team_fallback', 'legacy_models_without_grant',
                     'agent_revocation_keeps_model_access', 'model_key_disable_delete')
    for scenario in evidence['scenarios']:
        requests = scenario.get('p01_t09_http_requests')
        if scenario.get('p01_t09_verified') is not True or type(requests) is not int or requests < 1:
            raise ValueError('P01-T09 requires executed dual-tenant and legacy compatibility HTTP evidence in both scenarios.')
        detail = scenario.get('p01_t09', {})
        legacy = detail.get('legacy', {})
        legacy_requests, upstream_requests = legacy.get('http_requests'), legacy.get('upstream_requests')
        if (detail.get('http_requests') != requests or any(detail.get(field) is not True for field in fields)
                or any(legacy.get(field) is not True for field in legacy_fields)
                or type(legacy_requests) is not int or not 0 < legacy_requests <= requests
                or type(upstream_requests) is not int or upstream_requests < 1):
            raise ValueError('P01-T09 lacks complete tenant, old-session, model relay or wallet settlement evidence.')


def agent_definition_log_result(path: Path, engine: str, run_id: str) -> dict:
    result = go_test_summary(path, 'TestAgentDefinitionDatabaseMatrix', 'AGENT_DEFINITION_DATABASE_RESULT ')
    evidence = result['evidence']
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not evidence.get('version'):
        raise ValueError('Agent definition evidence does not match this engine and isolated run.')
    scenarios = evidence.get('scenarios', [])
    if len(scenarios) != 2 or {scenario.get('name') for scenario in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Agent definition verification must execute on fresh and upgraded databases.')
    fields = ('isolated_schema', 'indexes_verified', 'prior_rows_preserved', 'scope_isolation', 'parent_consistency',
              'version_unique', 'published_immutable', 'revision_cas', 'transaction_rollback', 'restart_preservation')
    for scenario in scenarios:
        operations, starts = scenario.get('repository_operations'), scenario.get('startup_passes')
        if type(operations) is not int or operations < 1 or type(starts) is not int or starts != 3 or any(scenario.get(field) is not True for field in fields):
            raise ValueError('Agent definitions lack executed repository operations or required persistence evidence.')
    return result


def agent_config_model_log_result(path: Path, engine: str, run_id: str) -> dict:
    result = go_test_summary(path, 'TestAgentConfigModelDatabaseMatrix', 'AGENT_CONFIG_MODEL_DATABASE_RESULT ')
    evidence = result['evidence']
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not evidence.get('version'):
        raise ValueError('Agent configuration evidence does not match this engine and isolated run.')
    scenarios = evidence.get('scenarios', [])
    if len(scenarios) != 2 or {scenario.get('name') for scenario in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Agent configuration validation requires fresh and upgraded databases.')
    fields = ('authoritative_scope', 'role_and_session_denial', 'exact_model_and_group', 'live_catalog_and_channel',
              'configured_price', 'text_only', 'workspace_limits', 'normalized_payload', 'read_only')
    for scenario in scenarios:
        operations = scenario.get('policy_checks')
        if type(operations) is not int or operations < 1 or any(scenario.get(field) is not True for field in fields):
            raise ValueError('Agent configuration evidence lacks executed policy and availability checks.')
    return result


def database_result(path: Path, engine: str, access: bool = False, read: bool = False, write: bool = False, members: bool = False, grants: bool = False, governance: bool = False, create_eligibility: bool = False, personal_workspace: bool = False, workspace_regression: bool = False, definitions: bool = False, config_validation: bool = False, runs: bool = False, run_journal: bool = False, run_ledger: bool = False, run_worker: bool = False, model_broker: bool = False, text_runner: bool = False, run_api: bool = False, run_cancel: bool = False, run_closure: bool = False, credentials: bool = False, mcp_catalog: bool = False, mcp_discovery: bool = False) -> dict:
    if create_eligibility and not write:
        raise ValueError('Workspace create eligibility requires the lifecycle stage.')
    if personal_workspace and not members:
        raise ValueError('Personal workspace verification requires the members stage.')
    report = json.loads(path.read_text(encoding='utf-8-sig'))
    run_cancel = run_cancel or report.get('run_cancel_requested') is True
    run_closure = run_closure or report.get('run_closure_requested') is True
    credentials = credentials or report.get('credentials_requested') is True
    mcp_catalog = mcp_catalog or report.get('mcp_catalog_requested') is True
    mcp_discovery = mcp_discovery or report.get('mcp_discovery_requested') is True
    if report.get('schema_version') != 1 or report.get('status') != 'passed' or report.get('engine') != engine:
        raise ValueError('The live database runner did not complete successfully.')
    if report.get('cleanup', {}).get('stopped') is not True or report.get('go_exit_code') != 0:
        raise ValueError('Database validation or isolated environment shutdown is incomplete.')
    tests = report['tests']
    if tests.get('top_level_passed') != 1 or tests.get('failed') != 0 or tests.get('skipped') != 0:
        raise ValueError('Database test did not actually execute and pass without skips.')
    actual = database_log_result(path.parent / 'go-test.stdout.log', engine, report['run_id'])
    if report['tests'] != actual['tests'] or report['evidence'] != actual['evidence']:
        raise ValueError('Database receipt differs from the actual Go events and scenario summary.')
    if access:
        if report.get('access_requested') is not True or report.get('access_go_exit_code') != 0:
            raise ValueError('The live workspace access stage was not executed successfully.')
        actual_access = workspace_access_log_result(path.parent / 'access-go-test.stdout.log', engine, report['run_id'])
        if report.get('access_tests') != actual_access['tests'] or report.get('access_evidence') != actual_access['evidence']:
            raise ValueError('Workspace access receipt differs from the actual Go events and summary.')
        if actual_access['tests']['top_level_passed'] != 1 or actual_access['evidence']['version'] != actual['evidence']['version']:
            raise ValueError('Workspace access must use the same real database version and exact top-level test.')
    if read:
        if not access or report.get('read_requested') is not True or report.get('read_go_exit_code') != 0:
            raise ValueError('The live HTTP read stage and its access prerequisites were not executed successfully.')
        actual_read = workspace_read_log_result(path.parent / 'read-go-test.stdout.log', engine, report['run_id'])
        if report.get('read_tests') != actual_read['tests'] or report.get('read_evidence') != actual_read['evidence']:
            raise ValueError('Workspace read receipt differs from the actual Go events and summary.')
        if actual_read['tests']['top_level_passed'] != 1 or actual_read['evidence']['version'] != actual['evidence']['version']:
            raise ValueError('Workspace read must use the same real database version and exact top-level test.')
    if write:
        if not access or not read or report.get('write_requested') is not True or report.get('write_go_exit_code') != 0:
            raise ValueError('The lifecycle stage and all its prerequisites were not executed successfully.')
        actual_write = workspace_write_log_result(path.parent / 'write-go-test.stdout.log', engine, report['run_id'])
        if report.get('write_tests') != actual_write['tests'] or report.get('write_evidence') != actual_write['evidence']:
            raise ValueError('Workspace write receipt differs from the actual Go events and summary.')
        if actual_write['tests']['top_level_passed'] != 1 or actual_write['evidence']['version'] != actual['evidence']['version']:
            raise ValueError('Workspace write must use the same real database version and exact top-level test.')
        if create_eligibility:
            validate_workspace_create_evidence(actual_write['evidence'])
    if members:
        exit_code = report.get('members_go_exit_code')
        if not access or not read or not write or report.get('members_requested') is not True or type(exit_code) is not int or exit_code != 0:
            raise ValueError('The member stage and all its prerequisites were not executed successfully.')
        actual_members = workspace_members_log_result(path.parent / 'members-go-test.stdout.log', engine, report['run_id'])
        if report.get('members_tests') != actual_members['tests'] or report.get('members_evidence') != actual_members['evidence']:
            raise ValueError('Workspace members receipt differs from the actual Go events and summary.')
        if actual_members['tests']['top_level_passed'] != 1 or actual_members['evidence']['version'] != actual['evidence']['version']:
            raise ValueError('Workspace members must use the same real database version and exact top-level test.')
        if personal_workspace:
            for scenario in actual_members['evidence']['scenarios']:
                requests = scenario.get('personal_workspace_http_requests')
                if scenario.get('personal_workspace_verified') is not True or type(requests) is not int or requests < 1:
                    raise ValueError('Personal workspace needs executed HTTP evidence in both database scenarios.')
    if grants:
        exit_code = report.get('grants_go_exit_code')
        if not access or not read or not write or not members or report.get('grants_requested') is not True or type(exit_code) is not int or exit_code != 0:
            raise ValueError('The token grant stage and all its prerequisites were not executed successfully.')
        actual_grants = workspace_grants_log_result(path.parent / 'grants-go-test.stdout.log', engine, report['run_id'])
        if report.get('grants_tests') != actual_grants['tests'] or report.get('grants_evidence') != actual_grants['evidence']:
            raise ValueError('Workspace grants receipt differs from the actual Go events and summary.')
        if actual_grants['tests']['top_level_passed'] != 1 or actual_grants['evidence']['version'] != actual['evidence']['version']:
            raise ValueError('Workspace grants must use the same real database version and exact top-level test.')
    if governance:
        exit_code = report.get('governance_go_exit_code')
        if not (access and read and write and members and grants) or report.get('governance_requested') is not True or type(exit_code) is not int or exit_code != 0:
            raise ValueError('The token grant renewal stage and all its prerequisites were not executed successfully.')
        actual_governance = workspace_governance_log_result(path.parent / 'governance-go-test.stdout.log', engine, report['run_id'])
        if report.get('governance_tests') != actual_governance['tests'] or report.get('governance_evidence') != actual_governance['evidence']:
            raise ValueError('Workspace governance receipt differs from the actual Go events and summary.')
        if actual_governance['tests']['top_level_passed'] != 1 or actual_governance['evidence']['version'] != actual['evidence']['version']:
            raise ValueError('Workspace governance must use the same real database version and exact top-level test.')
        if workspace_regression:
            validate_workspace_regression_evidence(actual_governance['evidence'])
    if workspace_regression and not governance:
        raise ValueError('Workspace regression evidence requires the governance stage.')
    if definitions:
        exit_code = report.get('definitions_go_exit_code')
        if not governance or report.get('definitions_requested') is not True or type(exit_code) is not int or exit_code != 0:
            raise ValueError('The Agent definition stage and its prerequisites were not executed successfully.')
        actual_definitions = agent_definition_log_result(path.parent / 'definitions-go-test.stdout.log', engine, report['run_id'])
        if report.get('definitions_tests') != actual_definitions['tests'] or report.get('definitions_evidence') != actual_definitions['evidence']:
            raise ValueError('Agent definition receipt differs from the actual Go events and summary.')
        if actual_definitions['tests']['top_level_passed'] != 1 or actual_definitions['evidence']['version'] != actual['evidence']['version']:
            raise ValueError('Agent definitions must use the same real database version and exact top-level test.')
    if config_validation:
        exit_code = report.get('config_validation_go_exit_code')
        if not definitions or report.get('config_validation_requested') is not True or type(exit_code) is not int or exit_code != 0:
            raise ValueError('The Agent config stage and its prerequisites were not executed successfully.')
        actual_config = agent_config_model_log_result(path.parent / 'config-validation-go-test.stdout.log', engine, report['run_id'])
        if report.get('config_validation_tests') != actual_config['tests'] or report.get('config_validation_evidence') != actual_config['evidence']:
            raise ValueError('Agent config receipt differs from the actual Go events and summary.')
        if actual_config['tests']['top_level_passed'] != 1 or actual_config['evidence']['version'] != actual['evidence']['version']:
            raise ValueError('Agent config must use the same real database version and exact top-level test.')
    if runs:
        if not config_validation or report.get('runs_requested') is not True:
            raise ValueError('Run storage and metadata require all preceding stages.')
        output_text = ''.join(json.loads(line).get('Output', '') for line in (path.parent / 'read-go-test.stdout.log').read_text(encoding='utf8').splitlines() if line.strip())
        http = {}
        for marker in ('AGENT_DEFINITION_READ_HTTP_RESULT ', 'AGENT_DEFINITION_WRITE_HTTP_RESULT ', 'AGENT_DEFINITION_PUBLISH_HTTP_RESULT ', 'AGENT_DEFINITION_LIFECYCLE_HTTP_RESULT ', 'AGENT_EDITOR_HTTP_RESULT '):
            summaries = [json.loads(line.split(marker, 1)[1]) for line in output_text.splitlines() if marker in line]
            if len(summaries) != 2 or {item.get('scenario') for item in summaries} != {'fresh', 'upgrade'}:
                raise ValueError('Run prerequisites lack complete definition/editor HTTP regression events.')
            for item in summaries:
                count = item.get('http_requests')
                if item.get('engine') != engine or item.get('run_id') != report['run_id'] or type(count) is not int or count < 1 or any(value is False for value in item.values()):
                    raise ValueError('Definition/editor HTTP regression identity or assertions are invalid.')
            http[marker.strip()] = summaries
        if report.get('definition_http_regression') != http:
            raise ValueError('Definition/editor HTTP receipt differs from raw Go events.')
    stages = []
    if runs:
        stages.extend((('runs', 'runs-go-test', 'TestAgentRunDatabaseMatrix', 'AGENT_RUN_DATABASE_RESULT ', False, run_metadata_log_result),
                       ('run_metadata', 'run_metadata-go-test', 'TestAgentRunMetadataDatabaseMatrix', 'AGENT_RUN_METADATA_RESULT ', True, run_metadata_log_result)))
    if run_journal:
        if not runs or report.get('run_journal_requested') is not True:
            raise ValueError('Run journal requires its Run prerequisites.')
        stages.extend((('run_journal_storage', 'run_journal_storage-go-test', '', 'AGENT_RUN_JOURNAL_DATABASE_RESULT ', False, run_journal_log_result),
                       ('run_journal_application', 'run_journal_application-go-test', '', 'AGENT_RUN_JOURNAL_APPLICATION_RESULT ', True, run_journal_log_result)))
    if run_ledger:
        if not run_journal or report.get('run_ledger_requested') is not True:
            raise ValueError('Run ledger requires its journal prerequisites.')
        stages.extend((('run_ledger_storage', 'run_ledger_storage-go-test', '', 'AGENT_RUN_LEDGER_DATABASE_RESULT ', False, run_ledger_log_result),
                       ('run_ledger_application', 'run_ledger_application-go-test', '', 'AGENT_RUN_LEDGER_APPLICATION_RESULT ', True, run_ledger_log_result)))
    if run_worker:
        if not run_ledger or report.get('run_worker_requested') is not True:
            raise ValueError('Run worker requires all 15 preceding stages.')
        stages.append(('run_worker', 'run-worker-go-test', '', '', False, run_worker_log_result))
    if model_broker:
        if not run_worker or report.get('model_broker_requested') is not True:
            raise ValueError('Model broker requires the current worker and all prerequisite stages.')
        stages.append(('model_broker', 'model-broker-go-test', '', '', False, model_broker_log_result))
    if text_runner:
        if not model_broker or report.get('text_runner_requested') is not True:
            raise ValueError('Text runner requires the current broker and all 17 prerequisite stages.')
        stages.append(('text_runner', 'text-runner-go-test', '', '', False, text_runner_log_result))
    if run_api:
        if not text_runner or report.get('run_api_requested') is not True:
            raise ValueError('Run API requires the current text runner and all 18 prerequisite stages.')
        stages.append(('run_api', 'run-api-go-test', '', '', False, run_api_log_result))
    if run_cancel:
        if not config_validation or report.get('run_cancel_requested') is not True or any((runs, run_journal, run_ledger, run_worker, model_broker, text_runner, run_api, run_closure)):
            raise ValueError('Run cancellation requires the dedicated nine non-executing prerequisites.')
        stages.append(('run_cancel', 'run-cancel-go-test', '', '', False, run_cancel_log_result))
    if run_closure:
        if (not config_validation or report.get('run_closure_requested') is not True
                or any((runs, run_journal, run_ledger, run_worker, model_broker, text_runner, run_api, run_cancel))
                or any(report.get(stage + '_requested') is True for stage in ('runs', 'run_journal', 'run_ledger', 'run_worker', 'model_broker', 'text_runner', 'run_api', 'run_cancel'))):
            raise ValueError('Run closure requires the dedicated nine non-executing prerequisites.')
        stages.append(('run_closure', 'run-closure-go-test', '', '', False, run_closure_log_result))
    if credentials:
        if (not config_validation or report.get('credentials_requested') is not True
                or any((runs, run_journal, run_ledger, run_worker, model_broker, text_runner, run_api, run_cancel, run_closure))
                or any(report.get(stage + '_requested') is True for stage in ('runs', 'run_journal', 'run_ledger', 'run_worker', 'model_broker', 'text_runner', 'run_api', 'run_cancel', 'run_closure'))):
            raise ValueError('Credential validation requires the dedicated nine non-executing prerequisites.')
        stages.append(('credentials', 'credentials-go-test', '', '', False, credential_log_result))
    if mcp_catalog:
        if not credentials or report.get('mcp_catalog_requested') is not True:
            raise ValueError('MCP catalog validation requires the credential prerequisite stage.')
        stages.append(('mcp_catalog', 'mcp-catalog-go-test', '', '', False, mcp_catalog_log_result))
    if mcp_discovery:
        if not mcp_catalog or report.get('mcp_discovery_requested') is not True:
            raise ValueError('MCP discovery validation requires the real catalog prerequisite stage.')
        stages.append(('mcp_discovery', 'mcp-discovery-go-test', '', '', False, mcp_discovery_log_result))
    for label, filename, test, marker, application, parse in stages:
        exit_code = report.get(label + '_go_exit_code')
        if type(exit_code) is not int or exit_code != 0:
            raise ValueError('A required Run stage did not complete: ' + label)
        logfile = path.parent / (filename + '.stdout.log')
        if parse is run_metadata_log_result:
            current = parse(logfile, engine, report['run_id'], test, marker, application)
        elif parse in (run_worker_log_result, model_broker_log_result, text_runner_log_result, run_api_log_result, run_cancel_log_result, run_closure_log_result, credential_log_result, mcp_catalog_log_result, mcp_discovery_log_result):
            current = parse(logfile, engine, report['run_id'])
        else:
            current = parse(logfile, engine, report['run_id'], marker, application)
        if current['tests']['top_level_passed'] != 1 or current['evidence']['version'] != actual['evidence']['version']:
            raise ValueError('Run stage database version or executed test mismatch: ' + label)
        if report.get(label + '_tests') != current['tests'] or report.get(label + '_evidence') != current['evidence']:
            raise ValueError('Run stage receipt differs from raw Go events: ' + label)
    return report

def go_test_summary(path: Path, test_name: str, marker: str) -> dict:
    tests = go_test_result(path, [test_name])
    records = []
    chunks = []
    for line in path.read_text(encoding='utf-8-sig').splitlines():
        if not line.strip():
            continue
        event = json.loads(line)
        if event.get('Action') == 'output' and event.get('Test') == test_name:
            chunks.append(event.get('Output', ''))
    # test2json splits long t.Log lines into multiple events. Reassemble the
    # selected test's output before parsing the single completed JSON summary.
    for line in ''.join(chunks).splitlines():
        output = line.strip()
        if marker in output:
            records.append(json.loads(output.split(marker, 1)[1]))
    if len(records) != 1:
        raise ValueError('Exactly one completed database scenario summary is required.')
    return {'tests': tests, 'evidence': records[0]}


def database_log_result(path: Path, engine: str, run_id: str) -> dict:
    result = go_test_summary(path, 'TestAgentWorkspaceDatabaseMatrix', 'AGENT_WORKSPACE_DATABASE_RESULT ')
    validate_database_evidence(result['evidence'], engine, run_id)
    return result


def workspace_access_log_result(path: Path, engine: str, run_id: str) -> dict:
    result = go_test_summary(path, 'TestAgentWorkspaceAccessDatabaseMatrix', 'AGENT_WORKSPACE_ACCESS_DATABASE_RESULT ')
    validate_workspace_access_evidence(result['evidence'], engine, run_id)
    return result


def workspace_read_log_result(path: Path, engine: str, run_id: str) -> dict:
    result = go_test_summary(path, 'TestAgentWorkspaceReadDatabaseMatrix', 'AGENT_WORKSPACE_READ_DATABASE_RESULT ')
    validate_workspace_read_evidence(result['evidence'], engine, run_id)
    return result


def workspace_write_log_result(path: Path, engine: str, run_id: str) -> dict:
    result = go_test_summary(path, 'TestAgentWorkspaceWriteDatabaseMatrix', 'AGENT_WORKSPACE_WRITE_DATABASE_RESULT ')
    validate_workspace_write_evidence(result['evidence'], engine, run_id)
    return result


def workspace_members_log_result(path: Path, engine: str, run_id: str) -> dict:
    result = go_test_summary(path, 'TestAgentWorkspaceMembersDatabaseMatrix', 'AGENT_WORKSPACE_MEMBERS_DATABASE_RESULT ')
    validate_workspace_members_evidence(result['evidence'], engine, run_id)
    return result


def workspace_grants_log_result(path: Path, engine: str, run_id: str) -> dict:
    result = go_test_summary(path, 'TestAgentTokenGrantDatabaseMatrix', 'AGENT_TOKEN_GRANT_DATABASE_RESULT ')
    validate_workspace_grants_evidence(result['evidence'], engine, run_id)
    return result


def workspace_governance_log_result(path: Path, engine: str, run_id: str) -> dict:
    result = go_test_summary(path, 'TestAgentTokenGrantRenewalDatabaseMatrix', 'AGENT_TOKEN_GRANT_RENEWAL_DATABASE_RESULT ')
    validate_workspace_governance_evidence(result['evidence'], engine, run_id)
    return result


def run_check(repo: Path, output: Path, check: dict) -> dict:
    argv = list(check['argv'])
    report_path = output / (check['id'] + '.results.json')
    if check['kind'] == 'vitest':
        argv.append('--outputFile=' + str(report_path))
    database_output = output / (check['id'] + '.database')
    if check['kind'] == 'database':
        argv.extend(['--output', str(database_output)])
    argv[0] = shutil.which(argv[0]) or argv[0]
    cwd = source_path(repo, check['cwd'])
    result = {'id': check['id'], 'gate': check['gate'], 'status': 'failed', 'argv': argv, 'cwd': str(cwd), 'exit_code': None}
    started = time.monotonic()
    process = None
    stdout_path = output / (check['id'] + '.stdout.log')
    stderr_path = output / (check['id'] + '.stderr.log')
    try:
        env = os.environ.copy()
        env.update(check.get('env', {}))
        with stdout_path.open('wb') as stdout, stderr_path.open('wb') as stderr:
            process = subprocess.Popen(
                argv, cwd=cwd, env=env, stdout=stdout, stderr=stderr,
                start_new_session=os.name != 'nt',
                creationflags=subprocess.CREATE_NEW_PROCESS_GROUP if os.name == 'nt' else 0,
            )
            try:
                result['exit_code'] = process.wait(timeout=check['timeout_seconds'])
            except subprocess.TimeoutExpired:
                result['tree_cleanup_confirmed'] = stop_process(process)
                result['exit_code'] = process.returncode
                result['reason'] = 'Command timed out; process-tree cleanup was attempted.'
                if not result['tree_cleanup_confirmed']:
                    result['reason'] += ' Complete process-tree termination could not be confirmed.'
                return result
        if result['exit_code'] != 0:
            if check['kind'] == 'database' and result['exit_code'] == 2:
                result['status'] = 'incomplete'
            result['reason'] = 'Command returned a nonzero exit code; inspect its local logs.'
            return result
        if check['kind'] == 'go_tests':
            result['tests'] = go_test_result(stdout_path, check['expected_tests'])
        elif check['kind'] == 'vitest':
            result['tests'] = vitest_result(report_path, cwd, check['expected_files'])
        elif check['kind'] == 'database':
            stages = {stage: check.get(stage, False) for stage in ('access', 'read', 'write', 'members', 'grants', 'governance', 'definitions', 'config_validation', 'runs', 'run_journal', 'run_ledger', 'run_worker', 'model_broker', 'text_runner', 'run_api')}
            create_eligibility = check.get('create_eligibility') is True
            personal_workspace = check.get('personal_workspace') is True
            workspace_regression = check.get('workspace_regression') is True
            database = database_result(database_output / 'result.json', check['engine'], **stages, create_eligibility=create_eligibility, personal_workspace=personal_workspace, workspace_regression=workspace_regression)
            result['tests'] = dict(database['tests'])
            result['database'] = {
                'engine': check['engine'], 'version': database['evidence']['version'],
                'run_id': database['run_id'], 'result': str(database_output / 'result.json'),
            }
            labels = [stage for stage, enabled in stages.items() if enabled and stage not in ('runs', 'run_journal', 'run_ledger')]
            if stages['runs']:
                labels.extend(('runs', 'run_metadata'))
            if stages['run_journal']:
                labels.extend(('run_journal_storage', 'run_journal_application'))
            if stages['run_ledger']:
                labels.extend(('run_ledger_storage', 'run_ledger_application'))
            for stage in labels:
                result['tests'] = {key: value + database[stage + '_tests'][key] for key, value in result['tests'].items()}
                result['database'][stage + '_verified'] = True
            if create_eligibility:
                result['database']['create_eligibility_verified'] = True
            if personal_workspace:
                result['database']['personal_workspace_verified'] = True
            if workspace_regression:
                result['database']['workspace_regression_verified'] = True
        result['status'] = 'passed'
        return result
    except KeyboardInterrupt:
        if process is not None:
            result['tree_cleanup_confirmed'] = stop_process(process)
            result['exit_code'] = process.returncode
        result['reason'] = 'Command interrupted; unfinished work cannot count as passed.'
        return result
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as error:
        result['reason'] = str(error)
        return result
    finally:
        if process is not None and process.poll() is None:
            stop_process(process)
        result['seconds'] = round(time.monotonic() - started, 3)


def database_impact_paths(paths: list[str]) -> list[str]:
    """Conservative scope guard, not a semantic database-diff classifier.

    Go or deployment changes need a wider, reviewed gate before acceptance,
    including apparently harmless edits. There is no caller-supplied waiver.
    """
    impacted = []
    for name in paths:
        lower = name.lower()
        path = Path(lower)
        if path.suffix == '.md':
            continue
        if (
            lower.startswith(('model/', 'migration/', 'migrations/', 'deploy/', 'docker/', 'helm/'))
            or path.suffix in ('.go', '.sql', '.yaml', '.yml', '.toml', '.ini', '.cnf', '.env')
            or path.name in ('go.mod', 'go.sum')
            or path.name.startswith(('dockerfile', 'compose.', 'docker-compose', '.env'))
            or 'database' in path.name or 'datasource' in path.name
        ):
            impacted.append(name)
    return impacted


def run_gate(repo: Path, config: dict, profile: str, base_ref: str, task: str, output: Path, schema_change: bool = False) -> dict:
    repo = repo.resolve()
    report = {
        'schema_version': 1, 'task': task, 'profile': profile,
        'status': 'incomplete', 'acceptance': 'not_run',
        'scope': {'foundation': 'selected_p00_foundation', 'build': 'build_only', 'agent-definition': 'selected_p02_agent_definition', 'run-worker': 'selected_p03_run_worker', 'model-broker': 'selected_p03_model_broker_local_upstream', 'text-runner': 'selected_p03_text_runner_local_upstream', 'run-api': 'selected_p03_run_api_local_upstream'}.get(profile, 'selected_p01_' + profile.replace('-', '_')),
        'full_repository_acceptance': False,
        'historical_full_baseline': 'unresolved; selected checks do not close P00-T01 history',
        'database': {'status': 'not_applicable'}, 'checks': [],
        'started_at_utc': datetime.now(timezone.utc).isoformat(),
        'environment': {'python': platform.python_version(), 'platform': platform.platform()},
    }
    owned_output = None
    try:
        requested = output if output.is_absolute() else repo / output
        for component in (requested, *requested.parents):
            if component.is_symlink() or getattr(component, 'is_junction', lambda: False)():
                raise ValueError('Output ancestors must not be symbolic links or junctions.')
            if component == repo:
                break
        allowed = (repo / '.local-tests/agent-platform/delivery').resolve()
        target = requested.resolve()
        if not allowed.is_relative_to(repo) or target == allowed or not target.is_relative_to(allowed):
            raise ValueError('Output must be a new run directory under repository/.local-tests/agent-platform/delivery.')
        if target.exists():
            raise ValueError('Refusing to reuse an existing result directory.')
        ignored_probe = (target / 'result.json').relative_to(repo).as_posix()
        if subprocess.run(['git', '-C', str(repo), 'check-ignore', '-q', '--', ignored_probe], check=False).returncode != 0:
            raise ValueError('Result paths must be ignored by Git.')
        target.mkdir(parents=True)
        owned_output = target
        report['output'] = str(target)
        if not re.fullmatch(r'P\d{2}-T\d{2}', task):
            raise ValueError('A single explicit plan task ID is required.')
        base = git(repo, 'rev-parse', '--verify', '--end-of-options', base_ref + '^{commit}').decode().strip()
        report['base_commit'] = base
        selected = validate_checks(repo, config, profile, task)
        if profile == 'workspace-write' and task == 'P01-T08':
            selected = [dict(check, create_eligibility=True) if check['kind'] == 'database' else check for check in selected]
        if profile == 'workspace-members' and task == 'P01-T08':
            selected = [dict(check, personal_workspace=True) if check['kind'] == 'database' else check for check in selected]
        if profile == 'workspace-grant-governance' and task == 'P01-T09':
            selected = [dict(check, workspace_regression=True, personal_workspace=True) if check['kind'] == 'database' else check for check in selected]
        if profile == 'agent-definition' and task == 'P02-T02':
            required = config['agent_definition_scope']['config_validation_required_files']
            missing = [path for path in required if not source_path(repo, path).is_file()]
            if missing:
                raise ValueError('Missing required Agent config inputs: ' + ', '.join(missing))
            selected = [dict(check, config_validation=True, argv=[*check['argv'], '--config-validation'], timeout_seconds=3600,
                             required_files=sorted(set(check['required_files'] + required)))
                        if check['kind'] == 'database' else check for check in selected]
        report['checks'] = [{'id': check['id'], 'status': 'not_run', 'reason': 'Awaiting preceding checks.'} for check in selected]
        initial = snapshot(repo, base, selected, config)
        report['inputs'] = initial
        database_paths = database_impact_paths(initial['changed_paths'])
        if schema_change or database_paths or profile in WORKSPACE_PROFILES:
            report['database'] = {
                'status': 'incomplete', 'trigger_paths': database_paths,
                'explicit_schema_change': schema_change,
                'required_engines': ['sqlite', 'mysql', 'postgresql'],
                'reason': 'This scope requires the live database profile and its full selected matrix. P00-T03 is not a schema-change exception.',
            }
            if profile == 'foundation':
                raise ValueError('Schema/database-impacting scope requires the missing live three-engine gate.')
        if profile in WORKSPACE_PROFILES:
            scope = config[profile.replace('-', '_') + '_scope']
            allowed_impact_paths = scope.get('task_impact_paths', {}).get(task, scope['allowed_impact_paths'])
            unsupported = sorted(set(database_paths) - set(allowed_impact_paths))
            if task not in scope['tasks'] or unsupported:
                raise ValueError('Workspace checks cover only their declared task and database-impact paths; unsupported paths: ' + ', '.join(unsupported))
        for executable in ('go', 'bun', 'git'):
            if shutil.which(executable):
                args = [executable, 'version'] if executable == 'go' else [executable, '--version']
                version = subprocess.run(args, capture_output=True, text=True, timeout=15, check=False)
                report['environment'][executable] = version.stdout.strip()
        for index, check in enumerate(selected):
            print('Running ' + check['id'], flush=True)
            report['checks'][index] = run_check(repo, target, check)
            (target / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
            if report['checks'][index]['status'] != 'passed':
                report['status'] = 'incomplete' if report['checks'][index]['status'] == 'incomplete' else 'failed'
                report['reason'] = 'A required check failed; remaining checks were not run.'
                return report
        final = snapshot(repo, base, selected, config)
        if final['input_digest'] != initial['input_digest']:
            report['final_inputs'] = final
            raise ValueError('Declared source inputs changed during verification; rerun on the final inputs.')
        report['status'] = 'passed'
        if profile == 'foundation':
            report['acceptance'] = 'selected_foundation'
        elif profile in WORKSPACE_PROFILES:
            report['acceptance'] = 'selected_' + profile.replace('-', '_')
            report['database'] = {
                'status': 'passed', 'trigger_paths': database_paths,
                'explicit_schema_change': schema_change,
                'engines': [check['database'] for check in report['checks'] if 'database' in check],
            }
        return report
    except KeyboardInterrupt:
        report['status'] = 'failed'
        report['reason'] = 'Verification interrupted; unfinished checks do not count as passed.'
        return report
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as error:
        report['reason'] = str(error)
        return report
    finally:
        report['completed_at_utc'] = datetime.now(timezone.utc).isoformat()
        if owned_output is not None:
            (owned_output / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def run_metadata_log_result(path: Path, engine: str, run_id: str, test: str, marker: str, metadata: bool) -> dict:
    result = go_test_summary(path, test, marker)
    evidence = result['evidence']
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not evidence.get('version'):
        raise ValueError('Run metadata evidence does not match this engine and isolated run.')
    scenarios = evidence.get('scenarios', [])
    if len(scenarios) != 2 or {scenario.get('name') for scenario in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Run metadata requires both fresh and upgraded databases.')
    storage_fields = ('isolated_schema', 'indexes_verified', 'prior_rows_preserved', 'scope_isolation', 'parent_consistency',
                      'status_vocabulary', 'initial_state', 'mutation_rejected', 'transaction_rollback', 'restart_preservation')
    metadata_fields = ('live_session', 'scope_isolation', 'funding_reference', 'fixed_release', 'same_key_replay',
                       'different_intent_conflict', 'concurrent_single_run', 'transaction_rollback', 'audit_redacted',
                       'no_execution', 'archive_fail_closed')
    for scenario in scenarios:
        count = scenario.get('metadata_operations' if metadata else 'repository_operations')
        if type(count) is not int or count < 1 or any(scenario.get(field) is not True for field in (metadata_fields if metadata else storage_fields)):
            raise ValueError('Run metadata lacks executed operations or required assertions.')
        if not metadata and (type(scenario.get('startup_passes')) is not int or scenario.get('startup_passes') != 3):
            raise ValueError('Run storage requires exactly three successful startup passes.')
    return result


def run_journal_log_result(path: Path, engine: str, run_id: str, marker: str, application: bool) -> dict:
    result = go_test_summary(path, 'TestAgentRunJournalDatabaseMatrix', marker)
    evidence = result['evidence']
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not evidence.get('version'):
        raise ValueError('Run journal evidence does not match this engine and isolated run.')
    scenarios = evidence.get('scenarios', [])
    if len(scenarios) != 2 or {scenario.get('name') for scenario in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Run journal requires both fresh and upgraded databases.')
    storage_fields = ('isolated_schema', 'indexes_verified', 'prior_rows_preserved', 'scope_isolation', 'parent_consistency',
                      'initial_state', 'mutation_rejected', 'transaction_rollback', 'restart_preservation')
    app_fields = ('metadata_only_closed', 'scope_isolation', 'queued_atomic', 'step_deduplicated', 'event_sequence',
                  'stale_fence_rejected', 'transaction_rollback', 'post_commit_exit_recovery', 'at_least_once_delivery',
                  'delivery_fence', 'retry_dead', 'audit_separation', 'reference_redacted', 'no_execution')
    for scenario in scenarios:
        count = scenario.get('journal_operations' if application else 'repository_operations')
        if type(count) is not int or count < 1 or any(scenario.get(field) is not True for field in (app_fields if application else storage_fields)):
            raise ValueError('Run journal lacks executed operations or required assertions.')
        if not application and scenario.get('startup_passes') != 3:
            raise ValueError('Run journal storage requires exactly three successful startup passes.')
    return result


def run_ledger_log_result(path: Path, engine: str, run_id: str, marker: str, application: bool) -> dict:
    result = go_test_summary(path, 'TestAgentRunLedgerDatabaseMatrix', marker)
    evidence = result['evidence']
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not isinstance(evidence.get('version'), str) or not evidence['version'].strip():
        raise ValueError('Run ledger evidence does not match this engine and isolated run.')
    scenarios = evidence.get('scenarios', [])
    if not isinstance(scenarios, list) or len(scenarios) != 2 or any(not isinstance(scenario, dict) for scenario in scenarios) or {scenario.get('name') for scenario in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Run ledger requires both fresh and upgraded databases.')
    storage_fields = ('isolated_schema', 'indexes_verified', 'prior_rows_preserved', 'scope_isolation', 'parent_consistency',
                      'initial_state', 'mutation_rejected', 'transaction_rollback', 'restart_preservation')
    app_fields = ('admission_closed', 'metadata_only_closed', 'reservation_atomic', 'scope_isolation', 'complete_intent_replay',
                  'global_keys', 'concurrent_budget_limit', 'stale_fence_rejected', 'unissued_release', 'outcome_unknown_retained',
                  'transaction_rollback', 'zero_and_overflow', 'no_wallet_changes', 'no_model_dispatch', 'reference_redacted')
    for scenario in scenarios:
        count = scenario.get('ledger_operations' if application else 'repository_operations')
        if type(count) is not int or count < 1 or any(scenario.get(field) is not True for field in (app_fields if application else storage_fields)):
            raise ValueError('Run ledger lacks executed operations or required assertions.')
        if not application and (type(scenario.get('startup_passes')) is not int or scenario['startup_passes'] != 3):
            raise ValueError('Run ledger storage requires exactly three successful startup passes.')
    return result


def run_worker_log_result(path: Path, engine: str, run_id: str) -> dict:
    result = go_test_summary(path, 'TestAgentRunWorkerDatabaseMatrix', 'AGENT_RUN_WORKER_DATABASE_RESULT ')
    evidence = result['evidence']
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not isinstance(evidence.get('version'), str) or not evidence['version'].strip():
        raise ValueError('Run worker evidence does not match this engine and isolated run.')
    scenarios = evidence.get('scenarios')
    if not isinstance(scenarios, list) or len(scenarios) != 2 or any(not isinstance(item, dict) for item in scenarios) or {item.get('name') for item in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Run worker requires fresh and upgraded databases.')
    fields = ('unique_claim', 'metadata_only_closed', 'heartbeat', 'safe_reclaim', 'stale_fence_rejected',
              'side_effect_recovery_closed', 'deadline_cancel', 'integer_owner_boundaries', 'transaction_rollback',
              'worker_gate', 'worker_heartbeat_shutdown', 'run_retained', 'prior_rows_preserved', 'log_isolation', 'no_wallet_changes')
    for scenario in scenarios:
        count = scenario.get('worker_operations')
        if type(count) is not int or count < 1 or any(scenario.get(field) is not True for field in fields):
            raise ValueError('Run worker lacks executed operations or required assertions.')
    return result


def model_broker_log_result(path: Path, engine: str, run_id: str) -> dict:
    result = go_test_summary(path, 'TestAgentModelBrokerDatabaseMatrix', 'AGENT_MODEL_BROKER_DATABASE_RESULT ')
    evidence = result['evidence']
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not isinstance(evidence.get('version'), str) or not evidence['version'].strip():
        raise ValueError('Model broker evidence does not match this engine and isolated run.')
    if evidence.get('local_fake_upstream') is not True or evidence.get('real_provider_acceptance') is not False:
        raise ValueError('The isolated broker matrix must explicitly distinguish its local upstream from real-provider acceptance.')
    raw = path.read_bytes()
    forbidden = [b'local-broker-unusable-upstream-key', b'private-broker-upstream-message', b'local-broker-private-sensitive-marker', b'private-broker-unexpected-sse']
    forbidden.extend(hashlib.sha256(('broker-' + run_id + '-' + scenario + '-funding-key').encode()).hexdigest()[:48].encode() for scenario in ('fresh', 'upgrade'))
    if any(value in raw for value in forbidden):
        raise ValueError('Model broker raw logs contain a private fixture credential, prompt or provider-error marker.')
    scenarios = evidence.get('scenarios')
    if not isinstance(scenarios, list) or len(scenarios) != 2 or any(not isinstance(item, dict) for item in scenarios) or {item.get('name') for item in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Model broker requires fresh and upgraded databases.')
    fields = ('service_identity', 'credential_scope_expiry', 'replay_single_dispatch', 'concurrent_single_dispatch',
              'live_authorization', 'stale_fence_rejected', 'budget_before_dispatch', 'unified_relay',
              'team_funding_once', 'consume_log_link', 'unknown_retained', 'partial_settlement_retained',
              'transaction_rollback', 'secrets_redacted', 'prior_rows_preserved', 'log_isolation')
    for scenario in scenarios:
        if any(type(scenario.get(name)) is not int or scenario[name] < 1 for name in ('broker_operations', 'upstream_requests')) or any(scenario.get(field) is not True for field in fields):
            raise ValueError('Model broker lacks executed operations, actual upstream requests or required assertions.')
    return result


def text_runner_log_result(path: Path, engine: str, run_id: str) -> dict:
    result = go_test_summary(path, 'TestAgentTextRunnerDatabaseMatrix', 'AGENT_TEXT_RUNNER_DATABASE_RESULT ')
    evidence = result['evidence']
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not isinstance(evidence.get('version'), str) or not evidence['version'].strip():
        raise ValueError('Text runner evidence does not match this engine and isolated run.')
    if evidence.get('local_fake_upstream') is not True or evidence.get('real_provider_acceptance') is not False:
        raise ValueError('The text runner matrix must distinguish its local upstream from real-provider acceptance.')
    raw = path.read_bytes()
    forbidden = [b'local-broker-unusable-upstream-key', b'private-broker-upstream-message', b'private-broker-unexpected-sse', b'private vendor extension']
    forbidden.extend(hashlib.sha256(('runner-' + run_id + '-' + scenario + '-funding-key').encode()).hexdigest()[:48].encode() for scenario in ('fresh', 'upgrade'))
    if any(value in raw for value in forbidden):
        raise ValueError('Text runner raw logs contain a private fixture credential or upstream-only content.')
    scenarios = evidence.get('scenarios')
    if not isinstance(scenarios, list) or len(scenarios) != 2 or any(not isinstance(item, dict) for item in scenarios) or {item.get('name') for item in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Text runner requires fresh and upgraded databases.')
    fields = ('worker_claim', 'eino_snapshot', 'mtls_broker', 'unified_relay', 'result_terminal_atomic',
              'terminal_replayed', 'step_budget_limits', 'live_authorization', 'unknown_no_retry',
              'known_cost_preserved', 'deadline_safe_close', 'stale_fence_rejected', 'slot_release',
              'transaction_rollback', 'secrets_redacted', 'prior_rows_preserved', 'log_isolation')
    for scenario in scenarios:
        if any(type(scenario.get(name)) is not int or scenario[name] < 1 for name in ('runner_operations', 'upstream_requests')) or any(scenario.get(field) is not True for field in fields):
            raise ValueError('Text runner lacks executed operations, upstream requests or required assertions.')
    return result


def run_api_log_result(path: Path, engine: str, run_id: str) -> dict:
    result = go_test_summary(path, 'TestAgentRunAPIDatabaseMatrix', 'AGENT_RUN_API_DATABASE_RESULT ')
    evidence = result['evidence']
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not isinstance(evidence.get('version'), str) or not evidence['version'].strip():
        raise ValueError('Run API evidence does not match this engine and isolated run.')
    if evidence.get('local_fake_upstream') is not True or evidence.get('real_provider_acceptance') is not False:
        raise ValueError('Run API evidence must distinguish local upstream checks from real-provider acceptance.')
    raw = path.read_bytes()
    forbidden = [b'local-broker-unusable-upstream-key', b'private-broker-upstream-message', b'private-broker-unexpected-sse', b'private vendor extension']
    forbidden.extend(hashlib.sha256(('run-api-' + run_id + '-' + scenario + '-funding-key').encode()).hexdigest()[:48].encode() for scenario in ('fresh', 'upgrade'))
    if any(value in raw for value in forbidden):
        raise ValueError('Run API raw logs contain private fixture credentials or upstream-only content.')
    scenarios = evidence.get('scenarios')
    if not isinstance(scenarios, list) or len(scenarios) != 2 or any(not isinstance(item, dict) for item in scenarios) or {item.get('name') for item in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Run API requires fresh and upgraded databases.')
    fields = ('production_routes', 'management_session', 'public_token_grant', 'execution_admission',
              'immutable_debug_snapshot', 'accepted_before_execution', 'idempotency_replay',
              'idempotency_conflict', 'concurrent_single_run', 'query_scope_content', 'live_revocation',
              'sse_resume', 'sse_cursor_validation', 'sse_revocation', 'metadata_never_upgraded',
              'unknown_no_retry', 'worker_terminal_billing', 'transaction_rollback', 'secrets_redacted',
              'prior_rows_preserved', 'log_isolation')
    for scenario in scenarios:
        if any(type(scenario.get(name)) is not int or scenario[name] < 1 for name in ('http_requests', 'upstream_requests', 'sse_connections')) or any(scenario.get(field) is not True for field in fields):
            raise ValueError('Run API lacks executed HTTP/stream/upstream requests or required assertions.')
    return result


def run_cancel_log_result(path: Path, engine: str, run_id: str) -> dict:
    result = go_test_summary(path, 'TestAgentRunCancellationDatabaseMatrix', 'AGENT_RUN_CANCELLATION_DATABASE_RESULT ')
    evidence = result['evidence']
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not isinstance(evidence.get('version'), str) or not evidence['version'].strip():
        raise ValueError('Run cancellation evidence does not match this engine and isolated run.')
    if evidence.get('local_fake_upstream') is not True or evidence.get('real_provider_acceptance') is not False:
        raise ValueError('Run cancellation evidence must distinguish local upstream checks from real-provider acceptance.')
    raw = path.read_bytes()
    forbidden = [b'local-broker-unusable-upstream-key', b'private-broker-upstream-message', b'private vendor extension']
    forbidden.extend(hashlib.sha256(('run-api-' + run_id + '-cancel-' + scenario + '-funding-key').encode()).hexdigest()[:48].encode() for scenario in ('fresh', 'upgrade'))
    if any(value in raw for value in forbidden):
        raise ValueError('Run cancellation raw logs contain private fixture credentials or upstream-only content.')
    scenarios = evidence.get('scenarios')
    if not isinstance(scenarios, list) or len(scenarios) != 2 or any(not isinstance(item, dict) for item in scenarios) or {item.get('name') for item in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Run cancellation requires fresh and upgraded databases.')
    fields = ('strict_reason', 'duplicate_once', 'queued_no_dispatch', 'claim_cancel_orderings', 'current_role_scope',
              'public_caller_grant', 'switches_do_not_block_cancel', 'active_context_cancelled', 'late_paid_output_discarded',
              'success_wins_late_cancel', 'queue_execution_independent', 'stale_epoch_rejected', 'early_lease_unknown',
              'unknown_reservation_preserved', 'single_terminal_event', 'slot_count_exact', 'expired_prepared_not_released',
              'receipt_grace_preserved', 'fair_bounded_scan', 'transaction_rollback', 'prior_rows_preserved', 'log_isolation')
    for scenario in scenarios:
        if any(type(scenario.get(name)) is not int or scenario[name] < 1 for name in ('http_requests', 'upstream_requests')) or any(scenario.get(field) is not True for field in fields):
            raise ValueError('Run cancellation lacks executed HTTP/upstream requests or required assertions.')
    return result


def run_closure_log_result(path: Path, engine: str, run_id: str) -> dict:
    result = go_test_summary(path, 'TestAgentRunClosureDatabaseMatrix', 'AGENT_RUN_CLOSURE_DATABASE_RESULT ')
    evidence = result['evidence']
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not isinstance(evidence.get('version'), str) or not evidence['version'].strip():
        raise ValueError('Run closure evidence does not match this engine and isolated run.')
    if evidence.get('local_fake_upstream') is not True or evidence.get('real_provider_acceptance') is not False:
        raise ValueError('Run closure uses local upstreams and cannot certify real-provider acceptance.')
    raw = path.read_bytes()
    forbidden = [b'local-broker-unusable-upstream-key', b'private-broker-upstream-message', b'private vendor extension', b'PRIVATE KEY-----']
    forbidden.extend(hashlib.sha256(('run-api-' + run_id + '-closure-' + scenario + '-' + customer + '-funding-key').encode()).hexdigest()[:48].encode()
                     for scenario in ('fresh', 'upgrade') for customer in ('a', 'b'))
    if any(value in raw for value in forbidden):
        raise ValueError('Run closure logs contain private fixture credentials or upstream-only content.')
    scenarios = evidence.get('scenarios')
    if not isinstance(scenarios, list) or len(scenarios) != 2 or any(not isinstance(item, dict) for item in scenarios) or {item.get('name') for item in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Run closure requires fresh and upgraded databases.')
    fields = ('fixed_versions', 'tenant_output_isolation', 'funding_once', 'consume_log_link', 'same_key_no_replay',
              'duplicate_delivery_no_replay', 'sse_cursor_resume', 'pre_action_process_recovery', 'dispatched_process_unknown',
              'paid_receipt_process_preserved', 'stale_fence_rejected', 'unknown_no_retry', 'single_terminal_event',
              'slot_count_exact', 'prior_rows_preserved', 'log_isolation', 'secrets_redacted')
    for scenario in scenarios:
        if any(scenario.get(field) is not True for field in fields):
            raise ValueError('Run closure lacks required tenant, process recovery or billing assertions.')
        if type(scenario.get('http_requests')) is not int or scenario['http_requests'] < 1:
            raise ValueError('Run closure requires actual HTTP requests.')
        for field, expected in (('completed_customers', 2), ('process_kills', 3), ('upstream_requests', 6)):
            if type(scenario.get(field)) is not int or scenario[field] != expected:
                raise ValueError('Run closure must execute the exact customer, process-kill and local upstream scenarios.')
    return result


def credential_log_result(path: Path, engine: str, run_id: str) -> dict:
    result = go_test_summary(path, 'TestAgentCredentialDatabaseMatrix', 'AGENT_CREDENTIAL_DATABASE_RESULT ')
    evidence = result['evidence']
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not isinstance(evidence.get('version'), str) or not evidence['version'].strip() or evidence.get('local_only') is not True:
        raise ValueError('Credential evidence must match this engine and isolated local run.')
    raw = path.read_bytes()
    if any(secret in raw for secret in (b'credential-private-input-', b'credential-private-rotation-', b'PRIVATE KEY-----')):
        raise ValueError('Credential raw evidence contains private fixture material.')
    scenarios = evidence.get('scenarios')
    if not isinstance(scenarios, list) or len(scenarios) != 2 or any(not isinstance(item, dict) for item in scenarios) or {item.get('name') for item in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Credentials require fresh and upgraded main/log databases.')
    fields = ('admin_only', 'cross_workspace_denied', 'metadata_only', 'key_missing_closed', 'aead_bound', 'key_rotation',
              'revision_cas', 'revoked_denied', 'idempotent_create', 'audit_atomic', 'projection_recoverable', 'secrets_redacted',
              'prior_rows_preserved', 'log_isolation', 'schema_migration', 'restart_preservation', 'index_verified')
    for scenario in scenarios:
        if any(scenario.get(field) is not True for field in fields) or type(scenario.get('http_requests')) is not int or scenario['http_requests'] < 1:
            raise ValueError('Credential evidence lacks executed HTTP operations or security assertions.')
        for field, expected in (('startup_passes', 3), ('secret_use_callbacks', 1), ('network_requests', 0)):
            if type(scenario.get(field)) is not int or scenario[field] != expected:
                raise ValueError('Credential evidence lacks exact restart/consumption/no-network counts.')
    return result


def mcp_catalog_log_result(path: Path, engine: str, run_id: str) -> dict:
    result = go_test_summary(path, 'TestAgentMCPCatalogDatabaseMatrix', 'AGENT_MCP_CATALOG_DATABASE_RESULT ')
    evidence = result['evidence']
    if evidence.get('engine') != engine or evidence.get('run_id') != run_id or not isinstance(evidence.get('version'), str) or not evidence['version'].strip() or evidence.get('local_only') is not True:
        raise ValueError('MCP catalog evidence must match this engine and isolated run.')
    if b'mcp-private-fixture-only' in path.read_bytes():
        raise ValueError('MCP catalog evidence contains private fixture material.')
    scenarios = evidence.get('scenarios')
    if not isinstance(scenarios, list) or len(scenarios) != 2 or any(not isinstance(item, dict) for item in scenarios) or {item.get('name') for item in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('MCP catalog requires fresh and upgraded main/log databases.')
    fields = ('admin_only', 'cross_workspace_denied', 'session_revocation', 'idempotent_catalog', 'namespaced_tools', 'annotations_untrusted',
              'schema_change_denied', 'complete_snapshot_atomic', 'missing_tools_retained', 'endpoint_invalidates', 'credential_references',
              'revoked_credential_denied', 'immutable_bindings', 'version_hash_bound', 'audit_atomic', 'prior_rows_preserved', 'log_isolation',
              'schema_migration', 'restart_preservation', 'index_verified')
    for scenario in scenarios:
        if any(scenario.get(field) is not True for field in fields) or type(scenario.get('repository_transactions')) is not int or scenario['repository_transactions'] < 1:
            raise ValueError('MCP catalog evidence lacks actual repository operations or isolation assertions.')
        if type(scenario.get('startup_passes')) is not int or scenario['startup_passes'] != 3 or type(scenario.get('network_requests')) is not int or scenario['network_requests'] != 0:
            raise ValueError('MCP catalog evidence requires three real startups and no outbound requests.')
    return result



def mcp_discovery_log_result(path: Path, engine: str, run_id: str) -> dict:
    result = go_test_summary(path, 'TestAgentMCPDiscoveryDatabaseMatrix', 'AGENT_MCP_DISCOVERY_DATABASE_RESULT ')
    evidence = result['evidence']
    if (evidence.get('engine') != engine or evidence.get('run_id') != run_id or not isinstance(evidence.get('version'), str)
            or not evidence['version'].strip() or evidence.get('local_only') is not True or evidence.get('sdk_version') != 'v1.8.0'):
        raise ValueError('MCP discovery must match this isolated engine, run and pinned SDK.')
    if b'mcp-sdk-private-fixture-' in path.read_bytes():
        raise ValueError('MCP discovery logs contain private fixture material.')
    scenarios = evidence.get('scenarios')
    if not isinstance(scenarios, list) or len(scenarios) != 2 or any(not isinstance(item, dict) for item in scenarios) or {item.get('name') for item in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('MCP discovery requires fresh and upgraded main/log databases.')
    fields = ('production_routes', 'official_sdk', 'json_and_sse', 'bounded_pagination', 'strict_contract', 'auth_modes',
              'no_auth_downgrade', 'schema_rejected', 'partial_preserved', 'schema_diff', 'immutable_binding',
              'idempotent_discovery', 'no_http_replay', 'network_outside_transaction', 'live_credential_recheck',
              'egress_guarded', 'secrets_redacted', 'prior_rows_preserved', 'log_isolation', 'restart_preservation',
              'current_role_session', 'configuration_fence', 'audit_atomic', 'caller_deadline')
    events = [json.loads(line) for line in path.read_text(encoding='utf-8-sig').splitlines() if line.strip()]
    passed = {event.get('Test') for event in events if event.get('Action') == 'pass'}
    if any(event.get('Package') != 'github.com/QuantumNous/new-api/router' for event in events):
        raise ValueError('MCP discovery evidence must come from production router acceptance.')
    for scenario in scenarios:
        if (any(scenario.get(field) is not True for field in fields)
                or any(type(scenario.get(field)) is not int or scenario[field] < 1 for field in ('http_requests', 'network_requests', 'list_requests'))
                or any(type(scenario.get(field)) is not int or scenario[field] != value for field, value in (('startup_passes', 3), ('tool_calls', 0), ('real_provider_requests', 0)))):
            raise ValueError('MCP discovery lacks executed network, isolation, restart or no-execution evidence.')
        prefix = 'TestAgentMCPDiscoveryDatabaseMatrix/' + scenario['name'] + '/remote-discovery/'
        if any(prefix + name not in passed for name in ('protocol', 'schema', 'reference', 'duplicate', 'names', 'cursor', 'pages', 'many', 'partial', 'drop', 'oversize')):
            raise ValueError('MCP discovery lacks a completed required fault case.')
    return result


def mcp_egress_log_result(path: Path) -> dict:
    result = go_test_summary(path, 'TestMCPEgressBoundary', 'MCP_EGRESS_BOUNDARY_RESULT ')
    evidence = result['evidence']
    flags = ('default_deny', 'strict_configuration', 'scheme_host_port_bound', 'metadata_blocked', 'ipv4_ipv6_checked',
             'private_exception_scoped', 'dns_all_answers_checked', 'dial_ip_pinned', 'peer_checked', 'redirects_blocked',
             'proxy_ignored', 'tls_verified', 'response_bounded', 'compressed_rejected', 'timeouts_bounded',
             'cancel_releases_capacity', 'no_http_replay', 'errors_redacted', 'public_https_verified')
    if (type(evidence.get('schema_version')) is not int or evidence['schema_version'] != 1 or evidence.get('component') != 'mcp-egress'
            or type(evidence.get('scenarios')) is not int or evidence['scenarios'] != 7
            or type(evidence.get('real_provider_requests')) is not int or evidence['real_provider_requests'] != 0
            or type(evidence.get('public_https_requests')) is not int or evidence['public_https_requests'] != 1
            or any(evidence.get(flag) is not True for flag in flags)
            or any(type(evidence.get(field)) is not int or evidence[field] < 1 for field in ('controlled_requests', 'dns_queries'))):
        raise ValueError('MCP egress evidence lacks executed network, public HTTPS or boundary checks.')
    events = [json.loads(line) for line in path.read_text(encoding='utf-8-sig').splitlines() if line.strip()]
    package = 'github.com/QuantumNous/new-api/service/agentmcp/outbound'
    if any(event.get('Package') != package for event in events):
        raise ValueError('MCP egress evidence must come from the production outbound package.')
    passed = {event.get('Test') for event in events if event.get('Action') == 'pass'}
    scenarios = ('deployment-policy', 'address-boundary', 'http-and-response-limits', 'dns-pinning-and-peer',
                 'tls-and-hostname', 'deadlines-cancellation-and-capacity', 'public-https')
    if result['tests']['top_level_passed'] != 1 or any('TestMCPEgressBoundary/' + name not in passed for name in scenarios):
        raise ValueError('MCP egress evidence lacks a completed required scenario.')
    if any(secret in path.read_bytes() for secret in (b'fixture-private-value', b'PRIVATE KEY-----')):
        raise ValueError('MCP egress raw logs contain private fixture material.')
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--profile', choices=PROFILES, default='foundation')
    parser.add_argument('--base-ref', required=True, help='Reviewed Git baseline; tracked, staged and untracked changes are included.')
    parser.add_argument('--task', required=True, help='Plan task, for example P00-T09.')
    parser.add_argument('--schema-change', action='store_true', help='Add a database-impacting scope; this never waives detected changes.')
    parser.add_argument('--output', type=Path, help='New directory under .local-tests/agent-platform/delivery/.')
    args = parser.parse_args()
    repo = Path(__file__).resolve().parents[3]
    output = args.output or repo / '.local-tests/agent-platform/delivery' / (datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ-') + uuid.uuid4().hex[:8])
    if not output.is_absolute():
        output = repo / output
    try:
        config = json.loads(CONFIG_PATH.read_text(encoding='utf-8-sig'))
    except (OSError, ValueError) as error:
        print('Cannot load gate configuration: ' + str(error), file=sys.stderr)
        return 2
    report = run_gate(repo, config, args.profile, args.base_ref, args.task, output, args.schema_change)
    print(json.dumps({key: report.get(key) for key in ('status', 'scope', 'acceptance', 'output', 'reason')}, ensure_ascii=False), flush=True)
    return {'passed': 0, 'failed': 1, 'incomplete': 2}[report['status']]


if __name__ == '__main__':
    raise SystemExit(main())
