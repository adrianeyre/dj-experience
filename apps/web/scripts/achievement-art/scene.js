// The 3D scene for one Achievement's medal, run in Playwright's Chromium by
// `scripts/achievement-art.ts`. Each medal is a scalloped metal rosette with a
// glossy dark enamel face, and a raised emblem for its Achievement, lit by a
// studio environment with soft shadows. `window.renderMedal(id, tier, sizes)`
// renders it supersampled and returns a transparent WebP data URL per size.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const RENDER_SIZE = 2048;

const TIERS = {
  bronze: { color: 0xc98a5a, roughness: 0.3 },
  silver: { color: 0xdfe3ea, roughness: 0.22 },
  gold: { color: 0xf2c25a, roughness: 0.24 },
};

const ACCENT = 0xff4f8b;

function materials(tier) {
  const { color, roughness } = TIERS[tier];
  return {
    metal: new THREE.MeshPhysicalMaterial({ color, metalness: 1, roughness, clearcoat: 0.4, clearcoatRoughness: 0.15 }),
    brushed: new THREE.MeshPhysicalMaterial({ color, metalness: 1, roughness: roughness + 0.18 }),
    enamel: new THREE.MeshPhysicalMaterial({ color: 0x16131f, metalness: 0, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06 }),
    tile: new THREE.MeshPhysicalMaterial({ color: 0x2e2a3b, metalness: 0.2, roughness: 0.4, clearcoat: 0.8, clearcoatRoughness: 0.1 }),
    accent: new THREE.MeshPhysicalMaterial({ color: ACCENT, metalness: 0.1, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05, emissive: ACCENT, emissiveIntensity: 0.04 }),
    glow: new THREE.MeshPhysicalMaterial({ color: ACCENT, metalness: 0, roughness: 0.2, clearcoat: 1, emissive: ACCENT, emissiveIntensity: 0.55 }),
    vinyl: new THREE.MeshPhysicalMaterial({ color: 0x0c0b10, metalness: 0.1, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04 }),
    groove: new THREE.MeshPhysicalMaterial({ color: 0x2a2833, metalness: 0.3, roughness: 0.35 }),
    paper: new THREE.MeshPhysicalMaterial({ color: 0xf1eff6, metalness: 0, roughness: 0.55, clearcoat: 0.3 }),
    ink: new THREE.MeshPhysicalMaterial({ color: 0x1b1824, metalness: 0.2, roughness: 0.4 }),
  };
}

// ---------- geometry helpers ----------

function extrude(shape, depth, bevel = 0.02, segments = 5) {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.9,
    bevelSegments: segments,
    curveSegments: 64,
  });
  return geometry;
}

function mesh(geometry, material) {
  const result = new THREE.Mesh(geometry, material);
  result.castShadow = true;
  result.receiveShadow = true;
  return result;
}

/** A disc facing the camera (+z), its back at z = 0. */
function disc(radius, depth, material, segments = 128) {
  const geometry = new THREE.CylinderGeometry(radius, radius, depth, segments);
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, 0, depth / 2);
  return mesh(geometry, material);
}

function ring(radius, tube, material, arc = Math.PI * 2) {
  return mesh(new THREE.TorusGeometry(radius, tube, 32, 256, arc), material);
}

function roundedRect(width, height, radius, x = 0, y = 0) {
  const shape = new THREE.Shape();
  const left = x - width / 2;
  const bottom = y - height / 2;
  shape.moveTo(left + radius, bottom);
  shape.lineTo(left + width - radius, bottom);
  shape.quadraticCurveTo(left + width, bottom, left + width, bottom + radius);
  shape.lineTo(left + width, bottom + height - radius);
  shape.quadraticCurveTo(left + width, bottom + height, left + width - radius, bottom + height);
  shape.lineTo(left + radius, bottom + height);
  shape.quadraticCurveTo(left, bottom + height, left, bottom + height - radius);
  shape.lineTo(left, bottom + radius);
  shape.quadraticCurveTo(left, bottom, left + radius, bottom);
  return shape;
}

