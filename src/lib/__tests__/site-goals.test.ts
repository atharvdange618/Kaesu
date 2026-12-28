/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

import { describe, expect, it, vi } from 'vitest';

const siteUrl = new URL('../../../site/', import.meta.url);
const goalsSource = readFileSync(new URL('goals.js', siteUrl), 'utf8');
const playUrl = 'https://play.google.com/store/apps/details?id=com.atharvdange618.kaesu';

type Goal = (name: string, properties?: Record<string, unknown>) => void;

interface ClickEvent {
  target: unknown;
}

class FakeElement {
  closest(_selector: string): FakeLink | null {
    return null;
  }
}

class FakeLink extends FakeElement {
  readonly hostname: string;
  readonly pathname: string;
  readonly search: string;

  constructor(
    href: string,
    private readonly container: string | null,
    readonly id = '',
  ) {
    super();
    const url = new URL(href);
    this.hostname = url.hostname;
    this.pathname = url.pathname;
    this.search = url.search;
  }

  override closest(selector: string): FakeLink | null {
    return selector === 'a' || selector === this.container ? this : null;
  }
}

function loadGoals(goal: Goal | undefined): (target: unknown) => void {
  const listeners = new Map<string, (event: ClickEvent) => void>();
  runInNewContext(goalsSource, {
    window: goal ? { telemetry: { goal } } : {},
    document: {
      addEventListener: (type: string, listener: (event: ClickEvent) => void): void => {
        listeners.set(type, listener);
      },
    },
    Element: FakeElement,
    HTMLDetailsElement: class {},
    URLSearchParams,
  });
  const onClick = listeners.get('click');
  if (!onClick) throw new Error('goals.js did not listen for clicks');
  return (target) => onClick({ target });
}

describe('site goals', () => {
  it.each([
    ['.hero', 'hero'],
    ['details', 'faq'],
    ['.closing-section', 'closing'],
    ['#invite-details', 'invite'],
    ['footer', 'footer'],
  ])('records a Play click inside %s as %s', (container, placement) => {
    const goal = vi.fn<Goal>();
    loadGoals(goal)(new FakeLink(playUrl, container));
    expect(goal).toHaveBeenCalledExactlyOnceWith('play_click', { placement });
  });

  it('records a Play click when the link has extra query parameters', () => {
    const goal = vi.fn<Goal>();
    loadGoals(goal)(new FakeLink(`${playUrl}&hl=en_GB`, '.hero'));
    expect(goal).toHaveBeenCalledExactlyOnceWith('play_click', { placement: 'hero' });
  });

  it('records a click on the FAQ link that joins the closed test', () => {
    const joinUrl = 'https://play.google.com/apps/testing/com.atharvdange618.kaesu';
    const html = readFileSync(new URL('index.html', siteUrl), 'utf8');
    const answer = html.split('Is Kaesu on Google Play?')[1]?.split('</details>')[0];
    expect(answer).toContain(`href="${joinUrl}"`);

    const goal = vi.fn<Goal>();
    loadGoals(goal)(new FakeLink(joinUrl, 'details'));
    expect(goal).toHaveBeenCalledExactlyOnceWith('play_join_click', { placement: 'faq' });
  });

  it('still records GitHub release clicks as download_click', () => {
    const goal = vi.fn<Goal>();
    loadGoals(goal)(
      new FakeLink('https://github.com/atharvdange618/Kaesu/releases/latest', '.nav'),
    );
    expect(goal).toHaveBeenCalledExactlyOnceWith('download_click', { placement: 'nav' });
  });

  it.each([
    'https://play.google.com/store/apps/details?id=com.example.other',
    'https://play.google.com/store/apps/details',
    'https://play.google.com/store/apps/dev?id=com.atharvdange618.kaesu',
    'https://play.google.com/apps/testing/com.example.other',
    'https://example.com/store/apps/details?id=com.atharvdange618.kaesu',
  ])('ignores %s', (href) => {
    const goal = vi.fn<Goal>();
    loadGoals(goal)(new FakeLink(href, '.hero'));
    expect(goal).not.toHaveBeenCalled();
  });

  it('ignores clicks outside a link', () => {
    const goal = vi.fn<Goal>();
    const click = loadGoals(goal);
    click(new FakeElement());
    click(null);
    expect(goal).not.toHaveBeenCalled();
  });

  it('drops a Play click made before analytics loads', () => {
    const click = loadGoals(undefined);
    expect(() => click(new FakeLink(playUrl, '.hero'))).not.toThrow();
  });

  it.each(['index.html', 'join.html', 'privacy.html', 'terms.html', 'delete-data.html'])(
    'loads goals.js on %s, which links to Google Play',
    (page) => {
      const html = readFileSync(new URL(page, siteUrl), 'utf8');
      expect(html).toContain(`href="${playUrl}"`);
      expect(html).toContain('<script src="/goals.js" defer></script>');
    },
  );
});
