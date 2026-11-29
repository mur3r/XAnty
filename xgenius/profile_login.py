"""Optional X login, independent of the browser profile's storage identifier."""
import re

from xgenius.profile_settings import ProfileSettingsError


def x_username(account):
    # Older profiles used username for both storage and X sign-in. An explicit
    # empty string marks a general-purpose profile, while None keeps legacy use.
    value = account.get('x_username')
    if value is None:
        value = account.get('username', '')
    return value if isinstance(value, str) else ''


def validate_x_username(value):
    if value is None:
        return ''
    if not isinstance(value, str):
        raise ProfileSettingsError('X username must contain up to 32 letters, digits or underscores, without @.')
    value = value.strip()
    if value and not re.fullmatch(r'[A-Za-z0-9_]{1,32}', value):
        raise ProfileSettingsError('X username must contain up to 32 letters, digits or underscores, without @.')
    return value