function polygon(points) {
  const shape = new THREE.Shape();
  points.forEach(([x, y], index) => (index === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  return shape;
}

function star(points, outer, inner, rotation = Math.PI / 2) {
  const vertices = [];
  for (let index = 0; index < points * 2; index++) {
    const radius = index % 2 === 0 ? outer : inner;
    const angle = rotation + (index * Math.PI) / points;
    vertices.push([Math.cos(angle) * radius, Math.sin(angle) * radius]);
  }
  return polygon(vertices);
}

function circleShape(radius, x = 0, y = 0) {
  const shape = new THREE.Shape();
  shape.absarc(x, y, radius, 0, Math.PI * 2, false);
  return shape;
}

function heartShape(size) {
  const s = size;
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.9 * s);
  shape.bezierCurveTo(-0.15 * s, -0.72 * s, -1.0 * s, -0.2 * s, -1.0 * s, 0.28 * s);
  shape.bezierCurveTo(-1.0 * s, 0.78 * s, -0.42 * s, 0.98 * s, 0, 0.5 * s);
  shape.bezierCurveTo(0.42 * s, 0.98 * s, 1.0 * s, 0.78 * s, 1.0 * s, 0.28 * s);
  shape.bezierCurveTo(1.0 * s, -0.2 * s, 0.15 * s, -0.72 * s, 0, -0.9 * s);
  return shape;
}

/** A little four-point twinkle, lit up. */
function sparkle(material, size, x, y, z = 0.02) {
  const shape = new THREE.Shape();
  const n = size * 0.18;
  shape.moveTo(0, size);
  shape.quadraticCurveTo(n, n, size, 0);
  shape.quadraticCurveTo(n, -n, 0, -size);
  shape.quadraticCurveTo(-n, -n, -size, 0);
  shape.quadraticCurveTo(-n, n, 0, size);
  const result = mesh(extrude(shape, 0.01, 0.008, 3), material);
  result.position.set(x, y, z);
  return result;
}

function group(...children) {
  const result = new THREE.Group();
  children.forEach((child) => result.add(child));
  return result;
}

/** A wave as a tube, fading in and out at its ends. */
function wave(phase, amplitude, material, radius) {
  const points = [];
  for (let index = 0; index <= 120; index++) {
    const x = -0.6 + (index / 120) * 1.2;
    const fade = Math.sin((index / 120) * Math.PI);
    points.push(new THREE.Vector3(x, Math.sin(x * 9 + phase) * amplitude * (0.35 + 0.65 * fade), 0.07 + Math.cos(x * 9 + phase) * 0.04));
  }
  return mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 240, radius, 24, false), material);
}

/** One of the crowd: head, body and both arms up. */
function person(scale, material) {
  const result = new THREE.Group();
  const head = mesh(new THREE.SphereGeometry(0.085, 48, 32), material);
  head.position.y = 0.2;
  const body = mesh(new THREE.CapsuleGeometry(0.08, 0.16, 12, 32), material);
  body.position.y = -0.04;
  result.add(head, body);
  [-1, 1].forEach((side) => {
    const arm = mesh(new THREE.CapsuleGeometry(0.027, 0.24, 8, 24), material);
    arm.position.set(side * 0.13, 0.17, 0);
    arm.rotation.z = side * -0.5;
    const hand = mesh(new THREE.SphereGeometry(0.035, 24, 16), material);
    hand.position.set(side * 0.2, 0.3, 0);
    result.add(arm, hand);
  });
  result.scale.setScalar(scale);
  return result;
}

// ---------- emblems: each fits a circle of radius ~0.6, standing on z = 0 ----------

