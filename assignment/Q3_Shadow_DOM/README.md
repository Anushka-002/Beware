# Q3 — Sealed Closed-Boundary Shadow DOM Pathfinding & Accessibility Tree Refactoring

## Contents
- `shadow_demo.html` & `shadow_components.js`: Nested `<enterprise-portal>` (open) -> `<payment-terminal>` (closed, regenerated obfuscated class) -> `<security-sandbox>` (open) -> ARIA-annotated button & `aria-live="polite"` region.
- `accessibility_strategy.md`: Accessibility-tree traversal strategy, closed-shadow limitations, and Chromium AXTree vs Firefox `nsIAccessible` vs OS UIA/AXAPI/AT-SPI2 comparison.
- `system_prompt.md`: Expert CoT system prompt forbidding element IDs, XPaths, text matching, and CSS tags.
- `test_shadow_accessibility.py`: Playwright + Chromium CDP `Accessibility.getFullAXTree` verification generating `reports/q3/q3_report.json`.

## Reproduction
```powershell
python assignment/Q3_Shadow_DOM/test_shadow_accessibility.py
```
