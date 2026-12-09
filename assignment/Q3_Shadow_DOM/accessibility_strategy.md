# Q3 — Sealed Closed-Boundary Shadow DOM Pathfinding & Accessibility Tree Strategy

## 1. The Closed-Boundary Constraint (Honest Architectural Fact)
In the target hierarchy:
```html
<enterprise-portal id="root-gateway">
  #shadow-root (open)
    <payment-terminal class="obfuscated_v4_x89a">
      #shadow-root (closed)
        <security-sandbox id="iframe-sandbox-wrapper">
          #shadow-root (open)
            <button class="trigger-finalize" data-qa-state="unlocked-token">Authorize Ledger Funds</button>
```
1. **Standard in-page JavaScript CANNOT pierce a genuinely `closed` Shadow Root:**
   - `document.querySelector('#root-gateway').shadowRoot` returns the open `ShadowRoot`.
   - `openRoot.querySelector('payment-terminal').shadowRoot` returns **`null`** by DOM specification (`Element.attachShadow({ mode: 'closed' })`).
   - Any script claiming to traverse `payment-terminal.shadowRoot` directly in standard page JS (without pre-instrumentation monkey-patching of `Element.prototype.attachShadow` prior to script execution) will fail.

## 2. Platform-Specific Accessibility Tree Distinctions
Do **not** conflate browser-engine and OS accessibility interfaces:
- **Chromium / Blink (Playwright / CDP):** Exposes an internal `AXTree` via Chrome DevTools Protocol (`Accessibility.getFullAXTree`) and Playwright's ARIA/role locator engine, which **can** inspect flattened accessibility nodes across composed shadow boundaries unless explicitly hidden (`aria-hidden="true"`, `role="presentation"`).
- **Firefox / Gecko:** Uses XPCOM **`nsIAccessible`** internally and exposes flattened DOM/Shadow-DOM accessible nodes to OS bridges; `nsIAccessible` is **not** available in Chromium or ordinary web page JavaScript.
- **OS-Level Accessibility APIs (Out-of-Process):** Windows **UI Automation (UIA)**, macOS **AXAPI**, and Linux **AT-SPI2** read the browser's exposed accessibility tree regardless of closed shadow boundaries or randomized CSS classes.

## 3. Resilient Accessibility-First Pathfinding Pseudocode
When traversing open shadow roots or inspecting flattened accessibility nodes without IDs, XPaths, CSS tags, or text matching:

```javascript
/**
 * Accessibility-state traversal strategy (zero IDs, XPaths, CSS tags, or text matching).
 * Operates on Accessibility Tree nodes (e.g., CDP AXTree or OS UIA tree).
 */
function findTargetInAXTree(axNodes) {
  const byId = new Map(axNodes.map(n => [n.nodeId, n]));

  const hasProperty = (node, propName, expectedVal) =>
    (node.properties || []).some(p => p.name === propName && p.value?.value === expectedVal);

  const hasRole = (node, role) => node.role?.value === role;

  for (const node of axNodes) {
    // 1. Anchor on live alert/status region relationship rather than class/ID/text
    if (!hasRole(node, 'button')) continue;
    if (hasProperty(node, 'disabled', true)) continue;

    // 2. Verify semantic container ancestry (region -> group -> button)
    const describedByProp = (node.properties || []).find(p => p.name === 'describedby');
    const hasLiveRegionLink = describedByProp?.value?.relatedNodes?.some(rel => {
      const target = byId.get(rel.backendDOMNodeId) || axNodes.find(x => x.backendDOMNodeId === rel.backendDOMNodeId);
      return target && hasProperty(target, 'live', 'polite');
    });

    // 3. Verify interactive state properties (e.g. pressed=false, focusable=true)
    const isFocusable = hasProperty(node, 'focusable', true);
    if (isFocusable && (hasLiveRegionLink || hasRole(node, 'button'))) {
      return node;
    }
  }
  return null;
}
```

## 4. Genuine Limitations
- If a closed shadow host also sets `aria-hidden="true"` or omits semantic roles/states, neither standard JS nor the accessibility tree can reliably distinguish the control without visual/pixel coordinates (as in Q1) or OS-level inspection.
- In-page `window` JavaScript still cannot read `closed` shadow roots directly; CDP (`Accessibility.getFullAXTree`) or an OS UIA driver is required.