const EMBLEMS = {
  /** A record mid-scratch, with the motion arcs of the hand. */
  'first-scratch'(m) {
    const record = group(disc(0.5, 0.05, m.vinyl));
    for (let radius = 0.21; radius < 0.49; radius += 0.032) {
      const groove = ring(radius, 0.0035, m.groove);
      groove.position.z = 0.05;
      record.add(groove);
    }
    const label = disc(0.17, 0.012, m.accent);
    label.position.z = 0.05;
    const spindle = disc(0.025, 0.05, m.metal, 32);
    spindle.position.z = 0.05;
    record.add(label, spindle);
    const edge = ring(0.5, 0.012, m.metal);
    edge.position.z = 0.025;
    record.add(edge);
    record.rotation.set(-0.12, 0.18, 0);
    record.position.z = 0.09;
    const arcs = new THREE.Group();
    [0.6, 0.68].forEach((radius, index) => {
      const arc = ring(radius, 0.022 - index * 0.006, m.metal, 1.05 - index * 0.25);
      arc.rotation.z = 0.25 + index * 0.12;
      arc.position.z = 0.06;
      arcs.add(arc);
      const head = mesh(new THREE.ConeGeometry(0.05 - index * 0.012, 0.1, 32), m.metal);
      const angle = 0.25 + index * 0.12 + 1.05 - index * 0.25;
      head.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 0.06);
      head.rotation.z = angle;
      arcs.add(head);
    });
    return group(record, arcs);
  },

  /** A crossfader mid-throw, between two chevrons. */
  'first-transition'(m) {
    const plate = mesh(extrude(roundedRect(1.08, 0.36, 0.08), 0.04, 0.02), m.brushed);
    const slot = mesh(extrude(roundedRect(0.82, 0.05, 0.025), 0.02, 0.005), m.vinyl);
    slot.position.z = 0.06;
    const ticks = new THREE.Group();
    for (let index = 0; index <= 8; index++) {
      const tick = mesh(new THREE.BoxGeometry(0.012, index % 4 === 0 ? 0.07 : 0.04, 0.01), m.ink);
      tick.position.set(-0.4 + index * 0.1, 0.12, 0.065);
      ticks.add(tick, tick.clone().translateY(-0.24));
    }
    const cap = mesh(extrude(roundedRect(0.15, 0.4, 0.05), 0.1, 0.03), m.metal);
    cap.position.set(0.08, 0, 0.07);
    const stripe = mesh(new THREE.BoxGeometry(0.02, 0.34, 0.01), m.glow);
    stripe.position.set(0.08, 0, 0.205);
    const chevron = (direction) => {
      const shape = polygon([[0, 0.09], [0.07, 0], [0, -0.09], [-0.03, -0.09], [0.04, 0], [-0.03, 0.09]]);
      const result = mesh(extrude(shape, 0.03, 0.01), m.accent);
      result.scale.x = direction;
      result.position.set(direction * -0.48, -0.34, 0.03);
      return result;
    };
    const left = chevron(1);
    left.position.set(-0.24, -0.33, 0.03);
    const right = chevron(-1);
    right.position.set(0.24, -0.33, 0.03);
    const body = group(plate, slot, ticks, cap, stripe, left, right);
    body.position.y = 0.06;
    return body;
  },

  /** Two waves blending into one another. */
  'perfect-blend'(m) {
    const caps = [-0.6, 0.6].map((x) => {
      const cap = mesh(new THREE.SphereGeometry(0.04, 32, 16), m.metal);
      cap.position.set(x, Math.sin(x * 9) * 0.08, 0.07);
      return cap;
    });
    return group(wave(0, 0.24, m.metal, 0.038), wave(Math.PI, 0.24, m.accent, 0.038), wave(Math.PI / 2, 0.12, m.brushed, 0.018), ...caps);
  },

  /** Three of the crowd, arms up. */
  'hands-in-the-air'(m) {
    const centre = person(1.15, m.metal);
    centre.position.set(0, -0.05, 0.16);
    const left = person(0.9, m.brushed);
    left.position.set(-0.33, -0.12, 0.08);
    const right = person(0.9, m.brushed);
    right.position.set(0.33, -0.12, 0.08);
    const crowd = group(centre, left, right);
    crowd.scale.setScalar(1.3);
    crowd.position.y = -0.06;
    return group(crowd, sparkle(m.glow, 0.07, -0.18, 0.46, 0.1), sparkle(m.glow, 0.05, 0.22, 0.5, 0.1), sparkle(m.glow, 0.04, 0.45, 0.3, 0.1));
  },

  /** A mirror ball at full tilt. */
  'full-house'(m) {
    const geometry = new THREE.SphereGeometry(0.4, 28, 18).toNonIndexed();
    geometry.computeVertexNormals();
    const facets = new THREE.MeshPhysicalMaterial({ color: m.metal.color, metalness: 1, roughness: 0.08, flatShading: true });
    const ball = mesh(geometry, facets);
    ball.position.set(0, -0.06, 0.4);
    ball.rotation.y = 0.4;
    const cord = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 16), m.ink);
    cord.position.set(0, 0.45, 0.4);
    const cap = mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.05, 32), m.metal);
    cap.position.set(0, 0.35, 0.4);
    return group(ball, cord, cap, sparkle(m.glow, 0.09, -0.4, 0.25, 0.5), sparkle(m.glow, 0.06, 0.42, 0.18, 0.5), sparkle(m.glow, 0.05, 0.32, -0.42, 0.5));
  },

  /** An empty dance floor, one tile still lit. */
  'cleared-the-floor'(m) {
    const floor = new THREE.Group();
    for (let row = 0; row < 4; row++) {
      for (let column = 0; column < 4; column++) {
        const lit = row === 1 && column === 2;
        const tile = mesh(extrude(roundedRect(0.2, 0.2, 0.025), 0.03, 0.012, 3), lit ? m.glow : m.tile);
        tile.position.set(-0.345 + column * 0.23, -0.345 + row * 0.23, 0);
        floor.add(tile);
      }
    }
    const frame = mesh(extrude(roundedRect(1.0, 1.0, 0.06), 0.02, 0.015), m.brushed);
    frame.position.z = -0.03;
    floor.add(frame);
    floor.rotation.x = -0.75;
    floor.rotation.z = 0.785;
    floor.scale.setScalar(0.92);
    floor.position.set(0, 0.04, 0.25);
    return floor;
  },

  /** Three chevrons climbing: a Combo of 3. */
  'on-a-roll'(m) {
    const shape = polygon([[-0.42, -0.08], [0, 0.18], [0.42, -0.08], [0.42, 0.07], [0, 0.33], [-0.42, 0.07]]);
    return group(
      ...[m.brushed, m.metal, m.accent].map((material, index) => {
        const chevron = mesh(extrude(shape, 0.06 + index * 0.02, 0.025), material);
        chevron.position.set(0, -0.42 + index * 0.27, index * 0.03);
        return chevron;
      }),
    );
  },

  /** A gauge with its needle pinned at the top. */
  'maxed-out'(m) {
    const segments = new THREE.Group();
    const start = Math.PI * 1.1;
    const span = Math.PI * 1.2;
    for (let index = 0; index < 6; index++) {
      const from = start - (index / 6) * span - 0.03;
      const to = start - ((index + 1) / 6) * span + 0.03;
      const shape = new THREE.Shape();
      shape.absarc(0, 0, 0.56, from, to, true);
      shape.absarc(0, 0, 0.4, to, from, false);
      const material = index < 3 ? m.brushed : index < 5 ? m.accent : m.glow;
      const segment = mesh(extrude(shape, 0.04 + index * 0.012, 0.015), material);
      segments.add(segment);
    }
    const angle = start - span + 0.05;
    const needle = mesh(extrude(polygon([[0, 0.025], [0.5, 0], [0, -0.025], [-0.08, 0]]), 0.03, 0.01), m.metal);
    needle.rotation.z = angle;
    needle.position.z = 0.12;
    const hub = disc(0.07, 0.08, m.metal, 64);
    hub.position.z = 0.1;
    const hubCap = disc(0.035, 0.02, m.accent, 48);
    hubCap.position.z = 0.19;
    const body = group(segments, needle, hub, hubCap);
    body.position.y = -0.1;
    return body;
  },

  /** A Request: a speech bubble with music in it. */
  'crowd-pleaser'(m) {
    const bubble = roundedRect(0.9, 0.62, 0.16, 0, 0.08);
    const tail = polygon([[-0.22, -0.2], [-0.32, -0.42], [-0.05, -0.2]]);
    const body = group(mesh(extrude(bubble, 0.06, 0.03), m.metal), mesh(extrude(tail, 0.06, 0.03), m.metal));
    const note = new THREE.Group();
    [-0.13, 0.13].forEach((x) => {
      const head = mesh(extrude(circleShape(0.075), 0.03, 0.02), m.accent);
      head.scale.set(1.2, 0.85, 1);
      head.rotation.z = 0.35;
      head.position.set(x - 0.06, -0.06, 0);
      const stem = mesh(new THREE.BoxGeometry(0.03, 0.34, 0.05), m.accent);
      stem.position.set(x + 0.02, 0.1, 0.025);
      note.add(head, stem);
    });
    const beam = mesh(extrude(polygon([[-0.125, 0.22], [0.165, 0.29], [0.165, 0.21], [-0.125, 0.14]]), 0.03, 0.012), m.accent);
    note.add(beam);
    note.position.set(0, 0.06, 0.12);
    return group(body, note);
  },

  /** A warning triangle: survive the Trainwreck. */
  trainspotter(m) {
    const triangle = new THREE.Shape();
    const corners = [[0, 0.5], [0.52, -0.4], [-0.52, -0.4]];
    const r = 0.08;
    corners.forEach(([x, y], index) => {
      const [nx, ny] = corners[(index + 1) % 3];
      const [px, py] = corners[(index + 2) % 3];
      const toPrev = new THREE.Vector2(px - x, py - y).normalize().multiplyScalar(r);
      const toNext = new THREE.Vector2(nx - x, ny - y).normalize().multiplyScalar(r);
      if (index === 0) triangle.moveTo(x + toPrev.x, y + toPrev.y);
      else triangle.lineTo(x + toPrev.x, y + toPrev.y);
      triangle.quadraticCurveTo(x, y, x + toNext.x, y + toNext.y);
    });
    triangle.closePath();
    const sign = mesh(extrude(triangle, 0.07, 0.03), m.metal);
    const inner = mesh(extrude(triangle, 0.01, 0.01), m.accent);
    inner.scale.setScalar(0.78);
    inner.position.set(0, -0.025, 0.1);
    const bar = mesh(extrude(polygon([[-0.045, 0.24], [0.045, 0.24], [0.025, -0.08], [-0.025, -0.08]]), 0.03, 0.02), m.enamel);
    bar.position.z = 0.12;
    const dot = mesh(extrude(circleShape(0.045), 0.03, 0.02), m.enamel);
    dot.position.set(0, -0.19, 0.12);
    return group(sign, inner, bar, dot);
  },

  /** A shield with a lightning bolt: ride out the power cut. */
  'keep-calm'(m) {
    const shield = new THREE.Shape();
    shield.moveTo(0, 0.55);
    shield.bezierCurveTo(0.18, 0.44, 0.34, 0.42, 0.46, 0.42);
    shield.bezierCurveTo(0.48, 0.02, 0.4, -0.32, 0, -0.56);
    shield.bezierCurveTo(-0.4, -0.32, -0.48, 0.02, -0.46, 0.42);
    shield.bezierCurveTo(-0.34, 0.42, -0.18, 0.44, 0, 0.55);
    const body = mesh(extrude(shield, 0.06, 0.035), m.metal);
    const inset = mesh(extrude(shield, 0.01, 0.01), m.enamel);
    inset.scale.setScalar(0.8);
    inset.position.set(0, 0.0, 0.09);
    const bolt = mesh(extrude(polygon([[0.06, 0.38], [-0.18, -0.02], [-0.02, -0.02], [-0.08, -0.38], [0.18, 0.06], [0.02, 0.06]]), 0.05, 0.02), m.accent);
    bolt.position.z = 0.11;
    return group(body, inset, bolt);
  },

  /** A clipboard with a big tick: a clean sheet. */
  'clean-sheet'(m) {
    const board = mesh(extrude(roundedRect(0.74, 0.96, 0.07), 0.04, 0.02), m.brushed);
    const paper = mesh(extrude(roundedRect(0.6, 0.78, 0.03), 0.01, 0.006), m.paper);
    paper.position.set(0, -0.04, 0.06);
    const clip = mesh(extrude(roundedRect(0.32, 0.12, 0.04, 0, 0.44), 0.05, 0.02), m.metal);
    clip.position.z = 0.05;
    const loop = ring(0.05, 0.016, m.metal);
    loop.position.set(0, 0.52, 0.08);
    const lines = new THREE.Group();
    [0.2, 0.1, 0.0].forEach((y) => {
      const line = mesh(new THREE.BoxGeometry(0.36, 0.022, 0.006), m.ink);
      line.position.set(-0.04, y, 0.08);
      lines.add(line);
    });
    const tick = mesh(extrude(polygon([[-0.38, -0.02], [-0.1, -0.26], [0.32, 0.2], [0.24, 0.28], [-0.1, -0.12], [-0.3, 0.06]]), 0.06, 0.03), m.accent);
    tick.position.set(0.1, -0.16, 0.1);
    return group(board, paper, clip, loop, lines, tick);
  },

  /** A trophy for the big night. */
  'big-night'(m) {
    const profile = [
      [0.0, -0.5], [0.26, -0.5], [0.26, -0.44], [0.2, -0.42], [0.18, -0.36], [0.06, -0.32], [0.05, -0.2], [0.04, -0.12],
      [0.1, -0.06], [0.22, 0.04], [0.3, 0.2], [0.33, 0.36], [0.34, 0.44], [0.31, 0.44], [0.29, 0.36], [0.26, 0.2], [0.18, 0.06], [0.0, 0.0],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const cup = mesh(new THREE.LatheGeometry(new THREE.SplineCurve(profile).getPoints(160), 160), m.metal);
    const handles = [-1, 1].map((side) => {
      const handle = ring(0.13, 0.025, m.metal, Math.PI * 1.1);
      handle.position.set(side * 0.31, 0.24, 0);
      handle.rotation.z = -Math.PI / 2 - 0.05;
      handle.scale.x = side;
      return handle;
    });
    const band = mesh(new THREE.CylinderGeometry(0.262, 0.262, 0.035, 96), m.accent);
    band.position.y = -0.455;
    const emblem = mesh(extrude(star(5, 0.09, 0.04), 0.02, 0.012), m.accent);
    emblem.position.set(0, 0.2, 0.29);
    emblem.rotation.x = -0.12;
    const trophy = group(cup, ...handles, band, emblem);
    trophy.position.set(0, 0.02, 0.32);
    return group(trophy, sparkle(m.glow, 0.07, -0.42, 0.42, 0.4), sparkle(m.glow, 0.05, 0.45, 0.48, 0.4));
  },

  /** A stopwatch run past the hour. */
  marathon(m) {
    const body = disc(0.44, 0.12, m.metal);
    const bezel = ring(0.42, 0.035, m.metal);
    bezel.position.z = 0.12;
    const face = disc(0.38, 0.01, m.paper);
    face.position.z = 0.12;
    const ticks = new THREE.Group();
    for (let index = 0; index < 60; index++) {
      const major = index % 5 === 0;
      const tick = mesh(new THREE.BoxGeometry(major ? 0.022 : 0.008, major ? 0.07 : 0.03, 0.008), m.ink);
      const angle = (index / 60) * Math.PI * 2;
      const radius = major ? 0.31 : 0.33;
      tick.position.set(Math.sin(angle) * radius, Math.cos(angle) * radius, 0.135);
      tick.rotation.z = -angle;
      ticks.add(tick);
    }
    const hand = (length, width, angle, material, z) => {
      const result = mesh(new THREE.BoxGeometry(width, length, 0.012), material);
      result.geometry.translate(0, length / 2 - 0.04, 0);
      result.rotation.z = -angle;
      result.position.z = z;
      return result;
    };
    const minute = hand(0.3, 0.03, 0, m.ink, 0.145);
    const second = hand(0.34, 0.012, Math.PI * 0.66, m.accent, 0.16);
    const sweep = new THREE.Shape();
    sweep.moveTo(0, 0);
    sweep.absarc(0, 0, 0.27, Math.PI / 2, Math.PI / 2 - Math.PI * 0.66, true);
    sweep.lineTo(0, 0);
    const swept = mesh(new THREE.ShapeGeometry(sweep, 64), new THREE.MeshPhysicalMaterial({ color: ACCENT, transparent: true, opacity: 0.22, roughness: 0.4 }));
    swept.position.z = 0.132;
    const pin = disc(0.03, 0.03, m.metal, 32);
    pin.position.z = 0.15;
    const crown = mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 48), m.metal);
    crown.position.set(0, 0.5, 0.06);
    const stem = mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.06, 32), m.metal);
    stem.position.set(0, 0.45, 0.06);
    const button = mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.07, 32), m.accent);
    button.position.set(0.33, 0.33, 0.06);
    button.rotation.z = -Math.PI / 4;
    const watch = group(body, bezel, face, ticks, swept, minute, second, pin, crown, stem, button);
    watch.position.y = -0.05;
    return watch;
  },

  /** A stack of records: one for every Set. */
  regular(m) {
    const stack = new THREE.Group();
    for (let index = 0; index < 10; index++) {
      const record = mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.03, 128), m.vinyl);
      record.position.y = index * 0.042;
      const label = mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.032, 96), index === 9 ? m.accent : m.brushed);
      label.position.y = index * 0.042;
      const edge = ring(0.42, 0.006, index % 3 === 0 ? m.accent : m.metal);
      edge.rotation.x = Math.PI / 2;
      edge.position.y = index * 0.042;
      stack.add(record, label, edge);
    }
    for (let radius = 0.18; radius < 0.41; radius += 0.035) {
      const groove = ring(radius, 0.003, m.groove);
      groove.rotation.x = Math.PI / 2;
      groove.position.y = 9 * 0.042 + 0.016;
      stack.add(groove);
    }
    stack.rotation.set(0.85, 0, 0.12);
    stack.position.set(0, -0.16, 0.36);
    return stack;
  },

  /** A star shooting upwards. */
  'rising-star'(m) {
    const body = mesh(extrude(star(5, 0.34, 0.15), 0.06, 0.06, 6), m.metal);
    body.position.set(0.12, 0.12, 0.04);
    const trails = [0.34, 0.26, 0.18].map((length, index) => {
      const trail = mesh(extrude(roundedRect(length, 0.05, 0.025), 0.03, 0.012), index === 0 ? m.accent : m.brushed);
      trail.rotation.z = Math.PI / 4;
      const offset = (index - 1) * 0.13;
      trail.position.set(-0.26 - offset * 0.71 - length * 0.15, -0.26 + offset * 0.71 - length * 0.15, 0.02);
      return trail;
    });
    return group(body, ...trails, sparkle(m.glow, 0.06, 0.45, -0.15, 0.06), sparkle(m.glow, 0.04, -0.15, 0.45, 0.06));
  },

  /** A map pin with a heart: the local favourite. */
  'local-favourite'(m) {
    const pin = new THREE.Shape();
    pin.moveTo(0, -0.56);
    pin.bezierCurveTo(-0.08, -0.38, -0.36, -0.12, -0.36, 0.14);
    pin.bezierCurveTo(-0.36, 0.38, -0.2, 0.54, 0, 0.54);
    pin.bezierCurveTo(0.2, 0.54, 0.36, 0.38, 0.36, 0.14);
    pin.bezierCurveTo(0.36, -0.12, 0.08, -0.38, 0, -0.56);
    const body = mesh(extrude(pin, 0.08, 0.04), m.metal);
    const window = mesh(extrude(circleShape(0.24, 0, 0.15), 0.01, 0.01), m.enamel);
    window.position.z = 0.12;
    const heart = mesh(extrude(heartShape(0.17), 0.04, 0.03), m.accent);
    heart.position.set(0, 0.15, 0.13);
    return group(body, window, heart);
  },
};

