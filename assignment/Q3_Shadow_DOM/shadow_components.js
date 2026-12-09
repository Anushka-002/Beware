// Q3 Nested Open -> Closed -> Open Shadow DOM Components with Regenerated Obfuscated Classes

function randomToken(len = 6) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

class SecuritySandbox extends HTMLElement {
  connectedCallback() {
    const shadow = this.attachShadow({ mode: 'open' });
    const dynamicBtnClass = `trigger-finalize_${randomToken(5)}`;
    const liveId = `live_${randomToken(4)}`;

    shadow.innerHTML = `
      <style>
        .box { padding: 14px; border: 1px solid #334155; border-radius: 8px; background: #0f172a; color: #e2e8f0; font-family: sans-serif; }
        button { padding: 10px 16px; border-radius: 6px; border: none; background: #10b981; color: #052e16; font-weight: 700; cursor: pointer; }
        .live { margin-top: 10px; font-size: 12px; color: #38bdf8; }
      </style>
      <div class="box" role="group" aria-label="Cryptographic Ledger Authorization Group">
        <button
          class="trigger-finalize ${dynamicBtnClass}"
          role="button"
          data-qa-state="unlocked-token"
          aria-pressed="false"
          aria-disabled="false"
          aria-describedby="${liveId}"
        >Authorize Ledger Funds</button>
        <div id="${liveId}" class="live" role="status" aria-live="polite">
          Authorization token unlocked and awaiting confirmation.
        </div>
      </div>
    `;

    const btn = shadow.querySelector('button');
    const live = shadow.querySelector('.live');
    btn.addEventListener('click', () => {
      btn.setAttribute('aria-pressed', 'true');
      btn.setAttribute('aria-disabled', 'true');
      btn.setAttribute('data-qa-state', 'authorized-committed');
      live.textContent = 'Ledger funds authorized via verified accessibility action.';
      window.__Q3_LAST_AUTH = { timestamp: Date.now(), state: 'authorized-committed' };
    });
  }
}

class PaymentTerminal extends HTMLElement {
  connectedCallback() {
    // Genuinely CLOSED shadow root: element.shadowRoot returns null from outside JS!
    const closedShadow = this.attachShadow({ mode: 'closed' });
    const dynPanelClass = `panel_${randomToken(6)}`;
    closedShadow.innerHTML = `
      <style>
        .${dynPanelClass} { padding: 12px; border: 1px dashed #475569; border-radius: 8px; background: #1e293b; }
      </style>
      <div class="${dynPanelClass}" role="region" aria-label="Sealed Payment Terminal">
        <security-sandbox id="iframe-sandbox-wrapper"></security-sandbox>
      </div>
    `;
  }
}

class EnterprisePortal extends HTMLElement {
  connectedCallback() {
    const openShadow = this.attachShadow({ mode: 'open' });
    const obfuscatedClass = `obfuscated_v4_${randomToken(6)}`;
    openShadow.innerHTML = `
      <style>
        .portal { max-width: 560px; margin: 24px auto; padding: 18px; border-radius: 12px; background: #0b1220; border: 1px solid #1e293b; color: #f8fafc; font-family: sans-serif; }
      </style>
      <div class="portal" role="main" aria-label="Enterprise Financial Gateway">
        <h2 style="margin-top:0;font-size:16px;">Enterprise Portal — Sealed Shadow DOM Demo</h2>
        <p style="font-size:12px;color:#94a3b8;">
          Host class regenerated on load: <code id="regen-class">${obfuscatedClass}</code>
        </p>
        <payment-terminal class="${obfuscatedClass}"></payment-terminal>
      </div>
    `;
  }
}

customElements.define('security-sandbox', SecuritySandbox);
customElements.define('payment-terminal', PaymentTerminal);
customElements.define('enterprise-portal', EnterprisePortal);
