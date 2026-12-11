// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

// Canvas renderer for the intro's opening shot: a dotted Earth with illustrative agents
// working on land, at sea, in the air and in orbit. Purely decorative; no real data.

// Land mask on a 5° grid. Row r covers latitude 90-5r → 85-5r; column c covers longitude -180+5c.
// Each entry lists inclusive column ranges. Coarse by design: it only has to read as Earth.
const LAND = [
  [],
  [[18, 23], [24, 30], [47, 47], [56, 56]],
  [[14, 23], [23, 31], [38, 40], [47, 48], [55, 58]],
  [[3, 7], [9, 22], [25, 31], [40, 42], [44, 71]],
  [[2, 19], [20, 23], [25, 30], [32, 33], [38, 71]],
  [[3, 16], [20, 24], [27, 29], [37, 71]],
  [[8, 16], [19, 24], [35, 36], [37, 41], [42, 64], [67, 68]],
  [[10, 25], [34, 36], [36, 63], [64, 64]],
  [[11, 24], [35, 44], [45, 63], [64, 64]],
  [[11, 22], [34, 36], [38, 41], [43, 45], [48, 62], [64, 64]],
  [[11, 21], [34, 35], [40, 44], [45, 60], [61, 61], [63, 64]],
  [[12, 20], [34, 38], [39, 46], [46, 60], [62, 63]],
  [[13, 17], [19, 19], [33, 42], [43, 48], [49, 60]],
  [[13, 17], [19, 20], [33, 43], [43, 47], [50, 54], [55, 60]],
  [[14, 17], [20, 22], [33, 44], [45, 46], [50, 53], [56, 57], [60, 60]],
  [[17, 19], [33, 45], [51, 52], [56, 57], [61, 61]],
  [[19, 24], [34, 44], [52, 52], [56, 57], [61, 61]],
  [[20, 26], [38, 44], [55, 57], [59, 60]],
  [[20, 28], [38, 43], [56, 56], [58, 60], [63, 65]],
  [[20, 28], [38, 44], [57, 58], [64, 66]],
  [[21, 28], [38, 44], [46, 46], [62, 65]],
  [[22, 27], [38, 43], [45, 46], [60, 65]],
  [[23, 27], [38, 42], [45, 46], [59, 66]],
  [[23, 26], [39, 42], [58, 66]],
  [[21, 25], [39, 41], [59, 60], [62, 66]],
  [[22, 24], [64, 65], [70, 70]],
  [[22, 23], [65, 65], [69, 70]],
  [[22, 23], [69, 69]],
  [[22, 23]],
  [],
  [[23, 23]],
  [[20, 24], [30, 50], [52, 71]],
  [[0, 71]], [[0, 71]], [[0, 71]], [[0, 71]],
];

const RAD = Math.PI / 180;
export const landDots = (() => {
  const dots = [];
  LAND.forEach((ranges, row) => ranges.forEach(([a, b]) => {
    for (let col = a; col <= b; col++) {
      for (const dy of [-1.25, 1.25]) for (const dx of [-1.25, 1.25]) {
        const lat = 87.5 - row * 5 + dy, lon = -177.5 + col * 5 + dx;
        // Thin dots toward the poles so the grid doesn't bunch into rings.
        const keep = Math.cos(lat * RAD), hash = Math.abs(Math.sin(lat * 12.9898 + lon * 78.233) * 43758.5453) % 1;
        if (lat > -82 && hash < keep) dots.push([lat, lon]);
      }
    }
  }));
  return dots;
})();

