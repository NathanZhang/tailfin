import assert from 'node:assert/strict';

export async function checkFlightTransitions(cdp, snap) {
  const run = (source) => cdp.eval(`{ const s = window.__STAGE__; ${source} }`);
  const advance = (frames, dt = 0.1) =>
    run(`(async () => {
      let last = s.call('getTelemetry');
      let maxPitchStepDeg = 0;
      for (let i = 0; i < ${frames}; i++) {
        await s.stepFrame(${dt});
        const next = s.call('getTelemetry');
        maxPitchStepDeg = Math.max(maxPitchStepDeg, Math.abs(next.pitchDeg - last.pitchDeg));
        last = next;
      }
      const { aircraft, autopilot, isWebGPU } = s.call('getMetrics');
      const { posY, pitchDeg, vsiFpm, altMode } = last;
      return { aircraft, autopilot, isWebGPU, posY, pitchDeg, vsiFpm, altMode, maxPitchStepDeg };
    })()`);
  const hold = async (code, frames, dt) => {
    const key = code.startsWith('Key') ? code.slice(3).toLowerCase() : code;
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', code, key });
    try {
      return await advance(frames, dt);
    } finally {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key });
    }
  };
  const start = async (aircraft, view) => {
    const location = {
      lat: 68,
      lon: 13,
      headingDeg: 90,
      label: 'Lofoten',
      recommendedAltM: 7000,
      view,
    };
    await run(`s.call('setAircraft', ${JSON.stringify(aircraft)})`);
    await run(`s.call('setShot', 1);
      s.call('teleportToLocation', ${JSON.stringify(location)});
      s.call('setAutopilot', true)`);
    const initial = await advance(1);
    assert.equal(initial.aircraft, aircraft);
    assert.ok(initial.isWebGPU);
  };
  const gear = () => run("s.call('getGearState')");

  await run('s.setManualLoop(true)');
  try {
    await run("s.call('setQuality', 'balanced'); s.call('setWeather', 'sky-clear')");
    await start('sr22t');
    await run("s.call('setTargetAltitude', 12000)");
    const climb = await advance(120, 1 / 60);
    assert.ok(climb.autopilot && climb.pitchDeg > 0 && climb.vsiFpm > 0, JSON.stringify(climb));
    await snap('climb');
    const takeover = await hold('ArrowDown', 1, 1 / 60);
    await snap('takeover');
    const settle = await advance(30, 1 / 60);
    const peak = Math.max(takeover.maxPitchStepDeg, settle.maxPitchStepDeg);
    assert.equal(takeover.autopilot, false);
    assert.ok(peak < 1, 'Pitch jump at takeover: ' + JSON.stringify({ climb, takeover, settle }));

    await start('a350-1000', { yaw: -1.2, pitch: -0.45, zoom: 0.62 });
    assert.deepEqual(await gear(), { down: false, position: 0 });
    await hold('KeyG', 10);
    const extending = await gear();
    assert.ok(
      extending.down && extending.position > 0 && extending.position < 1,
      JSON.stringify(extending),
    );
    await snap('gear-extending');
    await advance(50);
    assert.deepEqual(await gear(), { down: true, position: 1 });
    await snap('gear-down');
    await hold('KeyG', 60);
    assert.deepEqual(await gear(), { down: false, position: 0 });
    await snap('gear-up');

    const manual = await hold('KeyW', 50);
    assert.ok(
      !manual.autopilot && manual.vsiFpm > 0 && manual.altMode !== 'DES',
      JSON.stringify(manual),
    );
    const level = await advance(100);
    assert.ok(Math.abs(level.vsiFpm) < 200, 'Did not level off: ' + JSON.stringify(level));
    await run("s.call('setAircraft', 'sr22t')");
    const switched = await advance(20);
    assert.equal(switched.aircraft, 'sr22t');
    assert.equal(switched.autopilot, false);
    assert.ok(
      Math.abs(switched.posY - level.posY) < 5,
      'Altitude drift after switching: ' + JSON.stringify({ level, switched }),
    );
    console.log('Takeover peak °/frame', peak, 'switch drift m', switched.posY - level.posY);
    return { climb, takeover, settle, extending, manual, level, switched };
  } finally {
    await run('s.setManualLoop(false)');
  }
}
