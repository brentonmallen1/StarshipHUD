import { useEffect, useRef, useState, type CSSProperties, type Dispatch, type SetStateAction } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useIsGM } from '../contexts/RoleContext';
import { useShipContext } from '../contexts/ShipContext';
import { useMyShips, useSystemStates } from '../hooks/useShipData';
import { eventsApi } from '../services/api';
import type { Ship, SystemState } from '../types';
import {
  BOOT_SECONDS, bootFacts, bootLayout, bootLog, bootRows, markBooted, rowPitch, tubeCurve,
  type BootLine, type BootRow,
} from '../utils/bootSequence';
import { getStatusLabel, getStatusMeta, statusCssColor } from '../utils/status';
import './BootSequence.css';

export type BootPhase = 'waiting' | 'playing' | 'done';

// A slow server or font must not keep a player from the console
const GIVE_UP_MS = 4000;
const FONT_WAIT_MS = 800;

interface BootSequenceProps {
  phase: BootPhase;
  setPhase: Dispatch<SetStateAction<BootPhase>>;
}

/** The ship's computer starting up, over the console, when a player enters the ship. Any tap or key skips it. */
export function BootSequence({ phase, setPhase }: BootSequenceProps) {
  const { shipId, ship } = useShipContext();
  const isGM = useIsGM();
  const { data: systems } = useSystemStates();
  // Decides whether a player is the GM of this ship only, so wait for it
  const { isPending: rolePending } = useMyShips();
  const { data: events, isPending: eventPending } = useQuery({
    queryKey: ['events', shipId, 'boot'],
    queryFn: () => eventsApi.list(shipId!, { limit: 1, transmitted: true }),
    enabled: !!shipId,
  });
  const ready = !!systems && !rolePending && !eventPending;

  useEffect(() => {
    if (shipId) markBooted(shipId);
  }, [shipId]);

  useEffect(() => {
    if (phase !== 'waiting') return;
    const giveUp = setTimeout(() => setPhase('done'), GIVE_UP_MS);
    return () => clearTimeout(giveUp);
  }, [phase, setPhase]);

  useEffect(() => {
    if (phase !== 'waiting' || !ready) return;
    if (isGM) {
      setPhase('done');
      return;
    }
    let left = false;
    const family = getComputedStyle(document.documentElement).getPropertyValue('--font-mono');
    // Text measured in a stand-in font would jump when the real one arrives
    Promise.race([
      document.fonts.load(`500 17px ${family}`).catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, FONT_WAIT_MS)),
    ]).then(() => {
      if (!left) setPhase('playing');
    });
    return () => { left = true; };
  }, [phase, ready, isGM, setPhase]);

  useEffect(() => {
    if (phase !== 'playing') return;
    const end = setTimeout(() => setPhase('done'), BOOT_SECONDS.end * 1000);
    return () => clearTimeout(end);
  }, [phase, setPhase]);

  useEffect(() => {
    const skip = () => setPhase('done');
    window.addEventListener('keydown', skip);
    return () => window.removeEventListener('keydown', skip);
  }, [setPhase]);

  return (
    <div className={`boot boot--${phase}`} aria-hidden="true" onClick={() => setPhase('done')}>
      {phase === 'playing' && ship && systems && (
        <BootPicture ship={ship} systems={systems} lastEntry={events?.[0]?.message} />
      )}
    </div>
  );
}

const vars = (values: Record<string, string | number>) => values as CSSProperties;

interface BootPictureProps {
  ship: Ship;
  systems: SystemState[];
  lastEntry?: string;
}

