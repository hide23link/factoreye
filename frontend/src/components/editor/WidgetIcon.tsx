import type { WidgetType } from "../../types";

const PATHS: Record<WidgetType, string[]> = {
  SensorGraph: ["M3 18l5-6 4 3 8-9", "M3 21h18"],
  MultiSensorComparison: ["M3 18l5-6 4 3 8-9", "M3 21h18"],
  StatValue: ["M5 17V9M12 17V5M19 17v-6"],
  Gauge: ["M4 17a8 8 0 0116 0", "M12 17l4-5", "M4 17h16"],
  AlarmAlert: ["M6 17V11a6 6 0 0112 0v6l2 2H4z", "M10 21h4"],
  ProductionStatus: ["M12 4a8 8 0 100 16 8 8 0 000-16z", "M12 8v4l3 2"],
  FloorPlan: ["M3 4h18v16H3z", "M3 12h9M12 4v8M12 16h9", "M7 8h.01M16 8h.01M7 16h.01"],
  DeviceTree: ["M9 3h6v4H9z", "M12 7v4M5 11h14M5 11v3M12 11v3M19 11v3", "M3 14h4v4H3zM10 14h4v4h-4zM17 14h4v4h-4z"],
  TapeGauge: ["M3 12h18", "M3 9v6M9 9v6M15 9v6M21 9v6", "M12 3l-2 3h4z"],
  StateTimeline: ["M3 7h18", "M3 12h18", "M3 17h18", "M3 7h8M15 12h6M8 17h5"],
  LineMonitor: ["M3 4h18v16H3z", "M5 14l3-5 3 3 3-6 3 7 2-2", "M5 17h14"],
  LineMonitorDetail: ["M3 4h18v16H3z", "M5 14l3-5 3 3 3-6 3 7 2-2", "M5 17h14"],
  LineKpi: ["M3 6h18v12H3z", "M9 6v12M15 6v12"],
  LineFlow: ["M2 9h6v6H2zM16 4h6v6h-6zM16 14h6v6h-6z", "M8 12h4M12 12V7h4M12 12v5h4"],
  LineChart: ["M4 3v18h17", "M6 14h4v-5h4v7h4V8h3"],
  LineList: ["M4 6h16M4 12h16M4 18h16", "M8 4v4M8 10v4M8 16v4"],
  LineMeasure: ["M12 4v10M12 14a3 3 0 1 0 0 6 3 3 0 0 0 0-6z", "M16 6h4M16 10h3"],
  LineHistory: ["M4 4h16v16H4z", "M7 9h2M11 9h6M7 13h2M11 13h6M7 17h2M11 17h6"],
  TargetStrip: ["M3 7h18", "M3 12h18", "M3 17h18", "M8 5v4M13 10v4M17 15v4"],
  ProductionPlan: ["M3 20h18", "M5 11h3.5v9H5zM10.5 7H14v13h-3.5zM16 13h3.5v7H16z", "M4 6l5-2 4 2 6-3"],
};

/** ウィジェットの種類を表す小さな絵。装飾なので読み上げない */
export function WidgetIcon({ type, size = 22 }: { type: WidgetType; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[type].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
