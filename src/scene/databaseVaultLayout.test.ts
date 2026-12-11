import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AISLE_RACK_CENTER_X,
  CDU_WORLD_X,
  CDU_WORLD_Z,
  DB_SHARD_BANKS,
  DB_VAULT_CEILING_Y,
  DB_VAULT_END_Z,
  HALLWAY_END_Z,
  HALLWAY_HALF_W,
  HALLWAY_TRAY_Y,
  NORTH_PORTAL_Z,
  OVERHEAD_BRIDGE_Y,
  TRUNK_LATERAL_SLOTS,
  VAULT_RACEWAY_Y,
  buildStructuredCduTrunkPoints,
  buildStructuredShardTrunkPoints,
  pointClearsVaultObstacles,
} from './databaseVaultLayout';

test('every DB shard fiber trunk starts at Main Server crown, stays in side rack trays (keeping center ceiling clean), and drops straight into its rack gland', () => {
  assert.equal(DB_SHARD_BANKS.length, 6);
  DB_SHARD_BANKS.forEach((bank, idx) => {
    const slotX = TRUNK_LATERAL_SLOTS[idx];
    const pts = buildStructuredShardTrunkPoints(bank, slotX);
    assert.ok(pts.length >= 9, `expected structured waypoints for ${bank.id}`);

    // Starts at Main Server North bridge header
    assert.equal(pts[0].z, -2.65);
    assert.equal(pts[0].y, OVERHEAD_BRIDGE_Y);
    assert.equal(pts[0].x, slotX);

    // Passes cleanly through North Bulkhead & Hallway tray within hallway width
    const hallwayPts = pts.filter((p) => p.z <= NORTH_PORTAL_Z && p.z >= HALLWAY_END_Z);
    assert.ok(hallwayPts.length >= 2, 'must have hallway tray waypoints');
    for (const p of hallwayPts) {
      assert.ok(Math.abs(p.x) < HALLWAY_HALF_W - 1.5, 'trunk must stay inside hallway tray width');
      assert.ok(Math.abs(p.y - HALLWAY_TRAY_Y) < 0.35, 'trunk must rest on hallway tray height');
    }

    // Inside the DB Vault beyond the entrance header, every trunk stays over its left/right rack row (zero center-aisle overhead clutter!)
    const deepVaultPts = pts.filter((p) => p.z < HALLWAY_END_Z - 1.5);
    assert.ok(deepVaultPts.length >= 2);
    for (const p of deepVaultPts) {
      assert.ok(
        Math.abs(p.x) > AISLE_RACK_CENTER_X - 0.8,
        `${bank.id} vault cable must stay over rack row, not center aisle`
      );
      assert.ok(p.y <= DB_VAULT_CEILING_Y - 0.4, 'cable must stay below suspended ceiling');
    }

    // Drops vertically straight into the exact rack roof gland socket
    const secondLast = pts[pts.length - 2];
    const last = pts[pts.length - 1];
    assert.equal(last.x, bank.glandSocket.x);
    assert.equal(last.y, bank.glandSocket.y);
    assert.equal(last.z, bank.glandSocket.z);
    assert.equal(secondLast.x, bank.glandSocket.x);
    assert.equal(secondLast.z, bank.glandSocket.z);
    assert.ok(secondLast.y > last.y, 'must descend vertically into roof gland');
  });
});

test('CDU telemetry trunks terminate at the West Bay CDU top flange without floating', () => {
  for (const slotX of [-0.32, 0.32]) {
    const pts = buildStructuredCduTrunkPoints(slotX);
    const last = pts[pts.length - 1];
    assert.equal(last.z, CDU_WORLD_Z);
    assert.equal(last.y, 3.65);
    assert.ok(Math.abs(last.x - CDU_WORLD_X) < 1.2, 'CDU trunk must land inside CDU body');
    assert.ok(
      pts.some((p) => Math.abs(p.y - (VAULT_RACEWAY_Y + 0.14)) < 0.05),
      'CDU trunk must ride the rack-top plenum tray'
    );
  }
});

test('DB Vault central glossy cold aisle is 100% unobstructed from entrance to far lavender wall', () => {
  for (let z = HALLWAY_END_Z - 1.5; z >= DB_VAULT_END_Z + 1.5; z -= 1.8) {
    assert.ok(
      pointClearsVaultObstacles(0, z, 0.9),
      `Center cold aisle at z=${z.toFixed(1)} must be completely clear`
    );
  }

  for (const bank of DB_SHARD_BANKS) {
    const laneX = bank.x < 0 ? -1.45 : 1.45;
    assert.ok(
      pointClearsVaultObstacles(laneX, bank.z, 0.55),
      `Patrol lane in front of ${bank.id} must be clear`
    );
  }
});
