import { describe, expect, it } from 'vitest';
import { openRaid } from './create.ts';
import { hashState } from './hash.ts';
import { at, ctxFor, matchOf, ofType } from './testing.ts';
import {
  CLAIMED_WORLD_EVENT_LINGER_TICKS,
  MAX_ACTIVE_WORLD_EVENTS,
  STARFALL_WORLD_EVENT_INTERVAL_TICKS,
  WORLD_EVENT_INTERVAL_TICKS,
  WORLD_EVENT_LIFETIME_TICKS,
  advanceWorldEvents,
  applyClaimWorldEvent,
  checkClaimWorldEvent,
  updateBountyStreak,
} from './world-events.ts';

function pvpSetup(enableWorldEvents = true) {
  return {
    ...matchOf(
      { layout: [at('starheart', 20, 20)] },
      { layout: [at('starheart', 20, 20)] },
      { layout: [at('starheart', 20, 20)] },
    ),
    enableWorldEvents,
  };
}

describe('Contested World Events and Renown Bounty Streaks', () => {
  it('spawns contested world events only when enabled during openWar or starfall', () => {
    // Disabled -> never spawns.
    const disabled = ctxFor(pvpSetup(false));
    disabled.state.match.phase = 'openWar';
    disabled.state.tick = disabled.state.nextWorldEventTick;
    advanceWorldEvents(disabled);
    expect(disabled.state.worldEvents).toHaveLength(0);

    // Enabled but still in founding truce -> never spawns.
    const founding = ctxFor(pvpSetup(true));
    founding.state.match.phase = 'founding';
    founding.state.tick = founding.state.nextWorldEventTick;
    advanceWorldEvents(founding);
    expect(founding.state.worldEvents).toHaveLength(0);

    // Enabled in openWar -> spawns deterministically and emits worldEventTriggered.
    const openWar = ctxFor(pvpSetup(true));
    openWar.state.match.phase = 'openWar';
    const firstTick = openWar.state.nextWorldEventTick;
    openWar.state.tick = firstTick;
    advanceWorldEvents(openWar);

    expect(openWar.state.worldEvents).toHaveLength(1);
    const spawned = openWar.state.worldEvents[0]!;
    expect(['starheartMeteor', 'bountySurge']).toContain(spawned.kind);
    expect(spawned.claimedBy).toBeNull();
    expect(spawned.expiresTick).toBe(firstTick + WORLD_EVENT_LIFETIME_TICKS);
    expect(openWar.state.nextWorldEventTick).toBe(firstTick + WORLD_EVENT_INTERVAL_TICKS);

    const triggered = ofType(openWar.events, 'worldEventTriggered');
    expect(triggered).toHaveLength(1);
    expect(triggered[0]).toMatchObject({
      eventId: spawned.id,
      kind: spawned.kind,
      island: spawned.island,
      claimedBy: null,
      renownReward: spawned.renownReward,
    });
    expect(() => hashState(openWar.state)).not.toThrow();

    // Starfall uses the faster cadence and caps simultaneous unclaimed events.
    openWar.state.match.phase = 'starfall';
    openWar.state.tick = openWar.state.nextWorldEventTick;
    // Keep first event alive so we hit MAX_ACTIVE_WORLD_EVENTS = 2.
    spawned.expiresTick = openWar.state.tick + 1000;
    advanceWorldEvents(openWar);
    expect(openWar.state.worldEvents).toHaveLength(MAX_ACTIVE_WORLD_EVENTS);
    expect(openWar.state.nextWorldEventTick).toBe(
      openWar.state.tick + STARFALL_WORLD_EVENT_INTERVAL_TICKS,
    );

    // Third spawn is skipped while 2 unclaimed events are still active.
    openWar.state.tick = openWar.state.nextWorldEventTick;
    openWar.state.worldEvents.forEach((ev) => {
      ev.expiresTick = openWar.state.tick + 1000;
    });
    advanceWorldEvents(openWar);
    expect(openWar.state.worldEvents).toHaveLength(MAX_ACTIVE_WORLD_EVENTS);

    // Once tick reaches expiresTick, expired events are pruned.
    openWar.state.tick += 1000;
    openWar.state.nextWorldEventTick = openWar.state.tick + 100;
    advanceWorldEvents(openWar);
    expect(openWar.state.worldEvents).toHaveLength(0);
  });

  it('allows defenders or active raiders on the event island to claim rewards and rejects remote seats', () => {
    const ctx = ctxFor(pvpSetup(true));
    ctx.state.match.phase = 'openWar';
    ctx.state.tick = ctx.state.nextWorldEventTick;
    advanceWorldEvents(ctx);
    ctx.events = [];

    const ev = ctx.state.worldEvents[0]!;
    const owner = ctx.state.players[ev.island]!;
    const otherSeats = ctx.state.players.filter((p) => p.id !== owner.id);
    const raider = otherSeats[0]!;
    const bystander = otherSeats[1]!;

    // Bystander not raiding that island is rejected.
    expect(checkClaimWorldEvent(ctx, bystander, { type: 'claimWorldEvent', eventId: ev.id })).toBe(
      'notYours',
    );
    expect(checkClaimWorldEvent(ctx, owner, { type: 'claimWorldEvent', eventId: 9999 })).toBe(
      'unknownTarget',
    );
    expect(checkClaimWorldEvent(ctx, owner, { type: 'claimWorldEvent', eventId: 1.5 })).toBe(
      'malformed',
    );

    // Once raider starts raiding that island, raider CAN contest & claim the event!
    openRaid(ctx.state, ctx.index, raider.id, owner.id, 'assault');
    expect(
      checkClaimWorldEvent(ctx, raider, { type: 'claimWorldEvent', eventId: ev.id }),
    ).toBeNull();
    expect(
      checkClaimWorldEvent(ctx, owner, { type: 'claimWorldEvent', eventId: ev.id }),
    ).toBeNull();

    const shardsBefore = raider.resources.starshards;
    const renownBefore = raider.renown;
    applyClaimWorldEvent(ctx, raider, { type: 'claimWorldEvent', eventId: ev.id });

    expect(ev.claimedBy).toBe(raider.id);
    expect(raider.renown).toBe(renownBefore + ev.renownReward);
    expect(raider.resources.starshards).toBe(shardsBefore + ev.starshardsReward);

    expect(ofType(ctx.events, 'renownChanged')).toEqual([
      {
        tick: ctx.state.tick,
        type: 'renownChanged',
        player: raider.id,
        change: ev.renownReward,
        renown: raider.renown,
        reason: 'worldEvent',
      },
    ]);
    expect(ofType(ctx.events, 'worldEventTriggered')).toEqual([
      {
        tick: ctx.state.tick,
        type: 'worldEventTriggered',
        eventId: ev.id,
        kind: ev.kind,
        island: ev.island,
        at: { x: ev.at.x, y: ev.at.y },
        claimedBy: raider.id,
        renownReward: ev.renownReward,
      },
    ]);

    // Double-claim is rejected immediately, and claimed event prunes after linger window.
    expect(checkClaimWorldEvent(ctx, owner, { type: 'claimWorldEvent', eventId: ev.id })).toBe(
      'unknownTarget',
    );
    ctx.state.tick += CLAIMED_WORLD_EVENT_LINGER_TICKS;
    advanceWorldEvents(ctx);
    expect(ctx.state.worldEvents).toHaveLength(0);
    expect(() => hashState(ctx.state)).not.toThrow();
  });

  it('tracks Bounty Streaks, awards +1 bonus Renown at streak >= 2, and resets defender streak on conceded Sigils', () => {
    const ctx = ctxFor(pvpSetup(true));
    const p0 = ctx.state.players[0]!;
    const p1 = ctx.state.players[1]!;

    // Give defender p1 an existing streak to verify reset semantics.
    p1.bountyStreak = 3;

    // 1st multi-sigil raid (2 Sigils): p0 streak 0 -> 1 (no bonus yet), p1 streak resets to 0.
    ctx.state.tick = 100;
    updateBountyStreak(ctx, p0, p1, 2);
    expect(p0.bountyStreak).toBe(1);
    expect(p0.renown).toBe(0);
    expect(p1.bountyStreak).toBe(0);
    expect(ofType(ctx.events, 'renownChanged')).toHaveLength(0);

    // 2nd consecutive multi-sigil raid (2 Sigils): p0 streak 1 -> 2, awards +1 bonus Renown!
    ctx.state.tick = 200;
    updateBountyStreak(ctx, p0, p1, 2);
    expect(p0.bountyStreak).toBe(2);
    expect(p0.renown).toBe(1);
    expect(ofType(ctx.events, 'renownChanged')).toEqual([
      {
        tick: 200,
        type: 'renownChanged',
        player: 0,
        change: 1,
        renown: 1,
        reason: 'bountyStreak',
      },
    ]);

    // 3rd consecutive multi-sigil raid (3 Sigils, passed by PlayerId): p0 streak 2 -> 3, +1 Renown!
    ctx.events = [];
    ctx.state.tick = 300;
    updateBountyStreak(ctx, p0.id, p1.id, 3);
    expect(p0.bountyStreak).toBe(3);
    expect(p0.renown).toBe(2);
    expect(ofType(ctx.events, 'renownChanged')[0]?.reason).toBe('bountyStreak');

    // Clean defense (0 Sigils): attacker's streak resets, defender's streak is preserved!
    ctx.events = [];
    p1.bountyStreak = 2;
    updateBountyStreak(ctx, p0, p1, 0);
    expect(p0.bountyStreak).toBe(0);
    expect(p1.bountyStreak).toBe(2);
    expect(ofType(ctx.events, 'renownChanged')).toHaveLength(0);

    // 1-Sigil raid: breaks attacker streak AND resets defender streak because a Sigil was conceded.
    p0.bountyStreak = 2;
    p1.bountyStreak = 2;
    updateBountyStreak(ctx, p0, p1, 1);
    expect(p0.bountyStreak).toBe(0);
    expect(p1.bountyStreak).toBe(0);
    expect(() => hashState(ctx.state)).not.toThrow();
  });

  it('produces identical world event spawns across identical seeds', () => {
    const run = () => {
      const ctx = ctxFor(pvpSetup(true));
      ctx.state.match.phase = 'openWar';
      ctx.state.tick = ctx.state.nextWorldEventTick;
      advanceWorldEvents(ctx);
      return { events: ctx.state.worldEvents, hash: hashState(ctx.state) };
    };
    expect(run()).toEqual(run());
  });
});
