"""Contract tests against AdsPower's documented Bulk Create TXT template."""
import copy
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from xgenius.config import Config
from xgenius.browser_workspace import write_tabs


class AdsPowerExportTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.config = Config(self.root / 'data')
        self.output = self.root / 'profiles.txt'

    def export(self, rows, **options):
        from xgenius.adspower_export import export_profiles
        return export_profiles(self.config, rows, self.output, **options)

    def test_single_closed_cyrillic_profile_uses_official_template_only(self):
        rows = [{'username': 'alice', 'profile_name': 'Київ — Профиль', 'notes': 'Заметка=значение',
                 'proxy': 'socks5://login:proxy-secret@127.0.0.1:1080', 'user_agent': 'Mozilla/5.0 test',
                 'window_width': 1280, 'window_height': 800, 'browser_language': 'uk-UA',
                 'browser_timezone': 'Europe/Kyiv', 'password': 'account-secret', 'auth_token': 'token-secret'}]
        before = copy.deepcopy(rows)
        write_tabs(self.config, 'alice', ['https://example.com/a,b?q=1', 'https://example.org/'])
        with patch('xgenius.portable_session.export_session', side_effect=AssertionError('No sessions')):
            result = self.export(rows)
        text = self.output.read_text(encoding='utf-8')
        self.assertEqual(text, 'name=Київ — Профиль\nremark=Заметка=значение\ntab=https://example.com/a%2Cb?q=1,https://example.org/\nproxytype=socks5\nproxy=127.0.0.1:1080:login:proxy-secret\nua=Mozilla/5.0 test\nresolution=1280x800\n')
        self.assertEqual(rows, before)
        self.assertEqual(result['exported'], 1)
        self.assertEqual(result['errors'], 0)
        self.assertNotIn('account-secret', text)
        self.assertNotIn('token-secret', text)
        self.assertNotIn('proxy-secret', str(result['report']))
        self.assertIn('ads_unsupported', result['report'][0]['warnings'])

    def test_150_profiles_have_exact_separator_and_no_proxy_or_notes(self):
        result = self.export([{'username': f'user{i}', 'profile_name': f'Профіль {i}'} for i in range(150)])
        text = self.output.read_text(encoding='utf-8')
        blocks = text.strip().split('\n' + '*' * 36 + '\n')
        self.assertEqual(len(blocks), 150)
        self.assertTrue(all('proxytype=noproxy' in block for block in blocks))
        self.assertNotIn('remark=', text)
        self.assertEqual(result['exported'], 150)

    def test_field_selection_excludes_data_and_keeps_required_proxytype(self):
        self.export([{'username': 'a', 'notes': 'private note', 'proxy': 'invalid', 'user_agent': 'UA'}], fields=['name'])
        self.assertEqual(self.output.read_text(encoding='utf-8'), 'name=a\nproxytype=noproxy\n')

    def test_automatic_ua_uses_existing_offline_generator_once_for_all_profiles(self):
        ua = 'Mozilla/5.0 Chrome/128.0.0.0'
        with patch('xgenius.user_agent.browser_identity', return_value={'available': True, 'user_agent': ua}) as identity:
            result = self.export([{'username': f'a{i}'} for i in range(150)], fields=['name', 'ua'])
        identity.assert_called_once_with(self.config)
        self.assertEqual(self.output.read_text(encoding='utf-8').count('ua=' + ua), 150)
        self.assertIn('ads_ua_generated', result['report'][0]['warnings'])

    def test_explicit_auto_ua_uses_current_browser_identity_over_stale_stored_string(self):
        with patch('xgenius.user_agent.browser_identity', return_value={'available': True, 'user_agent': 'Fresh UA'}):
            self.export([{'username': 'a', 'user_agent_mode': 'auto', 'user_agent': 'Stale UA'}])
        self.assertIn('ua=Fresh UA\n', self.output.read_text(encoding='utf-8'))
        self.assertNotIn('Stale UA', self.output.read_text(encoding='utf-8'))

    def test_invalid_proxy_fails_only_that_profile_without_leaking_it(self):
        result = self.export([{'username': 'bad', 'proxy': 'secret-invalid-proxy'}, {'username': 'ok'}])
        self.assertEqual(result['errors'], 1)
        self.assertEqual(result['exported'], 1)
        self.assertNotIn('secret-invalid-proxy', str(result))
        self.assertNotIn('name=bad', self.output.read_text(encoding='utf-8'))

    def test_wrongly_typed_empty_proxy_never_silently_becomes_direct_connection(self):
        result = self.export([{'username': f'bad{i}', 'proxy': value} for i, value in enumerate((False, 0, [], {}))]
                             + [{'username': 'ok', 'proxy': None}])
        self.assertEqual(result['errors'], 4)
        self.assertEqual(result['exported'], 1)
        self.assertNotIn('name=bad', self.output.read_text(encoding='utf-8'))

    def test_ipv6_https_proxy_and_rotation_url(self):
        self.export([{'username': 'a', 'proxy': 'https://u:p@[2001:db8::1]:443',
                      'proxy_rotation_url': 'https://example.org/rotate?id=1'}])
        text = self.output.read_text(encoding='utf-8')
        self.assertIn('proxytype=https\nproxy=[2001:db8::1]:443:u:p\n', text)
        self.assertIn('proxyurl=https://example.org/rotate?id=1\n', text)

    def test_unrepresentable_proxy_credentials_fail_instead_of_guessing_escaping(self):
        result = self.export([{'username': 'bad', 'proxy': 'http://a%3Ab:p@host.test:80'}, {'username': 'ok'}])
        self.assertEqual(result['errors'], 1)

    def test_line_injection_is_rejected_and_multiline_notes_normalized_with_warning(self):
        result = self.export([{'username': 'bad', 'profile_name': 'a\nproxytype=http'},
                              {'username': 'ok', 'notes': 'line one\n' + '*' * 36 + '\nname=evil'}])
        text = self.output.read_text(encoding='utf-8')
        self.assertEqual(result['errors'], 1)
        self.assertNotIn('\nname=evil', text)
        self.assertIn('ads_notes_flattened', result['report'][1]['warnings'])

    def test_name_limit_and_tab_limit_are_reported(self):
        write_tabs(self.config, 'a', [f'https://example.org/{i}' for i in range(12)])
        result = self.export([{'username': 'a', 'profile_name': 'Ж' * 101}])
        text = self.output.read_text(encoding='utf-8')
        self.assertEqual(len(text.splitlines()[0][5:]), 100)
        self.assertIn('ads_name_truncated', result['report'][0]['warnings'])
        self.assertIn('ads_tabs_truncated', result['report'][0]['warnings'])
        self.assertNotIn('example.org/10', text)

    def test_cancel_removes_partial_file_and_counts_zero_published(self):
        stop = False
        def progress(**values):
            nonlocal stop
            if values.get('processed', 0) >= 1:
                stop = True
        result = self.export([{'username': str(i)} for i in range(150)], progress=progress, cancelled=lambda: stop)
        self.assertFalse(self.output.exists())
        self.assertEqual(list(self.root.glob('.adspower-*')), [])
        self.assertEqual(result['exported'], 0)
        self.assertFalse(any(row['status'] == 'exported' for row in result['report']))

    def test_no_overwrite_and_all_errors_produce_no_file(self):
        from xgenius.adspower_export import AdsPowerExportError
        self.output.write_text('keep', encoding='utf-8')
        with self.assertRaises(AdsPowerExportError):
            self.export([{'username': 'a'}])
        self.assertEqual(self.output.read_text(encoding='utf-8'), 'keep')
        self.output.unlink()
        result = self.export([{'username': 'a', 'proxy': 'bad'}])
        self.assertEqual(result['errors'], 1)
        self.assertFalse(self.output.exists())

    def test_unknown_fields_rejected(self):
        from xgenius.adspower_export import AdsPowerExportError
        for fields in (['cookie'], ['password'], 'name', [], ['language']):
            with self.subTest(fields=fields), self.assertRaises(AdsPowerExportError):
                self.export([{'username': 'a'}], fields=fields)

    def test_oversized_or_malformed_dimensions_fail_only_the_bad_row(self):
        result = self.export([{'username': 'bad', 'window_width': '9' * 5000},
                              {'username': 'ok', 'window_width': 1280, 'window_height': 800}])
        self.assertEqual(result['errors'], 1)
        self.assertEqual(result['exported'], 1)

    def test_invalid_unicode_is_a_row_error_and_other_profiles_continue(self):
        result = self.export([{'username': 'bad', 'notes': 'broken\ud800'}, {'username': 'ok'}])
        self.assertEqual(result['errors'], 1)
        self.assertEqual(result['exported'], 1)
        self.assertIn('name=ok', self.output.read_text(encoding='utf-8'))

    def test_disk_failure_keeps_source_and_cleans_staging(self):
        from xgenius.adspower_export import AdsPowerExportError
        rows = [{'username': 'a', 'notes': 'Keep source'}]
        before = copy.deepcopy(rows)
        with patch('xgenius.adspower_export.os.fsync', side_effect=OSError('synthetic private detail')):
            with self.assertRaisesRegex(AdsPowerExportError, '^ads_write_failed$'):
                self.export(rows)
        self.assertFalse(self.output.exists())
        self.assertEqual(list(self.root.glob('.adspower-*')), [])
        self.assertEqual(rows, before)

    def test_malformed_saved_tabs_do_not_discard_other_settings(self):
        from xgenius.browser_workspace import tabs_path
        write_tabs(self.config, 'a', ['https://example.org/'])
        tabs_path(self.config, 'a').write_text('{bad', encoding='utf-8')
        result = self.export([{'username': 'a'}])
        self.assertEqual(result['exported'], 1)
        self.assertIn('ads_tabs_unavailable', result['report'][0]['warnings'])
