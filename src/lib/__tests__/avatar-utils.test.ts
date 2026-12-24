import { describe, expect, it } from 'vitest';
import { extractUserAvatarUrl } from '../avatar-utils';

describe('extractUserAvatarUrl', () => {
  it('extracts HTTPS avatar URL from metadata avatar_url or Google picture', () => {
    expect(
      extractUserAvatarUrl({
        user_metadata: {
          avatar_url: 'https://lh3.googleusercontent.com/a/example=s96-c',
        },
      })
    ).toBe('https://lh3.googleusercontent.com/a/example=s96-c');

    expect(
      extractUserAvatarUrl({
        user_metadata: {
          picture: 'https://lh3.googleusercontent.com/a/google-pic',
        },
      })
    ).toBe('https://lh3.googleusercontent.com/a/google-pic');
  });

  it('falls back cleanly to linked OAuth identity data', () => {
    expect(
      extractUserAvatarUrl({
        user_metadata: {},
        identities: [
          {
            provider: 'google',
            identity_data: {
              picture: 'https://lh3.googleusercontent.com/a/identity-pic',
            },
          },
        ],
      })
    ).toBe('https://lh3.googleusercontent.com/a/identity-pic');
  });

  it('rejects missing or non-HTTPS avatar URLs safely', () => {
    expect(extractUserAvatarUrl(null)).toBeUndefined();
    expect(
      extractUserAvatarUrl({
        user_metadata: { avatar_url: 'javascript:alert(1)' },
      })
    ).toBeUndefined();
    expect(
      extractUserAvatarUrl({
        user_metadata: { picture: 'http://insecure.example.com/pic.png' },
      })
    ).toBeUndefined();
  });
});
