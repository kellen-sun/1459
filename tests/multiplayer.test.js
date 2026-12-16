/**
 * Automated Multi-Client WebSocket & Fog-of-War Wire Verification Suite (`T-014E`)
 * Spins up an ephemeral authoritative 1459 server on port 0, connects real WebSocket
 * clients (`Alice` and `Bob`), and verifies HTTP static serving, room lifecycle,
 * simultaneous Turn 0 draft, wire-level Fog of War, WEGO year resolution, and reconnect.
 *
 * Run with:
 *   node tests/multiplayer.test.js
 */

import http from 'node:http';
import { WebSocket } from 'ws';
import { createServer } from '../server/server.js';

// ---------------------------------------------------------------------------
// Mini Async Test Runner
// ---------------------------------------------------------------------------

const results = [];

function assert(cond, msg = 'Assertion failed') {
  if (!cond) {
    throw new Error(msg);
  }
}

function assertEq(actual, expected, msg = '') {
  if (actual !== expected) {
    const prefix = msg ? `${msg}: ` : '';
    throw new Error(`${prefix}expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`✓ ${name}`);
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    results.push({ name, ok: false, error: message });
    console.log(`✗ ${name}`);
    console.log(`    ${message}`);
  }
}

// ---------------------------------------------------------------------------
// HTTP & WebSocket Test Helpers
// ---------------------------------------------------------------------------

function httpGet(port, rawPath) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: rawPath,
        method: 'GET',
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

class TestClient {
  constructor(name, url) {
    this.name = name;
    this.url = url;
    this.ws = null;
    this.queue = [];
    this.waiters = [];
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;

      const onError = (err) => reject(err);
      ws.once('error', onError);

      ws.once('open', () => {
        ws.off('error', onError);
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString());
          // Check if any waiter matches this message
          for (let i = 0; i < this.waiters.length; i++) {
            const waiter = this.waiters[i];
            if (waiter.predicate(msg)) {
              this.waiters.splice(i, 1);
              clearTimeout(waiter.timer);
              waiter.resolve(msg);
              return;
            }
          }
          this.queue.push(msg);
        });
        resolve(this);
      });
    });
  }

  send(payload) {
    assert(this.ws && this.ws.readyState === WebSocket.OPEN, `${this.name} socket is not open`);
    this.ws.send(JSON.stringify(payload));
  }

  nextMessage(predicate, timeoutMs = 4000, label = 'matching message') {
    for (let i = 0; i < this.queue.length; i++) {
      if (predicate(this.queue[i])) {
        const [matched] = this.queue.splice(i, 1);
        return Promise.resolve(matched);
      }
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.findIndex((w) => w.resolve === resolve);
        if (idx !== -1) this.waiters.splice(idx, 1);
        reject(new Error(`${this.name} timed out waiting for ${label}`));
      }, timeoutMs);

      this.waiters.push({ predicate, resolve, reject, timer });
    });
  }

  close() {
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.ws.once('close', () => resolve());
      this.ws.close();
    });
  }
}

// ---------------------------------------------------------------------------
// End-to-End Multiplayer Verification Suite
// ---------------------------------------------------------------------------

async function runSuite() {
  const serverHandle = createServer();
  const openClients = [];

  await new Promise((resolve, reject) => {
    serverHandle.server.once('error', reject);
    serverHandle.server.listen(0, '127.0.0.1', () => {
      serverHandle.server.off('error', reject);
      resolve();
    });
  });

  const address = serverHandle.server.address();
  const port = address.port;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  let alice;
  let bob;
  let bobReconnect;

  let roomCode = null;
  let aliceToken = null;
  let bobToken = null;
  let alicePlayingView = null;
  let bobPlayingView = null;

  try {
    // 1. HTTP Static Serving & Path Traversal Protection
    await test('1. HTTP static serving returns index.html and blocks path traversal', async () => {
      const rootRes = await httpGet(port, '/');
      assertEq(rootRes.statusCode, 200, 'GET / status');
      assert(
        String(rootRes.headers['content-type'] || '').includes('text/html'),
        'GET / should return text/html content-type'
      );
      assert(
        rootRes.body.includes('<title>1459</title>'),
        'GET / body should contain <title>1459</title>'
      );

      const traversalEncoded = await httpGet(port, '/%2e%2e%2fpackage.json');
      assert(
        traversalEncoded.statusCode === 403 || traversalEncoded.statusCode === 404,
        `GET /%2e%2e%2fpackage.json should be blocked (403/404), got ${traversalEncoded.statusCode}`
      );

      const traversalEtc = await httpGet(port, '/../etc/passwd');
      assert(
        traversalEtc.statusCode === 403 || traversalEtc.statusCode === 404,
        `GET /../etc/passwd should be blocked (403/404), got ${traversalEtc.statusCode}`
      );
    });

    // 2. Room Creation & Join
    await test('2. Room creation and second player join sync ROOM_UPDATE to both clients', async () => {
      alice = await new TestClient('Alice', wsUrl).connect();
      bob = await new TestClient('Bob', wsUrl).connect();
      openClients.push(alice, bob);

      alice.send({ type: 'CREATE_ROOM', playerName: 'Alice', maxPlayers: 2 });
      const created = await alice.nextMessage(
        (m) => m.type === 'ROOM_UPDATE',
        4000,
        'Alice CREATE_ROOM ROOM_UPDATE'
      );

      assert(/^[A-Z]{4}$/.test(created.roomCode), `Expected 4-letter roomCode, got ${created.roomCode}`);
      assertEq(created.hostPlayerId, 'p1', 'hostPlayerId');
      assertEq(created.yourPlayerId, 'p1', 'Alice yourPlayerId');
      assert(
        typeof created.sessionToken === 'string' && created.sessionToken.length > 0,
        'Alice should receive a non-empty sessionToken'
      );
      assertEq(created.started, false, 'started before match');
      assertEq(created.seats.length, 1, 'seat count after create');

      roomCode = created.roomCode;
      aliceToken = created.sessionToken;

      bob.send({ type: 'JOIN_ROOM', roomCode, playerName: 'Bob' });

      const [aliceJoinUpdate, bobJoinUpdate] = await Promise.all([
        alice.nextMessage(
          (m) => m.type === 'ROOM_UPDATE' && m.seats.length === 2,
          4000,
          'Alice ROOM_UPDATE with 2 seats'
        ),
        bob.nextMessage(
          (m) => m.type === 'ROOM_UPDATE' && m.seats.length === 2,
          4000,
          'Bob ROOM_UPDATE with 2 seats'
        ),
      ]);

      assertEq(aliceJoinUpdate.yourPlayerId, 'p1', 'Alice yourPlayerId after join');
      assertEq(bobJoinUpdate.yourPlayerId, 'p2', 'Bob yourPlayerId after join');
      assert(
        typeof bobJoinUpdate.sessionToken === 'string' && bobJoinUpdate.sessionToken.length > 0,
        'Bob should receive a non-empty sessionToken'
      );
      assert(bobJoinUpdate.sessionToken !== aliceToken, 'Session tokens should be distinct');
      assert(
        aliceJoinUpdate.seats.every((s) => s.connected === true),
        'All seats should be connected in Alice view'
      );
      assert(
        bobJoinUpdate.seats.every((s) => s.connected === true),
        'All seats should be connected in Bob view'
      );

      bobToken = bobJoinUpdate.sessionToken;
    });

    // 3. Start Match & Simultaneous Turn 0 Draft
    await test('3. Start match & interleaved simultaneous Turn 0 draft resolves to Year 1459', async () => {
      alice.send({ type: 'START_MATCH' });

      const [aliceStartState, bobStartState] = await Promise.all([
        alice.nextMessage(
          (m) => m.type === 'STATE_UPDATE' && m.view?.phase === 'draft_scout',
          4000,
          'Alice draft_scout STATE_UPDATE'
        ),
        bob.nextMessage(
          (m) => m.type === 'STATE_UPDATE' && m.view?.phase === 'draft_scout',
          4000,
          'Bob draft_scout STATE_UPDATE'
        ),
      ]);

      assertEq(aliceStartState.view.viewerPlayerId, 'p1', 'Alice viewerPlayerId');
      assertEq(bobStartState.view.viewerPlayerId, 'p2', 'Bob viewerPlayerId');
      assertEq(aliceStartState.view.onlineSimultaneousDraft, true, 'onlineSimultaneousDraft');

      // Pick 5 hexes on opposite corners of the board so Alice and Bob capitals are far apart
      // and neither has live vision of the other's capital after resolution.
      const allTiles = Object.values(aliceStartState.view.tiles);
      const sorted = [...allTiles].sort((a, b) => a.q - b.q || a.r - b.r);
      const aliceScoutHexes = sorted.slice(0, 5).map((t) => t.id);
      const bobScoutHexes = sorted.slice(-5).map((t) => t.id);

      // Interleave 5 scouts each
      for (let i = 0; i < 5; i++) {
        alice.send({ type: 'ACTION', action: { type: 'DRAFT_SCOUT', hexId: aliceScoutHexes[i] } });
        await alice.nextMessage(
          (m) =>
            m.type === 'STATE_UPDATE' &&
            m.view?.players?.find((p) => p.id === 'p1')?.draftScoutedIds?.length === i + 1,
          4000,
          `Alice scout ${i + 1}`
        );

        bob.send({ type: 'ACTION', action: { type: 'DRAFT_SCOUT', hexId: bobScoutHexes[i] } });
        await bob.nextMessage(
          (m) =>
            m.type === 'STATE_UPDATE' &&
            m.view?.players?.find((p) => p.id === 'p2')?.draftScoutedIds?.length === i + 1,
          4000,
          `Bob scout ${i + 1}`
        );
      }

      // Interleave ranking top 3 each
      for (let i = 0; i < 3; i++) {
        alice.send({
          type: 'ACTION',
          action: { type: 'TOGGLE_CAPITAL_RANK', hexId: aliceScoutHexes[i] },
        });
        await alice.nextMessage(
          (m) =>
            m.type === 'STATE_UPDATE' &&
            m.view?.players?.find((p) => p.id === 'p1')?.draftRankedIds?.length === i + 1,
          4000,
          `Alice rank ${i + 1}`
        );

        bob.send({
          type: 'ACTION',
          action: { type: 'TOGGLE_CAPITAL_RANK', hexId: bobScoutHexes[i] },
        });
        await bob.nextMessage(
          (m) =>
            m.type === 'STATE_UPDATE' &&
            m.view?.players?.find((p) => p.id === 'p2')?.draftRankedIds?.length === i + 1,
          4000,
          `Bob rank ${i + 1}`
        );
      }

      // Alice confirms first: game remains in draft until Bob confirms too
      alice.send({ type: 'ACTION', action: { type: 'CONFIRM_CAPITAL_RANKS' } });
      const aliceConfirmedMsg = await alice.nextMessage(
        (m) =>
          m.type === 'STATE_UPDATE' &&
          m.view?.players?.find((p) => p.id === 'p1')?.draftConfirmed === true,
        4000,
        'Alice draftConfirmed STATE_UPDATE'
      );
      assertEq(
        aliceConfirmedMsg.view.phase,
        'draft_scout',
        'Phase should remain draft_scout until Bob also confirms'
      );

      // Bob confirms second: server resolves Capitals simultaneously and transitions to Year 1459
      bob.send({ type: 'ACTION', action: { type: 'CONFIRM_CAPITAL_RANKS' } });
      const [alicePlayMsg, bobPlayMsg] = await Promise.all([
        alice.nextMessage(
          (m) => m.type === 'STATE_UPDATE' && m.view?.phase === 'playing',
          4000,
          'Alice playing STATE_UPDATE'
        ),
        bob.nextMessage(
          (m) => m.type === 'STATE_UPDATE' && m.view?.phase === 'playing',
          4000,
          'Bob playing STATE_UPDATE'
        ),
      ]);

      assertEq(alicePlayMsg.view.year, 1459, 'Alice starting year');
      assertEq(bobPlayMsg.view.year, 1459, 'Bob starting year');
      assertEq(alicePlayMsg.view.phase, 'playing', 'Alice phase');
      assertEq(bobPlayMsg.view.phase, 'playing', 'Bob phase');

      alicePlayingView = alicePlayMsg.view;
      bobPlayingView = bobPlayMsg.view;
    });

    // 4. Strict Wire-Level Fog-of-War Verification
    await test('4. Strict wire-level Fog of War strips rival capital, resources, orders, and intel secrets', async () => {
      assert(alicePlayingView && bobPlayingView, 'Playing views must be captured from step 3');

      const aliceSelf = alicePlayingView.players.find((p) => p.id === 'p1');
      const bobInAliceView = alicePlayingView.players.find((p) => p.id === 'p2');
      const bobSelf = bobPlayingView.players.find((p) => p.id === 'p2');

      assert(aliceSelf.capitalHexId, 'Alice should have a resolved capitalHexId');
      assert(bobSelf.capitalHexId, 'Bob should have a resolved capitalHexId');
      assert(
        aliceSelf.capitalHexId !== bobSelf.capitalHexId,
        'Alice and Bob should have distinct capitals'
      );

      // Alice's own capital has full live vision
      const aliceCapTile = alicePlayingView.tiles[aliceSelf.capitalHexId];
      assertEq(aliceCapTile.ownerId, 'p1', 'Alice capital ownerId');
      assertEq(aliceCapTile.isCapital, true, 'Alice capital isCapital');
      assertEq(aliceCapTile.shrouded, undefined, 'Alice capital should not be shrouded');

      // Bob's capital in Alice's wire payload must be strictly shrouded
      const bobCapInAliceView = alicePlayingView.tiles[bobSelf.capitalHexId];
      assert(bobCapInAliceView, 'Bob capital hex entry should exist in Alice tiles map');
      assertEq(bobCapInAliceView.shrouded, true, 'Bob capital must be shrouded in Alice view');
      assertEq(
        Object.keys(bobCapInAliceView).sort().join(','),
        'id,label,q,r,shrouded',
        'Shrouded tile must contain ONLY { id, label, q, r, shrouded }'
      );
      assert(!('ownerId' in bobCapInAliceView), 'Shrouded tile must not leak ownerId');
      assert(!('resource' in bobCapInAliceView), 'Shrouded tile must not leak resource');
      assert(!('diceNumber' in bobCapInAliceView), 'Shrouded tile must not leak diceNumber');
      assert(!('isCapital' in bobCapInAliceView), 'Shrouded tile must not leak isCapital');

      // Rival player secrets must be stripped in Alice's payload
      assertEq(bobInAliceView.capitalHexId, null, 'Rival capitalHexId must be null');
      assertEq(bobInAliceView.resources.food, 0, 'Rival food must be stripped to 0');
      assertEq(bobInAliceView.resources.wood, 0, 'Rival wood must be stripped to 0');
      assertEq(bobInAliceView.resources.stone, 0, 'Rival stone must be stripped to 0');
      assertEq(bobInAliceView.queuedOrders.length, 0, 'Rival queuedOrders must be empty');
      assertEq(bobInAliceView.draftScoutedIds.length, 0, 'Rival draftScoutedIds must be empty');
      assertEq(bobInAliceView.draftRankedIds.length, 0, 'Rival draftRankedIds must be empty');

      // Rival intelCards must expose ONLY { hexId, label, observedYear } metadata
      const rivalIntelEntries = Object.values(bobInAliceView.intelCards || {});
      assert(rivalIntelEntries.length >= 5, 'Rival intel metadata should list Bob scouted cards');
      for (const card of rivalIntelEntries) {
        assertEq(
          Object.keys(card).sort().join(','),
          'hexId,label,observedYear',
          'Rival intelCard must contain ONLY { hexId, label, observedYear }'
        );
        assert(!('resource' in card), 'Rival intelCard must not leak resource');
        assert(!('diceNumber' in card), 'Rival intelCard must not leak diceNumber');
        assert(!('ownerId' in card), 'Rival intelCard must not leak ownerId');
        assert(!('isCapital' in card), 'Rival intelCard must not leak isCapital');
        assert(!('units' in card), 'Rival intelCard must not leak units');
      }
    });

    // 5. Simultaneous WEGO Year 1459 -> 1460
    await test('5. Simultaneous WEGO tithe & lock-in resolves Year 1459 -> 1460 for both clients', async () => {
      alice.send({ type: 'ACTION', action: { type: 'CLAIM_TITHE', resource: 'food' } });
      await alice.nextMessage(
        (m) =>
          m.type === 'STATE_UPDATE' &&
          m.view?.players?.find((p) => p.id === 'p1')?.tithePending === false,
        4000,
        'Alice CLAIM_TITHE STATE_UPDATE'
      );

      bob.send({ type: 'ACTION', action: { type: 'CLAIM_TITHE', resource: 'wood' } });
      const [aliceAfterBobTithe, bobAfterTithe] = await Promise.all([
        alice.nextMessage((m) => m.type === 'STATE_UPDATE', 4000, 'Alice STATE_UPDATE after Bob tithe'),
        bob.nextMessage(
          (m) =>
            m.type === 'STATE_UPDATE' &&
            m.view?.players?.find((p) => p.id === 'p2')?.tithePending === false,
          4000,
          'Bob CLAIM_TITHE STATE_UPDATE'
        ),
      ]);

      // Confirm Bob actually gained wood while Alice still sees Bob's resources as 0
      const bobSelfAfterTithe = bobAfterTithe.view.players.find((p) => p.id === 'p2');
      const bobInAliceAfterTithe = aliceAfterBobTithe.view.players.find((p) => p.id === 'p2');
      assert(bobSelfAfterTithe.resources.wood >= 1, 'Bob should have received his wood tithe');
      assertEq(bobInAliceAfterTithe.resources.wood, 0, 'Alice must not see Bob wood tithe');

      // Alice locks in first -> year must still be 1459
      alice.send({ type: 'ACTION', action: { type: 'LOCK_IN_YEAR' } });
      const aliceLockedMsg = await alice.nextMessage(
        (m) =>
          m.type === 'STATE_UPDATE' &&
          m.view?.players?.find((p) => p.id === 'p1')?.lockedInYear === true,
        4000,
        'Alice LOCK_IN_YEAR STATE_UPDATE'
      );
      assertEq(aliceLockedMsg.view.year, 1459, 'Year must remain 1459 when only Alice has locked in');

      // Bob locks in -> server resolves year and pushes 1460 to BOTH clients
      bob.send({ type: 'ACTION', action: { type: 'LOCK_IN_YEAR' } });
      const [aliceYear1460, bobYear1460] = await Promise.all([
        alice.nextMessage(
          (m) => m.type === 'STATE_UPDATE' && m.view?.year === 1460,
          4000,
          'Alice Year 1460 STATE_UPDATE'
        ),
        bob.nextMessage(
          (m) => m.type === 'STATE_UPDATE' && m.view?.year === 1460,
          4000,
          'Bob Year 1460 STATE_UPDATE'
        ),
      ]);

      assertEq(aliceYear1460.view.year, 1460, 'Alice resolved year');
      assertEq(bobYear1460.view.year, 1460, 'Bob resolved year');
      assertEq(
        aliceYear1460.view.players.find((p) => p.id === 'p1').lockedInYear,
        false,
        'Alice lock-in reset for 1460'
      );
      assertEq(
        bobYear1460.view.players.find((p) => p.id === 'p2').lockedInYear,
        false,
        'Bob lock-in reset for 1460'
      );
    });

    // 6. Reconnect with Session Token
    await test('6. Disconnected player reconnects with sessionToken and receives current STATE_UPDATE', async () => {
      await bob.close();

      // Alice should observe Bob disconnected in ROOM_UPDATE
      const aliceSawDisconnect = await alice.nextMessage(
        (m) =>
          m.type === 'ROOM_UPDATE' &&
          m.seats?.find((s) => s.playerId === 'p2')?.connected === false,
        4000,
        'Alice ROOM_UPDATE showing Bob disconnected'
      );
      assertEq(
        aliceSawDisconnect.seats.find((s) => s.playerId === 'p2').connected,
        false,
        'Bob seat should be disconnected'
      );

      // Bob reconnects on a new WebSocket using his saved sessionToken
      bobReconnect = await new TestClient('BobReconnect', wsUrl).connect();
      openClients.push(bobReconnect);

      bobReconnect.send({
        type: 'JOIN_ROOM',
        roomCode,
        playerName: 'Bob',
        sessionToken: bobToken,
      });

      const [bobRoomMsg, bobStateMsg, aliceSawReconnect] = await Promise.all([
        bobReconnect.nextMessage(
          (m) => m.type === 'ROOM_UPDATE',
          4000,
          'BobReconnect ROOM_UPDATE'
        ),
        bobReconnect.nextMessage(
          (m) => m.type === 'STATE_UPDATE',
          4000,
          'BobReconnect STATE_UPDATE'
        ),
        alice.nextMessage(
          (m) =>
            m.type === 'ROOM_UPDATE' &&
            m.seats?.find((s) => s.playerId === 'p2')?.connected === true,
          4000,
          'Alice ROOM_UPDATE showing Bob reconnected'
        ),
      ]);

      assertEq(bobRoomMsg.yourPlayerId, 'p2', 'Reconnected Bob playerId');
      assertEq(bobRoomMsg.sessionToken, bobToken, 'Reconnected Bob sessionToken');
      assertEq(bobRoomMsg.started, true, 'Reconnected room started flag');
      assertEq(
        aliceSawReconnect.seats.find((s) => s.playerId === 'p2').connected,
        true,
        'Alice sees Bob reconnected'
      );

      assertEq(bobStateMsg.view.viewerPlayerId, 'p2', 'Reconnected state viewerPlayerId');
      assertEq(bobStateMsg.view.year, 1460, 'Reconnected state year');
      assertEq(bobStateMsg.view.phase, 'playing', 'Reconnected state phase');
      const bobSelf = bobStateMsg.view.players.find((p) => p.id === 'p2');
      assert(bobSelf && bobSelf.capitalHexId, 'Reconnected Bob retains capitalHexId');
    });
  } finally {
    await Promise.all(openClients.map((c) => c.close().catch(() => {})));
    await serverHandle.close();
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

runSuite().catch((err) => {
  console.error('Fatal test suite error:', err);
  process.exit(1);
});
