"""Dataset HTTP/storage acceptance on new owned local SQLite/MySQL/PostgreSQL DBs.

Requires ignored local Go cases. Application DSNs and deployed instances are not
read. Each engine gets fresh/upgrade databases and separate log databases.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import uuid

REPO = Path(__file__).resolve().parents[3]
shared_spec = importlib.util.spec_from_file_location('aivale_agent_database_matrix', REPO / '.agents/agent-platform/database/matrix.py')
shared = importlib.util.module_from_spec(shared_spec)
shared_spec.loader.exec_module(shared)
go_test_summary = shared.go_test_summary


def repository_inputs() -> dict[str, str]:
    names = subprocess.check_output(['git','ls-files','-z','--cached','--others','--exclude-standard','--','*.go','go.mod','go.sum'],cwd=REPO).decode().rstrip('\0').split('\0')
    paths = {REPO / name for name in names if name}
    for folder in ('model','router','service/agent'):
        paths.update((REPO / folder).rglob('*_test.go'))
    paths.update(REPO / name for name in ('.agents/agent-platform/database/matrix.py','.agents/agent-platform/delivery/gate.py','.agents/agent-platform/mysql/environment.ps1','.agents/agent-platform/postgres/environment.ps1','.agents/data-platform/database/matrix.py','.local-tests/datasets/runner_test.py'))
    result = {}
    for path in sorted(paths):
        if not path.is_file():
            raise ValueError('Required local acceptance input is missing: ' + str(path.relative_to(REPO)))
        result[path.relative_to(REPO).as_posix()] = hashlib.sha256(path.read_bytes()).hexdigest()
    return result


def inputs() -> dict[str, str]:
    # Freeze the dataset implementation and direct shared runtime dependencies.
    # Unrelated knowledge/workflow/business development can continue; full Go
    # snapshots are separately recorded for every engine and never certified.
    exact = {'go.mod','go.sum','router/api-router.go','router/dataset-router.go',
             'router/dataset_database_test.go','router/agent_workspace_read_database_test.go',
             'router/agent_workspace_write_database_test.go','model/agent_workspace_database_test.go',
             '.local-tests/datasets/runner_test.py'}
    prefixes = ('common/','middleware/','model/','service/agent/','service/dataset/',
                'repository/dataset/','controller/dataset/','pkg/agentapi/','types/agent/', '.agents/')
    result = {}
    for name, digest in repository_inputs().items():
        relevant = name in exact or (name.startswith(prefixes) and not name.endswith('_test.go')) or (name.startswith('service/') and name.count('/') == 1 and not name.endswith('_test.go'))
        if 'knowledge' in name and name != 'model/main.go':
            relevant = False
        if name.startswith(('model/business','model/agent_workflow','model/agent_run','model/agent_model',
                            'model/agent_mcp','model/agent_credential','model/agent_definition','model/agent_skill')):
            relevant = False
        if name == 'model/agent_worker_database.go':
            content = (REPO / name).read_text(encoding='utf-8')
            relevant = 'Dataset' in content or 'ds_' in content
        if relevant:
            result[name] = digest
    return result


def dataset_result(path: Path, engine: str, run_id: str) -> dict:
    actual = go_test_summary(path, 'TestDatasetDatabaseMatrix', 'DATASET_DATABASE_RESULT ')
    evidence = actual['evidence']
    if actual['tests']['top_level_passed'] != 1 or evidence.get('engine') != engine or evidence.get('run_id') != run_id:
        raise ValueError('Dataset evidence identity is invalid.')
    scenarios = evidence.get('scenarios')
    if not isinstance(scenarios, list) or len(scenarios) != 2 or {item.get('name') for item in scenarios} != {'fresh', 'upgrade'}:
        raise ValueError('Both dataset histories are required exactly once.')
    if not isinstance(evidence.get('version'), str) or not evidence['version'].strip():
        raise ValueError('The real database version is required.')
    required = ('authentication', 'tenant_isolation', 'personal_owner', 'crud', 'immutable_versions', 'download_hash', 'invalid_uploads', 'revision_conflicts', 'concurrent_cas', 'revocation', 'quota_limits', 'migration_restarts', 'old_data_preserved','atomic_audit')
    for item in scenarios:
        if any(item.get(key) is not True for key in required) or type(item.get('startup_passes')) is not int or item['startup_passes'] != 3 or type(item.get('http_requests')) is not int or item['http_requests'] <= 0:
            raise ValueError('Dataset behavior evidence is incomplete.')
    return actual


def execute(engine: str, output: Path, isolate_unrelated: bool = False) -> dict:
    output.mkdir()
    run_id = datetime.now(timezone.utc).strftime('%y%m%d%H%M%S') + uuid.uuid4().hex[:8]
    report = dict(engine=engine, run_id=run_id, status='incomplete', cleanup={'stopped': False})
    state_path = None
    script = None
    env = os.environ.copy()
    # Never inherit application configuration into acceptance processes.
    for name in ('SQL_DSN', 'LOG_SQL_DSN', 'REDIS_CONN_STRING'):
        env.pop(name, None)
    try:
        env.update(TEST_AGENT_WORKSPACE_ENGINE=engine, TEST_AGENT_WORKSPACE_RUN_ID=run_id)
        if engine == 'sqlite':
            directory = output / 'databases'
            directory.mkdir()
            dsns = {role: str(directory / (role + '.db')) for role in ('fresh', 'freshLog', 'upgrade', 'upgradeLog')}
            # Shared ownership guards require the established ignored base.
            directory = REPO / '.local-tests/agent-platform/delivery' / ('datasets-' + run_id)
            directory.mkdir()
            dsns = {role: str(directory / (role + '.db')) for role in ('fresh', 'freshLog', 'upgrade', 'upgradeLog')}
        else:
            if os.name != 'nt' or not shutil.which('pwsh'):
                raise ValueError('The native isolated fixtures require Windows and PowerShell 7.')
            folder = 'mysql' if engine == 'mysql' else 'postgres'
            directory = REPO / '.local-tests/agent-platform' / folder / run_id
            if directory.exists():
                raise ValueError('Refusing an existing database directory.')
            state_path = directory / 'environment.json'
            script = REPO / '.agents/agent-platform' / folder / 'environment.ps1'
            if engine == 'mysql':
                binary = Path(os.environ.get('AIVALE_TEST_MYSQL_BIN', r'C:\Program Files\MySQL\MySQL Server 26.7\bin'))
                binary_arg, filename = '-MySqlBin', 'mysqld.exe'
            else:
                binary = Path(os.environ.get('AIVALE_TEST_POSTGRES_BIN', str(REPO / '.local-tests/agent-platform/tools/postgresql-18.6-5/pgsql/bin')))
                binary_arg, filename = '-PostgresBin', 'postgres.exe'
            if not binary.is_absolute() or not (binary / filename).is_file():
                raise ValueError('The required database binaries are missing.')
            argv = [shutil.which('pwsh'), '-NoLogo', '-NoProfile', '-NonInteractive', '-File', str(script), '-Action', 'Start', binary_arg, str(binary), '-RunId', run_id]
            if shared.run_logged(argv, env, output, 'environment-start', 240):
                raise ValueError('Owned database startup failed.')
            state = json.loads(state_path.read_text(encoding='utf-8-sig'))
            expected = 'p00-t03-mysql' if engine == 'mysql' else 'p01-t01-postgres'
            if state.get('runId') != run_id or state.get('purpose') != expected or state.get('status') != 'running':
                raise ValueError('Database ownership marker is invalid.')
            dsns = state['dsns']
        env['TEST_AGENT_WORKSPACE_RUN_DIRECTORY'] = str(directory)
        for role, suffix in {'fresh': 'FRESH', 'freshLog': 'FRESH_LOG', 'upgrade': 'UPGRADE', 'upgradeLog': 'UPGRADE_LOG'}.items():
            env['TEST_AGENT_WORKSPACE_' + suffix + '_DSN'] = dsns[role]
        for package, name, marker, log in (
            ('./model', 'TestAgentWorkspaceDatabaseMatrix', 'AGENT_WORKSPACE_DATABASE_RESULT ', 'baseline'),
            ('./router', 'TestDatasetDatabaseMatrix', 'DATASET_DATABASE_RESULT ', 'datasets'),
        ):
            argv = [shutil.which('go'), 'test', '-mod=readonly', '-count=1', '-json', '-timeout=5m', package, '-run', '^' + name + '$']
            if log == 'datasets' and isolate_unrelated:
                original = REPO / 'router/agent_personal_execution_test.go'
                isolated = output / 'isolated-agent-personal-execution_test.go'
                isolated.write_bytes(b'//go:build never_dataset\n\n' + original.read_bytes())
                overlay = output / 'overlay.json'
                overlay.write_text(json.dumps({'Replace': {str(original): str(isolated)}}, indent=2) + '\n', encoding='utf-8')
                argv.insert(2, '-overlay=' + str(overlay))
                report['unrelated_test_overlay'] = dict(path='router/agent_personal_execution_test.go',
                    reason='A concurrent unrelated ignored Studio test calls undefined agentBusinessTasksAcceptance. Dataset cases and required fixtures remain unchanged.',
                    original_sha256=hashlib.sha256(original.read_bytes()).hexdigest(), excluded_from_compile=True,
                    whole_router_suite_certified=False)
                (output / 'overlay-reason.json').write_text(json.dumps(report['unrelated_test_overlay'], indent=2) + '\n', encoding='utf-8')
            code = shared.run_logged(argv, env, output, log, 420)
            if code:
                raise ValueError(log + ' Go acceptance failed; inspect local raw log.')
            if log == 'datasets':
                actual = dataset_result(output / (log + '.stdout.log'), engine, run_id)
                evidence = actual['evidence']
                report.update(tests=actual['tests'], evidence=evidence, version=evidence['version'])
        report['status'] = 'passed'
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError, KeyboardInterrupt) as error:
        report.update(status='failed', reason=str(error) or type(error).__name__)
    finally:
        try:
            if engine == 'sqlite':
                report['cleanup'] = dict(stopped=True, method='Go test process exited and database handles closed')
            elif state_path is not None and state_path.is_file():
                state = json.loads(state_path.read_text(encoding='utf-8-sig'))
                if state.get('runId') != run_id:
                    raise ValueError('Refusing to stop a database owned by another run.')
                code = 0
                if state.get('status') == 'running':
                    argv = [shutil.which('pwsh'), '-NoLogo', '-NoProfile', '-NonInteractive', '-File', str(script), '-Action', 'Stop', '-RunId', run_id]
                    code = shared.run_logged(argv, os.environ.copy(), output, 'environment-stop', 90)
                    state = json.loads(state_path.read_text(encoding='utf-8-sig'))
                report['cleanup'] = dict(stopped=code == 0 and state.get('status') == 'stopped')
        except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as error:
            report['cleanup'] = dict(stopped=False, reason=str(error))
        if not report['cleanup']['stopped']:
            report['status'] = 'incomplete'
        (output / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--engine', choices=('sqlite', 'mysql', 'postgresql', 'all'), default='all')
    parser.add_argument('--isolate-unrelated-test', action='store_true', help='Exclude only the unrelated incomplete ignored Studio test via a recorded Go overlay.')
    args = parser.parse_args()
    output = REPO / '.local-tests/datasets' / ('acceptance-' + datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S-') + uuid.uuid4().hex[:8])
    for component in (output, *output.parents):
        if component.is_symlink() or getattr(component, 'is_junction', lambda: False)():
            raise ValueError('Acceptance paths must not traverse symlinks or junctions.')
        if component == REPO:
            break
    if subprocess.run(['git', 'check-ignore', '-q', '--', str(output.relative_to(REPO) / 'summary.json')], cwd=REPO).returncode:
        raise ValueError('Acceptance output must be ignored.')
    output.mkdir(exist_ok=False)
    temporary = output / 'build-temp'
    temporary.mkdir()
    for name in ('TEMP', 'TMP', 'GOTMPDIR'):
        os.environ[name] = str(temporary)
    os.environ.update(GOWORK='off', GOFLAGS='-p=2 -mod=readonly -buildvcs=false', GOMAXPROCS='2')
    os.environ.setdefault('GOCACHE', str(REPO / '.local-tests/agent-platform/go-cache'))
    required = ('router/dataset_database_test.go','router/agent_workspace_read_database_test.go','router/agent_workspace_write_database_test.go','model/agent_workspace_database_test.go','.local-tests/datasets/runner_test.py')
    if any(not (REPO / name).is_file() for name in required):
        raise ValueError('Ignored dataset cases and shared ownership/auth fixtures are required; a fresh clone does not ship them.')
    frozen = inputs()
    (output / 'inputs.json').write_text(json.dumps(frozen, indent=2) + '\n', encoding='utf-8')
    whole_before = repository_inputs()
    (output / 'whole-repository-inputs-before.json').write_text(json.dumps(whole_before,indent=2)+'\n',encoding='utf-8')
    summary = dict(status='incomplete', engines=[], minimum_supported_versions_certified=False, remote_database_changed=False,
                   freeze_scope='dataset implementation and explicitly listed direct shared dependencies',whole_repository_frozen=False,whole_router_suite_certified=False)
    print(json.dumps(dict(status='running', output=str(output))), flush=True)
    try:
        for engine in (('mysql', 'sqlite', 'postgresql') if args.engine == 'all' else (args.engine,)):
            if inputs() != frozen:
                raise ValueError('Source changed before acceptance; run again after implementation is frozen.')
            whole_engine = repository_inputs()
            (output / (engine+'-whole-repository-inputs.json')).write_text(json.dumps(whole_engine,indent=2)+'\n',encoding='utf-8')
            report = execute(engine, output / engine, args.isolate_unrelated_test)
            report['whole_repository_changed_from_start'] = sorted(name for name in whole_before.keys()|whole_engine.keys() if whole_before.get(name)!=whole_engine.get(name))
            summary['engines'].append(report)
            print(json.dumps({key: report.get(key) for key in ('engine', 'status', 'version', 'reason', 'cleanup')}), flush=True)
            if report['status'] != 'passed':
                raise ValueError('Dataset acceptance did not pass: ' + engine)
        if inputs() != frozen:
            raise ValueError('Source changed during acceptance; results cannot be combined.')
        summary.update(status='passed', dataset_and_direct_dependencies_frozen=True, three_engine_matrix=args.engine == 'all')
    except (OSError, ValueError, KeyError, TypeError, KeyboardInterrupt) as error:
        summary.update(status='failed', reason=str(error))
    whole_after=repository_inputs()
    (output / 'whole-repository-inputs-after.json').write_text(json.dumps(whole_after,indent=2)+'\n',encoding='utf-8')
    summary['whole_repository_changed_files']=sorted(name for name in whole_before.keys()|whole_after.keys() if whole_before.get(name)!=whole_after.get(name))
    (output / 'summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(dict(status=summary['status'], output=str(output), reason=summary.get('reason'))), flush=True)
    return 0 if summary['status'] == 'passed' else 1


if __name__ == '__main__':
    raise SystemExit(main())
