/**
 * FraudWatch Q1 — Pure Pixel-Coordinate Discovery Engine
 * Uses CanvasRenderingContext2D.getImageData() and requestAnimationFrame() ONLY.
 * Never reads DOM target elements, static coordinates, bounding-box target cheats, or app variables.
 */
(() => {
  const TARGET_GRAY = { r: 100, g: 116, b: 139 }; // #64748b loading state
  const TARGET_ACTIVE_GREEN = { r: 16, g: 185, b: 129 }; // #10b981 active state

  function colorMatch(r, g, b, ref, tol = 28) {
    return (
      Math.abs(r - ref.r) <= tol &&
      Math.abs(g - ref.g) <= tol &&
      Math.abs(b - ref.b) <= tol
    );
  }

  /**
   * Scan canvas image data for connected clusters matching a reference RGB color.
   * Ignores top HUD strip (y < 36 * dpr) and returns the largest coherent pixel cluster centroid
   * converted into CSS viewport coordinates with devicePixelRatio correction.
   */
  function findColorCluster(canvas, refColor, minPixels = 120) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.width;
    const height = canvas.height;
    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;

    const step = 2; // Sub-sample every 2 device pixels for fast RAF scanning
    const cols = Math.ceil(width / step);
    const rows = Math.ceil(height / step);
    const mask = new Uint8Array(cols * rows);

    // Search lower half / packet rail area (ignore top HUD and station header labels)
    const minRow = Math.floor((height * 0.55) / step);
    const maxRow = Math.floor((height * 0.92) / step);

    for (let gy = minRow; gy < maxRow; gy++) {
      const py = gy * step;
      for (let gx = 0; gx < cols; gx++) {
        const px = gx * step;
        const idx = (py * width + px) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const a = data[idx + 3];
        if (a > 200 && colorMatch(r, g, b, refColor)) {
          mask[gy * cols + gx] = 1;
        }
      }
    }

    // BFS connected component clustering to isolate coherent packet block
    const visited = new Uint8Array(cols * rows);
    let bestCluster = null;

    for (let gy = minRow; gy < maxRow; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const startPos = gy * cols + gx;
        if (!mask[startPos] || visited[startPos]) continue;

        const queue = [startPos];
        visited[startPos] = 1;
        let sumX = 0;
        let sumY = 0;
        let count = 0;
        let minX = gx, maxX = gx, minY = gy, maxY = gy;

        while (queue.length > 0) {
          const pos = queue.pop();
          const cx = pos % cols;
          const cy = Math.floor(pos / cols);
          const px = cx * step;
          const py = cy * step;
          sumX += px;
          sumY += py;
          count += 1;
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;

          const neighbors = [
            [cx + 1, cy],
            [cx - 1, cy],
            [cx, cy + 1],
            [cx, cy - 1],
          ];
          for (const [nx, ny] of neighbors) {
            if (nx >= 0 && nx < cols && ny >= minRow && ny < maxRow) {
              const nPos = ny * cols + nx;
              if (mask[nPos] && !visited[nPos]) {
                visited[nPos] = 1;
                queue.push(nPos);
              }
            }
          }
        }

        const approxDevicePixels = count * step * step;
        if (approxDevicePixels >= minPixels) {
          if (!bestCluster || approxDevicePixels > bestCluster.pixelArea) {
            bestCluster = {
              centroidDeviceX: sumX / count,
              centroidDeviceY: sumY / count,
              pixelArea: approxDevicePixels,
              sampleCount: count,
              bboxDevice: {
                x: minX * step,
                y: minY * step,
                w: (maxX - minX + 1) * step,
                h: (maxY - minY + 1) * step,
              },
            };
          }
        }
      }
    }

    if (!bestCluster) return null;

    // Transform canvas device coordinates -> CSS viewport coordinates
    const rect = canvas.getBoundingClientRect();
    const cssX = bestCluster.centroidDeviceX / dpr;
    const cssY = bestCluster.centroidDeviceY / dpr;
    return {
      viewportX: rect.left + cssX,
      viewportY: rect.top + cssY,
      canvasCssX: cssX,
      canvasCssY: cssY,
      dpr,
      pixelArea: bestCluster.pixelArea,
      detectedAtPerfMs: performance.now(),
    };
  }

  window.__FraudWatchPixelEngine = {
    detectGrayLoadingTarget() {
      const canvas = document.querySelector('canvas[data-testid="pipeline-canvas"]');
      if (!canvas) return null;
      return findColorCluster(canvas, TARGET_GRAY, 120);
    },

    detectActiveTarget() {
      const canvas = document.querySelector('canvas[data-testid="pipeline-canvas"]');
      if (!canvas) return null;
      return findColorCluster(canvas, TARGET_ACTIVE_GREEN, 120);
    },

    /**
     * Polls requestAnimationFrame + getImageData until gray cluster transitions to active green cluster.
     * No static delays or DOM target locators are used.
     */
    waitForGrayToActiveTransition(timeoutMs = 15000) {
      return new Promise((resolve, reject) => {
        const canvas = document.querySelector('canvas[data-testid="pipeline-canvas"]');
        if (!canvas) {
          reject(new Error('Pipeline canvas element not found.'));
          return;
        }
        const startPerf = performance.now();
        let sawGray = false;
        let framesChecked = 0;

        const tick = () => {
          framesChecked += 1;
          const elapsed = performance.now() - startPerf;
          if (elapsed > timeoutMs) {
            reject(new Error(`Pixel transition timed out after ${Math.round(elapsed)}ms (frames=${framesChecked}, sawGray=${sawGray}).`));
            return;
          }

          if (!sawGray) {
            const gray = findColorCluster(canvas, TARGET_GRAY, 120);
            if (gray) sawGray = true;
          }

          const active = findColorCluster(canvas, TARGET_ACTIVE_GREEN, 120);
          if (active && sawGray) {
            resolve({
              ...active,
              framesChecked,
              transitionWaitMs: performance.now() - startPerf,
              sawGrayBeforeActive: sawGray,
            });
            return;
          }

          requestAnimationFrame(tick);
        };

        requestAnimationFrame(tick);
      });
    },
  };
})();
