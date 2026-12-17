// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * liveMap.test.ts — what the map draws beyond the journal: an engine arrives
 * only against a list that was read, a process wakes only against a load that
 * was measured, and a chip never sits where a path runs.
 */
import { describe, it, expect } from 'vitest';
import {
  ASLEEP, CHIP_GAP, CHIP_H, FLANK_MIN, ROOM_CODE, UNREAD_LOAD, WAKE_OFF, WAKE_ON,
  coreShare, corePercent, dockMoving, dockRise, dockShown, emptyDock, linkPath, nextDock, nextWake, onGraphicsCard,
  placeDock, settleDock, sideLoad, slotLink, type DockBox, type DockSlot, type DockState, type WakeState,
  KIND_CLOUD, KIND_LAN, dockList, dockRoomFor, isRemoteEngine, isRemoteKind, remoteEngines, type MapEngine, type RemoteCall,
} from './liveMap';

interface Rt { id: string; busy?: boolean }
const rt = (id: string, busy = false): Rt => ({ id, busy });
const phases = (d: DockState<Rt>) => d.entries.map(e => `${e.runtime.id}:${e.phase}`);
/** A dock that has read `ids` once and drawn nothing since. */
const docked = (...ids: string[]) => nextDock(emptyDock<Rt>(), ids.map(id => rt(id)));

describe('the engines, docked', () => {
  it('takes the first list as where it starts: nobody arrived', () => {
    const d = docked('llm', 'embed');
    expect(d.read).toBe(true);
    expect(phases(d)).toEqual(['llm:on', 'embed:on']);
    expect(dockMoving(d)).toBe(false);
  });

  it('marks an engine read for the first time since the last list, at the end', () => {
    const d = nextDock(docked('llm', 'embed'), [rt('tts'), rt('llm'), rt('embed')]);
    // The newcomer takes the next free socket: the two already drawn do not move.
    expect(phases(d)).toEqual(['llm:on', 'embed:on', 'tts:in']);
    expect(dockMoving(d)).toBe(true);
  });

  it('changes nothing for a list nobody could read', () => {
    const before = docked('llm', 'embed');
    expect(nextDock(before, null)).toBe(before);
    // And the good list after it brings no arrival: the two were there all along.
    expect(phases(nextDock(nextDock(before, null), [rt('llm'), rt('embed')]))).toEqual(['llm:on', 'embed:on']);
  });

  it('does not take an unread list for the first one', () => {
    const d = nextDock(emptyDock<Rt>(), null);
    expect(d.read).toBe(false);
    // The first list READ is still the start, however many unread ones came before.
    expect(phases(nextDock(d, [rt('llm')]))).toEqual(['llm:on']);
  });

  it('keeps an engine that left where it was while its exit is drawn', () => {
    const d = nextDock(docked('llm', 'embed', 'tts'), [rt('llm'), rt('tts')]);
    expect(phases(d)).toEqual(['llm:on', 'embed:out', 'tts:on']);
  });

  it('carries what the engine is doing now, not what it did at the last list', () => {
    const d = nextDock(docked('llm'), [rt('llm', true)]);
    expect(d.entries[0]?.runtime.busy).toBe(true);
    expect(phases(d)).toEqual(['llm:on']);
  });

  it('brings back as an arrival an engine reloaded while its exit was still drawn', () => {
    const leaving = nextDock(docked('llm', 'embed'), [rt('embed')]);
    expect(phases(nextDock(leaving, [rt('llm'), rt('embed')]))).toEqual(['llm:in', 'embed:on']);
  });

  it('draws one chip for an id listed twice', () => {
    expect(phases(nextDock(emptyDock<Rt>(), [rt('llm'), rt('llm')]))).toEqual(['llm:on']);
    expect(phases(nextDock(docked('embed'), [rt('embed'), rt('llm'), rt('llm')]))).toEqual(['embed:on', 'llm:in']);
  });

  it('settles: who arrived is there, who left frees its socket for the LAST one', () => {
    const moving = nextDock(docked('a', 'b', 'c', 'd'), [rt('a'), rt('c'), rt('d'), rt('e')]);
    expect(phases(moving)).toEqual(['a:on', 'b:out', 'c:on', 'd:on', 'e:in']);
    const still = settleDock(moving);
    // `e` takes b's socket; a, c and d stay where the eye left them.
    expect(phases(still)).toEqual(['a:on', 'e:on', 'c:on', 'd:on']);
    expect(dockMoving(still)).toBe(false);
  });

  it('settles several exits without leaving a hole', () => {
    const moving = nextDock(docked('a', 'b', 'c', 'd', 'e'), [rt('a'), rt('c')]);
    expect(phases(settleDock(moving))).toEqual(['a:on', 'c:on']);
    const all = nextDock(docked('a', 'b'), []);
    expect(settleDock(all).entries).toEqual([]);
  });

  it('settling a still dock returns it as it is', () => {
    const d = docked('a', 'b');
    expect(settleDock(d)).toBe(d);
  });
});

