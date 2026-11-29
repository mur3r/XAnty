"""General browser profiles keep their storage ID separate from an optional X login."""
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from tests import test_profile_management as fixtures
from xgenius.profile_login import x_username
from xgenius.web.actions import _credentials
from xgenius.accounts.auth import AuthMixin
from xgenius.models import AccountCredentials, AccountState


class OptionalXLoginTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = fixtures.ProfileApiTests.asyncSetUp
    asyncTearDown = fixtures.ProfileApiTests.asyncTearDown

    async def create(self, data):
        response = await self.client.post('/api/accounts', json=data)
        self.assertEqual(response.status, 200, await response.text())
        return self.am.load_accounts()[-1]

    async def test_name_only_creates_an_independent_profile_without_x_auto_login(self):
        first = await self.create({'profile_name': 'Рабочий браузер'})
        second = await self.create({'profile_name': 'Рабочий браузер', 'x_username': ''})
        self.assertNotEqual(first['username'], second['username'])
        self.assertRegex(first['username'], r'^profile_[a-f0-9]{16}$')
        self.assertEqual(first['x_username'], '')
        self.assertFalse(first['auto_login'])
        credentials = _credentials(first)
        self.assertEqual(credentials.x_username, '')
        self.assertFalse(credentials.auto_login)
        state = await (await self.client.get('/api/state')).json()
        row = next(row for row in state['accounts'] if row['username'] == first['username'])
        self.assertEqual(row['profile_name'], 'Рабочий браузер')
        self.assertEqual(row['x_username'], '')

    async def test_x_login_can_be_added_changed_and_removed_without_moving_profile_data(self):
        account = await self.create({'profile_name': 'Independent', 'x_username': ''})
        path = self.engine.config.get_profile_dir(account['username'])
        path.mkdir(parents=True, exist_ok=True)
        marker = path / 'session-marker.txt'
        marker.write_text('synthetic session')
        for login in ('first_x_login', 'second_x_login', ''):
            response = await self.client.put('/api/accounts/' + account['username'],
                json={**account, 'x_username': login})
            self.assertEqual(response.status, 200, await response.text())
            updated = next(a for a in self.am.load_accounts() if a['username'] == account['username'])
            self.assertEqual(updated['x_username'], login)
            self.assertEqual(updated['profile_id'], account['profile_id'])
            self.assertEqual(_credentials(updated).x_username, login)
            self.assertEqual(marker.read_text(), 'synthetic session')
        history = self.am.profile_history(account['username'])
        self.assertTrue(any('x_username' in event['changes'] for event in history))

    async def test_legacy_profiles_keep_their_login_and_new_forms_use_independent_ids(self):
        self.assertEqual(_credentials(self.am.load_accounts()[0]).x_username, 'alice')
        legacy = await self.create({'username': 'legacy_account'})
        self.assertEqual((legacy['username'], legacy['x_username']), ('legacy_account', 'legacy_account'))
        modern = await self.create({'profile_name': 'With X', 'x_username': 'actual_x_login'})
        self.assertNotEqual(modern['username'], 'actual_x_login')
        self.assertEqual(_credentials(modern).x_username, 'actual_x_login')
        self.assertEqual(x_username({'username': 'internal', 'x_username': ''}), '')

    async def test_empty_form_or_invalid_optional_login_is_rejected_without_saving(self):
        before = self.am.load_accounts()
        for data in ({}, {'profile_name': 'Named', 'x_username': '../outside'},
                     {'profile_name': 'Named', 'x_username': []}):
            response = await self.client.post('/api/accounts', json=data)
            self.assertEqual(response.status, 400, await response.text())
        self.assertEqual(self.am.load_accounts(), before)


class XPasswordLoginTests(unittest.IsolatedAsyncioTestCase):
    async def test_password_login_types_the_explicit_x_login_instead_of_the_storage_id(self):
        manager = AuthMixin()
        manager.accounts = {'profile_internal': AccountState('profile_internal')}
        manager.logger = SimpleNamespace(info=Mock(), error=Mock())
        manager._accept_cookies = AsyncMock()
        manager._is_logged_in = AsyncMock(side_effect=[False, True])
        manager._check_login_locks = AsyncMock(return_value=None)
        login, password, next_button, submit = Mock(), Mock(), Mock(), Mock()
        waiter = Mock()
        waiter.until.side_effect = [login, next_button, password, submit]
        credentials = AccountCredentials('profile_internal', 'synthetic-password', x_username='actual_x_login')
        with patch('xgenius.accounts.auth.WebDriverWait', return_value=waiter), \
                patch('xgenius.accounts.auth.asyncio.sleep', new=AsyncMock()):
            await manager._perform_login(Mock(), credentials)
        self.assertEqual(''.join(call.args[0] for call in login.send_keys.call_args_list), 'actual_x_login')
        submit.click.assert_called_once()

    async def test_general_profile_never_types_its_generated_id_as_an_x_login(self):
        manager = AuthMixin()
        manager.accounts = {'profile_internal': AccountState('profile_internal')}
        manager.logger = SimpleNamespace(info=Mock(), error=Mock())
        browser = Mock()
        with self.assertRaisesRegex(Exception, 'Add an X username'):
            await manager._perform_login(browser, AccountCredentials('profile_internal', 'password', x_username=''))
        browser.get.assert_not_called()