// Illustrative agents with a short action each. Labels cycle through the visible ones.
const featured = [
  { kind: 'land', lat: 37.5, lon: -122, text: 'repo agent · opening PR #4182' },
  { kind: 'land', lat: 51.5, lon: 0, text: 'inbox agent · drafting 38 replies' },
  { kind: 'land', lat: 35.7, lon: 139.7, text: 'CI agent · re-running failed tests' },
  { kind: 'land', lat: 1.3, lon: 103.8, text: 'ops agent · rotating TLS certs' },
  { kind: 'land', lat: -33.9, lon: 151.2, text: 'research agent · reading 40 papers' },
  { kind: 'land', lat: 19, lon: 72.8, text: 'data agent · querying the warehouse' },
  { kind: 'land', lat: 52.5, lon: 13.4, text: 'build agent · bash ./deploy.sh' },
  { kind: 'land', lat: -23.5, lon: -46.6, text: 'support agent · resolving tickets' },
  { kind: 'land', lat: 40.7, lon: -74, text: 'finance agent · reconciling ledgers' },
  { kind: 'sea', lat: 33, lon: -42, text: 'shipping agent · rerouting around weather' },
  { kind: 'sea', lat: -18, lon: 72, text: 'port agent · scheduling berths' },
  { kind: 'sea', lat: 22, lon: -150, text: 'vessel agent · tuning ballast plan' },
  { kind: 'sea', lat: 8, lon: 135, text: 'survey agent · logging sonar data' },
  { kind: 'sea', lat: 52, lon: -25, text: 'cable agent · inspecting repeaters' },
];
const flights = [[37.6, -122.4, 51.5, -0.5], [40.6, -73.8, 35.6, 139.8], [1.4, 104, -33.9, 151.2], [25.3, 55.4, 52.3, 13.5], [-23.4, -46.5, 40.5, -3.6], [19.1, 72.9, 1.4, 104]];
const flightText = ['flight agent · filing a route change', 'cargo agent · booking a reroute', 'cabin agent · rebooking 112 passengers'];
const orbits = [
  { inclination: 52, node: 20, radius: 1.32, speed: 0.11, sats: 3, text: 'orbit agent · tasking imagery' },
  { inclination: 98, node: -60, radius: 1.5, speed: 0.07, sats: 2, text: 'relay agent · pushing a firmware update' },
];

function rotate(lat, lon, lon0, lat0) {
  const phi = lat * RAD, lambda = (lon - lon0) * RAD, phi0 = lat0 * RAD;
  return [
    Math.cos(phi) * Math.sin(lambda),
    Math.cos(phi0) * Math.sin(phi) - Math.sin(phi0) * Math.cos(phi) * Math.cos(lambda),
    Math.sin(phi0) * Math.sin(phi) + Math.cos(phi0) * Math.cos(phi) * Math.cos(lambda),
  ];
}
function toVec(lat, lon) { const p = lat * RAD, l = lon * RAD; return [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)]; }
function toLatLon([x, y, z]) { return [Math.asin(Math.max(-1, Math.min(1, z))) / RAD, Math.atan2(y, x) / RAD]; }
function slerp(a, b, t) {
  const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])), w = Math.acos(dot);
  if (w < 1e-6) return a;
  const s = Math.sin(w), ka = Math.sin((1 - t) * w) / s, kb = Math.sin(t * w) / s;
  return [a[0] * ka + b[0] * kb, a[1] * ka + b[1] * kb, a[2] * ka + b[2] * kb];
}

function readColors(el) {
  const style = getComputedStyle(el), v = name => style.getPropertyValue(name).trim();
  return { land: v('--muted') || '#596352', line: v('--line') || '#d7ded0', accent: v('--nvidia') || '#76b900', green: v('--green') || '#456d00', ink: v('--ink') || '#20251b', surface: v('--surface') || '#fff', tint: v('--tint') || '#f0f7e6', tintLine: v('--tint-line') || '#a4c773' };
}