/** Keeps the ship as it was at the first frame: a live update mid-way would restart the animations. */
function BootPicture(props: BootPictureProps) {
  const [{ layout, rows, pitch, curve, lines, registryDigits, name }] = useState(() => draw(props));
  const { width, height, scale, rowX, rowWidth, treeX, firstRowY, textX } = layout;
  const cursor = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const frames = lines.map(({ at, y }) => {
      const [x, middle] = curve.bend(textX - 20, y + 11);
      return { offset: at / BOOT_SECONDS.textEnds, transform: `translate(${x}px, ${middle - 9}px)`, easing: 'step-end' };
    });
    cursor.current?.animate(
      [{ ...frames[0], offset: 0 }, ...frames, { ...frames[frames.length - 1], offset: 1 }],
      { duration: BOOT_SECONDS.textEnds * 1000, fill: 'forwards' },
    );
  }, [lines, curve, textX]);

  const rowY = (i: number) => firstRowY + i * pitch;
  const deepest = Math.max(0, ...rows.map((r) => r.depth ?? 0));
  // A deep tree gets smaller switches, so it always ends at the rows
  const zoom = Math.min(1, (rowX - 8 - treeX) / (88 * deepest + 62));
  const depthX = (depth: number) => treeX + depth * 88 * zoom;
  const rowHeight = (37 * pitch) / 45;

  return (
    <>
      <Static />
      <div className="boot__picture" style={vars({ '--boot-scale': scale })}>
        <div className="boot__power">
          <div className="boot__tear">
            <div className="boot__screen" style={{ width, height }}>
              <div className="boot__camera">
                <div className="boot__plane boot__plane--back">
                  <div className="boot__grid" />
                  <div className="boot__number">{registryDigits}</div>
                </div>
                <div className="boot__plane boot__plane--wires">
                  <svg viewBox={`0 0 ${width} ${height}`} fill="none">
                    {rows.map((row, i) => (
                      <Wires key={row.id} rows={rows} index={i} rowY={rowY} depthX={depthX} zoom={zoom} rowX={rowX} curve={curve} />
                    ))}
                  </svg>
                </div>
                <div className="boot__plane boot__plane--rows">
                  {rows.map((row, i) => (
                    <div
                      key={row.id}
                      className={`boot__row boot__print ${row.live ? '' : 'boot__row--dead'}`}
                      style={{
                        left: rowX, top: rowY(i) - rowHeight / 2, width: rowWidth, height: rowHeight,
                        transform: curve.lay(rowX, rowY(i) - rowHeight / 2, rowWidth, rowHeight),
                        ...vars({
                          '--boot-status': statusCssColor(row.status),
                          '--boot-text': Math.max(0.78, Math.min(pitch / 45, rowWidth / 360)),
                          '--boot-at': `${0.75 + (i * 0.45) / rows.length}s`,
                        }),
                      }}
                    >
                      <span className={`boot__row-edge ${arrives(row)}`} style={vars({ '--boot-at': `${statusAt(row)}s` })} />
                      <span className="boot__row-name boot__lit">{row.name}</span>
                      <span className={`boot__row-status boot__lit ${arrives(row)}`} style={vars({ '--boot-at': `${statusAt(row)}s` })}>
                        {rowWidth < 420 ? getStatusMeta(row.status).code : getStatusLabel(row.status)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="boot__plane boot__plane--text">
                  <div
                    className="boot__name boot__lit boot__print"
                    style={{
                      left: textX, top: layout.top + 80,
                      transform: curve.lay(textX, layout.top + 80, 370, 34),
                      ...vars({ '--boot-at': '0.55s', '--boot-fit': Math.min(1, 19 / name.length) }),
                    }}
                  >
                    {name}
                  </div>
                  {lines.map((line) => (
                    <div
                      key={line.y}
                      className={`boot__line boot__lit boot__print ${line.wraps ? 'boot__line--wraps' : ''}`}
                      style={{
                        left: textX, top: line.y, maxWidth: line.width,
                        transform: curve.lay(textX, line.y, 330, 22),
                        ...vars({ '--boot-at': `${line.at}s` }),
                      }}
                    >
                      {line.stamp && <span className="boot__line-time">{line.at.toFixed(2)}</span>}
                      {line.name && <b>{line.name} </b>}
                      <span style={line.status && { color: statusCssColor(line.status) }}>{line.text}</span>
                    </div>
                  ))}
                  <div ref={cursor} className="boot__cursor"><i /></div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <Glass width={width} height={height} curve={curve} />
    </>
  );
}

/** A critical system trips once before it holds, and its status flickers with it */
const arrives = (row: BootRow) => (row.status === 'critical' ? 'boot__trips' : 'boot__lights');
const statusAt = (row: BootRow) => (row.status === 'critical' ? row.at : row.at + 0.12);

interface PlacedLine extends BootLine {
  y: number;
  width: number;
  stamp?: boolean;
  /** Runs over two lines */
  wraps?: boolean;
}

// Widest letter among the themes' fonts at the log's size
const LETTER_WIDTH = 10;

/** Works out the whole picture once */
function draw({ ship, systems, lastEntry }: BootPictureProps) {
  const layout = bootLayout(window.innerWidth, window.innerHeight);
  const { top, compact, height, width, textX, treeX } = layout;
  const rows = bootRows(systems, layout.maxRows);
  const pitch = rowPitch(layout, rows.length);
  const wide = width - textX - 60;
  const lineWidth = compact ? wide : treeX - 20;

  const lines: PlacedLine[] = [
    { at: 0.45, y: top + 48, width: lineWidth, text: [ship.registry, 'ship control'].filter(Boolean).join('  ') },
    ...bootFacts(ship, systems).map((text, i) => ({ at: 0.8 + i * 0.12, y: top + 130 + i * 22, width: lineWidth, text })),
  ];
  let y = layout.firstRowY + (rows.length - 1) * pitch + 32;
  if (!compact) {
    const log = bootLog(rows, Math.floor((height - top - 298) / 22));
    log.forEach((line, i) => lines.push({ ...line, y: top + 188 + i * 22, width: lineWidth, stamp: true }));
    y = top + 188 + log.length * 22 + 16;
  }
  if (lastEntry) {
    const wraps = lastEntry.length * LETTER_WIDTH > lineWidth;
    lines.push({ at: 4.62, y, width: lineWidth, text: 'last log entry' });
    lines.push({ at: 4.72, y: y + 22, width: lineWidth, name: lastEntry, text: '', wraps });
    y += (wraps ? 44 : 22) + (compact ? 30 : 38);
  }
  lines.push({ at: 4.82, y, width: lineWidth, name: 'opening console', text: '' });

  return {
    layout, rows, pitch, lines,
    curve: tubeCurve(width, height),
    name: ship.name,
    registryDigits: ship.registry?.match(/\d{2,4}/)?.[0],
  };
}

type Curve = ReturnType<typeof tubeCurve>;

interface WiresProps {
  rows: BootRow[];
  index: number;
  rowY: (index: number) => number;
  depthX: (depth: number) => number;
  zoom: number;
  rowX: number;
  curve: Curve;
}

/** One system's feed: wire in, breaker, wire to its row, and the trunk to whatever it feeds */
function Wires({ rows, index, rowY, depthX, zoom, rowX, curve }: WiresProps) {
  const row = rows[index];
  if (row.depth === null) return null;
  const x = depthX(row.depth);
  const y = rowY(index);
  const wayIn = curve.line(x, y, x + 18 * zoom, y);
  const wayOut = curve.line(x + 56 * zoom, y, rowX + 12, y);
  const lastFed = rows.reduce((last, r, i) => (r.parent === index ? i : last), -1);
  const trunk = lastFed < 0 ? '' : curve.line(depthX(row.depth + 1), y, depthX(row.depth + 1), rowY(lastFed) + 2);
  const powered = row.live && row.fed;
  const [bentX, bentY] = curve.bend(x + 37 * zoom, y);
  const fedAt = row.parent === null ? 0.9 : rows[row.parent].at + 0.12;
  const hinge = `${18 * zoom}px 0`;

  return (
    <>
      <path className="boot__wire" d={wayIn + wayOut} />
      <path className="boot__wire boot__wire--trunk" d={trunk} />
      {row.fed && <Live d={wayIn} at={fedAt} />}
      {powered && <Live d={wayOut} at={statusAt(row)} trips={row.status === 'critical'} />}
      {powered && trunk && <Live d={trunk} at={row.at + 0.12} trunk />}
      <g transform={`translate(${bentX - 37 * zoom} ${bentY})`}>
        <path className="boot__contact" d={`M${14 * zoom} ${-6 * zoom}h${9 * zoom}v${12 * zoom}h${-9 * zoom}zM${51 * zoom} ${-6 * zoom}h${9 * zoom}v${12 * zoom}h${-9 * zoom}z`} />
        <path
          className={`boot__arm ${row.live ? (row.status === 'critical' ? 'boot__arm--trips' : 'boot__arm--closes') : ''}`}
          d={`M${18 * zoom} 0H${56 * zoom}`}
          style={{ transformOrigin: hinge, ...vars({ '--boot-at': `${row.at}s` }) }}
        />
      </g>
    </>
  );
}

function Live({ d, at, trunk, trips }: { d: string; at: number; trunk?: boolean; trips?: boolean }) {
  return (
    <g className={`${trips ? 'boot__trips' : 'boot__lights'} ${trunk ? 'boot__live--trunk' : ''}`} style={vars({ '--boot-at': `${at}s` })}>
      <path className="boot__halo" d={d} />
      <path className="boot__live" d={d} />
    </g>
  );
}

/** What sits in front of the picture: scan lines, worn glass, and black outside the curved edge */
function Glass({ width, height, curve }: { width: number; height: number; curve: Curve }) {
  const outline = curve.outline();
  const box = `0 0 ${width} ${height}`;
  return (
    <>
      <div className="boot__glass">
        <svg viewBox={box} fill="none"><path className="boot__scan" d={curve.scanLines()} /></svg>
        <i className="boot__mask" />
        <i className="boot__band" />
        <svg className="boot__marks" viewBox="0 0 1366 768" preserveAspectRatio="xMidYMid slice" fill="none">
          <path className="boot__mark--scratches" d="M968 0L934 176M1012 20L990 118M210 768L262 690" />
          <path className="boot__mark--cracks" d="M880 566L776 640L720 634L638 716L644 768M776 640L798 706L776 768M720 634L694 768M798 706L880 728M638 716L574 734" />
          <path className="boot__mark--seam" d="M1141 0V768" />
          <text className="boot__mark--burn" x="470" y="735">STAND BY</text>
        </svg>
        <i className="boot__falloff" />
      </div>
      <svg className="boot__edge" viewBox={box} fill="none">
        <defs>
          <filter id="boot-lip" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="5" /></filter>
        </defs>
        <path className="boot__edge-soft" d={outline} filter="url(#boot-lip)" />
        <path className="boot__edge-black" d={`M-300-300H${width + 300}V${height + 300}H-300Z${outline}`} fillRule="evenodd" />
      </svg>
    </>
  );
}

const STATIC_WIDTH = 420;
const STATIC_HEIGHT = 380;
/** Bands of static that cross the screen: top %, height %, start, length, travel (% of its own height) */
const BARS: [number, number, number, number, number][] = [
  [12, 7, 5.14, 0.3, 90], [58, 4, 5.2, 0.26, -160], [77, 11, 5.24, 0.3, 60],
  [22, 9, 5.8, 0.5, 340], [64, 5, 5.95, 0.42, -420], [40, 3, 6.2, 0.3, 500],
];

/** The cut to static. Drawn once and then only moved, so slow tablets keep up. */
function Static() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvases = host.current!.querySelectorAll('canvas');
    const source = document.createElement('canvas');
    source.width = STATIC_WIDTH;
    source.height = STATIC_HEIGHT;
    const paint = source.getContext('2d')!;
    // Let the canvas parse the theme's text colour, whatever notation it uses
    paint.fillStyle = getComputedStyle(host.current!).color;
    paint.fillRect(0, 0, 1, 1);
    const [r, g, b] = paint.getImageData(0, 0, 1, 1).data;
    const image = paint.createImageData(STATIC_WIDTH, STATIC_HEIGHT);
    for (let y = 0; y < STATIC_HEIGHT; y++) {
      const lineLight = 0.35 + 0.65 * Math.random();
      let light = 0;
      for (let x = 0; x < STATIC_WIDTH; x++) {
        // Repeating a speck makes it wider than tall, like a real scan line
        if (Math.random() < 0.62) light = Math.random() ** 2.4 * lineLight * 0.8;
        image.data.set([r * light, g * light, b * light, 255], (y * STATIC_WIDTH + x) * 4);
      }
    }
    paint.putImageData(image, 0, 0);
    canvases.forEach((canvas) => canvas.getContext('2d')!.drawImage(source, 0, 0));
  }, []);

  return (
    <div ref={host} className="boot__static">
      <div className="boot__static-full"><canvas width={STATIC_WIDTH} height={STATIC_HEIGHT} /></div>
      {BARS.map(([top, height, at, length, travel]) => (
        <div
          key={at}
          className="boot__static-bar"
          style={{ top: `${top}%`, height: `${height}%`, ...vars({ '--boot-at': `${at}s`, '--boot-length': `${length}s`, '--boot-travel': `${travel}%` }) }}
        >
          <canvas width={STATIC_WIDTH} height={STATIC_HEIGHT} />
        </div>
      ))}
    </div>
  );
}
