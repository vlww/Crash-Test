export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LabLayout {
  w: number;
  h: number;
  compact: boolean;
  header: number;
  map: Rect;
  panel: Rect;
  formation: Rect;
  timeline: Rect;
  tape: Rect;
}

export function labLayout(w: number, h: number): LabLayout {
  const compact = w < 1100;
  const header = compact ? 104 : 76;
  if (compact) {
    const mapH = Math.min(h * 0.55, w * 0.92);
    const map = { x: 12, y: header + 44, w: w - 24, h: mapH };
    const timeline = { x: 16, y: map.y + mapH + 4, w: w - 32, h: 64 };
    const panel = { x: 16, y: timeline.y + timeline.h + 8, w: w - 32, h: Math.max(320, h - timeline.y - timeline.h - 8) };
    const formation = { x: panel.x + panel.w * 0.52, y: panel.y + 18, w: panel.w * 0.46, h: 150 };
    const tape = { x: w - 10, y: map.y + 10, w: 6, h: mapH - 20 };
    return { w, h, compact, header, map, panel, formation, timeline, tape };
  }
  const panelW = Math.max(360, Math.min(480, w * 0.28));
  const pad = 28;
  const timelineH = 96;
  const tools = 46;
  const map = { x: pad, y: header + tools, w: w - panelW - pad * 2 - 16, h: h - header - tools - timelineH - 4 };
  const timeline = { x: pad + 8, y: h - timelineH, w: map.w - 16, h: timelineH - 22 };
  const panel = { x: w - panelW - 30, y: header + 8, w: panelW, h: h - header - 24 };
  const formH = Math.max(120, Math.min(220, h * 0.2));
  const formation = { x: panel.x, y: panel.y + Math.min(300, h * 0.31), w: panel.w - 16, h: formH };
  const tape = { x: w - 16, y: header + 24, w: 6, h: h - header - 64 };
  return { w, h, compact, header, map, panel, formation, timeline, tape };
}