// Starts the render loop and returns a controller. `running` lets the page pause it off-screen.
export function createGlobe(canvas, { reducedMotion = false } = {}) {
  const ctx = canvas.getContext('2d');
  let colors = readColors(canvas), width = 0, height = 0, frame = 0, running = true, last = performance.now();
  let lon0 = -30, time = 0;
  const lat0 = 18;
  const landAgents = [];
  for (let i = 0; i < 70; i++) { const [lat, lon] = landDots[(i * 397) % landDots.length]; if (lat > -60) landAgents.push({ lat, lon, phase: (i * 0.37) % 1 }); }
  const arcs = [];
  let nextArc = 0, labelCycle = 0;

  function resize() {
    const rect = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = rect.width; height = rect.height;
    canvas.width = Math.max(1, Math.round(width * dpr)); canvas.height = Math.max(1, Math.round(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function draw() {
    const R = Math.min(width * 0.36, height * 0.4), cx = width / 2, cy = height / 2 + R * 0.02;
    const project = (lat, lon, alt = 1) => { const [x, y, z] = rotate(lat, lon, lon0, lat0); return { x: cx + R * alt * x, y: cy - R * alt * y, z, hidden: z < 0 && Math.hypot(x * alt, y * alt) < 1 }; };
    ctx.clearRect(0, 0, width, height);

    // Atmosphere halo and disk.
    const halo = ctx.createRadialGradient(cx, cy, R * 0.92, cx, cy, R * 1.25);
    halo.addColorStop(0, colors.accent + '33'); halo.addColorStop(1, colors.accent + '00');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(cx, cy, R * 1.25, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = colors.surface; ctx.strokeStyle = colors.tintLine; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // Orbits behind the planet.
    const orbitPoints = orbits.map(orbit => {
      const pts = [];
      for (let i = 0; i <= 96; i++) {
        const t = (i / 96) * Math.PI * 2, inc = orbit.inclination * RAD;
        const lat = Math.asin(Math.sin(inc) * Math.sin(t)) / RAD, lon = Math.atan2(Math.cos(inc) * Math.sin(t), Math.cos(t)) / RAD + orbit.node;
        pts.push(project(lat, lon, orbit.radius));
      }
      return pts;
    });
    const drawOrbit = front => orbitPoints.forEach(pts => {
      ctx.strokeStyle = colors.green + (front ? '66' : '22'); ctx.lineWidth = 1; ctx.setLineDash([3, 5]); ctx.beginPath();
      let pen = false;
      pts.forEach(p => { const show = front ? p.z >= 0 : p.z < 0; if (show) { pen ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); pen = true; } else pen = false; });
      ctx.stroke(); ctx.setLineDash([]);
    });
    drawOrbit(false);

    // Land dots, fading toward the limb.
    ctx.fillStyle = colors.land;
    for (const [lat, lon] of landDots) {
      const p = project(lat, lon);
      if (p.z <= 0.02) continue;
      ctx.globalAlpha = 0.18 + 0.42 * p.z;
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.8, R * 0.0085 * (0.6 + 0.4 * p.z)), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Agent-to-agent traffic as arcs over the surface.
    if (!reducedMotion && time > nextArc) {
      const a = landAgents[Math.floor(Math.random() * landAgents.length)], b = landAgents[Math.floor(Math.random() * landAgents.length)];
      if (a !== b) arcs.push({ a: toVec(a.lat, a.lon), b: toVec(b.lat, b.lon), start: time });
      nextArc = time + 0.35; if (arcs.length > 14) arcs.shift();
    }
    for (const arc of arcs) {
      const age = (time - arc.start) / 2.4; if (age > 1.4) continue;
      const head = Math.min(1, age), tail = Math.max(0, age - 0.4);
      ctx.strokeStyle = colors.accent; ctx.lineWidth = 1.4; ctx.globalAlpha = Math.max(0, 1 - Math.max(0, age - 1) * 2.5) * 0.85;
      ctx.beginPath(); let pen = false;
      for (let i = 0; i <= 24; i++) {
        const t = tail + (head - tail) * (i / 24), [lat, lon] = toLatLon(slerp(arc.a, arc.b, t)), p = project(lat, lon, 1 + 0.12 * Math.sin(Math.PI * t));
        if (p.hidden) { pen = false; continue; }
        pen ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); pen = true;
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Land agents pulse; ships drift.
    const markers = [];
    landAgents.forEach(agent => {
      const p = project(agent.lat, agent.lon); if (p.z <= 0.05) return;
      const pulse = (time * 0.5 + agent.phase) % 1;
      ctx.strokeStyle = colors.accent; ctx.globalAlpha = (1 - pulse) * 0.6 * p.z; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(p.x, p.y, 2 + pulse * 9, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 0.5 + 0.5 * p.z; ctx.fillStyle = colors.accent; ctx.beginPath(); ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
    featured.forEach((agent, index) => {
      const drift = agent.kind === 'sea' ? Math.sin(time * 0.15 + index) * 4 : 0;
      const p = project(agent.lat, agent.lon + drift); if (p.z <= 0.05) return;
      ctx.globalAlpha = 0.4 + 0.6 * p.z;
      if (agent.kind === 'sea') {
        ctx.fillStyle = colors.surface; ctx.strokeStyle = colors.green; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(p.x - 7, p.y - 1); ctx.lineTo(p.x + 7, p.y - 1); ctx.lineTo(p.x + 4, p.y + 4); ctx.lineTo(p.x - 4, p.y + 4); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(p.x, p.y - 1); ctx.lineTo(p.x, p.y - 8); ctx.lineTo(p.x + 5, p.y - 3); ctx.stroke();
      } else {
        ctx.fillStyle = colors.surface; ctx.strokeStyle = colors.accent; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      markers.push({ ...p, text: agent.text, index });
    });

    // Aircraft along great circles, slightly above the surface.
    flights.forEach(([la1, lo1, la2, lo2], index) => {
      const a = toVec(la1, lo1), b = toVec(la2, lo2), t = ((time * 0.045 + index * 0.23) % 1);
      const [lat, lon] = toLatLon(slerp(a, b, t)), alt = 1 + 0.08 * Math.sin(Math.PI * t), p = project(lat, lon, alt);
      const [nlat, nlon] = toLatLon(slerp(a, b, Math.min(1, t + 0.01))), n = project(nlat, nlon, alt);
      if (p.hidden) return;
      const angle = Math.atan2(n.y - p.y, n.x - p.x);
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(angle);
      ctx.fillStyle = colors.green; ctx.globalAlpha = p.z < 0 ? 0.35 : 1;
      ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-4, -5); ctx.lineTo(-2, 0); ctx.lineTo(-4, 5); ctx.closePath(); ctx.fill();
      ctx.restore(); ctx.globalAlpha = 1;
      if (p.z > 0.2 && index < flightText.length) markers.push({ ...p, text: flightText[index], index: 100 + index });
    });

    drawOrbit(true);
    orbits.forEach((orbit, o) => {
      for (let s = 0; s < orbit.sats; s++) {
        const t = time * orbit.speed + (s / orbit.sats) * Math.PI * 2, inc = orbit.inclination * RAD;
        const lat = Math.asin(Math.sin(inc) * Math.sin(t)) / RAD, lon = Math.atan2(Math.cos(inc) * Math.sin(t), Math.cos(t)) / RAD + orbit.node;
        const p = project(lat, lon, orbit.radius); if (p.hidden) continue;
        ctx.globalAlpha = p.z < 0 ? 0.4 : 1; ctx.fillStyle = colors.surface; ctx.strokeStyle = colors.green; ctx.lineWidth = 1.5;
        ctx.fillRect(p.x - 3, p.y - 3, 6, 6); ctx.strokeRect(p.x - 3, p.y - 3, 6, 6);
        ctx.beginPath(); ctx.moveTo(p.x - 10, p.y); ctx.lineTo(p.x - 4, p.y); ctx.moveTo(p.x + 4, p.y); ctx.lineTo(p.x + 10, p.y); ctx.stroke();
        ctx.globalAlpha = 1;
        if (s === 0 && p.z > 0) markers.push({ ...p, text: orbit.text, index: 200 + o });
      }
    });

    // Callouts: a few of the most front-facing agents, rotating every few seconds.
    const visible = markers.filter(m => m.z > 0.35).sort((a, b) => a.index - b.index);
    const count = width < 560 ? 2 : 4, start = visible.length ? Math.floor(labelCycle) % visible.length : 0, shown = [];
    for (let i = 0; i < Math.min(count, visible.length); i++) shown.push(visible[(start + i * Math.max(1, Math.floor(visible.length / count))) % visible.length]);
    ctx.font = `500 ${width < 560 ? 10 : 11.5}px Inter, system-ui, sans-serif`; ctx.textBaseline = 'middle';
    const placed = [], boxes = [];
    shown.forEach(marker => {
      if (!marker || placed.includes(marker)) return;
      const right = marker.x < cx, w = ctx.measureText(marker.text).width + 18, h = 24;
      let lx = right ? marker.x + 22 : marker.x - 22 - w; const ly = marker.y - 26;
      lx = Math.max(6, Math.min(width - w - 6, lx));
      // Skip a callout that would overlap one already drawn this frame.
      if (boxes.some(box => lx < box.x + box.w + 6 && lx + w + 6 > box.x && ly < box.y + h + 4 && ly + h + 4 > box.y)) return;
      placed.push(marker); boxes.push({ x: lx, y: ly, w });
      ctx.strokeStyle = colors.green; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(marker.x, marker.y); ctx.lineTo(right ? lx : lx + w, ly + h / 2); ctx.stroke();
      ctx.fillStyle = colors.surface; ctx.strokeStyle = colors.tintLine; ctx.beginPath(); ctx.roundRect(lx, ly, w, h, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = colors.ink; ctx.fillText(marker.text, lx + 9, ly + h / 2 + 0.5);
    });
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (running) {
      if (!reducedMotion) { time += dt; lon0 += dt * 6; labelCycle += dt / 3.2; }
      draw();
    }
    frame = requestAnimationFrame(loop);
  }

  const observer = new ResizeObserver(() => { resize(); draw(); });
  observer.observe(canvas);
  resize(); draw();
  frame = requestAnimationFrame(loop);

  return {
    setRunning(value) { running = value; },
    refreshColors() { colors = readColors(canvas); draw(); },
    destroy() { cancelAnimationFrame(frame); observer.disconnect(); },
  };
}
