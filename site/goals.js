// Interaction goals sent to Telemetry. analytics.js loads with `async`, so every call is
// optional-chained: a goal fired before it finishes loads is dropped, not queued.

/**
 * @param {string} name
 * @param {Record<string, unknown>} [properties]
 */
function goal(name, properties) {
  const w =
    /** @type {Window & { telemetry?: { goal: (n: string, p?: Record<string, unknown>) => void } }} */ (
      window
    );
  w.telemetry?.goal(name, properties);
}

/**
 * @param {HTMLAnchorElement} link
 */
function downloadPlacement(link) {
  if (link.closest('.nav')) return 'nav';
  if (link.closest('.hero')) return 'hero';
  if (link.closest('.closing-section')) return 'closing';
  if (link.closest('details')) return 'faq';
  if (link.closest('#invite-details')) return 'invite';
  if (link.closest('footer')) return 'footer';
  return 'other';
}

document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest('a');
  if (!link) return;

  if (link.id === 'open-app') {
    goal('invite_open_app');
    return;
  }

  const path = link.pathname.toLowerCase();
  if (link.hostname === 'github.com' && path.includes('/kaesu/releases')) {
    goal('download_click', { placement: downloadPlacement(link) });
    return;
  }

  if (
    link.hostname === 'play.google.com' &&
    path === '/store/apps/details' &&
    new URLSearchParams(link.search).get('id') === 'com.atharvdange618.kaesu'
  ) {
    goal('play_click', { placement: downloadPlacement(link) });
    return;
  }

  if (link.hostname === 'play.google.com' && path === '/apps/testing/com.atharvdange618.kaesu') {
    goal('play_join_click', { placement: downloadPlacement(link) });
  }
});

// `toggle` does not bubble, so listen during the capture phase.
document.addEventListener(
  'toggle',
  (event) => {
    if (!(event.target instanceof HTMLDetailsElement) || !event.target.open) return;
    const question = event.target.querySelector('summary')?.textContent?.trim() ?? '';
    goal('faq_open', { question });
  },
  true,
);
