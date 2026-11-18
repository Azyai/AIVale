"""Execute isolated workspace migration and access checks, then stop the server.

This engineering runner does not ship local test sources or accept old evidence.
It never reads application DSNs or controls an installed database service.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import uuid

REPO = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(REPO / '.agents/agent-platform/delivery'))
from gate import (
    agent_config_model_log_result, agent_definition_log_result, database_log_result, go_test_summary, stop_process, workspace_access_log_result,
    workspace_governance_log_result, workspace_grants_log_result, workspace_members_log_result,
    workspace_read_log_result, workspace_write_log_result, run_metadata_log_result,
    run_journal_log_result, run_ledger_log_result, run_worker_log_result, model_broker_log_result, text_runner_log_result, run_api_log_result, run_cancel_log_result, run_closure_log_result, credential_log_result, mcp_catalog_log_result, mcp_discovery_log_result,
)


def run_logged(argv: list[str], env: dict, output: Path, name: str, timeout: int) -> int:
    with (output / (name + '.stdout.log')).open('wb') as stdout, (output / (name + '.stderr.log')).open('wb') as stderr:
        process = subprocess.Popen(
            argv, cwd=REPO, env=env, stdout=stdout, stderr=stderr,
            start_new_session=os.name != 'nt',
            creationflags=subprocess.CREATE_NEW_PROCESS_GROUP if os.name == 'nt' else 0,
        )
        try:
            return process.wait(timeout=timeout)
        except (subprocess.TimeoutExpired, KeyboardInterrupt):
            stop_process(process)
            raise


def studio_log_result(path: Path, engine: str, run_id: str, version: str) -> dict:
    actual = go_test_summary(path, 'TestAgentStudioDatabaseMatrix', 'AGENT_STUDIO_DATABASE_RESULT ')
    evidence = actual['evidence']
    if actual['tests']['top_level_passed'] != 1 or evidence.get('engine') != engine or evidence.get('run_id') != run_id or evidence.get('version') != version or evidence.get('scenarios') != ['fresh', 'upgrade']:
        raise ValueError('Studio receipts must identify this exact engine, run and both database histories.')
    expected = dict(personal_owner_isolation=True, personal_wallet_charge=500, workflow_calls=6, parallel_inflight=True, router_branch_skipped=True, unknown_stopped=True, cancel_before_execution=True, duplicate_calls=0, local_provider=True, node_models=True, builtin_tools=True, skill_snapshot=True, tool_replay=True, tool_failure=True, tool_isolation=True, input_templates=True, agent_instruction_skills=True, agent_skill_calls=3, human_review=True, review_model_calls=2, business_run_pagination=True, business_review_scope=True, business_tasks=True, studio_catalog=True, workspace_member_search=True)
    if any(type(evidence.get(key)) is not type(value) or evidence[key] != value for key, value in expected.items()):
        raise ValueError('Studio execution evidence is incomplete.')
    if any(evidence.get(key) is not True for key in ('agent_archive', 'personal_funding', 'instruction_writer')):
        raise ValueError('Studio authoring, archive and personal funding evidence is incomplete.')
    return actual


def execute(engine: str, output: Path, access: bool = False, read: bool = False, write: bool = False, members: bool = False, grants: bool = False, governance: bool = False, definitions: bool = False, config_validation: bool = False, runs: bool = False, run_journal: bool = False, run_ledger: bool = False, run_worker: bool = False, model_broker: bool = False, text_runner: bool = False, run_api: bool = False, run_cancel: bool = False, run_closure: bool = False, credentials: bool = False, mcp_catalog: bool = False, mcp_discovery: bool = False, studio: bool = False, mcp_invocation: bool = False, knowledge: bool = False) -> dict:
    # Control recovery legitimately closes old executable fixtures. Give this
    # stage the nine non-executing prerequisites and its own fresh Run facts,
    # preserving every earlier row instead of suppressing the real sweeper.
    if studio and any((runs, run_journal, run_ledger, run_worker, model_broker, text_runner, run_api, run_cancel, run_closure, credentials, mcp_catalog, mcp_discovery, mcp_invocation)):
        raise ValueError('Studio acceptance requires a dedicated non-executing prerequisite chain.')
    if knowledge and any((studio, runs, run_journal, run_ledger, run_worker, model_broker, text_runner, run_api, run_cancel, run_closure, credentials, mcp_catalog, mcp_discovery, mcp_invocation)):
        raise ValueError('Knowledge requires a dedicated non-executing prerequisite chain.')
    mcp_discovery = mcp_discovery or mcp_invocation
    mcp_catalog = mcp_catalog or mcp_discovery
    credentials = credentials or mcp_catalog
    if credentials and any((runs, run_journal, run_ledger, run_worker, model_broker, text_runner, run_api, run_cancel, run_closure)):
        raise ValueError('Credentials require their dedicated nine-stage non-executing prerequisite chain.')
    if (run_cancel or run_closure) and any((runs, run_journal, run_ledger, run_worker, model_broker, text_runner, run_api)) or run_cancel and run_closure:
        raise ValueError('Run cancellation and closure each require a dedicated non-executing prerequisite chain; select only one Run mode.')
    text_runner = text_runner or run_api
    model_broker = model_broker or text_runner
    run_worker = run_worker or model_broker
    run_ledger = run_ledger or run_worker
    run_journal = run_journal or run_ledger
    runs = runs or run_journal
    config_validation = config_validation or runs or run_cancel or run_closure or credentials or studio or knowledge
    definitions = definitions or config_validation
    governance = governance or definitions
    grants = grants or governance
    members = members or grants
    write = write or members
    read = read or write
    access = access or read
    run_id = datetime.now(timezone.utc).strftime('%y%m%d%H%M%S') + uuid.uuid4().hex[:8]
    report = {
        'schema_version': 1, 'engine': engine, 'run_id': run_id, 'status': 'incomplete',
        'started_at_utc': datetime.now(timezone.utc).isoformat(),
        'cleanup': {'stopped': False}, 'go_exit_code': None,
        'access_requested': access,
        'read_requested': read,
        'write_requested': write,
        'members_requested': members,
        'grants_requested': grants,
        'governance_requested': governance,
        'definitions_requested': definitions,
        'config_validation_requested': config_validation,
        'runs_requested': runs,
        'run_journal_requested': run_journal,
        'run_ledger_requested': run_ledger,
        'run_worker_requested': run_worker,
        'model_broker_requested': model_broker,
        'text_runner_requested': text_runner,
        'run_api_requested': run_api,
        'run_cancel_requested': run_cancel,
        'run_closure_requested': run_closure,
        'studio_requested': studio,
        'knowledge_requested': knowledge,
        'credentials_requested': credentials,
        'mcp_catalog_requested': mcp_catalog,
        'mcp_discovery_requested': mcp_discovery,
    }
    owned_output = None
    state_path = None
    script = None
    pwsh = shutil.which('pwsh')
    try:
        requested = output if output.is_absolute() else REPO / output
        for component in (requested, *requested.parents):
            if component.is_symlink() or getattr(component, 'is_junction', lambda: False)():
                raise ValueError('Local output must not traverse links or junctions.')
            if component == REPO:
                break
        allowed = REPO / '.local-tests/agent-platform/delivery'
        output = requested.resolve()
        if output == allowed or not output.is_relative_to(allowed) or output.exists():
            raise ValueError('Output must be a new directory inside the ignored delivery tree.')
        if subprocess.run(['git', 'check-ignore', '-q', '--', str(output.relative_to(REPO) / 'result.json')], cwd=REPO, check=False).returncode != 0:
            raise ValueError('Output must be ignored by Git.')
        output.mkdir(parents=True)
        owned_output = output
        if not shutil.which('go') or not (REPO / 'model/agent_workspace_database_test.go').is_file():
            raise ValueError('Go and the required local workspace database test must exist.')
        if access and not (REPO / 'service/agent/workspace_access_database_test.go').is_file():
            raise ValueError('The required local workspace access database test is missing.')
        if read and not (REPO / 'router/agent_workspace_read_database_test.go').is_file():
            raise ValueError('The required local workspace HTTP read database test is missing.')
        if write and not (REPO / 'router/agent_workspace_write_database_test.go').is_file():
            raise ValueError('The required local workspace lifecycle database test is missing.')
        if members and not (REPO / 'router/agent_workspace_members_database_test.go').is_file():
            raise ValueError('The required local workspace members database test is missing.')
        if grants and not (REPO / 'router/agent_token_grant_database_test.go').is_file():
            raise ValueError('The required local workspace token grant database test is missing.')
        if governance and not (REPO / 'router/agent_token_grant_renewal_database_test.go').is_file():
            raise ValueError('The required local workspace token grant renewal database test is missing.')
        if definitions and not (REPO / 'model/agent_definition_database_test.go').is_file():
            raise ValueError('The required local Agent definition database test is missing.')
        if config_validation and not (REPO / 'service/agent/agent_config_model_database_test.go').is_file():
            raise ValueError('The required local Agent config model database test is missing.')
        if runs and any(not (REPO / name).is_file() for name in ('model/agent_run_database_test.go', 'router/agent_run_database_test.go')):
            raise ValueError('The required local Run metadata migration and behavior tests are missing.')
        if run_journal and any(not (REPO / name).is_file() for name in ('model/agent_run_journal_database_test.go', 'router/agent_run_journal_database_test.go')):
            raise ValueError('The required local Run journal migration and application tests are missing.')
        if run_ledger and any(not (REPO / name).is_file() for name in ('model/agent_run_ledger_database_test.go', 'router/agent_run_ledger_database_test.go')):
            raise ValueError('The required local Run ledger migration and application tests are missing.')
        if run_worker and not (REPO / 'router/agent_run_worker_database_test.go').is_file():
            raise ValueError('The required local Run worker database test is missing.')
        if model_broker and not (REPO / 'router/agent_model_broker_database_test.go').is_file():
            raise ValueError('The required local model broker database test is missing.')
        if run_api and not (REPO / 'router/agent_run_database_test.go').is_file():
            raise ValueError('The required local Run API database test is missing.')
        if run_cancel and any(not (REPO / name).is_file() for name in ('router/agent_run_database_test.go', 'router/agent_model_broker_database_test.go', 'router/agent_run_ledger_database_test.go')):
            raise ValueError('The required local Run cancellation cases and shared fixtures are missing.')
        if studio and any(not (REPO / name).is_file() for name in ('router/agent_personal_execution_test.go', 'router/agent_workflow_resources_test.go', 'router/agent_workflow_input_test.go', 'router/agent_instruction_skills_test.go', 'router/agent_workflow_review_test.go', 'router/agent_studio_catalog_test.go')):
            raise ValueError('Local Studio acceptance cases are required.')
        if studio and any(not (REPO / name).is_file() for name in ('router/agent_definition_archive_test.go', 'router/agent_personal_funding_test.go', 'router/agent_instruction_writer_test.go')):
            raise ValueError('Local Studio authoring, archive and personal funding cases are required.')
        if run_closure and any(not (REPO / name).is_file() for name in ('router/agent_run_closure_test.go', 'router/agent_run_database_test.go', 'router/agent_model_broker_database_test.go', 'router/agent_run_ledger_database_test.go', 'router/agent_run_worker_database_test.go')):
            raise ValueError('The required local Run closure process cases and shared fixtures are missing.')
        if knowledge and not (REPO / 'router/agent_knowledge_database_test.go').is_file():
            raise ValueError('Local Knowledge acceptance cases are required.')
        env = os.environ.copy()
        if mcp_invocation:
            if not (REPO / 'router/agent_mcp_invocation_test.go').is_file():
                raise ValueError('Required local MCP invocation cases are missing.')
            report['mcp_invocation_requested'] = True
        if mcp_discovery and not (REPO / 'router/agent_mcp_discovery_test.go').is_file():
            raise ValueError('Required local remote MCP discovery cases are missing.')
        if mcp_catalog and not (REPO / 'router/agent_mcp_database_test.go').is_file():
            raise ValueError('Required local MCP catalog migration and isolation cases are missing.')
        if credentials and any(not (REPO / name).is_file() for name in ('router/agent_credential_database_test.go', 'router/agent_run_database_test.go', 'router/agent_model_broker_database_test.go', 'router/agent_run_worker_database_test.go')):
            raise ValueError('Required local credential migration, security and shared fixtures are missing.')
        if runs:
            for name in ('TEST_AGENT_DEFINITION_READ', 'TEST_AGENT_DEFINITION_WRITE', 'TEST_AGENT_DEFINITION_PUBLISH', 'TEST_AGENT_DEFINITION_LIFECYCLE', 'TEST_AGENT_EDITOR'):
                env[name] = '1'
        env['GOWORK'] = 'off'
        env['TEST_AGENT_WORKSPACE_ENGINE'] = engine
        env['TEST_AGENT_WORKSPACE_RUN_ID'] = run_id
        if engine == 'sqlite':
            run_directory = output / 'sqlite'
            run_directory.mkdir()
            dsns = {role: str(run_directory / (role + '.db')) for role in ('fresh', 'freshLog', 'upgrade', 'upgradeLog')}
        else:
            if os.name != 'nt' or not pwsh:
                raise ValueError('Native service fixtures currently require Windows and PowerShell 7.')
            folder = 'mysql' if engine == 'mysql' else 'postgres'
            script = REPO / '.agents/agent-platform' / folder / 'environment.ps1'
            run_directory = REPO / '.local-tests/agent-platform' / folder / run_id
            for component in (run_directory, *run_directory.parents):
                if component.is_symlink() or getattr(component, 'is_junction', lambda: False)():
                    raise ValueError('The environment directory must not traverse links.')
                if component == REPO:
                    break
            if run_directory.exists():
                raise ValueError('Refusing to reuse or clean up an existing database environment.')
            state_path = run_directory / 'environment.json'
            if engine == 'mysql':
                binary = Path(os.environ.get('AIVALE_TEST_MYSQL_BIN', r'C:\Program Files\MySQL\MySQL Server 26.7\bin'))
                binary_arg, executable = '-MySqlBin', 'mysqld.exe'
            else:
                binary = Path(os.environ.get('AIVALE_TEST_POSTGRES_BIN', str(REPO / '.local-tests/agent-platform/tools/postgresql-18.6-5/pgsql/bin')))
                binary_arg, executable = '-PostgresBin', 'postgres.exe'
            if not binary.is_absolute() or not (binary / executable).is_file() or not script.is_file():
                raise ValueError('The configured isolated database binaries or environment tool are missing.')
            start = [pwsh, '-NoLogo', '-NoProfile', '-NonInteractive', '-File', str(script), '-Action', 'Start', binary_arg, str(binary), '-RunId', run_id]
            report['start_argv'] = start
            if run_logged(start, env, output, 'environment-start', 240) != 0:
                raise ValueError('Isolated database startup failed; inspect local startup logs.')
            state = json.loads(state_path.read_text(encoding='utf-8-sig'))
            expected_purpose = 'p00-t03-mysql' if engine == 'mysql' else 'p01-t01-postgres'
            if state.get('runId') != run_id or state.get('purpose') != expected_purpose or state.get('status') != 'running':
                raise ValueError('The isolated environment state identity is invalid.')
            dsns = state['dsns']
        env['TEST_AGENT_WORKSPACE_RUN_DIRECTORY'] = str(run_directory)
        for role, suffix in {'fresh': 'FRESH', 'freshLog': 'FRESH_LOG', 'upgrade': 'UPGRADE', 'upgradeLog': 'UPGRADE_LOG'}.items():
            env['TEST_AGENT_WORKSPACE_' + suffix + '_DSN'] = dsns[role]
        argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './model', '-run', '^TestAgentWorkspaceDatabaseMatrix$']
        report['go_argv'] = argv
        report['go_exit_code'] = run_logged(argv, env, output, 'go-test', 330)
        if report['go_exit_code'] != 0:
            report['status'] = 'failed'
            raise ValueError('The real database test failed; inspect ignored Go logs.')
        report.update(database_log_result(output / 'go-test.stdout.log', engine, run_id))
        if access:
            access_argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './service/agent', '-run', '^TestAgentWorkspaceAccessDatabaseMatrix$']
            report['access_go_argv'] = access_argv
            report['access_go_exit_code'] = run_logged(access_argv, env, output, 'access-go-test', 330)
            if report['access_go_exit_code'] != 0:
                report['status'] = 'failed'
                raise ValueError('The real workspace access test failed; inspect ignored Go logs.')
            actual_access = workspace_access_log_result(output / 'access-go-test.stdout.log', engine, run_id)
            if actual_access['tests']['top_level_passed'] != 1 or actual_access['evidence']['version'] != report['evidence']['version']:
                raise ValueError('Workspace access must match the migration database version and exact test.')
            report['access_tests'] = actual_access['tests']
            report['access_evidence'] = actual_access['evidence']
        if read:
            read_argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './router', '-run', '^TestAgentWorkspaceReadDatabaseMatrix$']
            report['read_go_argv'] = read_argv
            report['read_go_exit_code'] = run_logged(read_argv, env, output, 'read-go-test', 330)
            if report['read_go_exit_code'] != 0:
                report['status'] = 'failed'
                raise ValueError('The real workspace HTTP read test failed; inspect ignored Go logs.')
            actual_read = workspace_read_log_result(output / 'read-go-test.stdout.log', engine, run_id)
            if actual_read['tests']['top_level_passed'] != 1 or actual_read['evidence']['version'] != report['evidence']['version']:
                raise ValueError('Workspace HTTP read must match the migration database version and exact test.')
            report['read_tests'] = actual_read['tests']
            report['read_evidence'] = actual_read['evidence']
        if write:
            write_argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './router', '-run', '^TestAgentWorkspaceWriteDatabaseMatrix$']
            report['write_go_argv'] = write_argv
            report['write_go_exit_code'] = run_logged(write_argv, env, output, 'write-go-test', 330)
            if report['write_go_exit_code'] != 0:
                report['status'] = 'failed'
                raise ValueError('The real workspace lifecycle test failed; inspect ignored Go logs.')
            actual_write = workspace_write_log_result(output / 'write-go-test.stdout.log', engine, run_id)
            if actual_write['tests']['top_level_passed'] != 1 or actual_write['evidence']['version'] != report['evidence']['version']:
                raise ValueError('Workspace lifecycle must match the migration database version and exact test.')
            report['write_tests'] = actual_write['tests']
            report['write_evidence'] = actual_write['evidence']
        if members:
            members_argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './router', '-run', '^TestAgentWorkspaceMembersDatabaseMatrix$']
            report['members_go_argv'] = members_argv
            report['members_go_exit_code'] = run_logged(members_argv, env, output, 'members-go-test', 330)
            if report['members_go_exit_code'] != 0:
                report['status'] = 'failed'
                raise ValueError('The real workspace members test failed; inspect ignored Go logs.')
            actual_members = workspace_members_log_result(output / 'members-go-test.stdout.log', engine, run_id)
            if actual_members['tests']['top_level_passed'] != 1 or actual_members['evidence']['version'] != report['evidence']['version']:
                raise ValueError('Workspace members must match the migration database version and exact test.')
            report['members_tests'] = actual_members['tests']
            report['members_evidence'] = actual_members['evidence']
        if grants:
            grants_argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './router', '-run', '^TestAgentTokenGrantDatabaseMatrix$']
            report['grants_go_argv'] = grants_argv
            report['grants_go_exit_code'] = run_logged(grants_argv, env, output, 'grants-go-test', 330)
            if report['grants_go_exit_code'] != 0:
                report['status'] = 'failed'
                raise ValueError('The real workspace token grant test failed; inspect ignored Go logs.')
            actual_grants = workspace_grants_log_result(output / 'grants-go-test.stdout.log', engine, run_id)
            if actual_grants['tests']['top_level_passed'] != 1 or actual_grants['evidence']['version'] != report['evidence']['version']:
                raise ValueError('Workspace token grants must match the migration database version and exact test.')
            report['grants_tests'] = actual_grants['tests']
            report['grants_evidence'] = actual_grants['evidence']
        if governance:
            argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './router', '-run', '^TestAgentTokenGrantRenewalDatabaseMatrix$']
            report['governance_go_argv'] = argv
            report['governance_go_exit_code'] = run_logged(argv, env, output, 'governance-go-test', 330)
            if report['governance_go_exit_code'] != 0:
                report['status'] = 'failed'
                raise ValueError('The real workspace token grant renewal test failed; inspect ignored Go logs.')
            actual_governance = workspace_governance_log_result(output / 'governance-go-test.stdout.log', engine, run_id)
            if actual_governance['tests']['top_level_passed'] != 1 or actual_governance['evidence']['version'] != report['evidence']['version']:
                raise ValueError('Workspace token grant renewal must match the migration database version and exact test.')
            report['governance_tests'] = actual_governance['tests']
            report['governance_evidence'] = actual_governance['evidence']
        if definitions:
            definitions_argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './model', '-run', '^TestAgentDefinitionDatabaseMatrix$']
            report['definitions_go_argv'] = definitions_argv
            report['definitions_go_exit_code'] = run_logged(definitions_argv, env, output, 'definitions-go-test', 330)
            if report['definitions_go_exit_code'] != 0:
                report['status'] = 'failed'
                raise ValueError('The real Agent definition database test failed; inspect ignored Go logs.')
            actual_definitions = agent_definition_log_result(output / 'definitions-go-test.stdout.log', engine, run_id)
            if actual_definitions['tests']['top_level_passed'] != 1 or actual_definitions['evidence']['version'] != report['evidence']['version']:
                raise ValueError('Agent definitions must match the migration database version and exact test.')
            report['definitions_tests'] = actual_definitions['tests']
            report['definitions_evidence'] = actual_definitions['evidence']
        if config_validation:
            config_argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './service/agent', '-run', '^TestAgentConfigModelDatabaseMatrix$']
            report['config_validation_go_argv'] = config_argv
            report['config_validation_go_exit_code'] = run_logged(config_argv, env, output, 'config-validation-go-test', 330)
            if report['config_validation_go_exit_code'] != 0:
                report['status'] = 'failed'
                raise ValueError('The real Agent configuration validation test failed; inspect ignored Go logs.')
            actual_config = agent_config_model_log_result(output / 'config-validation-go-test.stdout.log', engine, run_id)
            if actual_config['tests']['top_level_passed'] != 1 or actual_config['evidence']['version'] != report['evidence']['version']:
                raise ValueError('Agent config validation must match the migration database version and exact test.')
            report['config_validation_tests'] = actual_config['tests']
            report['config_validation_evidence'] = actual_config['evidence']
        if runs:
            output_text = ''.join(json.loads(line).get('Output', '') for line in (output / 'read-go-test.stdout.log').read_text(encoding='utf8').splitlines() if line.strip())
            report['definition_http_regression'] = {}
            for marker in ('AGENT_DEFINITION_READ_HTTP_RESULT ', 'AGENT_DEFINITION_WRITE_HTTP_RESULT ', 'AGENT_DEFINITION_PUBLISH_HTTP_RESULT ', 'AGENT_DEFINITION_LIFECYCLE_HTTP_RESULT ', 'AGENT_EDITOR_HTTP_RESULT '):
                summaries = [json.loads(line.split(marker, 1)[1]) for line in output_text.splitlines() if marker in line]
                if len(summaries) != 2 or {item.get('scenario') for item in summaries} != {'fresh', 'upgrade'}:
                    raise ValueError('Run metadata prerequisites lack complete definition/editor HTTP regression markers.')
                for item in summaries:
                    count = item.get('http_requests')
                    if item.get('engine') != engine or item.get('run_id') != run_id or type(count) is not int or count < 1 or any(value is False for value in item.values()):
                        raise ValueError('Definition/editor HTTP regression identity, request count or assertion is invalid.')
                report['definition_http_regression'][marker.strip()] = summaries
            for label, package, test, marker, metadata in (
                ('runs', './model', 'TestAgentRunDatabaseMatrix', 'AGENT_RUN_DATABASE_RESULT ', False),
                ('run_metadata', './router', 'TestAgentRunMetadataDatabaseMatrix', 'AGENT_RUN_METADATA_RESULT ', True),
            ):
                argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', package, '-run', '^' + test + '$']
                report[label + '_go_argv'] = argv
                report[label + '_go_exit_code'] = run_logged(argv, env, output, label + '-go-test', 330)
                if report[label + '_go_exit_code'] != 0:
                    report['status'] = 'failed'
                    raise ValueError('The real Run metadata ' + label + ' stage failed; inspect ignored Go logs.')
                actual_run = run_metadata_log_result(output / (label + '-go-test.stdout.log'), engine, run_id, test, marker, metadata)
                if actual_run['tests']['top_level_passed'] != 1 or actual_run['evidence']['version'] != report['evidence']['version']:
                    raise ValueError('Run metadata must match the migration database version and exact test.')
                report[label + '_tests'] = actual_run['tests']
                report[label + '_evidence'] = actual_run['evidence']
        if run_journal:
            for label, package, marker, application in (
                ('run_journal_storage', './model', 'AGENT_RUN_JOURNAL_DATABASE_RESULT ', False),
                ('run_journal_application', './router', 'AGENT_RUN_JOURNAL_APPLICATION_RESULT ', True),
            ):
                test = 'TestAgentRunJournalDatabaseMatrix'
                argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', package, '-run', '^' + test + '$']
                report[label + '_go_argv'] = argv
                report[label + '_go_exit_code'] = run_logged(argv, env, output, label + '-go-test', 330)
                if report[label + '_go_exit_code'] != 0:
                    report['status'] = 'failed'
                    raise ValueError('The real Run journal ' + label + ' stage failed; inspect ignored Go logs.')
                actual = run_journal_log_result(output / (label + '-go-test.stdout.log'), engine, run_id, marker, application)
                if actual['tests']['top_level_passed'] != 1 or actual['evidence']['version'] != report['evidence']['version']:
                    raise ValueError('Run journal must match the migration database version and exact test.')
                report[label + '_tests'] = actual['tests']
                report[label + '_evidence'] = actual['evidence']
        if run_ledger:
            for label, package, marker, application in (
                ('run_ledger_storage', './model', 'AGENT_RUN_LEDGER_DATABASE_RESULT ', False),
                ('run_ledger_application', './router', 'AGENT_RUN_LEDGER_APPLICATION_RESULT ', True),
            ):
                test = 'TestAgentRunLedgerDatabaseMatrix'
                argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', package, '-run', '^' + test + '$']
                report[label + '_go_argv'] = argv
                report[label + '_go_exit_code'] = run_logged(argv, env, output, label + '-go-test', 330)
                if report[label + '_go_exit_code'] != 0:
                    report['status'] = 'failed'
                    raise ValueError('The real Run ledger ' + label + ' stage failed; inspect ignored Go logs.')
                actual = run_ledger_log_result(output / (label + '-go-test.stdout.log'), engine, run_id, marker, application)
                if actual['tests']['top_level_passed'] != 1 or actual['evidence']['version'] != report['evidence']['version']:
                    raise ValueError('Run ledger must match the migration database version and exact test.')
                report[label + '_tests'] = actual['tests']
                report[label + '_evidence'] = actual['evidence']
        if run_worker:
            test = 'TestAgentRunWorkerDatabaseMatrix'
            argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './router', '-run', '^' + test + '$']
            report['run_worker_go_argv'] = argv
            report['run_worker_go_exit_code'] = run_logged(argv, env, output, 'run-worker-go-test', 330)
            if report['run_worker_go_exit_code'] != 0:
                report['status'] = 'failed'
                raise ValueError('The real Run worker stage failed; inspect ignored Go logs.')
            actual = run_worker_log_result(output / 'run-worker-go-test.stdout.log', engine, run_id)
            if actual['tests']['top_level_passed'] != 1 or actual['evidence']['version'] != report['evidence']['version']:
                raise ValueError('Run worker must match the migration database version and exact test.')
            report['run_worker_tests'] = actual['tests']
            report['run_worker_evidence'] = actual['evidence']
        if model_broker:
            test = 'TestAgentModelBrokerDatabaseMatrix'
            argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './router', '-run', '^' + test + '$']
            report['model_broker_go_argv'] = argv
            report['model_broker_go_exit_code'] = run_logged(argv, env, output, 'model-broker-go-test', 330)
            if report['model_broker_go_exit_code'] != 0:
                report['status'] = 'failed'
                raise ValueError('The real model broker stage failed; inspect ignored Go logs.')
            actual = model_broker_log_result(output / 'model-broker-go-test.stdout.log', engine, run_id)
            if actual['tests']['top_level_passed'] != 1 or actual['evidence']['version'] != report['evidence']['version']:
                raise ValueError('Model broker must match the migration database version and exact test.')
            report['model_broker_tests'] = actual['tests']
            report['model_broker_evidence'] = actual['evidence']
        if text_runner:
            test = 'TestAgentTextRunnerDatabaseMatrix'
            argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './router', '-run', '^' + test + '$']
            report['text_runner_go_argv'] = argv
            report['text_runner_go_exit_code'] = run_logged(argv, env, output, 'text-runner-go-test', 330)
            if report['text_runner_go_exit_code'] != 0:
                report['status'] = 'failed'
                raise ValueError('The real single-Agent text runner stage failed; inspect ignored Go logs.')
            actual = text_runner_log_result(output / 'text-runner-go-test.stdout.log', engine, run_id)
            if actual['tests']['top_level_passed'] != 1 or actual['evidence']['version'] != report['evidence']['version']:
                raise ValueError('Text runner must match the migration database version and exact test.')
            report['text_runner_tests'] = actual['tests']
            report['text_runner_evidence'] = actual['evidence']
        if run_api:
            test = 'TestAgentRunAPIDatabaseMatrix'
            argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './router', '-run', '^' + test + '$']
            report['run_api_go_argv'] = argv
            report['run_api_go_exit_code'] = run_logged(argv, env, output, 'run-api-go-test', 330)
            if report['run_api_go_exit_code'] != 0:
                report['status'] = 'failed'
                raise ValueError('The real Run API stage failed; inspect ignored Go logs.')
            actual = run_api_log_result(output / 'run-api-go-test.stdout.log', engine, run_id)
            if actual['tests']['top_level_passed'] != 1 or actual['evidence']['version'] != report['evidence']['version']:
                raise ValueError('Run API must match the migration database version and exact test.')
            report['run_api_tests'] = actual['tests']
            report['run_api_evidence'] = actual['evidence']
        if run_cancel:
            argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './router', '-run', '^TestAgentRunCancellationDatabaseMatrix$']
            report['run_cancel_go_argv'] = argv
            report['run_cancel_go_exit_code'] = run_logged(argv, env, output, 'run-cancel-go-test', 330)
            if report['run_cancel_go_exit_code'] != 0:
                report['status'] = 'failed'
                raise ValueError('The real Run cancellation stage failed; inspect ignored Go logs.')
            actual = run_cancel_log_result(output / 'run-cancel-go-test.stdout.log', engine, run_id)
            if actual['tests']['top_level_passed'] != 1 or actual['evidence']['version'] != report['evidence']['version']:
                raise ValueError('Run cancellation must match the migration database version and exact test.')
            report['run_cancel_tests'] = actual['tests']
            report['run_cancel_evidence'] = actual['evidence']
        if run_closure:
            argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './router', '-run', '^TestAgentRunClosureDatabaseMatrix$']
            report['run_closure_go_argv'] = argv
            report['run_closure_go_exit_code'] = run_logged(argv, env, output, 'run-closure-go-test', 330)
            if report['run_closure_go_exit_code'] != 0:
                report['status'] = 'failed'
                raise ValueError('The real Run closure stage failed; inspect ignored Go and owned-worker logs.')
            actual = run_closure_log_result(output / 'run-closure-go-test.stdout.log', engine, run_id)
            if actual['tests']['top_level_passed'] != 1 or actual['evidence']['version'] != report['evidence']['version']:
                raise ValueError('Run closure must match the migration database version and exact test.')
            report['run_closure_tests'] = actual['tests']
            report['run_closure_evidence'] = actual['evidence']
        if credentials:
            argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './router', '-run', '^TestAgentCredentialDatabaseMatrix$']
            report['credentials_go_argv'] = argv
            report['credentials_go_exit_code'] = run_logged(argv, env, output, 'credentials-go-test', 330)
            if report['credentials_go_exit_code'] != 0:
                report['status'] = 'failed'
                raise ValueError('The real credential migration and security stage failed; inspect ignored logs.')
            actual = credential_log_result(output / 'credentials-go-test.stdout.log', engine, run_id)
            if actual['tests']['top_level_passed'] != 1 or actual['evidence']['version'] != report['evidence']['version']:
                raise ValueError('Credential evidence must match this migration database version and exact test.')
            report['credentials_tests'] = actual['tests']
            report['credentials_evidence'] = actual['evidence']
        if mcp_catalog:
            argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './router', '-run', '^TestAgentMCPCatalogDatabaseMatrix$']
            report['mcp_catalog_go_argv'] = argv
            report['mcp_catalog_go_exit_code'] = run_logged(argv, env, output, 'mcp-catalog-go-test', 330)
            if report['mcp_catalog_go_exit_code'] != 0:
                report['status'] = 'failed'
                raise ValueError('The real MCP catalog migration and isolation stage failed; inspect ignored logs.')
            actual = mcp_catalog_log_result(output / 'mcp-catalog-go-test.stdout.log', engine, run_id)
            if actual['tests']['top_level_passed'] != 1 or actual['evidence']['version'] != report['evidence']['version']:
                raise ValueError('MCP catalog evidence must match this migration database version and exact test.')
            report['mcp_catalog_tests'] = actual['tests']
            report['mcp_catalog_evidence'] = actual['evidence']
        if mcp_discovery:
            argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './router', '-run', '^TestAgentMCPDiscoveryDatabaseMatrix$']
            report['mcp_discovery_go_argv'] = argv
            report['mcp_discovery_go_exit_code'] = run_logged(argv, env, output, 'mcp-discovery-go-test', 330)
            if report['mcp_discovery_go_exit_code'] != 0:
                report['status'] = 'failed'
                raise ValueError('The real MCP discovery HTTP and database stage failed; inspect ignored logs.')
            actual = mcp_discovery_log_result(output / 'mcp-discovery-go-test.stdout.log', engine, run_id)
            if actual['tests']['top_level_passed'] != 1 or actual['evidence']['version'] != report['evidence']['version']:
                raise ValueError('MCP discovery evidence must match this migration database version and exact test.')
            report['mcp_discovery_tests'] = actual['tests']
            report['mcp_discovery_evidence'] = actual['evidence']
        if mcp_invocation:
            # Keep the new receipt independent of the discovery/catalog gates.
            # The dedicated runner validates both the old prerequisite chain
            # and this additional stage after normal owned-environment cleanup.
            from invocation import execute_stage
            report.update(execute_stage(env, output, engine, run_id, report['evidence']['version']))
            if report['status'] == 'failed':
                raise ValueError(report['reason'])
        if studio:
            argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', './router', '-run', '^TestAgentStudioDatabaseMatrix$']
            report['studio_go_argv'] = argv
            report['studio_go_exit_code'] = run_logged(argv, env, output, 'studio-go-test', 330)
            if report['studio_go_exit_code'] != 0:
                report['status'] = 'failed'
                raise ValueError('Studio execution acceptance failed; inspect ignored logs.')
            actual = studio_log_result(output / 'studio-go-test.stdout.log', engine, run_id, report['evidence']['version'])
            evidence = actual['evidence']
            report['studio_tests'], report['studio_evidence'] = actual['tests'], evidence
        if knowledge:
            from knowledge import execute_stage
            report.update(execute_stage(env, output, engine, run_id, report['evidence']['version']))
            if report['status'] == 'failed':
                raise ValueError(report['reason'])
        report['status'] = 'passed'
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError, KeyboardInterrupt) as error:
        report['reason'] = str(error) or type(error).__name__
    finally:
        if owned_output is not None:
            try:
                if engine == 'sqlite':
                    report['cleanup'] = {'stopped': True, 'method': 'test process exited and its database handles closed'}
                elif state_path is not None and state_path.is_file():
                    state = json.loads(state_path.read_text(encoding='utf-8-sig'))
                    if state.get('runId') != run_id:
                        raise ValueError('Refusing cleanup of an environment with another run identity.')
                    if state.get('status') == 'running':
                        stop = [pwsh, '-NoLogo', '-NoProfile', '-NonInteractive', '-File', str(script), '-Action', 'Stop', '-RunId', run_id]
                        report['stop_exit_code'] = run_logged(stop, os.environ.copy(), owned_output, 'environment-stop', 90)
                        state = json.loads(state_path.read_text(encoding='utf-8-sig'))
                    report['cleanup'] = {'stopped': state.get('status') == 'stopped' and report.get('stop_exit_code', 0) == 0, 'state': str(state_path)}
                    if not report['cleanup']['stopped']:
                        raise ValueError('Normal shutdown of the isolated database was not confirmed.')
                else:
                    report['cleanup'] = {'stopped': False, 'reason': 'No completed environment state was created; inspect startup cleanup logs.'}
            except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError, KeyboardInterrupt) as error:
                report['cleanup'] = {'stopped': False, 'reason': str(error) or type(error).__name__}
            if report['status'] == 'passed' and not report['cleanup']['stopped']:
                report['status'] = 'incomplete'
                report['reason'] = 'Database checks passed but environment shutdown did not complete.'
            report['completed_at_utc'] = datetime.now(timezone.utc).isoformat()
            (owned_output / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return report



def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--engine', choices=('sqlite', 'mysql', 'postgresql'), required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--access', action='store_true', help='After migration validation, execute P01-T02 live workspace authorization cases.')
    parser.add_argument('--read', action='store_true', help='Execute migration, access and P01-T03 real workspace HTTP read stages in order.')
    parser.add_argument('--write', action='store_true', help='Execute migration, access, reads and P01-T04 lifecycle stages in order.')
    parser.add_argument('--members', action='store_true', help='Execute the four prerequisite stages and P01-T05 members in order.')
    parser.add_argument('--grants', action='store_true', help='Execute the five prerequisite stages and P01-T06 token grants in order.')
    parser.add_argument('--governance', action='store_true', help='Execute the six prerequisite stages and P01-T07 token grant governance in order.')
    parser.add_argument('--definitions', action='store_true', help='Execute the seven prerequisite stages and P02-T01 Agent definition persistence in order.')
    parser.add_argument('--config-validation', action='store_true', help='Execute the eight prerequisite stages and P02-T02 model and workspace policy checks in order.')
    parser.add_argument('--runs', action='store_true', help='Execute all prerequisite stages, Run metadata migration and internal creation checks; no runtime execution.')
    parser.add_argument('--run-journal', action='store_true', help='Execute all 11 prerequisites plus Run steps/events migration and recoverable notification delivery; no worker or model execution.')
    parser.add_argument('--run-ledger', action='store_true', help='Execute all 13 prerequisites plus budget reservation and gateway/usage ledger migration and atomic application checks; no worker or model dispatch.')
    parser.add_argument('--run-worker', action='store_true', help='Execute all 15 prerequisites and real worker claim, heartbeat, fencing and safe recovery checks.')
    parser.add_argument('--model-broker', action='store_true', help='Execute all 16 prerequisites and internal model broker authentication, relay and isolated local-upstream billing checks; no real provider spend.')
    parser.add_argument('--text-runner', action='store_true', help='Execute all 17 prerequisites and real worker/Eino, mTLS broker, local-upstream relay, output and terminal persistence checks; no real provider spend.')
    parser.add_argument('--run-api', action='store_true', help='Execute all 18 prerequisites and real session/model-Token Run admission, queries and resumable authorized SSE; local upstream only, no real provider spend.')
    parser.add_argument('--run-cancel', action='store_true', help='Execute nine non-executing prerequisites and dedicated fresh/upgrade cancellation, deadline, fencing and financial-outcome checks; ten stages, local upstream only.')
    parser.add_argument('--run-closure', action='store_true', help='Execute nine non-executing prerequisites and dedicated dual-customer, worker process termination, recovery and billing checks; ten stages, local upstream only.')
    parser.add_argument('--credentials', action='store_true', help='Execute nine non-executing prerequisites and credential encryption, management, migration and restart checks; no outbound requests.')
    parser.add_argument('--mcp-catalog', action='store_true', help='Execute nine non-executing prerequisites, credentials and MCP catalog migration, binding isolation and restart checks; no outbound requests.')
    parser.add_argument('--mcp-discovery', action='store_true', help='Execute nine non-executing prerequisites, credentials, MCP catalog and real guarded SDK HTTP discovery; twelve stages, local fixtures only.')
    parser.add_argument('--studio', action='store_true', help='Run owner-scoped personal and workflow execution acceptance.')
    args = parser.parse_args()
    if (args.credentials or args.mcp_catalog or args.mcp_discovery) and any((args.runs, args.run_journal, args.run_ledger, args.run_worker, args.model_broker, args.text_runner, args.run_api, args.run_cancel, args.run_closure)):
        parser.error('--credentials requires a dedicated invocation without other Run modes.')
    if (args.run_cancel or args.run_closure) and any((args.runs, args.run_journal, args.run_ledger, args.run_worker, args.model_broker, args.text_runner, args.run_api)) or args.run_cancel and args.run_closure:
        parser.error('--run-cancel and --run-closure each require a separate invocation without earlier Run stage flags.')
    report = execute(args.engine, args.output, args.access, args.read, args.write, args.members, args.grants, args.governance, args.definitions, args.config_validation, args.runs, args.run_journal, args.run_ledger, args.run_worker, args.model_broker, args.text_runner, args.run_api, args.run_cancel, args.run_closure, args.credentials, args.mcp_catalog, args.mcp_discovery, args.studio)
    print(json.dumps({key: report.get(key) for key in ('engine', 'status', 'run_id', 'reason', 'cleanup')}, ensure_ascii=False))
    return {'passed': 0, 'failed': 1, 'incomplete': 2}[report['status']]


if __name__ == '__main__':
    raise SystemExit(main())
