import { describe, expect, it } from 'vitest';
import { profileLinks } from '../profile-links.js';

describe('footer links to the READMEs follow the interface language', () => {
  it('English points to the default profile and the English analytics report', () => {
    expect(profileLinks('en')).toEqual({
      profile: 'https://github.com/byetevinn/byetevinn#readme',
      analytics: 'https://github.com/byetevinn/byetevinn/blob/main/analytics/README.md',
    });
  });

  it('Portuguese points to the PT-BR files, never to the English ones', () => {
    const l = profileLinks('pt-BR');
    expect(l.profile).toMatch(/README\.pt-BR\.md$/);
    expect(l.analytics).toMatch(/analytics\/README\.pt-BR\.md$/);
  });
});
