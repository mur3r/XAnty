"""Local settings-only export using AdsPower's official Bulk Create TXT fields.

Reference: https://help.adspower.com/docs/Bulk-Create (2026-12-01).
This module never reads cookies, credentials for websites or browser databases.
"""
import os
import tempfile
import time
from pathlib import Path

from xgenius.browser_workspace import read_tabs, tabs_path, valid_tab
from xgenius.proxy_service import parse_proxy, ProxyCheckError
from xgenius import user_agent as user_agent_tools

SEPARATOR = '*' * 36
FIELDS = ('name', 'remark', 'tab', 'proxy', 'proxyurl', 'ua', 'resolution')
DEFAULT_FIELDS = FIELDS


class AdsPowerExportError(ValueError):
    """Only fixed message keys; never include source data in diagnostics."""


def validate_fields(fields=None):
    if fields is None:
        return DEFAULT_FIELDS
    if not isinstance(fields, list) or not fields or any(not isinstance(f, str) or f not in FIELDS for f in fields):
        raise AdsPowerExportError('ads_invalid_fields')
    return tuple(f for f in FIELDS if f in fields)


def _line(value, error='ads_invalid_value'):
    if not isinstance(value, str) or len(value) > 100000 or any(
            ord(c) < 32 or 127 <= ord(c) < 160 or 0xD800 <= ord(c) <= 0xDFFF or c in '\u2028\u2029' for c in value):
        raise AdsPowerExportError(error)
    return value


def profile_fields(config, account, fields, generated_ua=''):
    """Map only allowlisted settings; never return source values in warnings."""
    output, warnings = {}, []
    if not isinstance(account, dict):
        raise AdsPowerExportError('ads_invalid_profile')
    if 'name' in fields:
        name = _line(account.get('profile_name') or account.get('dolphin_name') or account.get('username'), 'ads_invalid_name')
        if len(name) > 100:
            warnings.append('ads_name_truncated')
        output['name'] = name[:100]
    if 'remark' in fields and account.get('notes'):
        notes = account['notes']
        if not isinstance(notes, str):
            raise AdsPowerExportError('ads_invalid_value')
        flattened = ' '.join(notes.splitlines()).replace('\t', ' ')
        if flattened != notes:
            warnings.append('ads_notes_flattened')
        output['remark'] = _line(flattened)
    if 'tab' in fields:
        try:
            path = tabs_path(config, account.get('username'))
            if path.exists() and (path.stat().st_size > 4 * 1024 * 1024 or path.is_symlink()):
                raise ValueError('Invalid tabs snapshot')
            urls = read_tabs(config, account.get('username'))['tabs']
            if len(urls) > 10:
                warnings.append('ads_tabs_truncated')
            if urls:
                output['tab'] = ','.join(_line(u).replace(',', '%2C') for u in urls[:10])
        except (OSError, ValueError, TypeError, UnicodeError):
            warnings.append('ads_tabs_unavailable')
    output['proxytype'] = 'noproxy'
    if 'proxy' in fields and account.get('proxy') is not None and account.get('proxy') != '':
        try:
            proxy = parse_proxy(_line(account['proxy'], 'ads_invalid_proxy'))
            for value in (proxy.host, proxy.username, proxy.password):
                _line(value, 'ads_invalid_proxy')
            # TXT has no documented escaping for credential separators.
            if ':' in proxy.username or ':' in proxy.password:
                raise AdsPowerExportError('ads_proxy_credentials')
            host = f'[{proxy.host}]' if ':' in proxy.host else proxy.host
            output['proxytype'] = proxy.scheme
            output['proxy'] = f'{host}:{proxy.port}'
            if proxy.username:
                output['proxy'] += f':{proxy.username}:{proxy.password}'
            if proxy.auto_detect:
                warnings.append('ads_proxy_assumed_http')
        except (ProxyCheckError, TypeError, AttributeError):
            raise AdsPowerExportError('ads_invalid_proxy') from None
    if 'proxyurl' in fields and account.get('proxy_rotation_url'):
        if output['proxytype'] != 'noproxy':
            url = _line(account['proxy_rotation_url'], 'ads_invalid_rotation')
            if not valid_tab(url):
                raise AdsPowerExportError('ads_invalid_rotation')
            output['proxyurl'] = url
        else:
            warnings.append('ads_rotation_omitted')
    if 'ua' in fields:
        if account.get('user_agent') and account.get('user_agent_mode') != 'auto':
            output['ua'] = _line(account['user_agent'])
        elif generated_ua:
            output['ua'] = _line(generated_ua)
            warnings.append('ads_ua_generated')
        else:
            warnings.append('ads_ua_unavailable')
    if 'resolution' in fields and any(k in account for k in ('window_width', 'window_height')):
        dimensions = []
        for key, default in (('window_width', 1024), ('window_height', 768)):
            value = account.get(key, default)
            if isinstance(value, bool) or len(str(value)) > 5 or not str(value).isascii() or not str(value).isdigit() or not 1 <= int(value) <= 16384:
                raise AdsPowerExportError('ads_invalid_resolution')
            dimensions.append(int(value))
        output['resolution'] = f'{dimensions[0]}x{dimensions[1]}'
    if any(account.get(k) for k in ('browser_language', 'browser_timezone', 'group', 'tags',
                                   'extension_set', 'headless', 'block_images', 'block_media', 'block_fonts', 'icon_text')):
        warnings.append('ads_unsupported')
    return output, warnings


