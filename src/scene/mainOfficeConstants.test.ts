/**
 * bunkerArchitecture.ts duplicates the office portal constants instead of importing them
 * (mainOfficeLayout imports BUNKER_RADIUS from it, so importing back would be a cycle).
 * This test fails the build if the two definitions ever drift apart.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFICE_PORTAL_HALF_W as ARCH_HALF_W,
  OFFICE_PORTAL_HEIGHT as ARCH_HEIGHT,
  OFFICE_SIDE_INDEX as ARCH_SIDE,
} from './bunkerArchitecture';
import {
  OFFICE_PORTAL_HALF_W,
  OFFICE_PORTAL_HEIGHT,
  OFFICE_SIDE_INDEX,
} from './mainOfficeLayout';

test('the portal constants in bunkerArchitecture match the office layout module', () => {
  assert.equal(ARCH_SIDE, OFFICE_SIDE_INDEX, 'office portal is cut on a different wall than the room is built on');
  assert.equal(ARCH_HALF_W, OFFICE_PORTAL_HALF_W, 'portal width mismatch: the opening and the room disagree');
  assert.equal(ARCH_HEIGHT, OFFICE_PORTAL_HEIGHT, 'portal height mismatch');
});

test('the office portal does not land on an occupied wall', () => {
  // 0 = north security portal, 2/4/6 = curved NOC video walls + workstations,
  // 1 = switchboard corner, 3 = behind the FPP spawn point.
  const occupied = [0, 1, 2, 3, 4, 6];
  assert.ok(!occupied.includes(OFFICE_SIDE_INDEX), `side ${OFFICE_SIDE_INDEX} is already in use`);
});