// ---------- the medal ----------

function rosette(m) {
  const shape = new THREE.Shape();
  const lobes = 28;
  const steps = lobes * 24;
  for (let index = 0; index <= steps; index++) {
    const angle = (index / steps) * Math.PI * 2;
    const radius = 1 + 0.028 * Math.cos(angle * lobes);
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  const geometry = extrude(shape, 0.1, 0.04, 6);
  return mesh(mergeVertices(geometry), m.metal);
}

function medal(id, tier) {
  const m = materials(tier);
  const result = new THREE.Group();
  result.add(rosette(m));
  const face = disc(0.86, 0.05, m.enamel);
  face.position.z = 0.12;
  const rim = ring(0.875, 0.05, m.metal);
  rim.position.z = 0.16;
  const inner = ring(0.79, 0.009, m.accent);
  inner.position.z = 0.172;
  result.add(face, rim, inner);
  // Little studs around the face, like the screws on a mixer's faceplate.
  for (let index = 0; index < 4; index++) {
    const angle = Math.PI / 4 + (index * Math.PI) / 2;
    const stud = mesh(new THREE.SphereGeometry(0.022, 24, 16), m.metal);
    stud.position.set(Math.cos(angle) * 0.72, Math.sin(angle) * 0.72, 0.172);
    result.add(stud);
  }
  const emblem = EMBLEMS[id];
  if (!emblem) throw new Error(`No emblem for ${id}`);
  const art = emblem(m);
  art.scale.multiplyScalar(0.92);
  art.position.z += 0.172;
  result.add(art);
  return result;
}

// ---------- rendering ----------

const canvas = document.createElement('canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(RENDER_SIZE, RENDER_SIZE, false);
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.03).texture;

function downscale(source, size) {
  const target = document.createElement('canvas');
  target.width = size;
  target.height = size;
  const context = target.getContext('2d');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, size, size);
  return target.toDataURL('image/webp', 0.92);
}

