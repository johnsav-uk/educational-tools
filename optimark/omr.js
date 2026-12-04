/*
 * OptiMark scanning core for the browser: a line-by-line port of
 * omr_system/modules/process_scans.py (process_scan and its helpers), so a
 * sheet reads the same here as in the desktop app. Thresholds come from
 * settings.json, which build_site.py copies out of config.py.
 *
 * Nothing here touches the network: images are processed in memory.
 *
 * Works in the browser (window.OMR) and in Node for tests (module.exports).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OMR = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  class AlignmentError extends Error {}
  class IdReadError extends Error {}

  // Fiducial centres sit 12mm in from each edge (A4 ratio 0.68, Letter 0.75)
  const FIDUCIAL_ASPECT_RANGE = [0.55, 0.88];
  const FIDUCIAL_MAX_AREA_SPREAD = 2.5;

  const hypot = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  function orderCorners(corners) {
    const byY = corners.slice().sort((p, q) => (p[1] - q[1]) || (p[0] - q[0]));
    const [tl, tr] = byY.slice(0, 2).sort((p, q) => p[0] - q[0]);
    const [bl, br] = byY.slice(2).sort((p, q) => p[0] - q[0]);
    return [tl, tr, br, bl];
  }

  function orderPageCorners(corners) {
    const [tl, tr, br, bl] = orderCorners(corners);
    const width = hypot(tr, tl) + hypot(br, bl);
    const height = hypot(bl, tl) + hypot(br, tr);
    if (width > height) return [tr, br, bl, tl]; // page lying on its side
    return [tl, tr, br, bl];
  }

  function* combinations(arr, k, start = 0, acc = []) {
    if (acc.length === k) { yield acc.slice(); return; }
    for (let i = start; i < arr.length; i++) {
      acc.push(arr[i]);
      yield* combinations(arr, k, i + 1, acc);
      acc.pop();
    }
  }

  function quadArea(q) { // shoelace, matches cv2.contourArea for a convex quad
    let s = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4];
      s += a[0] * b[1] - b[0] * a[1];
    }
    return Math.abs(s) / 2;
  }

  function isConvex(q) {
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (cross !== 0) {
        if (sign === 0) sign = Math.sign(cross);
        else if (Math.sign(cross) !== sign) return false;
      }
    }
    return true;
  }

  function pickFiducialQuad(candidates) {
    let best = null, bestArea = 0;
    for (const combo of combinations(candidates.slice(0, 10), 4)) {
      const areas = combo.map(c => c[0]);
      if (Math.max(...areas) > FIDUCIAL_MAX_AREA_SPREAD * Math.min(...areas)) continue;
      const pts = combo.map(c => [c[1], c[2]]);
      const quad = orderCorners(pts);
      if (!isConvex(quad)) continue;
      const [tl, tr, br, bl] = quad;
      const width = (hypot(tr, tl) + hypot(br, bl)) / 2;
      const height = (hypot(bl, tl) + hypot(br, tr)) / 2;
      if (Math.min(width, height) === 0) continue;
      const aspect = Math.min(width, height) / Math.max(width, height);
      if (aspect < FIDUCIAL_ASPECT_RANGE[0] || aspect > FIDUCIAL_ASPECT_RANGE[1]) continue;
      const area = quadArea(quad);
      if (area > bestArea) { best = pts; bestArea = area; }
    }
    if (!best) {
      throw new AlignmentError("Found circular marks, but no 4 of them form the page's corner " +
        'markers (is a corner cut off, folded or covered?)');
    }
    return best;
  }

  function findFiducials(cv, binary) {
    const contours = new cv.MatVector();
    const hierarchy = new cv.Mat();
    try {
      cv.findContours(binary, contours, hierarchy, cv.RETR_TREE, cv.CHAIN_APPROX_SIMPLE);
      if (contours.size() < 4) throw new AlignmentError(`Expected 4 fiducials, found ${contours.size()}`);
      const imageArea = binary.rows * binary.cols;
      const maxArea = 0.05 * imageArea;
      const minArea = Math.max(100, 0.0002 * imageArea);
      const candidates = [];
      for (let i = 0; i < contours.size(); i++) {
        const c = contours.get(i);
        const area = cv.contourArea(c);
        if (area > minArea && area < maxArea) {
          const perimeter = cv.arcLength(c, true);
          const circularity = perimeter > 0 ? (4 * Math.PI * area / (perimeter ** 2)) : 0;
          if (circularity > 0.79) {
            const m = cv.moments(c, false);
            if (m.m00 > 0) candidates.push([area, Math.trunc(m.m10 / m.m00), Math.trunc(m.m01 / m.m00)]);
          }
        }
        c.delete();
      }
      candidates.sort((a, b) => b[0] - a[0]);
      const merge = Math.max(15, Math.trunc(0.006 * Math.max(binary.rows, binary.cols)));
      const distinct = [];
      for (const [area, cx, cy] of candidates) {
        if (distinct.some(([, dx, dy]) => Math.abs(dx - cx) <= merge && Math.abs(dy - cy) <= merge)) continue;
        distinct.push([area, cx, cy]);
      }
      if (distinct.length < 4) throw new AlignmentError(`Expected 4 fiducials, found ${distinct.length}`);
      return pickFiducialQuad(distinct);
    } finally {
      contours.delete(); hierarchy.delete();
    }
  }

  function flattenLighting(cv, gray, S) {
    if (!S.FLATTEN_LIGHTING) return gray.clone();
    const k = Math.max(15, Math.trunc(gray.cols * 0.04) | 1);
    const kernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(k, k));
    const paper = new cv.Mat();
    const out = new cv.Mat();
    cv.morphologyEx(gray, paper, cv.MORPH_CLOSE, kernel);
    cv.divide(gray, paper, out, 255);
    kernel.delete(); paper.delete();
    return out;
  }

  // jsQR on a single-channel Mat. Returns {text, center} or null.
  function decodeQr(jsQR, mat) {
    const n = mat.rows * mat.cols;
    const rgba = new Uint8ClampedArray(n * 4);
    const src = mat.data;
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      rgba[j] = rgba[j + 1] = rgba[j + 2] = src[i];
      rgba[j + 3] = 255;
    }
    const hit = jsQR(rgba, mat.cols, mat.rows, { inversionAttempts: 'dontInvert' });
    if (!hit) return null;
    const L = hit.location;
    const pts = [L.topLeftCorner, L.topRightCorner, L.bottomRightCorner, L.bottomLeftCorner];
    const center = [pts.reduce((s, p) => s + p.x, 0) / 4, pts.reduce((s, p) => s + p.y, 0) / 4];
    return { text: hit.data, center };
  }

  function readQrPayload(text, fallbackExamId) {
    let payload;
    try {
      payload = JSON.parse(text);
      if (!payload || typeof payload !== 'object' || !('student_id' in payload)) throw new Error();
    } catch (e) {
      payload = { student_id: text }; // legacy bare-ID sheets
    }
    if (payload.exam_id == null) payload.exam_id = fallbackExamId;
    if (payload.class_id === undefined) payload.class_id = null;
    if (payload.page == null) payload.page = 1;
    return payload;
  }

  // Same pixel set as cv2.circle(mask, (icx, icy), ir, 255, -1) + countNonZero.
  function countInkInCircle(cv, bin, cx, cy, radius) {
    const h = bin.rows, w = bin.cols;
    const icx = Math.trunc(cx), icy = Math.trunc(cy), ir = Math.trunc(radius);
    const x0 = Math.max(icx - ir, 0), y0 = Math.max(icy - ir, 0);
    const x1 = Math.min(icx + ir + 1, w), y1 = Math.min(icy + ir + 1, h);
    if (x1 <= x0 || y1 <= y0) return 0;
    const mask = cv.Mat.zeros(y1 - y0, x1 - x0, cv.CV_8UC1);
    cv.circle(mask, new cv.Point(icx - x0, icy - y0), ir, new cv.Scalar(255), -1);
    let count = 0;
    const d = bin.data, m = mask.data, mw = x1 - x0;
    for (let y = y0; y < y1; y++) {
      const row = y * w, mrow = (y - y0) * mw;
      for (let x = x0; x < x1; x++) if (m[mrow + x - x0] && d[row + x]) count++;
    }
    mask.delete();
    return count;
  }

  function crossArmScores(bin, cx, cy, cr, printedRings, S) {
    const h = bin.rows, w = bin.cols, d = bin.data;
    const reach = Math.trunc(cr * S.CROSS_ARM_OUTER) + 2;
    const x0 = Math.max(Math.trunc(cx) - reach, 0), y0 = Math.max(Math.trunc(cy) - reach, 0);
    const x1 = Math.min(Math.trunc(cx) + reach + 1, w), y1 = Math.min(Math.trunc(cy) + reach + 1, h);
    if (x1 <= x0 || y1 <= y0) return [0, 0, 0, 0];
    const rings = printedRings.filter(([bx, by, br]) =>
      !(Math.abs(bx - cx) > reach + br * 1.2 || Math.abs(by - cy) > reach + br * 1.2));
    const ink = [0, 0, 0, 0], tot = [0, 0, 0, 0];
    const diagonals = [45, 135, 225, 315];
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const dx = x - cx, dy = y - cy;
        const rho = Math.hypot(dx, dy);
        if (rho < cr * S.CROSS_ARM_INNER || rho > cr * S.CROSS_ARM_OUTER) continue;
        let printed = false;
        for (const [bx, by, br] of rings) {
          const dd = Math.hypot(x - bx, y - by);
          if (dd > br * 0.75 && dd < br * 1.2) { printed = true; break; }
        }
        if (printed) continue;
        const angle = ((Math.atan2(dy, dx) * 180 / Math.PI) % 360 + 360) % 360;
        for (let k = 0; k < 4; k++) {
          const off = Math.abs(((angle - diagonals[k] + 180) % 360 + 360) % 360 - 180);
          if (off <= S.CROSS_ARM_HALF_ANGLE) {
            tot[k]++;
            if (d[y * w + x] > 0) ink[k]++;
          }
        }
      }
    }
    return tot.map((t, k) => (t ? ink[k] / t : 0));
  }

  function decide(ratios, arms, S) {
    arms = arms || {};
    const opts = Object.keys(ratios);
    const nArms = {}, armInk = {};
    for (const o of opts) {
      const a = arms[o] || [];
      nArms[o] = a.filter(v => v >= S.CROSS_ARM_INK_MIN).length;
      armInk[o] = a.reduce((s, v) => s + v, 0);
    }
    // stable sort, descending (Python's sorted(..., reverse=True) is stable too)
    const ranked = opts.map(o => [o, ratios[o]]).sort((a, b) => b[1] - a[1]);
    const [topOption, topRatio] = ranked.length ? ranked[0] : [null, 0];
    const secondRatio = ranked.length > 1 ? ranked[1][1] : 0;
    const marks = ranked.filter(([, v]) => v >= S.FAINT_MARK_THRESHOLD).map(([o]) => o);

    if (!marks.length) {
      if (topRatio < S.BLANK_MAX) return [null, null, 'blank'];
      return [null, 'faint', null];
    }
    if (marks.length >= 2) {
      const crossed = marks.filter(o => nArms[o] >= S.CROSS_MIN_ARMS);
      const kept = marks.filter(o => !crossed.includes(o));
      if (kept.length === 1 && crossed.length && nArms[kept[0]] < S.CROSS_MIN_ARMS &&
          Math.min(...crossed.map(o => armInk[o])) - armInk[kept[0]] >= S.CROSS_SUM_MARGIN) {
        return [kept[0], null, 'changed:' + crossed.slice().sort().join('')];
      }
    }
    if (marks.length === 1 && nArms[topOption] >= S.CROSS_LONE_ARMS) return [null, 'crossed_out', null];

    const gap = topRatio - secondRatio;
    if (gap < S.AMBIGUITY_DELTA && secondRatio >= S.FILL_THRESHOLD) return [null, 'multiple_marks', null];
    if (gap < S.AMBIGUITY_DELTA) return [topOption, 'ambiguous', null];
    if (topRatio < S.FILL_THRESHOLD) {
      if (secondRatio < S.BLANK_MAX) return [topOption, null, 'faint_mark'];
      return [topOption, 'ambiguous', null];
    }
    return [topOption, null, null];
  }

  const round = (v, n) => Math.round(v * 10 ** n) / 10 ** n;
  const normToPx = (b, S) => [b.x * S.WARP_WIDTH, b.y * S.WARP_HEIGHT, b.r * S.WARP_WIDTH];
  const pageOf = (qNumber, perPage) => Math.floor((qNumber - 1) / perPage) + 1;

  function measureAnswers(cv, bin, pageQuestions, S) {
    const answers = {}, flags = [];
    const printedRings = [];
    for (const q of pageQuestions) for (const b of q.bubbles) printedRings.push(normToPx(b, S));
    for (const q of pageQuestions) {
      const qNum = String(q.q_number);
      const ratios = {}, arms = {};
      for (const b of q.bubbles) {
        const [cx, cy, cr] = normToPx(b, S);
        const padded = cr * (1 - S.BUBBLE_PAD_RATIO);
        const roiArea = Math.PI * padded ** 2;
        const n = countInkInCircle(cv, bin, cx, cy, padded);
        ratios[b.option] = round(roiArea > 0 ? n / roiArea : 0, 4);
        arms[b.option] = crossArmScores(bin, cx, cy, cr, printedRings, S).map(v => round(v, 3));
      }
      const [detected, flag, note] = decide(ratios, arms, S);
      answers[qNum] = { detected, fill_ratios: ratios, cross_arms: arms, flag, note };
      if (flag) flags.push(`Q${qNum}: ${flag}`);
    }
    return { answers, flags };
  }

  /*
   * Read one scanned side.
   *   image:  {data: RGBA Uint8ClampedArray, width, height}
   *   exams:  {EXAM_ID: public exam json} -- the sheet's QR picks which
   *   fallbackExamId: used for legacy QR codes that only hold an ID
   * Returns {status: 'read'|'failed', exam_id, code, class_id, page,
   *          answers, flags, alignment, warped (Uint8Array gray), error}
   */
  function readSide(cv, jsQR, S, image, exams, fallbackExamId) {
    const out = { status: 'failed', answers: {}, flags: [], alignment: {} };
    const mats = [];
    const keep = m => { mats.push(m); return m; };
    try {
      const rgba = keep(cv.matFromImageData(image));
      const gray = keep(new cv.Mat());
      cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);
      const blurred = keep(new cv.Mat());
      cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0);
      const thresh = keep(new cv.Mat());
      cv.adaptiveThreshold(blurred, thresh, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY, 11, 2);

      const corners = findFiducials(cv, thresh);
      const ordered = orderPageCorners(corners);
      const W = S.WARP_WIDTH, H = S.WARP_HEIGHT;
      const src = keep(cv.matFromArray(4, 1, cv.CV_32FC2, ordered.flat()));
      const dst = keep(cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, W, 0, W, H, 0, H]));
      const M = keep(cv.getPerspectiveTransform(src, dst));
      let warped = keep(new cv.Mat());
      cv.warpPerspective(gray, warped, M, new cv.Size(W, H));

      let qr = decodeQr(jsQR, warped);
      let qrCenter = qr ? qr.center : null;
      if (!qr) {
        // full-resolution fallback; map the centre through the warp
        qr = decodeQr(jsQR, gray);
        if (qr) {
          const m = M.data64F, [x, y] = qr.center;
          const den = m[6] * x + m[7] * y + m[8];
          qrCenter = [(m[0] * x + m[1] * y + m[2]) / den, (m[3] * x + m[4] * y + m[5]) / den];
        }
      }

      let rotated = false;
      if (qrCenter) {
        const [qx, qy] = qrCenter;
        if (qx < W / 2 && qy > H / 2) {
          const r = keep(new cv.Mat());
          cv.rotate(warped, r, cv.ROTATE_180);
          warped = r; rotated = true;
        } else if ((qx < W / 2) === (qy < H / 2)) {
          throw new AlignmentError("QR code isn't where it should be after alignment");
        }
      }
      out.alignment = { fiducials_found: corners.length, warp_ok: true, rotated_180: rotated };

      if (!qr) throw new IdReadError('No QR code found in image');
      const payload = readQrPayload(qr.text, fallbackExamId);
      const exam = exams[payload.exam_id];
      if (!exam) throw new IdReadError(`Sheet is for exam ${payload.exam_id}, which isn't loaded here`);
      Object.assign(out, { exam_id: payload.exam_id, code: String(payload.student_id),
        class_id: payload.class_id, page: payload.page });

      const flat = flattenLighting(cv, warped, S); keep(flat);
      const bin = keep(new cv.Mat());
      cv.threshold(flat, bin, 0, 255, cv.THRESH_BINARY_INV + cv.THRESH_OTSU);

      const pageQs = exam.questions.filter(q => pageOf(q.q_number, S.QUESTIONS_PER_PAGE) === payload.page);
      const { answers, flags } = measureAnswers(cv, bin, pageQs, S);
      out.answers = answers;
      out.flags = flags;
      out.warped = new Uint8Array(warped.data);
      out.status = 'read';
    } catch (e) {
      if (e instanceof AlignmentError) out.error = `Couldn't find the 4 corner markers (${e.message})`;
      else if (e instanceof IdReadError) out.error = `Couldn't read the QR code (${e.message})`;
      else out.error = String(e && e.message || e);
    } finally {
      for (const m of mats) { try { m.delete(); } catch (e) { /* already freed */ } }
    }
    return out;
  }

  function grade(answers, answerKey) {
    let correct = 0, total = 0;
    for (const [q, a] of Object.entries(answers)) {
      total++;
      if (a.detected && a.detected === answerKey[q]) correct++;
    }
    return { score: correct, total, percent: total ? Math.round(10000 * correct / total) / 100 : 0 };
  }

  return { readSide, grade, decide, pageOf, normToPx, orderCorners, AlignmentError, IdReadError };
});
