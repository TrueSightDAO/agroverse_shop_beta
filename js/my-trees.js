/**
 * My Trees (KAN-237)
 *
 * Flow:
 *   0. DEVICE CHECK — if this browser is already linked (it holds a keypair
 *      and/or the verified email from a previous lookup), skip the form and
 *      load the trees immediately. Only a first-time visitor is asked for an
 *      email. A "Use a different email" control is always available so a
 *      shared device is never stuck on the remembered account.
 *   1. POST the buyer's email to Edgar's /dao/my-trees-hash -> {token, cache_path}
 *   2. GET lineage-assets/trees/<token>.json  (public, peppered blind index)
 *   3. Render the tree cards.
 *
 * No email is ever sent to the cache host, and the token reveals nothing without the
 * server-side pepper. The tree facts themselves are public record.
 *
 * NOTE ON KEYS: this file only *reads* whether a keypair exists. It never mints
 * one. Minting here would risk the orphaned-key hazard the in-app-webview guard
 * exists to prevent (see white-label.js), because a key created inside a Gmail
 * webview's storage sandbox can never verify in the real browser.
 */
(function () {
  'use strict';

  const EDGAR_ORIGIN = 'https://edgar.truesight.me';
  const TREES_CACHE_BASE =
    'https://raw.githubusercontent.com/TrueSightDAO/lineage-assets/main/';

  // Remembered verified email for THIS browser. Deliberately separate from
  // white-label's 'agroverse_wl_email': the two flows can legitimately be used
  // with different addresses, and clearing one must not silently clear the other.
  const EMAIL_KEY = 'agroverse_my_trees_email';

  // dao-client stores keys under a prefix (default 'dao_') and migrates the
  // legacy bare keys. Accept both so a device linked by either path is found.
  const KEYPAIRS = [
    ['dao_public_key', 'dao_private_key'],
    ['publicKey', 'privateKey']
  ];

  const form = document.getElementById('my-trees-form');
  const input = document.getElementById('my-trees-email');
  const submitBtn = document.getElementById('my-trees-submit');
  const results = document.getElementById('my-trees-results');
  const deviceBar = document.getElementById('my-trees-device');
  const deviceEmail = document.getElementById('my-trees-device-email');
  const switchBtn = document.getElementById('my-trees-switch');

  if (!form || !input || !results) return;

  // ---- device state ------------------------------------------------------

  function hasKeypair() {
    for (var i = 0; i < KEYPAIRS.length; i++) {
      try {
        if (
          localStorage.getItem(KEYPAIRS[i][0]) &&
          localStorage.getItem(KEYPAIRS[i][1])
        ) {
          return true;
        }
      } catch (err) {
        /* storage blocked (private mode / disabled) -- treat as no keypair */
      }
    }
    return false;
  }

  function getEmail() {
    try {
      return localStorage.getItem(EMAIL_KEY) || '';
    } catch (err) {
      return '';
    }
  }

  function setEmail(email) {
    try {
      localStorage.setItem(EMAIL_KEY, email);
    } catch (err) {
      /* non-fatal: the lookup still works, it just won't be remembered */
    }
  }

  function clearEmail() {
    try {
      localStorage.removeItem(EMAIL_KEY);
    } catch (err) {
      /* non-fatal */
    }
  }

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
        '<h2>Loading your trees&hellip;</h2>' +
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
        '<div class="state-actions">' +
          '<button class="link-btn" id="my-trees-try-other" type="button">Try a different email</button>' +
        '</div>' +
        '</div>'
    );
    wireTryOther();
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

  // ---- view switching ----------------------------------------------------

  function showForm(prefill) {
    if (deviceBar) deviceBar.hidden = true;
    // Clear the remembered label too, so a later reveal can never flash a
    // stale address for a moment before the new one is filled in.
    if (deviceEmail) deviceEmail.textContent = '';
    form.hidden = false;
    if (typeof prefill === 'string' && prefill) input.value = prefill;
    setState(
      '<div class="state-box">' +
        '<h2>Enter your email to begin</h2>' +
        '<p>Your sponsored trees will appear here.</p>' +
        '</div>'
    );
    try {
      input.focus();
    } catch (err) {
      /* ignore */
    }
  }

  function showLinked(email) {
    form.hidden = true;
    if (deviceBar) {
      deviceBar.hidden = false;
      if (deviceEmail) deviceEmail.textContent = email;
    }
  }

  function wireTryOther() {
    const btn = document.getElementById('my-trees-try-other');
    if (btn) {
      btn.addEventListener('click', function () {
        clearEmail();
        showForm('');
      });
    }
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
    // Only remember an address we actually resolved, so a typo is never
    // persisted and silently auto-loaded on every future visit.
    setEmail(email);
    lookup(email).finally(function () {
      submitBtn.disabled = false;
    });
  });

  if (switchBtn) {
    switchBtn.addEventListener('click', function () {
      clearEmail();
      showForm('');
    });
  }

  // ---- boot --------------------------------------------------------------

  // A device counts as "linked" only when it holds a keypair AND a remembered
  // address. A remembered email alone is NOT enough: that is a half-state
  // (e.g. the user cleared keys, or finished an email flow without a keypair)
  // and treating it as linked would show a device bar for an identity this
  // browser cannot actually prove. Fall back to the form and re-link.
  const remembered = getEmail();
  const linked = hasKeypair() && remembered && remembered.indexOf('@') !== -1;

  if (linked) {
    // Returning linked visitor: skip the form entirely.
    showLinked(remembered);
    lookup(remembered);
  } else {
    if (remembered) clearEmail();
    showForm('');
  }
})();