def export_profiles(config, accounts, destination, fields=None, progress=None, cancelled=None):
    """Stream rows into an adjacent staging file, then publish without overwrite.

    The caller runs this in a worker thread. Progress copies the full report at
    most twice a second rather than once for every profile. Pending rows are
    marked exported only once a complete file has been published.
    """
    fields = validate_fields(fields)
    destination = Path(destination)
    if destination.exists():
        raise AdsPowerExportError('ads_file_exists')
    progress = progress or (lambda **values: None)
    cancelled = cancelled or (lambda: False)
    report, staged, count = [], None, 0
    last_report = time.monotonic()
    generated_ua = ''
    if 'ua' in fields and any(isinstance(a, dict) and (not a.get('user_agent') or a.get('user_agent_mode') == 'auto') for a in accounts):
        generated_ua = user_agent_tools.browser_identity(config).get('user_agent', '')

    def finish(published=False):
        for row in report:
            if row['status'] == 'prepared':
                row['status'] = 'exported' if published else 'skipped'
        result = {'report': report, 'exported': count if published else 0,
                  'errors': sum(row['status'] == 'error' for row in report)}
        if published:
            result['saved_path'] = str(destination)
        progress(report=report, processed=len(report))
        return result

    try:
        with tempfile.NamedTemporaryFile('w', encoding='utf-8', newline='\n', dir=destination.parent,
                                         prefix='.adspower-', suffix='.tmp', delete=False) as stream:
            staged = Path(stream.name)
            for index, account in enumerate(accounts):
                if cancelled():
                    return finish()
                # Do not put free text names or proxy values into the job log/report.
                row = {'id': index + 1, 'status': 'prepared', 'warnings': []}
                try:
                    values, row['warnings'] = profile_fields(config, account, fields, generated_ua)
                    if count:
                        stream.write(SEPARATOR + '\n')
                    stream.write(''.join(f'{key}={value}\n' for key, value in values.items()))
                    count += 1
                except AdsPowerExportError as exc:
                    row.update(status='error', message=str(exc))
                report.append(row)
                now = time.monotonic()
                if now - last_report >= .5:
                    progress(processed=index + 1, report=report)
                    last_report = now
                else:
                    progress(processed=index + 1)
            stream.flush()
            os.fsync(stream.fileno())
        if cancelled() or not count:
            return finish()
        # No cancellation check after publication: completed files stay completed.
        if os.name == 'nt':
            os.rename(staged, destination)
        else:
            os.link(staged, destination)
            staged.unlink()
        return finish(published=True)
    except OSError:
        raise AdsPowerExportError('ads_write_failed') from None
    finally:
        if staged:
            staged.unlink(missing_ok=True)
