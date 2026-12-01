"""AdsPower settings export integrated with XAnty's existing background jobs."""
import asyncio
import os
import uuid
from datetime import datetime
from pathlib import Path

from xgenius.adspower_export import export_profiles, validate_fields
from xgenius.transfer_storage import export_directory
from xgenius.web.actions import ActionError


def open_export_folder(path):
    if os.name != 'nt':
        raise ActionError('ads_folder_windows')
    try:
        os.startfile(str(path))
    except OSError:
        raise ActionError('ads_open_failed') from None


class AdsPowerApiMixin:
    async def api_adspower_export(self, request):
        actions = self._require_engine()
        body = await request.json()
        if not isinstance(body, dict):
            raise ActionError('ads_invalid_selection')
        fields = validate_fields(body.get('fields'))
        scope = body.get('scope', 'selected')
        if scope not in ('all', 'selected', 'folder'):
            raise ActionError('ads_invalid_selection')
        directory = await asyncio.to_thread(export_directory, body.get('export_directory'))
        if directory is None:
            raise ActionError('ads_choose_directory')
        # AccountManager provides a locked snapshot; do not block the UI loop on disk.
        accounts = await asyncio.to_thread(actions.am.load_accounts)
        if scope == 'selected':
            names = body.get('usernames')
            if not isinstance(names, list) or not names or any(not isinstance(n, str) for n in names):
                raise ActionError('ads_invalid_selection')
            names = set(names)
            if not names.issubset({a['username'] for a in accounts}):
                raise ActionError('ads_invalid_selection')
            accounts = [a for a in accounts if a['username'] in names]
        elif scope == 'folder':
            folder = body.get('folder')
            if not isinstance(folder, str):
                raise ActionError('ads_invalid_selection')
            accounts = [a for a in accounts if (a.get('group') or '') == folder]
        if not accounts:
            raise ActionError('ads_no_profiles')
        destination = directory / f'XAnty-AdsPower-{datetime.now():%Y%m%d-%H%M%S}-{uuid.uuid4().hex}.txt'

        async def worker(job):
            job.update(phase='exporting', total=len(accounts))
            result = await asyncio.to_thread(export_profiles, self.engine.config, accounts, destination,
                                             list(fields), job.update, job.cancelled)
            if result.get('saved_path'):
                job.file_path = Path(result['saved_path'])
            return result

        try:
            job = self.jobs.start('adspower', worker)
            job.update(total=len(accounts))
        except ValueError as exc:
            raise ActionError(str(exc)) from None
        return self._json(job.snapshot(), status=202)

    async def api_adspower_open_folder(self, request):
        job = self._job(request)
        if job.kind != 'adspower' or job.status != 'completed' or not job.file_path:
            raise ActionError('ads_file_unavailable')
        if not await asyncio.to_thread(job.file_path.is_file):
            raise ActionError('ads_file_unavailable')
        await asyncio.to_thread(open_export_folder, job.file_path.parent)
        return self._json({'ok': True})
