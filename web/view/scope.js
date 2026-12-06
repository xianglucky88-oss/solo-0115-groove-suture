import { envelope } from '../../src/listen/waveform.js';
export function drawScope(canvas, tracks, events) {
  const g = canvas.getContext('2d');
  const { width, height } = canvas;
  const band = height / tracks.length;
  g.clearRect(0, 0, width, height);
  tracks.forEach((track, ch) => {
    const bars = envelope(track, Math.floor(width / 2));
    const mid = (ch + 0.5) * band;
    const scale = band * 0.44 / 32768;
    g.fillStyle = '#b86a37';
    for (const event of events.filter(e => e.ch === ch)) g.fillRect(event.start * width / track.length, ch * band, 2, band);
    g.strokeStyle = '#f3d6bc';
    g.beginPath();
    g.moveTo(0, mid); g.lineTo(width, mid);
    for (const [i, [low, high]] of bars.entries()) {
      const x = (i + 0.5) * width / bars.length;
      g.moveTo(x, mid - high * scale);
      g.lineTo(x, mid - low * scale);
    }
    g.stroke();
  });
}
