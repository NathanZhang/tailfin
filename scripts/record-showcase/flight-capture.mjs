export async function lockFlight(cdp, spanMeters) {
  if (!Number.isFinite(spanMeters)) throw new Error('A flight take needs a finite map span');
  const proof = await cdp.eval(`(async () => {
    const s = window.__STAGE__;
    await s.stepFrame(0);
    return s.call('beginCaptureTake', ${spanMeters});
  })()`);
  if (!proof?.atlasVersion || !proof.imagery || !proof.dem || !proof.surface) {
    throw new Error('Flight map failed to load');
  }
  console.log(
    '[capture] Locked ' +
      spanMeters +
      ' m at z' +
      proof.detailZoom +
      ' (' +
      proof.dem +
      ' elevation and ' +
      proof.imagery +
      ' image tiles)',
  );
  return proof;
}

export async function captureFlightFrame(cdp, proof, fps, output) {
  const { frame, bytes } = await cdp.eval(`(async () => {
    const s = window.__STAGE__;
    if (${fps > 0}) await s.stepFrame(${fps > 0 ? 1 / fps : 0});
    const coverage = await s.call('prepareCaptureFrame');
    const tiles = s.call('getMetrics').tileStats;
    if (!tiles || tiles.detailTilesPending || tiles.fallbackActive)
      throw new Error('Unresolved flight tiles');
    const output = ${JSON.stringify(output)};
    const surface = s.getCanvas();
    if (surface.width < output.width || surface.height < output.height)
      throw new Error('Flight canvas below target resolution');
    let image = surface;
    if (surface.width !== output.width || surface.height !== output.height) {
      image = document.createElement('canvas');
      image.width = output.width;
      image.height = output.height;
      const ctx = image.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(surface,0,0,image.width,image.height);
    }
    const blob = await new Promise(resolve => image.toBlob(resolve,'image/'+output.format,(output.quality ?? 98) / 100));
    if(!blob?.size) throw new Error('No flight image returned');
    window.__flightFrame = blob;
    return {frame:coverage, bytes:blob.size};
  })()`);
  if (!frame || Object.keys(proof).some((key) => frame[key] !== proof[key])) {
    throw new Error('Map changed during take. Check the planned map extent.');
  }
  const chunks = [];
  const chunkSize = 512 * 1024;
  for (let offset = 0; offset < bytes; offset += chunkSize) {
    const part = await cdp.eval(`new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(',')[1]);
      reader.onerror=()=>reject(reader.error);
      reader.readAsDataURL(window.__flightFrame.slice(${offset},${offset + chunkSize}));
    })`);
    chunks.push(Buffer.from(part, 'base64'));
  }
  const result = Buffer.concat(chunks);
  if (result.length !== bytes) throw new Error('Truncated flight frame');
  return result;
}