window.renderMedal = (id, tier, sizes) => {
  const scene = new THREE.Scene();
  scene.environment = environment;
  scene.environmentIntensity = 0.85;

  const key = new THREE.DirectionalLight(0xfff1e0, 2.6);
  key.position.set(-2.5, 3.2, 4);
  key.castShadow = true;
  key.shadow.mapSize.set(4096, 4096);
  key.shadow.camera.left = -1.4;
  key.shadow.camera.right = 1.4;
  key.shadow.camera.top = 1.4;
  key.shadow.camera.bottom = -1.4;
  key.shadow.radius = 6;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.01;
  const rim = new THREE.DirectionalLight(0xffc6dc, 1.6);
  rim.position.set(3, -1, -1.5);
  const fill = new THREE.DirectionalLight(0xcfe0ff, 0.5);
  fill.position.set(3, 1, 3);
  scene.add(key, rim, fill);

  const object = medal(id, tier);
  object.rotation.set(0.16, -0.32, 0.02);
  scene.add(object);

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
  camera.position.set(0, 0, 4.3);
  camera.lookAt(0, 0, 0);

  renderer.render(scene, camera);
  const images = Object.fromEntries(sizes.map((size) => [size, downscale(canvas, size)]));
  scene.traverse((child) => {
    if (child.isMesh) child.geometry.dispose();
  });
  return images;
};

window.medalReady = true;
