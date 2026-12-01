"""Exercise AdsPower through real aiohttp endpoints and the existing job manager."""
import asyncio
import copy
import tempfile
import threading
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from aiohttp.test_utils import TestClient, TestServer
from xgenius.config import Config
from xgenius.web.actions import Actions
from xgenius.web.server import WebApp


class AdsPowerApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.config = Config(self.root / 'data')
        self.rows = [{'username': 'a', 'profile_name': 'Альфа', 'group': 'Робота', 'password': 'never-export'},
                     {'username': 'b', 'profile_name': 'Бета', 'group': 'Робота'},
                     {'username': 'c', 'group': ''}]
        case = self
        class Manager:
            accounts = {}
            _data_lock = threading.RLock()
            def load_accounts(self):
                return copy.deepcopy(case.rows)
        async def shutdown():
            pass
        self.app = WebApp(asyncio.get_running_loop(), desktop_mode=True)
        self.app.engine = SimpleNamespace(config=self.config, account_manager=Manager(),
            loop=asyncio.get_running_loop(), notify=lambda: None, shutdown=shutdown,
            logger=SimpleNamespace(info=lambda *a: None, error=lambda *a: None))
        self.app.actions = Actions(self.app.engine)
        self.client = TestClient(TestServer(self.app.build(), host='127.0.0.1'))
        await self.client.start_server()

    async def asyncTearDown(self):
        await self.app.shutdown()
        await self.client.close()
        self.temp.cleanup()

    async def start(self, **body):
        response = await self.client.post('/api/profiles/export/adspower', json={
            'scope': 'selected', 'usernames': ['a'], 'export_directory': str(self.root), **body})
        self.assertEqual(response.status, 202, await response.text())
        return await response.json()

    async def finish(self, job_id):
        await self.app.jobs.get(job_id).task
        response = await self.client.get('/api/jobs/' + job_id)
        return await response.json()

    async def test_selected_all_and_folder_scopes_use_existing_jobs_and_download(self):
        before = copy.deepcopy(self.rows)
        for body, total in (({}, 1), ({'scope': 'selected', 'usernames': ['a', 'c']}, 2),
                            ({'scope': 'all'}, 3), ({'scope': 'folder', 'folder': 'Робота'}, 2),
                            ({'scope': 'folder', 'folder': ''}, 1)):
            with self.subTest(body=body):
                job = await self.finish((await self.start(**body))['id'])
                self.assertEqual(job['status'], 'completed', job)
                self.assertEqual(job['exported'], total)
                self.assertEqual(job['total'], total)
                self.assertEqual(job['errors'], 0)
                path = Path(job['saved_path'])
                self.assertEqual(path.parent, self.root)
                self.assertEqual(path.suffix, '.txt')
                response = await self.client.get('/api/profiles/download/' + job['id'])
                self.assertEqual(await response.read(), path.read_bytes())
                report = await self.client.get('/api/jobs/' + job['id'] + '/report')
                self.assertNotIn('never-export', await report.text())
        self.assertEqual(self.rows, before)

    async def test_invalid_input_is_rejected_before_starting_a_job(self):
        for body in ({'scope': 'selected', 'usernames': ['missing']}, {'scope': 'other'},
                     {'scope': 'folder', 'folder': 'missing'}, {'fields': ['cookie']},
                     {'export_directory': 'relative'}, {'export_directory': ''},
                     {'usernames': 'a'}, {'scope': 'folder', 'folder': []}):
            response = await self.client.post('/api/profiles/export/adspower', json={
                'scope': 'selected', 'usernames': ['a'], 'export_directory': str(self.root), **body})
            self.assertEqual(response.status, 400, await response.text())
        self.assertEqual(self.app.jobs.snapshots(), [])

    async def test_open_folder_uses_only_a_completed_job_path(self):
        job_id = (await self.start())['id']
        job = await self.finish(job_id)
        with patch('xgenius.web.adspower_api.open_export_folder') as opener:
            response = await self.client.post('/api/jobs/' + job_id + '/open-folder', json={'path': 'ignored'})
            self.assertEqual(response.status, 200, await response.text())
            opener.assert_called_once_with(Path(job['saved_path']).parent)
        response = await self.client.post('/api/jobs/missing/open-folder', json={})
        self.assertEqual(response.status, 400)

    async def test_slow_destination_validation_does_not_block_api(self):
        from xgenius.transfer_storage import export_directory
        entered, release = threading.Event(), threading.Event()
        def slow(value):
            entered.set()
            release.wait(1)
            return export_directory(value)
        with patch('xgenius.web.adspower_api.export_directory', side_effect=slow):
            task = asyncio.create_task(self.start())
            await asyncio.to_thread(entered.wait, 2)
            try:
                response = await asyncio.wait_for(self.client.get('/api/jobs'), timeout=.5)
                self.assertFalse(release.is_set())
                self.assertEqual(response.status, 200)
                self.assertFalse(task.done(), 'Destination validation must still be in the background')
            finally:
                release.set()
                await task

    async def test_slow_result_file_check_does_not_block_download_or_open_folder(self):
        job_id = (await self.start())['id']
        await self.finish(job_id)
        for method, endpoint in (('get', '/api/profiles/download/' + job_id),
                                 ('post', '/api/jobs/' + job_id + '/open-folder')):
            entered, release = threading.Event(), threading.Event()
            def slow():
                entered.set()
                release.wait(1)
                return False
            self.app.jobs.get(job_id).file_path = SimpleNamespace(is_file=slow, parent=self.root)
            task = asyncio.create_task(getattr(self.client, method)(endpoint))
            await asyncio.to_thread(entered.wait, 2)
            try:
                response = await asyncio.wait_for(self.client.get('/api/jobs'), timeout=.5)
                self.assertEqual(response.status, 200)
                self.assertFalse(task.done(), 'File check must remain in a worker')
            finally:
                release.set()
                response = await task
                self.assertEqual(response.status, 400)

    async def test_cancellation_keeps_event_loop_responsive_and_leaves_no_output(self):
        from xgenius.adspower_export import export_profiles
        started, release = threading.Event(), threading.Event()
        def delayed(*args, **kwargs):
            started.set()
            release.wait(5)
            return export_profiles(*args, **kwargs)
        with patch('xgenius.web.adspower_api.export_profiles', side_effect=delayed):
            job_id = (await self.start())['id']
            self.assertTrue(await asyncio.to_thread(started.wait, 2))
            response = await self.client.post('/api/jobs/' + job_id + '/cancel', json={})
            self.assertEqual(response.status, 200)
            release.set()
            job = await self.finish(job_id)
        self.assertEqual(job['status'], 'cancelled')
        self.assertEqual(job['exported'], 0)
        self.assertFalse(job['download_ready'])
        self.assertEqual(list(self.root.glob('*.txt')), [])
        self.assertEqual(list(self.root.glob('.adspower-*')), [])

    async def test_cancel_racing_with_published_file_does_not_mislabel_completed_export(self):
        from xgenius.adspower_export import export_profiles
        def complete_then_cancel(*args, **kwargs):
            result = export_profiles(*args, **kwargs)
            next(reversed(self.app.jobs.jobs.values())).cancel_event.set()
            return result
        with patch('xgenius.web.adspower_api.export_profiles', side_effect=complete_then_cancel):
            job = await self.finish((await self.start())['id'])
        self.assertEqual(job['status'], 'completed', job)
        self.assertTrue(Path(job['saved_path']).is_file())
