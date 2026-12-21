/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

import { inviteShareMessage, inviteUrl, parseInviteCode } from '../../../shared/invites';

const code = 'TestInvite_Code-123';

describe('invite links', () => {
  it('creates a shareable HTTPS link', () => {
    expect(inviteUrl(code)).toBe(`https://kaesu.atharvdange.com/join/${code}`);
  });

  it.each([code, ` ${code} `, inviteUrl(code), `kaesu://join/${code}`, `${inviteUrl(code)}/`])(
    'extracts the original code from %s',
    (input) => expect(parseInviteCode(input)).toBe(code),
  );

  it('includes the group name, purpose and link in the share message', () => {
    const message = inviteShareMessage(code, 'Flat 402');
    expect(message).toContain('Flat 402');
    expect(message).toContain('shared expenses');
    expect(message).toContain(inviteUrl(code));
    expect(parseInviteCode(message)).toBe(code);
    expect(inviteShareMessage(code, null)).toContain('my shared ledger');
  });

  it.each([
    '',
    'short',
    'a'.repeat(129),
    `https://example.com/join/${code}`,
    `http://kaesu.atharvdange.com/join/${code}`,
    `https://kaesu.atharvdange.com.evil.example/join/${code}`,
    `https://kaesu.atharvdange.com/join/${code}/unexpected`,
    'kaesu://join/../../profile',
  ])('rejects invalid invite input %s', (input) => expect(parseInviteCode(input)).toBeNull());
});

describe('invite web fallback', () => {
  const script = readFileSync(new URL('../../../site/join.js', import.meta.url), 'utf8');

  function render(pathname: string) {
    const elements = {
      'open-app': { href: '' },
      'invite-code': { textContent: '' },
      'invite-details': { hidden: true },
      'invalid-invite': { hidden: true },
    };
    runInNewContext(script, {
      window: { location: { pathname } },
      document: { getElementById: (id: keyof typeof elements) => elements[id] },
    });
    return elements;
  }

  it('opens the legacy app route with the same code and displays it for manual entry', () => {
    const elements = render(`/join/${code}`);
    expect(elements['open-app'].href).toBe(`kaesu://join/${code}`);
    expect(elements['invite-code'].textContent).toBe(code);
    expect(elements['invite-details'].hidden).toBe(false);
  });

  it('shows an error without a launch link for invalid invites', () => {
    const elements = render('/join/invalid!');
    expect(elements['open-app'].href).toBe('');
    expect(elements['invite-details'].hidden).toBe(true);
    expect(elements['invalid-invite'].hidden).toBe(false);
  });
});
