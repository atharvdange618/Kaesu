import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { KAESU_ACCOUNT_DELETION_URL, KAESU_PRIVACY_URL } from '@/constants/links';

describe('Profile legal links', () => {
  it('opens the account deletion request section on the official website', () => {
    const page = readFileSync(new URL('../../../site/delete-data.html', import.meta.url), 'utf8');
    const url = new URL(KAESU_ACCOUNT_DELETION_URL);
    expect(page).toContain(`rel="canonical" href="${url.origin}${url.pathname}"`);
    expect(page).toContain(`id="${url.hash.slice(1)}"`);
    expect(page).toMatch(/id="delete-your-account"[\s\S]*?href="mailto:/);
  });

  it('opens the official privacy policy directly', () => {
    const page = readFileSync(new URL('../../../site/privacy.html', import.meta.url), 'utf8');
    expect(page).toContain(`rel="canonical" href="${KAESU_PRIVACY_URL}"`);
  });
});
