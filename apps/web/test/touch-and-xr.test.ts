import { describe, expect, it } from 'vitest';
import { applyLook, applyPinch, applyTouchLook, applyWheelZoom, FOV_DEGREES, MIN_FOV_DEGREES, START_LOOK, wheelPixels } from '../src/app/booth3d/look.ts';
import { xrOriginOffset } from '../src/app/booth3d/xr.ts';

describe('touch look (#122)', () => {
  it('drags the scene: a finger moving right turns the view left, as a right-drag of the mouse the other way', () => {
    const touched = applyTouchLook(START_LOOK, 50, 0, 1);
    expect(touched.yaw).toBeGreaterThan(START_LOOK.yaw);
    expect(touched).toEqual(applyLook(START_LOOK, -50, 0, 1));
  });

  it('a finger moving down looks up', () => {
    expect(applyTouchLook(START_LOOK, 0, 40, 1).pitch).toBeGreaterThan(START_LOOK.pitch);
  });

  it('turns less when zoomed in, so the gear stays under the finger', () => {
    const wide = applyTouchLook(START_LOOK, 50, 0, 1, FOV_DEGREES);
    const zoomed = applyTouchLook(START_LOOK, 50, 0, 1, FOV_DEGREES / 2);
    expect(zoomed.yaw - START_LOOK.yaw).toBeCloseTo((wide.yaw - START_LOOK.yaw) / 2, 6);
  });
});

describe('pinch zoom (#122)', () => {
  it('spreading the fingers to twice as far apart halves the field of view', () => {
    expect(applyPinch(FOV_DEGREES, 100, 200)).toBeCloseTo(FOV_DEGREES / 2, 6);
  });

  it('stays between the minimum and the normal field of view', () => {
    expect(applyPinch(FOV_DEGREES, 100, 10_000)).toBe(MIN_FOV_DEGREES);
    expect(applyPinch(MIN_FOV_DEGREES, 1000, 50)).toBe(FOV_DEGREES);
  });

  it('zooms in about twelve times at most', () => {
    expect(FOV_DEGREES / MIN_FOV_DEGREES).toBeGreaterThan(12);
    expect(applyWheelZoom(FOV_DEGREES, -100_000)).toBe(5);
  });

  it('ignores fingers on top of each other', () => {
    expect(applyPinch(40, 0, 100)).toBe(40);
    expect(applyPinch(40, 100, 0)).toBe(40);
  });
});

describe('the WebXR origin (#123)', () => {
  const eye = [0, 1.4, 0.48] as const;

  it('standing, the headset brings its own height: only the step back behind the Booth is added', () => {
    expect(xrOriginOffset('local-floor', eye)).toEqual({ x: -0, y: 0, z: -0.48 });
  });

  it('seated, the origin is the head, so it is lifted to eye height too', () => {
    expect(xrOriginOffset('local', eye)).toEqual({ x: -0, y: -1.4, z: -0.48 });
  });
});

describe('mouse wheel zoom', () => {
  it('zooms in when scrolling up and back out when scrolling down', () => {
    const zoomedIn = applyWheelZoom(FOV_DEGREES, -100);
    expect(zoomedIn).toBeLessThan(FOV_DEGREES);
    expect(zoomedIn).toBeGreaterThan(FOV_DEGREES * 0.85);
    expect(applyWheelZoom(zoomedIn, 100)).toBeCloseTo(FOV_DEGREES, 6);
  });

  it('stays between the minimum and the Booth framing', () => {
    expect(applyWheelZoom(FOV_DEGREES, -100_000)).toBe(MIN_FOV_DEGREES);
    expect(applyWheelZoom(MIN_FOV_DEGREES, 100_000)).toBe(FOV_DEGREES);
    expect(applyWheelZoom(70, 100_000, 80)).toBe(80);
  });

  it('ignores a broken scroll', () => {
    expect(applyWheelZoom(40, Number.NaN)).toBe(40);
  });

  it('reads lines and pages as pixels', () => {
    expect(wheelPixels({ deltaY: 120, deltaMode: 0 })).toBe(120);
    expect(wheelPixels({ deltaY: 3, deltaMode: 1 })).toBe(120);
    expect(wheelPixels({ deltaY: 1, deltaMode: 2 }, 600)).toBe(600);
  });
});