describe('where the dock is drawn', () => {
  /** The map 520 px wide of a window with no layout: a 240 px process in its middle. */
  const box = (over: Partial<DockBox> = {}): DockBox => ({ hubLeft: 140, hubRight: 380, hubMid: 200, top: 87, width: 520, ...over });

  it('puts the first two chips level with the main process, one on each side', () => {
    const { slots } = placeDock(2, box());
    expect(slots.map(s => s.flank)).toEqual([1, -1]);
    for (const s of slots) expect(s.y + CHIP_H / 2).toBe(200);
  });

  it('stacks the next ones upwards, and never above the interface', () => {
    const { slots, more } = placeDock(6, box());
    expect(more).toBe(0);
    expect(slots.map(s => s.y)).toEqual([183, 183, 143, 143, 103, 103]);
    for (const s of slots) expect(s.y).toBeGreaterThanOrEqual(87);
  });

  it('keeps every chip outside the process and inside the map', () => {
    const b = box();
    const { slots, room } = placeDock(6, b);
    for (const s of slots) {
      if (s.flank === 1) {
        expect(s.edge).toBeGreaterThan(b.hubRight);
        expect(s.edge + room).toBeLessThanOrEqual(b.width + 1e-9);
      } else {
        expect(s.edge).toBeLessThan(b.hubLeft);
        expect(s.edge - room).toBeGreaterThanOrEqual(-1e-9);
      }
    }
  });

  it('folds the engines that have no socket into the last one, and counts it in', () => {
    const { slots, more } = placeDock(9, box());
    expect(slots).toHaveLength(6);
    // Five chips are drawn; the sixth socket stands for the four others.
    expect(more).toBe(4);
    expect(placeDock(7, box()).more).toBe(2);
    expect(placeDock(6, box()).more).toBe(0);
  });

  it('gives a taller band one more row', () => {
    const rowsOf = (top: number) => placeDock(20, box({ top })).slots.length / 2;
    expect(rowsOf(87)).toBe(3);
    // A fourth chip needs 4 × 34 + 3 × 6 = 154 px under the interface's top.
    expect(rowsOf(200 + CHIP_H / 2 - 154)).toBe(4);
    expect(rowsOf(200 + CHIP_H / 2 - 153)).toBe(3);
  });

  it('says how much a chip may show by the room its flank has', () => {
    // Four panels side by side on a 1920 px screen: a 403 px map, 81.5 px a
    // flank. The code alone, with room for its four letters and its bolt (64 px).
    const four = placeDock(1, box({ hubLeft: 81.5, hubRight: 321.5, width: 403 }));
    expect(four.mode).toBe('code');
    expect(four.room).toBeGreaterThanOrEqual(64);
    // Three panels: the glyph too.
    expect(placeDock(1, box({ hubLeft: 152, hubRight: 392, width: 544 })).mode).toBe('glyph');
    // A panel on its own: the model it runs too.
    expect(placeDock(1, box({ hubLeft: 380, hubRight: 620, width: 1000 })).mode).toBe('detail');
    // The narrowest flank a map keeps: the code still has its room.
    const narrow = placeDock(1, box({ hubLeft: FLANK_MIN, hubRight: FLANK_MIN + 207, width: 207 + 2 * FLANK_MIN }));
    expect(narrow.mode).toBe('code');
    expect(narrow.room).toBeGreaterThanOrEqual(ROOM_CODE);
  });

  it('marks an engine on a graphics card by its kind or by its named device, never by a guess', () => {
    expect(onGraphicsCard('embed-gpu', null)).toBe(true);
    expect(onGraphicsCard('llm', 'vulkan')).toBe(true);
    expect(onGraphicsCard('img', 'CUDA')).toBe(true);
    expect(onGraphicsCard('llm', 'cpu')).toBe(false);
    expect(onGraphicsCard('wake', 'CPU')).toBe(false);
    // A device nobody named is not a graphics card.
    expect(onGraphicsCard('tts-neural', null)).toBe(false);
    expect(onGraphicsCard('tts-neural', '')).toBe(false);
    // « auto » is the setting the registry hands back for the local model
    // (model-config.json on this machine), not a device: it claims nothing.
    expect(onGraphicsCard('llm', 'auto')).toBe(false);
    expect(onGraphicsCard('embed-gpu', 'auto')).toBe(true);
    // The graphics-card engine that fell back to the processor is on the processor.
    expect(onGraphicsCard('stt-gpu', 'cpu')).toBe(false);
  });

  it('draws nothing for nothing', () => {
    expect(placeDock(0, box()).slots).toEqual([]);
  });

  it('says how high the dock rises, so the map can keep that much free', () => {
    // One row for one or two engines: half a chip above the process's centre.
    expect(dockRise(0)).toBe(CHIP_H / 2);
    expect(dockRise(2)).toBe(CHIP_H / 2);
    // A row more for every two engines.
    expect(dockRise(3)).toBe(CHIP_H / 2 + CHIP_H + CHIP_GAP);
    expect(dockRise(9)).toBe(dockRise(10));
    expect(dockRise(9)).toBeGreaterThan(dockRise(8));
    // Six rows at most: past twelve engines the map stops growing.
    expect(dockRise(12)).toBe(dockRise(40));
    expect(dockRise(11)).toBe(dockRise(12));
  });

  it('gives every engine a socket in exactly the room the map kept for it', () => {
    for (const count of [1, 2, 5, 6, 7, 9, 12]) {
      // The band from the main process's centre up to the interface's top is `dockRise` tall.
      const b = box({ top: 200 - dockRise(count) });
      const { slots, more } = placeDock(count, b);
      expect(slots, `${count} engines`).toHaveLength(count);
      expect(more, `${count} engines`).toBe(0);
      for (const s of slots) expect(s.y).toBeGreaterThanOrEqual(b.top);
    }
  });

  it('gives a chip to every engine, or to all but those the last socket stands for', () => {
    const nine = docked('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i').entries;
    // Six sockets for nine engines: five chips, and the sixth socket counts the rest.
    expect(dockShown(nine, placeDock(9, box())).map(e => e.runtime.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(dockShown(nine.slice(0, 6), placeDock(6, box()))).toHaveLength(6);
  });

  it('runs the link of a socket from its chip to the side of the process it sits by', () => {
    const b = box();
    const [right, left, above] = placeDock(3, b).slots;
    expect(slotLink(right as DockSlot, b)).toBe(`M ${right?.edge} 200 L 380 200`);
    expect(slotLink(left as DockSlot, b)).toBe(`M ${left?.edge} 200 L 140 200`);
    // A chip above still ends on the process's own centre line.
    expect(slotLink(above as DockSlot, b).endsWith(' L 380 200')).toBe(true);
  });

  it('links a chip to the process with one straight wire when they are level', () => {
    expect(linkPath(402, 200, 380, 200)).toBe('M 402 200 L 380 200');
  });

  it('bends the wire of a higher chip, from the chip and into the process', () => {
    const d = linkPath(402, 120, 380, 200);
    expect(d.startsWith('M 402 120 ')).toBe(true);
    expect(d.endsWith(' L 380 200')).toBe(true);
    // Out along the chip's own level, then down a trunk half-way between the two.
    expect(d).toContain('Q 391 120 391 128');
    expect(d).toContain('Q 391 200 383 200');
  });
});

describe('how hard a process is working', () => {
  it('reads a share of the machine as a share of one core', () => {
    // Read on 2026-11-18, 22 processors: the interface at 1.2 %, the main process at 0.2 %.
    expect(coreShare(1.2, 22)).toBeCloseTo(0.264, 6);
    expect(corePercent(coreShare(1.2, 22) as number)).toBe(26);
    expect(corePercent(coreShare(0.2, 22) as number)).toBe(4);
    // A main loop pinned on its core: 4.5 % of the machine, a whole core.
    expect(coreShare(100 / 22, 22)).toBeCloseTo(1, 6);
  });

  it('says nothing without the reading, or without the count of processors', () => {
    expect(coreShare(null, 22)).toBeNull();
    expect(coreShare(1.2, null)).toBeNull();
    expect(coreShare(1.2, 0)).toBeNull();
    // A measured idle is a measurement.
    expect(coreShare(0, 22)).toBe(0);
  });

  const rows = [
    { role: 'window', cpuPercent: 1.2 },
    { role: 'main', cpuPercent: 0.2 },
    { role: 'gpu', cpuPercent: 2.3 },
    { role: 'utility', cpuPercent: 0.1 },
  ];

  it('gives the main process its own load, and the interface its windows', () => {
    expect(sideLoad(rows, 'main', 22).share).toBeCloseTo(0.044, 6);
    expect(sideLoad(rows, 'renderer', 22).share).toBeCloseTo(0.264, 6);
    expect(sideLoad(rows, 'renderer', 22).floor).toBe(false);
  });

  it('sums the windows, and calls the sum a floor when one was not read', () => {
    const two = [...rows, { role: 'window', cpuPercent: 0.5 }];
    expect(sideLoad(two, 'renderer', 22).share).toBeCloseTo(0.374, 6);
    const oneUnread = [...rows, { role: 'window', cpuPercent: null }];
    expect(sideLoad(oneUnread, 'renderer', 22)).toEqual({ share: expect.closeTo(0.264, 6), floor: true });
  });

  it('is unread, not idle, when nothing of that side was measured', () => {
    expect(sideLoad(null, 'main', 22)).toBe(UNREAD_LOAD);
    expect(sideLoad([{ role: 'window', cpuPercent: null }], 'renderer', 22)).toBe(UNREAD_LOAD);
    expect(sideLoad([{ role: 'gpu', cpuPercent: 2.3 }], 'main', 22)).toBe(UNREAD_LOAD);
    expect(sideLoad(rows, 'main', null)).toBe(UNREAD_LOAD);
  });

  const load = (share: number | null, floor = false) => ({ share, floor });
  const after = (...shares: Array<number | null>) => shares.reduce<WakeState>((s, x) => nextWake(s, load(x)), ASLEEP);

  it('counts nothing for the first load: a process found at work did not just wake', () => {
    expect(after(0.8)).toEqual({ seen: true, active: true, wakes: 0 });
    expect(after(0.2)).toEqual({ seen: true, active: false, wakes: 0 });
  });

  it('wakes once when a calm process reaches the line', () => {
    expect(after(0.2, WAKE_ON)).toEqual({ seen: true, active: true, wakes: 1 });
    expect(after(0.2, WAKE_ON - 0.01).wakes).toBe(0);
  });

  it('does not wake again while it hovers around the line', () => {
    // Above, just under, above, just under: one rise, read four times.
    expect(after(0.2, 0.52, 0.48, 0.52, 0.48)).toEqual({ seen: true, active: true, wakes: 1 });
  });

  it('wakes again only after it was calm again', () => {
    expect(after(0.2, 0.6, WAKE_OFF, 0.6).wakes).toBe(1);
    expect(after(0.2, 0.6, WAKE_OFF - 0.01).active).toBe(false);
    expect(after(0.2, 0.6, WAKE_OFF - 0.01, 0.6).wakes).toBe(2);
  });

  it('changes nothing for a load nobody measured', () => {
    expect(after(null)).toBe(ASLEEP);
    // High, unread, high: it never stopped, so it does not wake a second time.
    expect(after(0.2, 0.6, null, 0.6).wakes).toBe(1);
    // And an unread load is not the first one.
    expect(after(null, 0.8)).toEqual({ seen: true, active: true, wakes: 0 });
  });

  it('believes a floor above the line, and nothing of a floor under it', () => {
    // A sum that misses a window and already reaches the line: at work.
    expect(nextWake(after(0.2), load(0.6, true)).wakes).toBe(1);
    // A sum that misses a window and reads low: the missing one may be the busy one.
    const working = after(0.2, 0.6);
    expect(nextWake(working, load(0.1, true))).toBe(working);
    expect(nextWake(ASLEEP, load(0.1, true))).toBe(ASLEEP);
  });

  it('keeps its two lines where doc 248 §3.10 writes them: at work from half a core, calm under 0.35', () => {
    // Pinned: the doc, the receipt and what Tony was told all carry these two.
    expect(WAKE_ON).toBe(0.5);
    expect(WAKE_OFF).toBe(0.35);
  });
});

describe('the remote models being called, in the dock', () => {
  const call = (model: string, over: Partial<RemoteCall> = {}): RemoteCall =>
    ({ provider: 'anthropic', model, route: 'byok', endedAt: null, ...over });
  const engine = (id: string): MapEngine => ({ id, kind: 'llm', detail: null, busy: false, approxBytes: null, device: null });

  it('makes one chip per model, at work while any of its calls is in flight', () => {
    const made = remoteEngines([call('a', { endedAt: 5 }), call('a'), call('b', { endedAt: 5 })]);
    expect(made.map(c => `${c.id}:${c.busy}`)).toEqual(['cloud:anthropic:a:true', 'cloud:anthropic:b:false']);
    expect(made[0]).toMatchObject({ kind: KIND_CLOUD, detail: 'anthropic · a', approxBytes: null, device: null });
  });

  it('tells a server of the person’s own network from the internet', () => {
    const made = remoteEngines([call('gemma', { provider: 'selfhosted', route: 'selfhosted' }), call('gemma', { provider: 'mnemo', route: 'sponsored' })]);
    expect(made.map(c => c.kind)).toEqual([KIND_LAN, KIND_CLOUD]);
    expect(isRemoteKind(KIND_LAN) && isRemoteKind(KIND_CLOUD)).toBe(true);
    expect(isRemoteKind('llm')).toBe(false);
  });

  it('lists them after every engine, and keeps an unread engine list unread', () => {
    expect(dockList([engine('llm'), engine('embed')], [call('a')])?.map(e => e.id)).toEqual(['llm', 'embed', 'cloud:anthropic:a']);
    expect(dockList(null, [call('a')])).toBeNull();
    // Calls main does not list: the engines alone.
    expect(dockList([engine('llm')], null)?.map(e => e.id)).toEqual(['llm']);
  });

  it('keeps the remote chips at the end of the dock, so neither their coming nor their going moves an engine', () => {
    const llm = engine('llm');
    const embed = engine('embed');
    const calling = [call('a')];
    const step = (dock: DockState<MapEngine>, engines: MapEngine[], calls: RemoteCall[]) =>
      settleDock(nextDock(dock, dockList(engines, calls), isRemoteEngine), isRemoteEngine);
    const ids = (dock: DockState<MapEngine>) => dock.entries.map(e => e.runtime.id);

    let dock = step(emptyDock<MapEngine>(), [llm], []);
    dock = step(dock, [llm], calling);              // the call starts
    dock = step(dock, [llm, embed], calling);       // the answer needs the embedder: it loads
    // The embedder took its socket BEFORE the remote chip.
    expect(ids(dock)).toEqual(['llm', 'embed', 'cloud:anthropic:a']);
    dock = step(dock, [llm, embed], []);            // the call is no longer listed
    expect(ids(dock)).toEqual(['llm', 'embed']);

    // An engine that leaves while a call is docked: the remote chip does not fill its socket.
    dock = step(dock, [llm, embed, engine('ocr')], calling);
    dock = step(dock, [embed, engine('ocr')], calling);
    expect(ids(dock)).toEqual(['ocr', 'embed', 'cloud:anthropic:a']);
  });

  it('puts the remote chips last in the first list it reads too', () => {
    const first = nextDock(emptyDock<MapEngine>(), [{ ...engine('x'), kind: KIND_CLOUD }, engine('llm')], isRemoteEngine);
    expect(first.entries.map(e => e.runtime.id)).toEqual(['llm', 'x']);
  });

  it('keeps one socket for a remote model whether one is called or not', () => {
    const entry = (kind: string) => ({ runtime: { kind } });
    expect(dockRoomFor([entry('llm'), entry('embed')])).toBe(3);
    expect(dockRoomFor([entry('llm'), entry('embed'), entry('cloud')])).toBe(3);
    // Two at once take the room they need.
    expect(dockRoomFor([entry('llm'), entry('cloud'), entry('lan')])).toBe(3);
    expect(dockRoomFor([])).toBe(1);
  });
});
