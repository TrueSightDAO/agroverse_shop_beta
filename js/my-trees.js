/**
 * My Trees (KAN-237)
 *
 * Flow:
 *   1. POST the buyer's email to Edgar's /dao/my-trees-hash -> {token, cache_path}
 *   2. GET lineage-assets/trees/<token>.json  (public, peppered blind index)
 *   3. Render the tree cards.
 *
 * No email is ever sent to the cache host, and the token reveals nothing without the
 * server-side pepper. The tree facts themselves are public record.
 */
(function () {
  'use strict';

  const EDGAR_ORIGIN = 'https://edgar.truesight.me';
  const TREES_CACHE_BASE =
    'https://raw.githubusercontent.com/TrueSightDAO/lineage-assets/main/';

  const form = document.getElementById('my-trees-form');
  const input = document.getElementById('my-trees-email');
  const submitBtn = document.getElementById('my-trees-submit');
  const results = document.getElementById('my-trees-results');

  if (!form || !input || !results) return;

  // ---- rendering helpers -------------------------------------------------

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function setState(html) {
    results.innerHTML = html;
  }

  function loadingState() {
    setState(
      '<div class="state-box" role="status">' +
        '<div class="spinner"></div>' +
        '<h2>Looking up your trees&hellip;</h2>' +
        '</div>'
    );
  }

  function emptyState(email) {
    setState(
      '<div class="state-box">' +
        '<h2>No trees linked to this email yet</h2>' +
        '<p>We could not find any sponsored trees for <strong>' +
        escapeHtml(email) +
        '</strong>.</p>' +
        '<p style="margin-top:10px">If you used a different address at checkout, try that one.</p>' +
        '</div>'
    );
  }

  function errorState(message) {
    setState(
      '<div class="state-box is-error" role="alert">' +
        '<h2>Something went wrong</h2>' +
        '<p>' + escapeHtml(message) + '</p>' +
        '</div>'
    );
  }

  function unavailableState() {
    setState(
      '<div class="state-box is-error" role="alert">' +
        '<h2>Lookup is temporarily unavailable</h2>' +
        '<p>We are still setting this up. Please try again later.</p>' +
        '</div>'
    );
  }

  function factRow(label, value) {
    if (!value) return '';
    return (
      '<li><strong>' + escapeHtml(label) + ':</strong> ' + escapeHtml(value) + '</li>'
    );
  }

  function treeCard(tree) {
    const qrId = tree.qr_id || '';
    const farm = tree.farm || '';
    const location = [tree.state, tree.country].filter(Boolean).join(', ');

    let photo;
    if (tree.seedling_photo_url) {
      photo =
        '<img class="tree-card-photo" loading="lazy" alt="Seedling for tree ' +
        escapeHtml(qrId) + '" src="' + escapeHtml(tree.seedling_photo_url) + '"/>';
    } else {
      photo = '<div class="tree-card-photo-placeholder">No photo yet</div>';
    }

    const guardian = tree.guardian_name
      ? '<div class="tree-guardian">Guardian: <strong>' +
        escapeHtml(tree.guardian_name) + '</strong></div>'
      : '';

    const actions = [];
    if (tree.scan_target) {
      actions.push('<a href="' + escapeHtml(tree.scan_target) + '">View provenance</a>');
    }
    if (tree.certificate_url) {
      actions.push(
        '<a class="secondary" href="' + escapeHtml(tree.certificate_url) +
        '" rel="noopener" target="_blank">Certificate</a>'
      );
    }
    if (tree.planting_video_url) {
      actions.push(
        '<a class="secondary" href="' + escapeHtml(tree.planting_video_url) +
        '" rel="noopener" target="_blank">Planting video</a>'
      );
    }

    return (
      '<article class="tree-card">' +
        photo +
        '<div class="tree-card-body">' +
          '<h3>' + escapeHtml(farm || ('Tree ' + qrId)) + '</h3>' +
          (location ? '<div class="tree-location">' + escapeHtml(location) + '</div>' : '') +
          '<ul class="tree-facts">' +
            factRow('Tree ID', qrId) +
            factRow('Status', tree.status) +
            factRow('Planted', tree.planted_at) +
            factRow('Minted', tree.minted_at) +
          '</ul>' +
          guardian +
          (actions.length ? '<div class="tree-actions">' + actions.join('') + '</div>' : '') +
        '</div>' +
      '</article>'
    );
  }

  function renderTrees(payload) {
    const trees = Array.isArray(payload && payload.trees) ? payload.trees : [];
    if (!trees.length) {
      emptyState(currentEmail);
      return;
    }
    const count = trees.length;
    setState(
      '<p class="trees-summary">' +
        count +
        (count === 1 ? ' tree sponsored' : ' trees sponsored') +
        '</p>' +
        '<div class="trees-grid">' +
        trees.map(treeCard).join('') +
        '</div>'
    );
  }

  // ---- flow --------------------------------------------------------------

  let currentEmail = '';

  async function lookup(email) {
    currentEmail = email;
    loadingState();

    // 1. email -> blind-index token (Edgar)
    let token;
    let cachePath;
    try {
      const res = await fetch(EDGAR_ORIGIN + '/dao/my-trees-hash', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email })
      });

      if (res.status === 503) {
        unavailableState();
        return;
      }
      if (!res.ok) {
        let msg = 'We could not complete the lookup (error ' + res.status + ').';
        try {
          const body = await res.json();
          if (body && body.error) msg = body.error;
        } catch (ignored) {
          /* non-JSON body; keep the generic message */
        }
        errorState(msg);
        return;
      }

      const body = await res.json();
      token = body && body.token;
      cachePath = body && body.cache_path;
      if (!token) {
        errorState('The lookup returned an unexpected response.');
        return;
      }
    } catch (err) {
      errorState('Could not reach the server. Please check your connection and try again.');
      return;
    }

    // 2. token -> public tree cache file (lineage-assets)
    const url = TREES_CACHE_BASE + (cachePath || ('trees/' + token + '.json'));
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (res.status === 404) {
        emptyState(email);
        return;
      }
      if (!res.ok) {
        errorState('We could not load your trees (error ' + res.status + ').');
        return;
      }
      const payload = await res.json();
      renderTrees(payload);
    } catch (err) {
      errorState('Could not load your tree records. Please try again.');
    }
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    const email = (input.value || '').trim();
    if (!email || email.indexOf('@') === -1) {
      errorState('Please enter a valid email address.');
      input.focus();
      return;
    }
    submitBtn.disabled = true;
    lookup(email).finally(function () {
      submitBtn.disabled = false;
    });
  });
})();
